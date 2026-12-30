import {AsyncLocalStorage} from 'async_hooks';
import {getAskFreeDailyLimit} from './ask/service.ts';
import {
  firebaseAppletConfig,
  getAdminDb,
  getAdminPhones,
  getFirestoreDatabaseId,
  isPhoneInAdminPhones,
  normalizeE164Phone,
} from './firebaseAdmin.ts';
import {
  getMigrationStatusSnapshot,
  type MigrationStatusSnapshot,
} from './migration/legacyFirestoreMigration.ts';
import {isPreviewOrDevHost, isTestingOpenReportEnabled} from './orders/service.ts';

export {getAdminPhones, isPhoneInAdminPhones, normalizeE164Phone};

export const SHARED_TEST_PHONE = '+919999999999';

export interface RequestHostContext {
  hostHeader?: string;
}

const requestHostStorage = new AsyncLocalStorage<RequestHostContext>();

export function runWithRequestHost<T>(hostHeader: string | undefined, fn: () => T): T {
  return requestHostStorage.run({hostHeader}, fn);
}

export function getRequestHostHeader(): string | undefined {
  return requestHostStorage.getStore()?.hostHeader;
}

/**
 * Returns true when running on a published (non-preview) host such as
 * divtara.ai.studio or a live Cloud Run *.run.app URL.
 * Preview/local hosts (localhost, 127.0.0.1, ais-dev-*.run.app, ais-pre-*.run.app) return false.
 */
export function isPublishedHost(
  hostHeader: string | undefined = getRequestHostHeader(),
  nodeEnv: string | undefined = process.env.NODE_ENV
): boolean {
  if (hostHeader && hostHeader.trim().length > 0) {
    return !isPreviewOrDevHost(hostHeader);
  }
  if (process.env.VITEST) {
    return false;
  }
  return nodeEnv === 'production';
}

export interface PhoneLoginCheckResult {
  allowed: boolean;
  normalizedPhone: string | null;
  code: 'ok' | 'invalid_phone' | 'shared_test_number_blocked';
  reason: string | null;
  isAdminPhone: boolean;
}

/**
 * Enforces that on published (non-preview) hosts, the shared test number +919999999999
 * is only allowed if explicitly listed in env ADMIN_PHONES.
 */
export function checkPhoneLoginEligibility(input: {
  phone: string | null | undefined;
  hostHeader?: string;
  adminPhonesRaw?: string;
  nodeEnv?: string;
}): PhoneLoginCheckResult {
  const normalized = normalizeE164Phone(input.phone);
  if (!normalized) {
    return {
      allowed: false,
      normalizedPhone: null,
      code: 'invalid_phone',
      reason: 'Please enter a valid mobile number (e.g. 9876543210 or +919876543210).',
      isAdminPhone: false,
    };
  }

  const adminMatch = isPhoneInAdminPhones(normalized, input.adminPhonesRaw);
  const published = isPublishedHost(
    input.hostHeader !== undefined ? input.hostHeader : getRequestHostHeader(),
    input.nodeEnv
  );

  if (normalized === SHARED_TEST_PHONE && published && !adminMatch) {
    return {
      allowed: false,
      normalizedPhone: normalized,
      code: 'shared_test_number_blocked',
      reason:
        'This shared test number is not available on the live app. Please sign in with your own mobile number.',
      isAdminPhone: false,
    };
  }

  return {
    allowed: true,
    normalizedPhone: normalized,
    code: 'ok',
    reason: null,
    isAdminPhone: adminMatch,
  };
}

export class FirestorePersistenceError extends Error {
  public readonly statusCode = 503;
  public readonly code = 'STORAGE_WRITE_FAILED';
  public readonly operation: string;
  public readonly detail?: string;

  constructor(operation: string, causeMessage?: string) {
    super("Couldn't save, try again");
    this.name = 'FirestorePersistenceError';
    this.operation = operation;
    this.detail = causeMessage;
    if (causeMessage) {
      this.cause = causeMessage;
    }
  }
}

export function isTransientFirestoreError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof FirestorePersistenceError) return true;
  const obj = err as {code?: unknown; details?: unknown; message?: unknown};
  if (
    obj.code === 8 ||
    obj.code === 14 ||
    obj.code === 4 ||
    obj.code === 'RESOURCE_EXHAUSTED' ||
    obj.code === 'UNAVAILABLE' ||
    obj.code === 'DEADLINE_EXCEEDED'
  ) {
    return true;
  }
  const text = `${String(obj.message ?? '')} ${String(obj.details ?? '')}`;
  return /resource[_ -]?exhausted|quota\s+exceeded|firestore.*unavailable|deadline[_ -]?exceeded/i.test(
    text
  );
}

export type StorageMode = 'firestore' | 'memory';

export interface StorageHealthSnapshot {
  storageMode: StorageMode;
  storageAlert: string | null;
  isPreview: boolean;
  database: string;
  databaseId: string;
  project: string;
  testingOpenReport: boolean;
  askLimit: number;
  migration: MigrationStatusSnapshot;
}

interface CachedProbe {
  mode: StorageMode;
  checkedAtMs: number;
}

const HEALTHY_PROBE_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes when healthy to minimize writes/reads
const DEGRADED_PROBE_CACHE_TTL_MS = 60_000; // 1 minute when degraded so recovery is detected quickly
let cachedProbe: CachedProbe | null = null;
let inFlightProbe: Promise<StorageMode> | null = null;

export function resetStorageHealthCacheForTest(): void {
  cachedProbe = null;
  inFlightProbe = null;
}

export function recordFirestoreWriteSuccess(): void {
  cachedProbe = {
    mode: 'firestore',
    checkedAtMs: Date.now(),
  };
}

/**
 * Handles a Firestore Admin SDK write failure:
 * - On published (non-preview) hosts: logs an error and THROWS FirestorePersistenceError (HTTP 503,
 *   "Couldn't save, try again") so published traffic NEVER silently falls back to in-memory storage.
 * - On preview/dev/test hosts: marks cached mode as 'memory' and returns so in-memory fallback works.
 */
export function handleFirestoreWriteError(
  operation: string,
  err: unknown,
  explicitHostHeader?: string,
  explicitNodeEnv?: string
): void {
  const errMsg = err instanceof Error ? err.message : String(err ?? 'Unknown Firestore error');
  cachedProbe = {
    mode: 'memory',
    checkedAtMs: Date.now(),
  };

  const published = isPublishedHost(
    explicitHostHeader !== undefined ? explicitHostHeader : getRequestHostHeader(),
    explicitNodeEnv
  );

  if (published) {
    console.error(
      `[ALERT][Divyantar Persistence Error] Firestore write failed (${operation}) on published host [project=${firebaseAppletConfig.projectId}, db=${getFirestoreDatabaseId()}]: ${errMsg}`
    );
    throw new FirestorePersistenceError(operation, errMsg);
  }
}

async function runLiveProbe(now: number): Promise<StorageMode> {
  if (inFlightProbe) return inFlightProbe;
  const p = (async (): Promise<StorageMode> => {
    try {
      const db = getAdminDb();
      await db.collection('_health').doc('server_probe').set(
        {
          checkedAt: new Date(now).toISOString(),
          service: 'divtara-api',
        },
        {merge: true}
      );
      cachedProbe = {mode: 'firestore', checkedAtMs: Date.now()};
      return 'firestore';
    } catch {
      cachedProbe = {mode: 'memory', checkedAtMs: Date.now()};
      return 'memory';
    } finally {
      inFlightProbe = null;
    }
  })();
  inFlightProbe = p;
  return p;
}

/**
 * Probes Firestore write connectivity on the configured named database and returns
 * the non-PII health snapshot for GET /api/health.
 */
export async function getStorageHealthSnapshot(options?: {
  force?: boolean;
  hostHeader?: string;
  nodeEnv?: string;
  probeFn?: () => Promise<boolean>;
}): Promise<StorageHealthSnapshot> {
  const now = Date.now();
  let mode: StorageMode;
  const cacheTtl =
    cachedProbe?.mode === 'firestore' ? HEALTHY_PROBE_CACHE_TTL_MS : DEGRADED_PROBE_CACHE_TTL_MS;

  if (options?.probeFn) {
    const ok = await options.probeFn().catch(() => false);
    mode = ok ? 'firestore' : 'memory';
  } else if (!options?.force && cachedProbe && now - cachedProbe.checkedAtMs < cacheTtl) {
    mode = cachedProbe.mode;
  } else {
    mode = await runLiveProbe(now);
  }

  const published = isPublishedHost(
    options?.hostHeader !== undefined ? options.hostHeader : getRequestHostHeader(),
    options?.nodeEnv
  );
  const activeDbId = getFirestoreDatabaseId();

  const storageAlert =
    mode !== 'firestore'
      ? published
        ? `ALERT: storageMode is "${mode}" (expected "firestore") on production host.`
        : `Preview running with storageMode="${mode}" (data not persisted across restarts).`
      : null;

  if (mode !== 'firestore' && published) {
    console.error(
      `[ALERT][Divyantar Health] storageMode=${mode} detected on published host [project=${firebaseAppletConfig.projectId}, db=${activeDbId}]. Grant roles/datastore.user to the Cloud Run runtime service account.`
    );
  }

  return {
    storageMode: mode,
    storageAlert,
    isPreview: !published,
    database: activeDbId,
    databaseId: activeDbId,
    project: firebaseAppletConfig.projectId,
    testingOpenReport: isTestingOpenReportEnabled(),
    askLimit: getAskFreeDailyLimit().dailyLimit,
    migration: getMigrationStatusSnapshot(),
  };
}
