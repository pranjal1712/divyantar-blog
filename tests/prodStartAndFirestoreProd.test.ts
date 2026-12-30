import {spawn} from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import type {Firestore} from 'firebase-admin/firestore';
import {
  DEFAULT_FIRESTORE_DATABASE_ID,
  getAdminDb,
  getFirestoreDatabaseId,
  getLegacyFirestoreDatabaseId,
} from '../api/firebaseAdmin.ts';
import {
  getAvgCostPerQuestionINR,
  recordAskQuestionCost,
  resetAskCostRollingMemoryForTests,
} from '../api/ai/costControl.ts';
import {CONTENT_CACHE_TTL_MS} from '../api/content/store.ts';
import {
  getMigrationStatusSnapshot,
  isQuotaExceededError,
  resetMigrationStateForTest,
  runLegacyFirestoreMigration,
} from '../api/migration/legacyFirestoreMigration.ts';
import {
  getUserProfileAdmin,
  resetOnboardingMemoryForTest,
  saveConsentAdmin,
} from '../api/onboarding/service.ts';
import {
  getStorageHealthSnapshot,
  isTransientFirestoreError,
  resetStorageHealthCacheForTest,
} from '../api/storageHealth.ts';
import {
  createInMemoryFirestoreForTest,
  resetInMemoryTestFirestore,
} from '../api/testing/inMemoryFirestore.ts';
import {FRIENDLY_STORAGE_ERROR_MESSAGE, sanitizeUserFacingError} from '../src/lib/api.ts';

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function pollHealth(port: number, timeoutMs = 15000): Promise<Record<string, unknown>> {
  const deadline = Date.now() + timeoutMs;
  let lastErr: unknown = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) {
        return (await res.json()) as Record<string, unknown>;
      }
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw lastErr ?? new Error('Timed out waiting for /api/health');
}

describe('Production native ESM startup & relative import hygiene', () => {
  it('has zero extensionless relative imports across server.ts, api/, config/, data/, src/lib/, src/types/', () => {
    const roots = ['server.ts', 'api', 'config', 'data', 'src/lib', 'src/types'];
    const files: string[] = [];
    const walk = (p: string) => {
      if (!fs.existsSync(p)) return;
      const st = fs.statSync(p);
      if (st.isFile()) {
        if (/\.(ts|tsx|mts)$/.test(p)) files.push(p);
        return;
      }
      for (const entry of fs.readdirSync(p)) {
        if (entry === 'node_modules' || entry === 'dist') continue;
        walk(path.join(p, entry));
      }
    };
    for (const r of roots) walk(r);

    const re = /(\b(?:from|import)\s*\(?['"])(\.\.?\/[^'"]+)(['"]\)?)/g;
    const missing: string[] = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      for (const m of content.matchAll(re)) {
        const spec = m[2];
        if (!/\.(ts|tsx|js|mjs|cjs|json|css|svg|png|jpg|webp)(\?.*)?$/.test(spec)) {
          missing.push(`${file} -> ${spec}`);
        }
      }
    }
    expect(missing).toEqual([]);
    expect(fs.existsSync(path.resolve(process.cwd(), 'src/lib/pillars.ts'))).toBe(true);
  });

  it('starts production server via npm start (node server.ts) and serves GET /api/health', async () => {
    const port = await getFreePort();
    const child = spawn('npm', ['start'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(port),
        NODE_ENV: 'production',
        DIVTARA_TEST_DB: 'memory',
        DISABLE_LEGACY_MIGRATION: 'true',
        GEMINI_API_KEY: '',
        ANTHROPIC_API_KEY: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });

    try {
      const health = await pollHealth(port, 15000);
      expect(health.ok).toBe(true);
      expect(typeof health.version).toBe('string');
      expect(health.storageMode).toBeUndefined();
      expect(health.databaseId).toBeUndefined();
      expect(stderr).not.toContain('ERR_MODULE_NOT_FOUND');
    } finally {
      child.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 250));
      if (child.exitCode === null) {
        child.kill('SIGKILL');
      }
    }
  }, 20000);
});

describe('Firestore databaseId switching & idempotent legacy migration', () => {
  const prevDbEnv = process.env.FIRESTORE_DATABASE_ID;
  const prevLegacyEnv = process.env.LEGACY_FIRESTORE_DATABASE_ID;

  beforeEach(() => {
    delete process.env.FIRESTORE_DATABASE_ID;
    delete process.env.LEGACY_FIRESTORE_DATABASE_ID;
    resetMigrationStateForTest();
    resetStorageHealthCacheForTest();
  });

  afterEach(() => {
    if (prevDbEnv === undefined) delete process.env.FIRESTORE_DATABASE_ID;
    else process.env.FIRESTORE_DATABASE_ID = prevDbEnv;
    if (prevLegacyEnv === undefined) delete process.env.LEGACY_FIRESTORE_DATABASE_ID;
    else process.env.LEGACY_FIRESTORE_DATABASE_ID = prevLegacyEnv;
    resetMigrationStateForTest();
  });

  it('defaults active database to divyantar-prod, respects FIRESTORE_DATABASE_ID, and preserves legacy ID', () => {
    expect(getFirestoreDatabaseId()).toBe('divyantar-prod');
    expect(getLegacyFirestoreDatabaseId()).toBe(
      'ai-studio-divtaraastro-1fd0561a-c14e-49a7-bf29-8af4e474221b'
    );

    process.env.FIRESTORE_DATABASE_ID = 'custom-prod-db';
    expect(getFirestoreDatabaseId()).toBe('custom-prod-db');
  });

  it('copies root collections and nested subcollections in paginated batches, skips existing docs, never deletes legacy data, and marks meta/migration done', async () => {
    const legacyDb = createInMemoryFirestoreForTest();
    const targetDb = createInMemoryFirestoreForTest();

    // Seed 5 users + nested familyMembers & reports subcollections in legacy DB
    for (let i = 1; i <= 5; i++) {
      await legacyDb.collection('users').doc(`qa_u${i}`).set({name: `Legacy User ${i}`, v: 1});
      await legacyDb
        .collection('users')
        .doc(`qa_u${i}`)
        .collection('familyMembers')
        .doc(`fam_${i}`)
        .set({name: `Relative ${i}`, relation: 'mother'});
      await legacyDb
        .collection('users')
        .doc(`qa_u${i}`)
        .collection('reports')
        .doc(`rep_${i}`)
        .set({kind: 'yearly', year: 2027});
    }
    await legacyDb.collection('asks').doc('qa_ask_1').set({question: 'When will my job improve?'});
    await legacyDb.collection('_health').doc('server_probe').set({service: 'ignore-me'});

    // Pre-populate qa_u2 in target DB to confirm idempotency (must NOT be overwritten)
    await targetDb.collection('users').doc('qa_u2').set({name: 'Updated Target User 2', v: 2});

    const logs: string[] = [];
    const res1 = await runLegacyFirestoreMigration({
      sourceDb: legacyDb,
      targetDb,
      sourceDatabaseId: 'legacy-free-db',
      targetDatabaseId: 'divyantar-prod',
      batchSize: 2, // force multi-page cursor pagination
      log: (line) => logs.push(line),
    });

    expect(res1.status).toBe('done');
    expect(res1.copiedDocs).toBe(15); // 4 new users + 5 familyMembers + 5 reports + 1 ask
    expect(res1.skippedDocs).toBe(1); // qa_u2 already existed
    expect(res1.collectionsDone).toEqual(['asks', 'users']);
    expect(logs.some((l) => l.includes('[migration] done'))).toBe(true);

    // Target has copied docs AND kept existing qa_u2 untouched
    expect((await targetDb.collection('users').doc('qa_u1').get()).data()).toEqual({
      name: 'Legacy User 1',
      v: 1,
    });
    expect((await targetDb.collection('users').doc('qa_u2').get()).data()).toEqual({
      name: 'Updated Target User 2',
      v: 2,
    });
    expect(
      (await targetDb.collection('users').doc('qa_u2').collection('familyMembers').doc('fam_2').get()).exists
    ).toBe(true);
    expect(
      (await targetDb.collection('users').doc('qa_u5').collection('reports').doc('rep_5').get()).exists
    ).toBe(true);
    expect((await targetDb.collection('asks').doc('qa_ask_1').get()).exists).toBe(true);
    // _health was skipped
    expect((await targetDb.collection('_health').doc('server_probe').get()).exists).toBe(false);
    // Legacy DB was NEVER deleted
    expect((await legacyDb.collection('users').doc('qa_u1').get()).exists).toBe(true);
    expect((await legacyDb.collection('asks').doc('qa_ask_1').get()).exists).toBe(true);

    // Sentinel doc meta/migration is marked done
    const metaDoc = await targetDb.collection('meta').doc('migration').get();
    expect(metaDoc.exists).toBe(true);
    expect((metaDoc.data() as {status?: string}).status).toBe('done');

    // Second run must short-circuit on meta/migration without touching legacyDb at all
    const explodingLegacy = {
      listCollections: async () => {
        throw new Error('Should never query legacy DB once done');
      },
    } as unknown as Firestore;

    const res2 = await runLegacyFirestoreMigration({
      sourceDb: explodingLegacy,
      targetDb,
      sourceDatabaseId: 'legacy-free-db',
      targetDatabaseId: 'divyantar-prod',
    });
    expect(res2.status).toBe('done');
    expect(getMigrationStatusSnapshot().status).toBe('done');
  });

  it('pauses quietly on RESOURCE_EXHAUSTED, saves partial progress, and resumes cleanly later', async () => {
    const legacyDb = createInMemoryFirestoreForTest();
    const targetDb = createInMemoryFirestoreForTest();

    await legacyDb.collection('asks').doc('qa_ask_1').set({q: 'one'});
    await legacyDb.collection('users').doc('qa_u1').set({name: 'Asha'});

    // Wrap legacyDb so reading 'users' throws RESOURCE_EXHAUSTED on first pass
    let failUsers = true;
    const quotaLegacyDb = {
      __isIsolatedTestDb: true,
      listCollections: () =>
        (legacyDb as unknown as {listCollections: () => Promise<Array<{id: string; path: string}>>}).listCollections(),
      collection: (colPath: string) => {
        if (colPath === 'users' && failUsers) {
          return {
            orderBy: () => ({
              limit: () => ({
                startAfter: () => ({
                  get: async () => {
                    const err = Object.assign(new Error('8 RESOURCE_EXHAUSTED: cannot exceed free quota limits'), {
                      code: 8,
                    });
                    throw err;
                  },
                }),
                get: async () => {
                  const err = Object.assign(new Error('8 RESOURCE_EXHAUSTED: cannot exceed free quota limits'), {
                    code: 8,
                  });
                  throw err;
                },
              }),
            }),
          };
        }
        return legacyDb.collection(colPath);
      },
    } as unknown as Firestore;

    const paused = await runLegacyFirestoreMigration({
      sourceDb: quotaLegacyDb,
      targetDb,
      sourceDatabaseId: 'legacy-free-db',
      targetDatabaseId: 'divyantar-prod',
      log: () => {},
    });

    expect(paused.status).toBe('paused_quota');
    expect(paused.collectionsDone).toEqual(['asks']);
    expect(paused.copiedDocs).toBe(1);
    expect(paused.nextRetryAt).toBeTruthy();

    // Quota resets -> retry completes remaining 'users' collection without re-copying 'asks'
    failUsers = false;
    const resumed = await runLegacyFirestoreMigration({
      sourceDb: quotaLegacyDb,
      targetDb,
      sourceDatabaseId: 'legacy-free-db',
      targetDatabaseId: 'divyantar-prod',
      log: () => {},
    });

    expect(resumed.status).toBe('done');
    expect(resumed.collectionsDone).toEqual(['asks', 'users']);
    expect(resumed.copiedDocs).toBe(2);
    expect((await targetDb.collection('users').doc('qa_u1').get()).exists).toBe(true);
  });
});

describe('Firestore read reduction & friendly error handling', () => {
  beforeEach(() => {
    resetInMemoryTestFirestore();
    resetOnboardingMemoryForTest();
    resetAskCostRollingMemoryForTests();
    resetStorageHealthCacheForTest();
  });

  it('caches content bundle for 6 hours and caches user profile reads within TTL', async () => {
    expect(CONTENT_CACHE_TTL_MS).toBe(6 * 60 * 60 * 1000);

    await saveConsentAdmin({uid: 'qa_cache_user', phoneFromToken: '+919876543210'});

    const db = getAdminDb();
    let userGets = 0;
    const origCollection = db.collection.bind(db);
    (db as unknown as {collection: typeof db.collection}).collection = ((colPath: string) => {
      const col = origCollection(colPath);
      if (colPath === 'users') {
        const origDoc = col.doc.bind(col);
        return {
          ...col,
          doc: (id: string) => {
            const ref = origDoc(id);
            const origGet = ref.get.bind(ref);
            return {
              ...ref,
              get: async () => {
                userGets += 1;
                return origGet();
              },
            };
          },
        };
      }
      return col;
    }) as typeof db.collection;

    try {
      const p1 = await getUserProfileAdmin('qa_cache_user');
      const p2 = await getUserProfileAdmin('qa_cache_user');
      const p3 = await getUserProfileAdmin('qa_cache_user');
      expect(p1?.uid).toBe('qa_cache_user');
      expect(p2?.uid).toBe('qa_cache_user');
      expect(p3?.uid).toBe('qa_cache_user');
      expect(userGets).toBe(1);
    } finally {
      (db as unknown as {collection: typeof db.collection}).collection = origCollection;
    }
  });

  it('caches getAvgCostPerQuestionINR across repeated /api/health calls', async () => {
    recordAskQuestionCost({
      uid: 'real_u_1',
      calls: [{model: 'gemini-2.5-flash', inputTokens: 200, outputTokens: 200}],
    });
    const first = await getAvgCostPerQuestionINR(100);
    const second = await getAvgCostPerQuestionINR(100);
    expect(first).toBe(second);
    expect(first).toBeGreaterThanOrEqual(0);
  });

  it('classifies RESOURCE_EXHAUSTED as transient/quota error and sanitizes technical messages', async () => {
    const quotaErr = Object.assign(new Error('8 RESOURCE_EXHAUSTED: cannot exceed free quota limits'), {
      code: 8,
    });
    expect(isQuotaExceededError(quotaErr)).toBe(true);
    expect(isTransientFirestoreError(quotaErr)).toBe(true);
    expect(
      sanitizeUserFacingError(
        '8 RESOURCE_EXHAUSTED: cannot exceed free quota limits',
        FRIENDLY_STORAGE_ERROR_MESSAGE
      )
    ).toBe(FRIENDLY_STORAGE_ERROR_MESSAGE);

    const health = await getStorageHealthSnapshot({
      hostHeader: 'divtara.ai.studio',
      probeFn: async () => true,
    });
    expect(health.storageMode).toBe('firestore');
    expect(health.databaseId).toBe('divyantar-prod');
    expect(health.migration).toBeDefined();
  });
});
