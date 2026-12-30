/**
 * Production & Preview Data-Safety Guard.
 *
 * Enforces strict isolation between automated tests/seeds and real user accounts:
 * - Any bulk delete or user-data seed operation in production or preview MUST be
 *   strictly scoped to UIDs carrying the "qa_" prefix.
 * - Never permits seeding or bulk-deleting real users or the static-login test phone.
 */

export const QA_UID_PREFIX = 'qa_';
export const PROTECTED_BETA_TEST_PHONE = '+919999999999';

export class DataSafetyGuardError extends Error {
  public readonly statusCode = 403;
  public readonly code = 'DATA_SAFETY_GUARD_BLOCKED';
  public readonly operation: string;
  public readonly blockedTargets: string[];

  constructor(operation: string, blockedTargets: string[], detail?: string) {
    super(
      detail ||
        `Blocked ${operation}: in production/preview, bulk deletes and user seeds are strictly limited to UIDs starting with "${QA_UID_PREFIX}". Refused target(s): ${blockedTargets.join(', ') || '(none)'}.`
    );
    this.name = 'DataSafetyGuardError';
    this.operation = operation;
    this.blockedTargets = blockedTargets;
  }
}

export function isTestEnvironment(): boolean {
  return (
    process.env.VITEST === 'true' ||
    process.env.NODE_ENV === 'test' ||
    process.env.DIVTARA_TEST_DB === 'memory'
  );
}

export function isQaScopedUid(uid: string | null | undefined): boolean {
  if (typeof uid !== 'string') return false;
  const trimmed = uid.trim();
  return trimmed.startsWith(QA_UID_PREFIX) && trimmed.length > QA_UID_PREFIX.length;
}

export interface QaGuardCheckParams {
  operation: string;
  targetUids: string[];
  targetPhones?: Array<string | null | undefined>;
  /**
   * When true, enforces the guard even inside unit tests (used to verify guard behaviour).
   * Defaults to enforcing whenever NOT in an isolated test runtime (i.e. ALWAYS in prod & preview).
   */
  forceEnforce?: boolean;
}

/**
 * Refuses any bulk delete or user-data seed in production/preview that is not
 * strictly limited to UIDs prefixed with "qa_".
 */
export function assertQaScopedOperation(params: QaGuardCheckParams): void {
  const shouldEnforce = params.forceEnforce === true || !isTestEnvironment();
  if (!shouldEnforce) {
    return;
  }

  const normalizedUids = (params.targetUids ?? [])
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter((u) => u.length > 0);

  if (normalizedUids.length === 0) {
    throw new DataSafetyGuardError(
      params.operation,
      ['<empty_uid_list>'],
      `Blocked ${params.operation}: explicit "${QA_UID_PREFIX}"-prefixed target UIDs are required in production/preview.`
    );
  }

  const nonQaUids = normalizedUids.filter((u) => !isQaScopedUid(u));
  if (nonQaUids.length > 0) {
    throw new DataSafetyGuardError(params.operation, nonQaUids);
  }

  if (params.targetPhones && params.targetPhones.length > 0) {
    const forbiddenPhones = params.targetPhones
      .map((p) => (typeof p === 'string' ? p.trim() : ''))
      .filter((p) => p === PROTECTED_BETA_TEST_PHONE);
    if (forbiddenPhones.length > 0) {
      throw new DataSafetyGuardError(
        params.operation,
        forbiddenPhones,
        `Blocked ${params.operation}: cannot seed or bulk-delete the static-login test phone (${PROTECTED_BETA_TEST_PHONE}).`
      );
    }
  }
}

/**
 * Ensures any seed helper that writes user documents in prod/preview only targets `qa_` UIDs.
 */
export function assertSafeUserSeed(
  uid: string,
  phone?: string | null,
  options?: {forceEnforce?: boolean}
): void {
  assertQaScopedOperation({
    operation: 'user_seed',
    targetUids: [uid],
    targetPhones: phone ? [phone] : undefined,
    forceEnforce: options?.forceEnforce,
  });
}

/**
 * Ensures any bulk-delete operation in prod/preview only targets `qa_` UIDs.
 */
export function assertSafeBulkDelete(
  uids: string[],
  options?: {forceEnforce?: boolean; targetPhones?: Array<string | null | undefined>}
): void {
  assertQaScopedOperation({
    operation: 'bulk_delete',
    targetUids: uids,
    targetPhones: options?.targetPhones,
    forceEnforce: options?.forceEnforce,
  });
}
