import {getAuth} from 'firebase-admin/auth';
import {
  getSmsAllowedCountries,
  isPhoneCountryAllowedForAuthMode,
  isPhoneInTestPhoneAllowlist,
} from '../config/launchFlags.ts';
import {
  getAdminApp,
  getAdminDb,
  isPhoneInAdminPhones,
  normalizeE164Phone,
} from '../firebaseAdmin.ts';
import {checkPhoneLoginEligibility} from '../storageHealth.ts';
import {
  buildUserAttributionWriteFields,
  extractRequestAttribution,
  resolveCanonicalUserDocForLogin,
} from './attributionServer.ts';
import {issueBetaSessionToken} from './betaSessionToken.ts';
import {deriveStablePhoneUid, getAuthMode} from './fixedCode.ts';

const OTP_RATE_WINDOW_MS = 60 * 60 * 1000; // 1 hour
export const OTP_MAX_PER_PHONE_PER_HOUR = 5;
export const OTP_MAX_PER_IP_PER_HOUR = 20;

const phoneOtpBuckets = new Map<string, number[]>();
const ipOtpBuckets = new Map<string, number[]>();

export function clearOtpRateLimitStateForTests(): void {
  phoneOtpBuckets.clear();
  ipOtpBuckets.clear();
}

export function clearPhoneOtpRateLimitForPhone(phone: string): boolean {
  const normalized = normalizeE164Phone(phone);
  if (!normalized) return false;
  return phoneOtpBuckets.delete(normalized);
}

function pruneAndCheckBucket(
  map: Map<string, number[]>,
  key: string,
  maxAllowed: number,
  nowMs: number
): {allowed: boolean; retryAfterSec: number} {
  if (!key) return {allowed: true, retryAfterSec: 0};
  const cutoff = nowMs - OTP_RATE_WINDOW_MS;
  const recent = (map.get(key) ?? []).filter((ts) => ts > cutoff);
  if (recent.length === 0) {
    map.delete(key);
  } else {
    map.set(key, recent);
  }
  if (recent.length >= maxAllowed) {
    const oldest = recent[0] ?? nowMs;
    const waitMs = Math.max(1000, OTP_RATE_WINDOW_MS - (nowMs - oldest));
    return {allowed: false, retryAfterSec: Math.ceil(waitMs / 1000)};
  }
  return {allowed: true, retryAfterSec: 0};
}

function recordBucketHit(map: Map<string, number[]>, key: string, nowMs: number): void {
  if (!key) return;
  const cutoff = nowMs - OTP_RATE_WINDOW_MS;
  const recent = (map.get(key) ?? []).filter((ts) => ts > cutoff);
  recent.push(nowMs);
  map.set(key, recent);
}

export type OtpCheckResult =
  | {
      ok: true;
      statusCode: 200;
      flow: 'firebase_sms' | 'static_tester' | 'fixed_code';
      normalizedPhone: string;
    }
  | {
      ok: false;
      statusCode: 400 | 403 | 429;
      code:
        | 'invalid_phone'
        | 'shared_test_number_blocked'
        | 'country_not_allowed'
        | 'otp_rate_limited';
      error: string;
      retryAfterSec?: number;
    };

/**
 * Server-side pre-check before sending an OTP:
 * - Validates phone format and blocks shared test number on live hosts
 * - Enforces SMS_ALLOWED_COUNTRIES (India +91 only by default) when AUTH_MODE=sms
 * - Enforces max 5 sends/phone/hour and 20 sends/IP/hour
 * - Returns flow: 'static_tester' ONLY for TEST_PHONE_ALLOWLIST in SMS mode (never leaks code)
 */
export function checkOtpSendEligibility(params: {
  phone: string;
  clientIp?: string;
  hostHeader?: string;
  nowMs?: number;
}): OtpCheckResult {
  const nowMs = params.nowMs ?? Date.now();
  const eligibility = checkPhoneLoginEligibility({
    phone: params.phone,
    hostHeader: params.hostHeader,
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
  const activeMode = getAuthMode(undefined, params.hostHeader);

  if (activeMode === 'sms' && !isPhoneCountryAllowedForAuthMode(normalizedPhone, 'sms')) {
    const allowed = getSmsAllowedCountries().join(', ');
    return {
      ok: false,
      statusCode: 400,
      code: 'country_not_allowed',
      error:
        allowed === 'IN'
          ? 'Sign-in is currently available only for India (+91) mobile numbers.'
          : `Sign-in is currently available only for ${allowed} numbers.`,
    };
  }

  const cleanIp = (params.clientIp ?? '').trim().slice(0, 80);
  const phoneCheck = pruneAndCheckBucket(
    phoneOtpBuckets,
    normalizedPhone,
    OTP_MAX_PER_PHONE_PER_HOUR,
    nowMs
  );
  if (!phoneCheck.allowed) {
    return {
      ok: false,
      statusCode: 429,
      code: 'otp_rate_limited',
      retryAfterSec: phoneCheck.retryAfterSec,
      error: 'Too many OTP requests for this number. Please try again later.',
    };
  }

  if (cleanIp && cleanIp !== 'unknown') {
    const ipCheck = pruneAndCheckBucket(ipOtpBuckets, cleanIp, OTP_MAX_PER_IP_PER_HOUR, nowMs);
    if (!ipCheck.allowed) {
      return {
        ok: false,
        statusCode: 429,
        code: 'otp_rate_limited',
        retryAfterSec: ipCheck.retryAfterSec,
        error: 'Too many OTP requests from this network. Please try again later.',
      };
    }
  }

  recordBucketHit(phoneOtpBuckets, normalizedPhone, nowMs);
  if (cleanIp && cleanIp !== 'unknown') {
    recordBucketHit(ipOtpBuckets, cleanIp, nowMs);
  }

  if (activeMode === 'sms') {
    if (isPhoneInTestPhoneAllowlist(normalizedPhone)) {
      return {
        ok: true,
        statusCode: 200,
        flow: 'static_tester',
        normalizedPhone,
      };
    }
    return {
      ok: true,
      statusCode: 200,
      flow: 'firebase_sms',
      normalizedPhone,
    };
  }

  return {
    ok: true,
    statusCode: 200,
    flow: 'fixed_code',
    normalizedPhone,
  };
}

export interface VerifiedFirebasePhoneToken {
  uid: string;
  phone_number?: string;
  auth_time?: number;
}

type FirebasePhoneVerifierFn = (idToken: string) => Promise<VerifiedFirebasePhoneToken>;

let customFirebasePhoneVerifier: FirebasePhoneVerifierFn | null = null;

export function setFirebasePhoneVerifierForTests(fn: FirebasePhoneVerifierFn | null): void {
  customFirebasePhoneVerifier = fn;
}

export function clearFirebasePhoneVerifierForTests(): void {
  customFirebasePhoneVerifier = null;
}

export const ACCOUNT_DELETE_REAUTH_MAX_AGE_SEC = 5 * 60; // 5 minutes

function timingSafeCodeMatch(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export type AccountDeletionReauthResult =
  | {ok: true; method: 'firebase_id_token' | 'static_allowlist'}
  | {ok: false; statusCode: 401; code: 'reauth_required'; error: string};

/**
 * Verifies fresh OTP re-authentication proof before destructive account deletion:
 * - Path A: Fresh Firebase Phone Auth ID token (reauthIdToken or Bearer token) with
 *   auth_time within the last 5 minutes, bound to the authenticated user's UID or phone.
 * - Path B: Static 6-digit tester code ONLY for phones in TEST_PHONE_ALLOWLIST.
 * Rejects all other requests with 401 'reauth_required'.
 */
export async function verifyAccountDeletionReauth(params: {
  primaryUid: string;
  primaryPhone: string | null;
  primaryAuthHeader?: string;
  reauthIdToken?: string | null;
  reauthMode?: string | null;
  code?: string | null;
  nowSec?: number;
}): Promise<AccountDeletionReauthResult> {
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const normalizedPrimaryPhone = normalizeE164Phone(params.primaryPhone);

  // Path B: Static code ONLY for phones explicitly listed in TEST_PHONE_ALLOWLIST
  const cleanedCode = typeof params.code === 'string' ? params.code.trim().replace(/\D/g, '') : '';
  if (cleanedCode.length === 6 && params.reauthMode === 'static_code') {
    if (!normalizedPrimaryPhone || !isPhoneInTestPhoneAllowlist(normalizedPrimaryPhone)) {
      return {
        ok: false,
        statusCode: 401,
        code: 'reauth_required',
        error: 'Fresh OTP verification is required to delete your account.',
      };
    }
    const expectedCode =
      (process.env.STATIC_CODE ?? '').trim() ||
      (process.env.TESTER_LOGIN_CODE ?? '').trim() ||
      '123456';
    if (timingSafeCodeMatch(cleanedCode, expectedCode)) {
      return {ok: true, method: 'static_allowlist'};
    }
    return {
      ok: false,
      statusCode: 401,
      code: 'reauth_required',
      error: 'That 6-digit verification code did not match. Please try again.',
    };
  }

  // Path A: Fresh Firebase ID token (explicit reauthIdToken or non-beta Bearer token)
  let candidateToken = typeof params.reauthIdToken === 'string' ? params.reauthIdToken.trim() : '';
  if (!candidateToken && params.primaryAuthHeader?.startsWith('Bearer ')) {
    const bearer = params.primaryAuthHeader.slice('Bearer '.length).trim();
    // Beta session tokens start with "dvbeta1." and are NOT fresh Firebase Phone ID tokens
    if (bearer && !bearer.startsWith('dvbeta1.')) {
      candidateToken = bearer;
    }
  }

  if (!candidateToken) {
    return {
      ok: false,
      statusCode: 401,
      code: 'reauth_required',
      error: 'Fresh OTP verification is required to delete your account.',
    };
  }

  let verified: VerifiedFirebasePhoneToken;
  try {
    if (customFirebasePhoneVerifier) {
      verified = await customFirebasePhoneVerifier(candidateToken);
    } else {
      verified = await getAuth(getAdminApp()).verifyIdToken(candidateToken);
    }
  } catch {
    return {
      ok: false,
      statusCode: 401,
      code: 'reauth_required',
      error: 'Your OTP verification expired. Please request a fresh OTP to delete your account.',
    };
  }

  const authTime = typeof verified.auth_time === 'number' ? verified.auth_time : NaN;
  const ageSec = nowSec - authTime;
  if (!Number.isFinite(authTime) || ageSec > ACCOUNT_DELETE_REAUTH_MAX_AGE_SEC || ageSec < -60) {
    return {
      ok: false,
      statusCode: 401,
      code: 'reauth_required',
      error: 'Fresh OTP verification (within the last 5 minutes) is required to delete your account.',
    };
  }

  const verifiedPhone = normalizeE164Phone(verified.phone_number);
  const uidMatches = Boolean(verified.uid && verified.uid === params.primaryUid);
  const phoneMatches = Boolean(
    normalizedPrimaryPhone && verifiedPhone && verifiedPhone === normalizedPrimaryPhone
  );

  if (!uidMatches && !phoneMatches) {
    return {
      ok: false,
      statusCode: 401,
      code: 'reauth_required',
      error: 'OTP verification must match your logged-in phone number.',
    };
  }

  return {ok: true, method: 'firebase_id_token'};
}

export type FirebasePhoneExchangeResult =
  | {
      ok: true;
      statusCode: 200;
      uid: string;
      phone: string;
      preservedExistingUser: boolean;
      isNewUser: boolean;
      sessionToken: string;
      customToken?: string;
      isAdmin: boolean;
      isGuide: boolean;
    }
  | {
      ok: false;
      statusCode: 400 | 401 | 403;
      code: string;
      error: string;
    };

/**
 * Verifies a Firebase Phone Auth ID token via Admin SDK, maps it to any existing beta
 * user UID by normalized phone number so beta testers keep all their saved profiles,
 * charts, asks, family members, and planState, and issues our canonical session token
 * (plus a Firebase custom token for the canonical UID when IAM signBlob is available).
 */
export async function exchangeFirebasePhoneIdToken(params: {
  idToken: string;
  hostHeader?: string;
  visitorKey?: string | null;
  firstTouch?: unknown;
  lastTouch?: unknown;
  attribution?: unknown;
  cookieHeader?: string | null;
  userAgent?: string | null;
}): Promise<FirebasePhoneExchangeResult> {
  const token = (params.idToken ?? '').trim();
  if (!token) {
    return {
      ok: false,
      statusCode: 400,
      code: 'missing_id_token',
      error: 'Missing Firebase verification token.',
    };
  }

  let verified: VerifiedFirebasePhoneToken;
  try {
    if (customFirebasePhoneVerifier) {
      verified = await customFirebasePhoneVerifier(token);
    } else {
      verified = await getAuth(getAdminApp()).verifyIdToken(token);
    }
  } catch {
    return {
      ok: false,
      statusCode: 401,
      code: 'invalid_firebase_token',
      error: 'Your verification session expired. Please request a fresh OTP.',
    };
  }

  const normalizedPhone = normalizeE164Phone(verified.phone_number);
  if (!normalizedPhone) {
    return {
      ok: false,
      statusCode: 400,
      code: 'missing_phone_number',
      error: 'Verified phone number was not found on your account.',
    };
  }

  const eligibility = checkPhoneLoginEligibility({
    phone: normalizedPhone,
    hostHeader: params.hostHeader,
  });
  if (!eligibility.allowed) {
    return {
      ok: false,
      statusCode: 403,
      code: eligibility.code || 'phone_blocked',
      error: eligibility.reason || 'This phone number cannot sign in right now.',
    };
  }

  if (!isPhoneCountryAllowedForAuthMode(normalizedPhone, 'sms')) {
    return {
      ok: false,
      statusCode: 400,
      code: 'country_not_allowed',
      error: 'Sign-in is currently available only for India (+91) mobile numbers.',
    };
  }

  // Canonical UID mapping: attach to existing user record by phone (or visitor) instead of creating a second doc.
  // For brand-new SMS OTP users with no prior record, use verified.uid directly so Firebase Auth UID === Firestore doc UID.
  const stableUid = deriveStablePhoneUid(normalizedPhone);
  let canonicalUid = verified.uid || stableUid;
  let preservedExistingUser = false;

  const nowIso = new Date().toISOString();
  const safeVisitorKey =
    typeof params.visitorKey === 'string' &&
    params.visitorKey.trim() &&
    params.visitorKey.trim() !== 'anon'
      ? params.visitorKey.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
      : undefined;

  const reqAttr = extractRequestAttribution({
    body: {
      firstTouch: params.firstTouch ?? params.attribution ?? null,
      lastTouch: params.lastTouch ?? null,
    },
    cookieHeader: params.cookieHeader,
    userAgent: params.userAgent,
  });

  try {
    const db = getAdminDb();
    const resolved = await resolveCanonicalUserDocForLogin(db, {
      normalizedPhone,
      firebaseAuthUid: verified.uid,
      stableUid,
      visitorKey: safeVisitorKey,
    });
    canonicalUid = resolved.canonicalUid;
    preservedExistingUser = resolved.preservedExistingUser;

    const attrFields = buildUserAttributionWriteFields({
      existingData: resolved.existingData,
      firstTouch: reqAttr.firstTouch,
      lastTouch: reqAttr.lastTouch,
      nowIso,
    });

    const userWrite: Record<string, unknown> = {
      uid: canonicalUid,
      phone: normalizedPhone,
      firebaseAuthUid: verified.uid,
      lastPhoneLoginAt: nowIso,
      updatedAt: nowIso,
      ...(safeVisitorKey && !resolved.existingData?.visitorKey ? {visitorKey: safeVisitorKey} : {}),
      ...(!resolved.existingData?.createdAt ? {createdAt: nowIso} : {}),
      ...attrFields,
    };

    // Write ONLY to the single canonical user doc (never creating a second doc for the same phone)
    await db.collection('users').doc(canonicalUid).set(userWrite, {merge: true});
  } catch {
    // Non-fatal: continue with resolved canonicalUid
  }

  const isAdmin = isPhoneInAdminPhones(normalizedPhone);
  const isGuide = isAdmin;

  const sessionToken = issueBetaSessionToken({
    uid: canonicalUid,
    normalizedPhone,
    isAdmin,
    isGuide,
    authMode: 'firebase_sms',
  });

  let customToken: string | undefined;
  // Only mint a customToken when attaching to an existing record whose UID differs from verified.uid
  const needsUidSwitch = canonicalUid !== verified.uid;
  if (needsUidSwitch && !customFirebasePhoneVerifier && process.env.VITEST !== 'true') {
    try {
      const claims: Record<string, unknown> = {
        verified_phone: normalizedPhone,
        auth_mode: 'firebase_sms',
        ...(isAdmin ? {role: 'admin', admin: true, guide: true} : {}),
      };
      customToken = await getAuth(getAdminApp()).createCustomToken(canonicalUid, claims);
    } catch {
      // Fall back cleanly to signed sessionToken when IAM signBlob isn't available
    }
  }

  if (isAdmin) {
    try {
      const db = getAdminDb();
      await Promise.all([
        db.collection('admins').doc(canonicalUid).set(
          {uid: canonicalUid, phone: normalizedPhone, grantedVia: 'ADMIN_PHONES', updatedAt: nowIso},
          {merge: true}
        ),
        db.collection('guides').doc(canonicalUid).set(
          {uid: canonicalUid, phone: normalizedPhone, grantedVia: 'ADMIN_PHONES', updatedAt: nowIso},
          {merge: true}
        ),
      ]);
    } catch {
      // Best-effort admin role doc write
    }
  }

  return {
    ok: true,
    statusCode: 200,
    uid: canonicalUid,
    phone: normalizedPhone,
    preservedExistingUser,
    isNewUser: !preservedExistingUser,
    sessionToken,
    ...(customToken ? {customToken} : {}),
    isAdmin,
    isGuide,
  };
}
