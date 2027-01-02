import crypto from 'crypto';
import {getAuth} from 'firebase-admin/auth';
import {
  getAdminApp,
  getAdminDb,
  isPhoneInAdminPhones,
  normalizeE164Phone,
} from '../firebaseAdmin.ts';
import {getLaunchFlag, LAUNCH_DEFAULTS} from '../config/launchDefaults.ts';
import {
  getTesterLoginCode,
  isPhoneInTestPhoneAllowlist,
} from '../config/launchFlags.ts';
import {checkPhoneLoginEligibility} from '../storageHealth.ts';
import {
  buildUserAttributionWriteFields,
  extractRequestAttribution,
  resolveCanonicalUserDocForLogin,
} from './attributionServer.ts';
import {issueBetaSessionToken} from './betaSessionToken.ts';

export type AuthMode = 'fixed_code' | 'sms';

export const FIXED_CODE_MAX_ATTEMPTS = 5;
export const FIXED_CODE_WINDOW_MS = 15 * 60 * 1000;
export const OTP_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes expiry

export const DEFAULT_STATIC_BETA_CODE = '123456';

/**
 * Resolves the beta static access code from env (TESTER_LOGIN_CODE secret, falling back to
 * legacy STATIC_CODE, and defaulting to DEFAULT_STATIC_BETA_CODE = '123456').
 */
export function getStaticAccessCode(override?: string): string {
  if (override !== undefined) {
    return override.trim();
  }
  const fromTester = (process.env.TESTER_LOGIN_CODE ?? '').trim();
  if (fromTester) return fromTester;
  const fromStatic = (process.env.STATIC_CODE ?? '').trim();
  if (fromStatic) return fromStatic;
  return DEFAULT_STATIC_BETA_CODE;
}

/**
 * Resolves auth mode from code-controlled `api/config/launchDefaults.ts` (`'sms'`).
 * Always ignores `process.env.AUTH_MODE` unless an explicit `raw` argument is passed by a caller.
 */
export function getAuthMode(
  raw?: string,
  _hostHeader?: string
): AuthMode {
  const trimmed = (raw ?? '').trim().toLowerCase();
  const effective = trimmed || getLaunchFlag('AUTH_MODE').toLowerCase();
  if (effective === 'static' || effective === 'fixed_code') {
    return 'fixed_code';
  }
  if (
    effective === 'sms' ||
    effective === 'firebase_sms' ||
    effective === 'otp' ||
    effective === 'live'
  ) {
    return 'sms';
  }
  return LAUNCH_DEFAULTS.AUTH_MODE === 'sms' ? 'sms' : 'fixed_code';
}

/**
 * Deterministic, stable Firebase Auth UID derived from an E.164 phone number:
 * "ph_" + first 28 hex chars of sha256(e164Phone) = 31 chars, matches ^[a-zA-Z0-9_\-]+$.
 */
export function deriveStablePhoneUid(e164Phone: string): string {
  const normalized = normalizeE164Phone(e164Phone);
  if (!normalized) {
    throw new Error('Invalid E.164 phone number.');
  }
  const digest = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 28);
  return `ph_${digest}`;
}

/**
 * Parses env TESTER_PHONES (comma-separated list of E.164 or 10-digit Indian numbers).
 * Used ONLY for granting the 50/day Ask quota to listed testers (never gates beta login).
 */
export function getTesterPhonesAllowlist(
  raw: string | undefined = process.env.TESTER_PHONES
): Set<string> {
  const set = new Set<string>();
  if (!raw || !raw.trim()) return set;
  for (const part of raw.split(/[,;\n]+/)) {
    const normalized = normalizeE164Phone(part);
    if (normalized) {
      set.add(normalized);
    }
  }
  return set;
}

export function isPhoneInTesterPhones(
  phone: string | null | undefined,
  testerPhonesRaw: string | undefined = process.env.TESTER_PHONES
): boolean {
  if (!phone) return false;
  const normalized = normalizeE164Phone(phone);
  if (!normalized) return false;
  return getTesterPhonesAllowlist(testerPhonesRaw).has(normalized);
}

/**
 * Beta login allows ANY valid mobile number with the static beta access code
 * (TESTER_PHONES is reserved exclusively for the 50/day Ask quota).
 */
export function isPhoneAllowedForFixedCode(
  normalizedPhone: string,
  _options?: {
    testerPhonesRaw?: string;
    adminPhonesRaw?: string;
  }
): boolean {
  return Boolean(normalizeE164Phone(normalizedPhone));
}

/**
 * Phone-bound ephemeral OTP store with:
 * - cryptographically random 6-digit codes
 * - strict phone-to-code binding
 * - 5-minute TTL expiry
 * - lockout after 5 failed verification attempts
 */
export interface IssuedOtpChallenge {
  phone: string;
  codeHash: string;
  expiresAtMs: number;
  attempts: number;
  lockedUntilMs: number | null;
}

export class PhoneBoundOtpStore {
  private readonly challenges = new Map<string, IssuedOtpChallenge>();
  private readonly ttlMs: number;
  private readonly maxAttempts: number;
  private readonly lockoutMs: number;
  private readonly now: () => number;

  constructor(options?: {
    ttlMs?: number;
    maxAttempts?: number;
    lockoutMs?: number;
    now?: () => number;
  }) {
    this.ttlMs = options?.ttlMs ?? OTP_CODE_TTL_MS;
    this.maxAttempts = options?.maxAttempts ?? FIXED_CODE_MAX_ATTEMPTS;
    this.lockoutMs = options?.lockoutMs ?? FIXED_CODE_WINDOW_MS;
    this.now = options?.now ?? (() => Date.now());
  }

  private hashCode(phone: string, code: string): string {
    return crypto.createHash('sha256').update(`${phone}::${code}`).digest('hex');
  }

  issue(rawPhone: string): {phone: string; code: string; expiresAtMs: number} {
    const phone = normalizeE164Phone(rawPhone);
    if (!phone) throw new Error('Invalid phone number.');
    const existing = this.challenges.get(phone);
    const nowMs = this.now();
    if (existing?.lockedUntilMs && existing.lockedUntilMs > nowMs) {
      throw new Error('Too many failed attempts. Account temporarily locked.');
    }
    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAtMs = nowMs + this.ttlMs;
    this.challenges.set(phone, {
      phone,
      codeHash: this.hashCode(phone, code),
      expiresAtMs,
      attempts: 0,
      lockedUntilMs: null,
    });
    return {phone, code, expiresAtMs};
  }

  verify(
    rawPhone: string,
    submittedCode: string
  ):
    | {ok: true; phone: string}
    | {ok: false; reason: 'invalid_phone' | 'no_challenge' | 'locked' | 'expired' | 'wrong_code'} {
    const phone = normalizeE164Phone(rawPhone);
    if (!phone) return {ok: false, reason: 'invalid_phone'};
    const challenge = this.challenges.get(phone);
    if (!challenge) return {ok: false, reason: 'no_challenge'};
    const nowMs = this.now();

    if (challenge.lockedUntilMs && challenge.lockedUntilMs > nowMs) {
      return {ok: false, reason: 'locked'};
    }
    if (nowMs > challenge.expiresAtMs) {
      this.challenges.delete(phone);
      return {ok: false, reason: 'expired'};
    }

    const expectedHash = challenge.codeHash;
    const actualHash = this.hashCode(phone, submittedCode.trim());
    const matched = verifyFixedCodeTimingSafe(actualHash, expectedHash);
    if (!matched) {
      challenge.attempts += 1;
      if (challenge.attempts >= this.maxAttempts) {
        challenge.lockedUntilMs = nowMs + this.lockoutMs;
        return {ok: false, reason: 'locked'};
      }
      return {ok: false, reason: 'wrong_code'};
    }

    this.challenges.delete(phone);
    return {ok: true, phone};
  }

  clear(rawPhone?: string): void {
    if (!rawPhone) {
      this.challenges.clear();
      return;
    }
    const phone = normalizeE164Phone(rawPhone);
    if (phone) this.challenges.delete(phone);
  }
}

/**
 * Constant-time string comparison for the 6-digit code or hash.
 */
export function verifyFixedCodeTimingSafe(submittedCode: string, expectedCode: string): boolean {
  const cleanSubmitted = submittedCode.trim();
  const cleanExpected = expectedCode.trim();
  if (!cleanSubmitted || !cleanExpected) return false;
  const a = Buffer.from(cleanSubmitted, 'utf8');
  const b = Buffer.from(cleanExpected, 'utf8');
  if (a.length !== b.length) {
    const dummy = Buffer.alloc(b.length);
    crypto.timingSafeEqual(dummy, b);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

interface RateBucket {
  attempts: number[];
}

export class FixedCodeRateLimiter {
  private readonly buckets = new Map<string, RateBucket>();
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(options?: {
    maxAttempts?: number;
    windowMs?: number;
    now?: () => number;
  }) {
    this.maxAttempts = options?.maxAttempts ?? FIXED_CODE_MAX_ATTEMPTS;
    this.windowMs = options?.windowMs ?? FIXED_CODE_WINDOW_MS;
    this.now = options?.now ?? (() => Date.now());
  }

  private prune(key: string, currentMs: number): number[] {
    const bucket = this.buckets.get(key);
    if (!bucket) return [];
    const cutoff = currentMs - this.windowMs;
    const recent = bucket.attempts.filter((ts) => ts > cutoff);
    if (recent.length === 0) {
      this.buckets.delete(key);
    } else {
      bucket.attempts = recent;
    }
    return recent;
  }

  check(keys: string[]): {allowed: boolean; retryAfterSec: number} {
    const currentMs = this.now();
    let maxRetrySec = 0;
    for (const key of keys) {
      if (!key) continue;
      const recent = this.prune(key, currentMs);
      if (recent.length >= this.maxAttempts) {
        const oldest = recent[0] ?? currentMs;
        const waitMs = Math.max(1000, this.windowMs - (currentMs - oldest));
        maxRetrySec = Math.max(maxRetrySec, Math.ceil(waitMs / 1000));
      }
    }
    if (maxRetrySec > 0) {
      return {allowed: false, retryAfterSec: maxRetrySec};
    }
    return {allowed: true, retryAfterSec: 0};
  }

  recordFailure(keys: string[]): void {
    const currentMs = this.now();
    for (const key of keys) {
      if (!key) continue;
      const recent = this.prune(key, currentMs);
      recent.push(currentMs);
      this.buckets.set(key, {attempts: recent});
    }
  }

  clear(keys: string[]): void {
    for (const key of keys) {
      if (key) this.buckets.delete(key);
    }
  }

  reset(): void {
    this.buckets.clear();
  }
}

export const defaultFixedCodeRateLimiter = new FixedCodeRateLimiter();

export interface FixedCodeLoginInput {
  phone: string;
  code: string;
  clientIp?: string;
  hostHeader?: string;
  visitorKey?: string | null;
  firstTouch?: unknown;
  lastTouch?: unknown;
  attribution?: unknown;
  cookieHeader?: string | null;
  userAgent?: string | null;
}

export interface FixedCodeLoginDeps {
  authMode?: AuthMode;
  expectedCode?: string | undefined;
  testerPhonesRaw?: string | undefined;
  adminPhonesRaw?: string | undefined;
  rateLimiter?: FixedCodeRateLimiter;
  createCustomTokenFn?: (uid: string, claims: Record<string, unknown>) => Promise<string>;
  writeAdminRoleDocsFn?: (uid: string, phone: string) => Promise<void>;
}

export type FixedCodeLoginResult =
  | {
      ok: true;
      statusCode: 200;
      customToken?: string;
      sessionToken?: string;
      sessionMode: 'firebase_custom_token' | 'beta_token';
      uid: string;
      normalizedPhone: string;
      isNewUser: boolean;
      isAdmin: boolean;
      isGuide: boolean;
    }
  | {
      ok: false;
      statusCode: 400 | 401 | 403 | 429 | 503;
      code:
        | 'auth_mode_sms_only'
        | 'invalid_phone'
        | 'invalid_code_format'
        | 'shared_test_number_blocked'
        | 'phone_not_in_allowlist'
        | 'rate_limited'
        | 'wrong_code'
        | 'login_code_not_configured'
        | 'custom_token_sign_error';
      error: string;
      retryAfterSec?: number;
    };

export async function performFixedCodeLogin(
  input: FixedCodeLoginInput,
  deps: FixedCodeLoginDeps = {}
): Promise<FixedCodeLoginResult> {
  const mode = deps.authMode ?? getAuthMode(undefined, input.hostHeader);
  const limiter = deps.rateLimiter ?? defaultFixedCodeRateLimiter;
  const ipKey = input.clientIp ? `ip:${input.clientIp.trim().slice(0, 80)}` : '';

  const adminPhonesRaw =
    'adminPhonesRaw' in deps ? deps.adminPhonesRaw : process.env.ADMIN_PHONES;

  const eligibility = checkPhoneLoginEligibility({
    phone: input.phone,
    hostHeader: input.hostHeader,
    adminPhonesRaw,
  });

  if (!eligibility.allowed || !eligibility.normalizedPhone) {
    return {
      ok: false,
      statusCode: eligibility.code === 'shared_test_number_blocked' ? 403 : 400,
      code:
        eligibility.code === 'shared_test_number_blocked'
          ? 'shared_test_number_blocked'
          : 'invalid_phone',
      error: eligibility.reason || 'Please enter a valid 10-digit Indian mobile number.',
    };
  }

  const normalizedPhone = eligibility.normalizedPhone;
  const isAllowlistedReviewerInSmsMode =
    mode === 'sms' && isPhoneInTestPhoneAllowlist(normalizedPhone);

  if (mode !== 'fixed_code' && !isAllowlistedReviewerInSmsMode) {
    return {
      ok: false,
      statusCode: 403,
      code: 'auth_mode_sms_only',
      error: 'Static code login is disabled. Please sign in with SMS OTP.',
    };
  }

  const phoneKey = `ph:${normalizedPhone}`;
  const limitKeys = [ipKey, phoneKey].filter(Boolean);

  const rateCheck = limiter.check(limitKeys);
  if (!rateCheck.allowed) {
    const mins = Math.max(1, Math.ceil(rateCheck.retryAfterSec / 60));
    return {
      ok: false,
      statusCode: 429,
      code: 'rate_limited',
      retryAfterSec: rateCheck.retryAfterSec,
      error: `Too many login attempts. Please wait about ${mins} minute${mins === 1 ? '' : 's'} and try again.`,
    };
  }

  const expectedCode =
    'expectedCode' in deps
      ? (deps.expectedCode ?? '').trim()
      : isAllowlistedReviewerInSmsMode
        ? getTesterLoginCode()
        : getStaticAccessCode();
  if (!expectedCode) {
    return {
      ok: false,
      statusCode: 503,
      code: 'login_code_not_configured',
      error:
        'Beta access code is not configured on the server yet. Set STATIC_CODE in environment secrets.',
    };
  }

  const cleanedCode = (input.code ?? '').trim();
  if (!/^\d{6}$/.test(cleanedCode)) {
    limiter.recordFailure(limitKeys);
    return {
      ok: false,
      statusCode: 400,
      code: 'invalid_code_format',
      error: 'Please enter your 6-digit beta access code.',
    };
  }

  if (!verifyFixedCodeTimingSafe(cleanedCode, expectedCode)) {
    limiter.recordFailure(limitKeys);
    return {
      ok: false,
      statusCode: 401,
      code: 'wrong_code',
      error: 'That beta access code did not match. Please check the 6-digit code and try again.',
    };
  }

  // Success — clear failed attempts for this phone
  limiter.clear([phoneKey]);

  // Resolve canonical existing user by phone (or visitor) instead of creating a second record
  const stableUid = deriveStablePhoneUid(normalizedPhone);
  let uid = stableUid;
  let isNewUser = true;
  let existingData: Record<string, unknown> | null = null;
  const nowIso = new Date().toISOString();
  const safeVisitorKey =
    typeof input.visitorKey === 'string' &&
    input.visitorKey.trim() &&
    input.visitorKey.trim() !== 'anon'
      ? input.visitorKey.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
      : undefined;

  const reqAttr = extractRequestAttribution({
    body: {
      firstTouch: input.firstTouch ?? input.attribution ?? null,
      lastTouch: input.lastTouch ?? null,
    },
    cookieHeader: input.cookieHeader,
    userAgent: input.userAgent,
  });

  try {
    const db = getAdminDb();
    const resolved = await resolveCanonicalUserDocForLogin(db, {
      normalizedPhone,
      stableUid,
      visitorKey: safeVisitorKey,
    });
    uid = resolved.canonicalUid;
    existingData = resolved.existingData;
    isNewUser = !resolved.preservedExistingUser;
  } catch {
    // Best-effort lookup; fall back to deterministic stableUid
  }

  const isAdmin = isPhoneInAdminPhones(normalizedPhone, adminPhonesRaw);
  const isGuide = isAdmin;

  const claims: Record<string, unknown> = {
    verified_phone: normalizedPhone,
    auth_mode: 'fixed_code',
    ...(isAdmin ? {role: 'admin', admin: true, guide: true} : {}),
  };

  let customToken: string | undefined;
  let sessionToken: string | undefined;
  let sessionMode: 'firebase_custom_token' | 'beta_token' = 'firebase_custom_token';
  try {
    if (deps.createCustomTokenFn) {
      customToken = await deps.createCustomTokenFn(uid, claims);
    } else {
      const authClient = getAuth(getAdminApp());
      customToken = await authClient.createCustomToken(uid, claims);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isIamSignBlobError =
      !deps.createCustomTokenFn &&
      /signBlob|serviceAccounts\.signBlob|credential|Unable to sign|IAM|Token Creator/i.test(msg);
    if (isIamSignBlobError) {
      sessionToken = issueBetaSessionToken({
        uid,
        normalizedPhone,
        isAdmin,
        isGuide,
      });
      sessionMode = 'beta_token';
    } else {
      console.error(`[Divyantar Auth] createCustomToken failed for ${uid}: ${msg}`);
      return {
        ok: false,
        statusCode: 503,
        code: 'custom_token_sign_error',
        error:
          'Could not sign your session token on the server. Ensure the Cloud Run runtime service account has the Service Account Token Creator role (roles/iam.serviceAccountTokenCreator).',
      };
    }
  }

  // Persist first-touch (write-once) + last-touch attribution on the canonical user record
  try {
    const db = getAdminDb();
    const attrFields = buildUserAttributionWriteFields({
      existingData,
      firstTouch: reqAttr.firstTouch,
      lastTouch: reqAttr.lastTouch,
      nowIso,
    });
    if (Object.keys(attrFields).length > 0 || !existingData) {
      await db
        .collection('users')
        .doc(uid)
        .set(
          {
            uid,
            phone: normalizedPhone,
            lastPhoneLoginAt: nowIso,
            updatedAt: nowIso,
            ...(safeVisitorKey && !existingData?.visitorKey ? {visitorKey: safeVisitorKey} : {}),
            ...(!existingData?.createdAt ? {createdAt: nowIso} : {}),
            ...attrFields,
          },
          {merge: true}
        );
    }
  } catch {
    // Non-fatal
  }

  if (isAdmin) {
    try {
      if (deps.writeAdminRoleDocsFn) {
        await deps.writeAdminRoleDocsFn(uid, normalizedPhone);
      } else {
        const db = getAdminDb();
        await Promise.all([
          db.collection('admins').doc(uid).set(
            {uid, phone: normalizedPhone, grantedVia: 'ADMIN_PHONES', updatedAt: nowIso},
            {merge: true}
          ),
          db.collection('guides').doc(uid).set(
            {uid, phone: normalizedPhone, grantedVia: 'ADMIN_PHONES', updatedAt: nowIso},
            {merge: true}
          ),
        ]);
      }
    } catch {
      // Best effort: custom claims inside the token already grant admin/guide access
    }
  }

  return {
    ok: true,
    statusCode: 200,
    ...(customToken ? {customToken} : {}),
    ...(sessionToken ? {sessionToken} : {}),
    sessionMode,
    uid,
    normalizedPhone,
    isNewUser,
    isAdmin,
    isGuide,
  };
}
