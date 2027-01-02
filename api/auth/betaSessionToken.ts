import crypto from 'crypto';
import type {DecodedIdToken} from 'firebase-admin/auth';
import {firebaseAppletConfig, getAdminDb} from '../firebaseAdmin.ts';

const BETA_TOKEN_PREFIX = 'beta.';
const BETA_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const SERVER_CONFIG_COLLECTION = 'serverConfig';
const BETA_SESSION_DOC_ID = 'betaSession';

export type SessionAuthMode = 'fixed_code' | 'firebase_sms' | 'msg91_sms';

interface BetaSessionPayload {
  uid: string;
  verified_phone: string;
  auth_mode: SessionAuthMode;
  role?: 'admin';
  admin?: boolean;
  guide?: boolean;
  iat: number;
  exp: number;
}

/**
 * Runtime random fallback generated once per process if BETA_SESSION_SECRET is not set
 * and Firestore hydration has not completed yet. NEVER derived from projectId or 123456.
 */
let cachedSecretBuffer: Buffer | null = null;
let firestoreHydrationPromise: Promise<void> | null = null;

export function clearBetaSessionSecretCacheForTests(): void {
  cachedSecretBuffer = null;
  firestoreHydrationPromise = null;
}

/**
 * Loads or generates a cryptographically random 32-byte secret persisted in the
 * Admin-only Firestore doc `serverConfig/betaSession` when BETA_SESSION_SECRET is unset.
 */
export async function ensureBetaSessionSecretLoaded(): Promise<void> {
  const configured = (process.env.BETA_SESSION_SECRET ?? '').trim();
  if (configured.length >= 16) {
    cachedSecretBuffer = crypto.createHash('sha256').update(configured).digest();
    return;
  }
  if (process.env.VITEST === 'true') {
    if (!cachedSecretBuffer) {
      cachedSecretBuffer = crypto.randomBytes(32);
    }
    return;
  }
  if (firestoreHydrationPromise) {
    return firestoreHydrationPromise;
  }
  firestoreHydrationPromise = (async () => {
    try {
      const db = getAdminDb();
      const ref = db.collection(SERVER_CONFIG_COLLECTION).doc(BETA_SESSION_DOC_ID);
      const snap = await ref.get();
      if (snap.exists) {
        const rawHex = (snap.data() as {secretHex?: unknown})?.secretHex;
        if (typeof rawHex === 'string' && /^[0-9a-f]{64}$/i.test(rawHex.trim())) {
          cachedSecretBuffer = Buffer.from(rawHex.trim(), 'hex');
          return;
        }
      }
      const generated = cachedSecretBuffer ?? crypto.randomBytes(32);
      cachedSecretBuffer = generated;
      await ref.set(
        {
          secretHex: generated.toString('hex'),
          createdAt: new Date().toISOString(),
          rotatedBy: 'server_auto_init',
        },
        {merge: true}
      );
    } catch {
      if (!cachedSecretBuffer) {
        cachedSecretBuffer = crypto.randomBytes(32);
      }
    }
  })();
  return firestoreHydrationPromise;
}

function getBetaSessionSecret(): Buffer {
  const configured = (process.env.BETA_SESSION_SECRET ?? '').trim();
  if (configured.length >= 16) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  if (!cachedSecretBuffer) {
    cachedSecretBuffer = crypto.randomBytes(32);
    // Best-effort background sync to Firestore Admin-only serverConfig/betaSession
    if (process.env.VITEST !== 'true') {
      void ensureBetaSessionSecretLoaded();
    }
  }
  return cachedSecretBuffer;
}

function signPayloadB64(payloadB64: string): string {
  return crypto
    .createHmac('sha256', getBetaSessionSecret())
    .update(payloadB64)
    .digest('base64url');
}

export function issueBetaSessionToken(params: {
  uid: string;
  normalizedPhone?: string;
  phone?: string;
  isAdmin?: boolean;
  isGuide?: boolean;
  authMode?: SessionAuthMode;
  nowMs?: number;
}): string {
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const phoneValue = (params.normalizedPhone ?? params.phone ?? '').trim();
  const payload: BetaSessionPayload = {
    uid: params.uid,
    verified_phone: phoneValue,
    auth_mode: params.authMode ?? 'fixed_code',
    ...(params.isAdmin ? {role: 'admin', admin: true} : {}),
    ...(params.isGuide ? {guide: true} : {}),
    iat: nowSec,
    exp: nowSec + BETA_SESSION_TTL_SECONDS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayloadB64(payloadB64);
  return `${BETA_TOKEN_PREFIX}${payloadB64}.${sig}`;
}

export function isBetaSessionToken(token: string): boolean {
  return typeof token === 'string' && token.startsWith(BETA_TOKEN_PREFIX);
}

export function verifyBetaSessionToken(
  token: string,
  nowMs: number = Date.now()
): DecodedIdToken | null {
  if (!isBetaSessionToken(token)) return null;
  const rest = token.slice(BETA_TOKEN_PREFIX.length);
  const dotIdx = rest.indexOf('.');
  if (dotIdx <= 0 || dotIdx === rest.length - 1) return null;

  const payloadB64 = rest.slice(0, dotIdx);
  const providedSig = rest.slice(dotIdx + 1);
  const expectedSig = signPayloadB64(payloadB64);

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  let parsed: BetaSessionPayload;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as BetaSessionPayload;
  } catch {
    return null;
  }

  if (
    !parsed ||
    typeof parsed.uid !== 'string' ||
    !parsed.uid.trim() ||
    typeof parsed.verified_phone !== 'string' ||
    !parsed.verified_phone.trim() ||
    (parsed.auth_mode !== 'fixed_code' &&
      parsed.auth_mode !== 'firebase_sms' &&
      parsed.auth_mode !== 'msg91_sms') ||
    typeof parsed.exp !== 'number'
  ) {
    return null;
  }

  const nowSec = Math.floor(nowMs / 1000);
  if (parsed.exp <= nowSec) {
    return null;
  }

  return {
    aud: firebaseAppletConfig.projectId,
    auth_time: parsed.iat,
    exp: parsed.exp,
    firebase: {
      identities: {phone: [parsed.verified_phone]},
      sign_in_provider:
        parsed.auth_mode === 'firebase_sms' || parsed.auth_mode === 'msg91_sms'
          ? 'phone'
          : 'custom',
    },
    iat: parsed.iat,
    iss: `https://securetoken.google.com/${firebaseAppletConfig.projectId}`,
    sub: parsed.uid,
    uid: parsed.uid,
    phone_number: parsed.verified_phone,
    verified_phone: parsed.verified_phone,
    auth_mode: parsed.auth_mode,
    ...(parsed.admin ? {role: 'admin', admin: true} : {}),
    ...(parsed.guide ? {guide: true} : {}),
  } as DecodedIdToken;
}
