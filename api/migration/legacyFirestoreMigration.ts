import {FieldPath, type DocumentReference, type Firestore, type QueryDocumentSnapshot} from 'firebase-admin/firestore';
import {
  getAdminDb,
  getFirestoreDatabaseId,
  getLegacyAdminDb,
  getLegacyFirestoreDatabaseId,
  isUsingIsolatedTestDb,
} from '../firebaseAdmin.ts';

export const MIGRATION_RETRY_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
export const MIGRATION_BATCH_SIZE = 100;
const MIGRATION_META_COLLECTION = 'meta';
const MIGRATION_META_DOC_ID = 'migration';
const SKIPPED_ROOT_COLLECTIONS = new Set(['_health', 'meta']);

export type MigrationRunState =
  | 'idle'
  | 'running'
  | 'done'
  | 'paused_quota'
  | 'skipped'
  | 'error';

export interface MigrationStatusSnapshot {
  status: MigrationRunState;
  sourceDatabaseId: string;
  targetDatabaseId: string;
  copiedDocs: number;
  skippedDocs: number;
  collectionsDone: string[];
  lastRunAt: string | null;
  completedAt: string | null;
  nextRetryAt: string | null;
  lastError: string | null;
}

interface MigrationMetaDoc {
  status?: MigrationRunState;
  sourceDatabaseId?: string;
  targetDatabaseId?: string;
  copiedDocs?: number;
  skippedDocs?: number;
  collectionsDone?: string[];
  lastRunAt?: string | null;
  completedAt?: string | null;
  nextRetryAt?: string | null;
  lastError?: string | null;
  updatedAt?: string;
}

export interface RunLegacyMigrationOptions {
  sourceDb?: Firestore | null;
  targetDb?: Firestore | null;
  sourceDatabaseId?: string;
  targetDatabaseId?: string;
  batchSize?: number;
  now?: () => Date;
  log?: (line: string) => void;
}

let cachedStatus: MigrationStatusSnapshot = createInitialStatus();
let inFlightMigration: Promise<MigrationStatusSnapshot> | null = null;
let retryTimer: ReturnType<typeof setInterval> | null = null;

function createInitialStatus(): MigrationStatusSnapshot {
  return {
    status: 'idle',
    sourceDatabaseId: getLegacyFirestoreDatabaseId(),
    targetDatabaseId: getFirestoreDatabaseId(),
    copiedDocs: 0,
    skippedDocs: 0,
    collectionsDone: [],
    lastRunAt: null,
    completedAt: null,
    nextRetryAt: null,
    lastError: null,
  };
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err) return false;
  const obj = err as {code?: unknown; details?: unknown; message?: unknown};
  if (obj.code === 8 || obj.code === 'RESOURCE_EXHAUSTED' || obj.code === 'resource-exhausted') {
    return true;
  }
  const combined = `${String(obj.message ?? '')} ${String(obj.details ?? '')} ${String(err)}`;
  return /resource[_ -]?exhausted|quota\s+exceeded|free\s+quota\s+limits|\b429\b/i.test(combined);
}

export function getMigrationStatusSnapshot(): MigrationStatusSnapshot {
  return {
    ...cachedStatus,
    collectionsDone: [...cachedStatus.collectionsDone],
  };
}

export function resetMigrationStateForTest(): void {
  if (retryTimer) {
    clearInterval(retryTimer);
    retryTimer = null;
  }
  inFlightMigration = null;
  cachedStatus = createInitialStatus();
}

async function listSubcollectionsSafe(
  ref: Firestore | DocumentReference
): Promise<Array<{id: string; path: string}>> {
  const maybeListable = ref as unknown as {
    listCollections?: () => Promise<Array<{id: string; path: string}>>;
  };
  if (typeof maybeListable.listCollections === 'function') {
    const cols = await maybeListable.listCollections();
    return cols.map((c) => ({id: c.id, path: c.path}));
  }
  return [];
}

async function fetchExistingTargetIds(
  targetDb: Firestore,
  targetCollectionPath: string,
  docIds: string[]
): Promise<Set<string>> {
  const existing = new Set<string>();
  if (docIds.length === 0) return existing;

  const targetCol = targetDb.collection(targetCollectionPath);
  const refs = docIds.map((id) => targetCol.doc(id));

  const maybeGetAll = targetDb as unknown as {
    getAll?: (...docRefs: DocumentReference[]) => Promise<Array<{id: string; exists: boolean}>>;
  };

  if (typeof maybeGetAll.getAll === 'function') {
    const snaps = await maybeGetAll.getAll(...refs);
    for (const snap of snaps) {
      if (snap.exists) existing.add(snap.id);
    }
    return existing;
  }

  const snaps = await Promise.all(refs.map((r) => r.get()));
  for (const snap of snaps) {
    if (snap.exists) existing.add(snap.id);
  }
  return existing;
}

async function copyCollectionRecursive(params: {
  sourceDb: Firestore;
  targetDb: Firestore;
  collectionPath: string;
  batchSize: number;
  counters: {copiedDocs: number; skippedDocs: number};
}): Promise<void> {
  const {sourceDb, targetDb, collectionPath, batchSize, counters} = params;
  const sourceCol = sourceDb.collection(collectionPath);
  const targetCol = targetDb.collection(collectionPath);

  let lastDoc: QueryDocumentSnapshot | null = null;
  const useDocumentIdOrder = !(sourceDb as unknown as {__isIsolatedTestDb?: boolean})
    .__isIsolatedTestDb;

  while (true) {
    let query = useDocumentIdOrder
      ? sourceCol.orderBy(FieldPath.documentId()).limit(batchSize)
      : sourceCol.orderBy('__name__').limit(batchSize);

    if (lastDoc) {
      query = query.startAfter(lastDoc);
    }

    const snap = await query.get();
    if (snap.empty) {
      break;
    }

    const docs = snap.docs;
    const docIds = docs.map((d) => d.id);
    const existingTargetIds = await fetchExistingTargetIds(targetDb, collectionPath, docIds);

    const toWrite = docs.filter((d) => !existingTargetIds.has(d.id));
    counters.skippedDocs += docs.length - toWrite.length;

    if (toWrite.length > 0) {
      const batch = targetDb.batch();
      for (const docSnap of toWrite) {
        batch.set(targetCol.doc(docSnap.id), docSnap.data());
      }
      await batch.commit();
      counters.copiedDocs += toWrite.length;
    }

    // Recursively copy nested subcollections for every document in this page
    // (including documents that already existed, in case an earlier run paused mid-subcollection).
    for (const docSnap of docs) {
      const subCols = await listSubcollectionsSafe(docSnap.ref);
      for (const subCol of subCols) {
        const subPath = subCol.path || `${collectionPath}/${docSnap.id}/${subCol.id}`;
        await copyCollectionRecursive({
          sourceDb,
          targetDb,
          collectionPath: subPath,
          batchSize,
          counters,
        });
      }
    }

    if (docs.length < batchSize) {
      break;
    }
    lastDoc = docs[docs.length - 1];
  }
}

async function saveMigrationMeta(
  targetDb: Firestore,
  status: MigrationStatusSnapshot,
  nowIso: string
): Promise<void> {
  try {
    await targetDb
      .collection(MIGRATION_META_COLLECTION)
      .doc(MIGRATION_META_DOC_ID)
      .set(
        {
          ...status,
          updatedAt: nowIso,
        },
        {merge: true}
      );
  } catch {
    // Non-fatal: keep in-memory snapshot accurate even if meta write fails temporarily
  }
}

export async function runLegacyFirestoreMigration(
  options?: RunLegacyMigrationOptions
): Promise<MigrationStatusSnapshot> {
  if (inFlightMigration) {
    return inFlightMigration;
  }

  const runPromise = executeMigration(options).finally(() => {
    inFlightMigration = null;
  });
  inFlightMigration = runPromise;
  return runPromise;
}

async function executeMigration(
  options?: RunLegacyMigrationOptions
): Promise<MigrationStatusSnapshot> {
  const nowFn = options?.now ?? (() => new Date());
  const log = options?.log ?? ((msg: string) => console.log(msg));
  const batchSize = Math.max(1, Math.min(400, options?.batchSize ?? MIGRATION_BATCH_SIZE));

  const sourceDatabaseId = options?.sourceDatabaseId ?? getLegacyFirestoreDatabaseId();
  const targetDatabaseId = options?.targetDatabaseId ?? getFirestoreDatabaseId();
  const targetDb = options?.targetDb !== undefined ? options.targetDb : getAdminDb();
  const sourceDb = options?.sourceDb !== undefined ? options.sourceDb : getLegacyAdminDb();

  const startedAtIso = nowFn().toISOString();

  if (!sourceDb || !targetDb || sourceDatabaseId === targetDatabaseId) {
    cachedStatus = {
      ...cachedStatus,
      status: 'skipped',
      sourceDatabaseId,
      targetDatabaseId,
      lastRunAt: startedAtIso,
      nextRetryAt: null,
      lastError: null,
    };
    return getMigrationStatusSnapshot();
  }

  // 1. Check sentinel meta/migration in target DB
  let prevCopied = 0;
  let prevSkipped = 0;
  const collectionsDoneSet = new Set<string>();

  try {
    const metaSnap = await targetDb
      .collection(MIGRATION_META_COLLECTION)
      .doc(MIGRATION_META_DOC_ID)
      .get();
    if (metaSnap.exists) {
      const meta = (metaSnap.data() ?? {}) as MigrationMetaDoc;
      if (meta.status === 'done') {
        cachedStatus = {
          status: 'done',
          sourceDatabaseId: meta.sourceDatabaseId || sourceDatabaseId,
          targetDatabaseId: meta.targetDatabaseId || targetDatabaseId,
          copiedDocs: Number(meta.copiedDocs) || 0,
          skippedDocs: Number(meta.skippedDocs) || 0,
          collectionsDone: Array.isArray(meta.collectionsDone)
            ? meta.collectionsDone.filter((c): c is string => typeof c === 'string')
            : [],
          lastRunAt: meta.lastRunAt ?? startedAtIso,
          completedAt: meta.completedAt ?? meta.updatedAt ?? startedAtIso,
          nextRetryAt: null,
          lastError: null,
        };
        return getMigrationStatusSnapshot();
      }
      prevCopied = Number(meta.copiedDocs) || 0;
      prevSkipped = Number(meta.skippedDocs) || 0;
      if (Array.isArray(meta.collectionsDone)) {
        for (const c of meta.collectionsDone) {
          if (typeof c === 'string' && c.trim()) {
            collectionsDoneSet.add(c);
          }
        }
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    cachedStatus = {
      ...cachedStatus,
      status: 'error',
      sourceDatabaseId,
      targetDatabaseId,
      lastRunAt: startedAtIso,
      nextRetryAt: new Date(nowFn().getTime() + MIGRATION_RETRY_INTERVAL_MS).toISOString(),
      lastError: `Target DB unavailable: ${msg.slice(0, 140)}`,
    };
    log(`[migration] skipped this pass — target DB read failed: ${msg.slice(0, 120)}`);
    return getMigrationStatusSnapshot();
  }

  const counters = {
    copiedDocs: prevCopied,
    skippedDocs: prevSkipped,
  };

  cachedStatus = {
    status: 'running',
    sourceDatabaseId,
    targetDatabaseId,
    copiedDocs: counters.copiedDocs,
    skippedDocs: counters.skippedDocs,
    collectionsDone: Array.from(collectionsDoneSet),
    lastRunAt: startedAtIso,
    completedAt: null,
    nextRetryAt: null,
    lastError: null,
  };

  try {
    const rootCollections = (await listSubcollectionsSafe(sourceDb))
      .map((c) => c.id)
      .filter((id) => !SKIPPED_ROOT_COLLECTIONS.has(id))
      .sort();

    for (const colId of rootCollections) {
      if (collectionsDoneSet.has(colId)) {
        continue;
      }
      await copyCollectionRecursive({
        sourceDb,
        targetDb,
        collectionPath: colId,
        batchSize,
        counters,
      });
      collectionsDoneSet.add(colId);

      // Persist incremental checkpoint per completed root collection
      const checkpointIso = nowFn().toISOString();
      cachedStatus = {
        ...cachedStatus,
        copiedDocs: counters.copiedDocs,
        skippedDocs: counters.skippedDocs,
        collectionsDone: Array.from(collectionsDoneSet),
      };
      await saveMigrationMeta(targetDb, cachedStatus, checkpointIso);
    }

    const completedAtIso = nowFn().toISOString();
    cachedStatus = {
      status: 'done',
      sourceDatabaseId,
      targetDatabaseId,
      copiedDocs: counters.copiedDocs,
      skippedDocs: counters.skippedDocs,
      collectionsDone: Array.from(collectionsDoneSet),
      lastRunAt: startedAtIso,
      completedAt: completedAtIso,
      nextRetryAt: null,
      lastError: null,
    };
    await saveMigrationMeta(targetDb, cachedStatus, completedAtIso);
    log(
      `[migration] done (${sourceDatabaseId} -> ${targetDatabaseId}): copied=${counters.copiedDocs}, skipped=${counters.skippedDocs}, collections=${collectionsDoneSet.size}`
    );
    return getMigrationStatusSnapshot();
  } catch (err) {
    const pausedAtIso = nowFn().toISOString();
    const nextRetryAt = new Date(nowFn().getTime() + MIGRATION_RETRY_INTERVAL_MS).toISOString();

    if (isQuotaExceededError(err)) {
      cachedStatus = {
        status: 'paused_quota',
        sourceDatabaseId,
        targetDatabaseId,
        copiedDocs: counters.copiedDocs,
        skippedDocs: counters.skippedDocs,
        collectionsDone: Array.from(collectionsDoneSet),
        lastRunAt: startedAtIso,
        completedAt: null,
        nextRetryAt,
        lastError: 'Legacy DB daily quota reached; will resume automatically.',
      };
      await saveMigrationMeta(targetDb, cachedStatus, pausedAtIso);
      log(
        `[migration] paused on legacy quota (${sourceDatabaseId} -> ${targetDatabaseId}): copied=${counters.copiedDocs}, skipped=${counters.skippedDocs}, collectionsDone=${collectionsDoneSet.size}; next retry at ${nextRetryAt}`
      );
      return getMigrationStatusSnapshot();
    }

    const msg = err instanceof Error ? err.message : String(err);
    cachedStatus = {
      status: 'error',
      sourceDatabaseId,
      targetDatabaseId,
      copiedDocs: counters.copiedDocs,
      skippedDocs: counters.skippedDocs,
      collectionsDone: Array.from(collectionsDoneSet),
      lastRunAt: startedAtIso,
      completedAt: null,
      nextRetryAt,
      lastError: msg.slice(0, 160),
    };
    await saveMigrationMeta(targetDb, cachedStatus, pausedAtIso);
    log(
      `[migration] paused on error (${sourceDatabaseId} -> ${targetDatabaseId}): copied=${counters.copiedDocs}, skipped=${counters.skippedDocs}; error=${msg.slice(0, 120)}`
    );
    return getMigrationStatusSnapshot();
  }
}

/**
 * Starts the one-time legacy -> divyantar-prod migration in the background on server boot
 * and retries every 6 hours until `meta/migration` is marked `done`.
 */
export function startLegacyFirestoreMigrationScheduler(): void {
  if (
    process.env.NODE_ENV === 'test' ||
    process.env.VITEST ||
    isUsingIsolatedTestDb() ||
    process.env.DISABLE_LEGACY_MIGRATION === 'true'
  ) {
    return;
  }

  const triggerOnce = () => {
    void runLegacyFirestoreMigration()
      .then((snap) => {
        if ((snap.status === 'done' || snap.status === 'skipped') && retryTimer) {
          clearInterval(retryTimer);
          retryTimer = null;
        }
      })
      .catch(() => {
        // Already handled and logged inside runLegacyFirestoreMigration
      });
  };

  triggerOnce();

  if (!retryTimer) {
    retryTimer = setInterval(() => {
      if (cachedStatus.status === 'done' || cachedStatus.status === 'skipped') {
        if (retryTimer) {
          clearInterval(retryTimer);
          retryTimer = null;
        }
        return;
      }
      triggerOnce();
    }, MIGRATION_RETRY_INTERVAL_MS);
    if (typeof retryTimer.unref === 'function') {
      retryTimer.unref();
    }
  }
}
