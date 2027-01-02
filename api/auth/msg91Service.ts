import {getAuth} from 'firebase-admin/auth';
import {
  getMsg91GlobalDailyCap,
  isMsg91Configured,
  isPhoneInTestPhoneAllowlist,
} from '../config/launchFlags.ts';
import {getIstDateString} from '../daily/ist.ts';
import {
  getAdminApp,
  getAdminDb,
  isPhoneInAdminPhones,
  normalizeE164Phone,
} from '../firebaseAdmin.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {checkPhoneLoginEligibility} from '../storageHealth.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {
  buildUserAttributionWriteFields,
  extractRequestAttribution,
  resolveCanonicalUserDocForLogin,
} from './attributionServer.ts';
import {issueBetaSessionToken} from './betaSessionToken.ts';
import {deriveStablePhoneUid, getAuthMode} from './fixedCode.ts';

// ---------------------------------------------------------------------------
// Constants & Configuration
// ---------------------------------------------------------------------------

export const MSG91_API_BASE = 'https://control.msg91.com/api/v5';
export const MSG91_OTP_LENGTH = 6;
export const MSG91_OTP_EXPIRY_MINUTES = 10;
export const MSG91_REQUEST_TIMEOUT_MS = 8_000;

export const MSG91_RESEND_COOLDOWN_SEC = 30;
export const MSG91_MAX_RESENDS_PER_15M = 3;
export const MSG91_RESEND_WINDOW_MS = 15 * 60 * 1000;

export const MSG91_MAX_SENDS_PER_PHONE_PER_HOUR = 5;
export const MSG91_MAX_SENDS_PER_PHONE_PER_DAY = 10;
export const MSG91_MAX_SENDS_PER_IP_PER_HOUR = 20;
export const MSG91_MAX_SENDS_PER_IP_PER_DAY = 60;
export const MSG91_MAX_SENDS_PER_DEVICE_PER_HOUR = 10;
export const MSG91_MAX_SENDS_PER_DEVICE_PER_DAY = 25;

export const MSG91_MAX_WRONG_VERIFY_ATTEMPTS = 5;
export const MSG91_VERIFY_LOCKOUT_MS = 15 * 60 * 1000;

export const OTP_METRICS_DAILY_COLLECTION = 'otpMetricsDaily';

const HOUR_MS = 60 * 60 * 1000;
const INDIAN_MOBILE_E164_RE = /^\+91[6-9]\d{9}$/;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Msg91DailyMetricsDoc {
  dateIst: string;
  sends: number;
  resends: number;
  verifiesSucceeded: number;
  verifiesFailed: number;
  fallbacksToFirebase: number;
  rateLimitBlocks: number;
  capHits: number;
  lastCapHitAt?: string | null;
  updatedAt: string;
}

export type Msg91SendResult =
  | {
      ok: true;
      statusCode: 200;
      flow: 'msg91_sms' | 'static_tester' | 'fixed_code';
      provider: 'msg91' | 'static_tester' | 'fixed_code';
      normalizedPhone: string;
      cooldownSec: number;
    }
  | {
      ok: false;
      statusCode: 200 | 400 | 403 | 429 | 502;
      code: string;
      error: string;
      fallbackToFirebase?: boolean;
      fallbackReason?: string;
      retryAfterSec?: number;
      normalizedPhone?: string;
    };

export type Msg91ResendResult =
  | {
      ok: true;
      statusCode: 200;
      provider: 'msg91' | 'static_tester' | 'fixed_code';
      normalizedPhone: string;
      cooldownSec: number;
    }
  | {
      ok: false;
      statusCode: 200 | 400 | 403 | 429 | 502;
      code: string;
      error: string;
      fallbackToFirebase?: boolean;
      fallbackReason?: string;
      retryAfterSec?: number;
    };

export type Msg91VerifyResult =
  | {
      ok: true;
      statusCode: 200;
      uid: string;
      phone: string;
      normalizedPhone: string;
      preservedExistingUser: boolean;
      isNewUser: boolean;
      sessionToken: string;
      customToken?: string;
      sessionMode: 'firebase_custom_token' | 'beta_token';
      isAdmin: boolean;
      isGuide: boolean;
      provider: 'msg91';
    }
  | {
      ok: false;
      statusCode: 400 | 401 | 403 | 429 | 502;
      code: string;
      error: string;
      retryAfterSec?: number;
      attemptsRemaining?: number;
    };

export interface Msg91FirebaseAuthAdapter {
  getUserByPhoneNumber: (phoneNumber: string) => Promise<{uid: string; phoneNumber?: string} | null>;
  getUser?: (uid: string) => Promise<{uid: string; phoneNumber?: string} | null>;
  createUser: (properties: {phoneNumber: string; uid?: string}) => Promise<{uid: string}>;
  createCustomToken: (uid: string, developerClaims?: Record<string, unknown>) => Promise<string>;
}

type FetchLike = typeof fetch;

// ---------------------------------------------------------------------------
// Test Hooks / Adapters
// ---------------------------------------------------------------------------

let customMsg91Fetch: FetchLike | null = null;
let customMsg91AuthAdapter: Msg91FirebaseAuthAdapter | null = null;

export function setMsg91FetchForTests(fn: FetchLike | null): void {
  customMsg91Fetch = fn;
}

export function setMsg91FirebaseAuthAdapterForTests(
  adapter: Msg91FirebaseAuthAdapter | null
): void {
  customMsg91AuthAdapter = adapter;
}

function getMsg91Fetch(): FetchLike {
  return customMsg91Fetch ?? fetch;
}

// ---------------------------------------------------------------------------
// In-Memory Rate Limiters, Lockouts & Daily Metrics Cache
// ---------------------------------------------------------------------------

const phoneSendHourBuckets = new Map<string, number[]>();
const phoneSendDayBuckets = new Map<string, {dateIst: string; count: number}>();
const phoneResendWindowBuckets = new Map<string, number[]>();
const phoneLastSendMs = new Map<string, number>();

const ipSendHourBuckets = new Map<string, number[]>();
const ipSendDayBuckets = new Map<string, {dateIst: string; count: number}>();

const deviceSendHourBuckets = new Map<string, number[]>();
const deviceSendDayBuckets = new Map<string, {dateIst: string; count: number}>();

interface VerifyLockState {
  failedAttempts: number;
  windowStartMs: number;
  lockedUntilMs: number;
}
const phoneVerifyLockouts = new Map<string, VerifyLockState>();

const dailyMetricsMemory = new Map<string, Msg91DailyMetricsDoc>();

export function clearMsg91StateForTests(): void {
  phoneSendHourBuckets.clear();
  phoneSendDayBuckets.clear();
  phoneResendWindowBuckets.clear();
  phoneLastSendMs.clear();
  ipSendHourBuckets.clear();
  ipSendDayBuckets.clear();
  deviceSendHourBuckets.clear();
  deviceSendDayBuckets.clear();
  phoneVerifyLockouts.clear();
  dailyMetricsMemory.clear();
  customMsg91Fetch = null;
  customMsg91AuthAdapter = null;
}

// ---------------------------------------------------------------------------
// Phone & Secret Helpers (NEVER log secrets or raw OTP codes)
// ---------------------------------------------------------------------------

export function isIndianMobileE164(phone: string | null | undefined): boolean {
  if (!phone || typeof phone !== 'string') return false;
  return INDIAN_MOBILE_E164_RE.test(phone.trim());
}

/**
 * Converts a validated Indian mobile E.164 (`+91[6-9]\d{9}`) to MSG91's 12-digit format (`91XXXXXXXXXX`).
 */
export function toMsg91IndianMobile(e164Phone: string): string | null {
  const trimmed = e164Phone.trim();
  if (!INDIAN_MOBILE_E164_RE.test(trimmed)) return null;
  return trimmed.slice(1); // "91" + 10 digits
}

export function maskPhoneForLogs(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '***';
  return `+${digits.slice(0, 2)}******${digits.slice(-4)}`;
}

function readMsg91Secrets(): {authKey: string; templateId: string} | null {
  const authKey = (process.env.MSG91_AUTHKEY ?? '').trim();
  const templateId = (process.env.MSG91_OTP_TEMPLATE_ID ?? '').trim();
  if (!authKey || !templateId) return null;
  return {authKey, templateId};
}

// ---------------------------------------------------------------------------
// Localized User-Facing Messages (Strict EN / HI Devanagari / Hinglish Isolation)
// ---------------------------------------------------------------------------

type Msg91MessageKey =
  | 'invalid_indian_mobile'
  | 'cooldown_active'
  | 'resend_limit'
  | 'phone_hourly_limit'
  | 'phone_daily_limit'
  | 'ip_rate_limit'
  | 'device_rate_limit'
  | 'wrong_otp'
  | 'expired_otp'
  | 'verify_locked'
  | 'invalid_otp_format'
  | 'verify_service_error'
  | 'send_fallback_notice';

export function getMsg91LocalizedError(
  key: Msg91MessageKey,
  rawLanguage?: string | null,
  params?: {retryAfterSec?: number; attemptsRemaining?: number}
): string {
  const lang: LanguageCode = normalizeLanguage(rawLanguage);
  const waitSec = Math.max(1, Math.ceil(params?.retryAfterSec ?? MSG91_RESEND_COOLDOWN_SEC));
  const waitMin = Math.max(1, Math.ceil(waitSec / 60));

  switch (key) {
    case 'invalid_indian_mobile':
      if (lang === 'hi') {
        return 'कृपया 6, 7, 8 या 9 से शुरू होने वाला सही 10 अंकों का भारतीय मोबाइल नंबर दर्ज करें।';
      }
      if (lang === 'hinglish') {
        return 'Kripya 6, 7, 8 ya 9 se shuru hone wala sahi 10-digit Indian mobile number daalein.';
      }
      return 'Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.';

    case 'cooldown_active':
      if (lang === 'hi') {
        return `नया कोड भेजने से पहले कृपया ${waitSec} सेकंड प्रतीक्षा करें।`;
      }
      if (lang === 'hinglish') {
        return `Naya code bhejne se pehle kripya ${waitSec} second ruk jaayein.`;
      }
      return `Please wait ${waitSec} seconds before requesting another code.`;

    case 'resend_limit':
      if (lang === 'hi') {
        return 'आपने 15 मिनट में अधिकतम 3 बार कोड दोबारा मँगवा लिया है। कृपया थोड़ी देर बाद प्रयास करें।';
      }
      if (lang === 'hinglish') {
        return 'Aapne 15 minute mein maximum 3 baar code dobara mangwa liya hai. Kripya thodi der baad try karein.';
      }
      return 'You have reached the maximum of 3 resends in 15 minutes. Please wait a few minutes and try again.';

    case 'phone_hourly_limit':
      if (lang === 'hi') {
        return 'इस नंबर पर पिछले एक घंटे में बहुत अधिक OTP अनुरोध हुए हैं। कृपया कुछ समय बाद प्रयास करें।';
      }
      if (lang === 'hinglish') {
        return 'Is number par pichle ek ghante mein bahut zyada OTP requests ho chuki hain. Kripya kuch der baad try karein.';
      }
      return 'Too many OTP requests for this number this hour. Please try again shortly.';

    case 'phone_daily_limit':
      if (lang === 'hi') {
        return 'इस नंबर के लिए आज की OTP सीमा पूरी हो गई है। कृपया कल फिर प्रयास करें।';
      }
      if (lang === 'hinglish') {
        return 'Is number ke liye aaj ki OTP limit poori ho gayi hai. Kripya kal dobara try karein.';
      }
      return 'You have reached today’s OTP limit for this number. Please try again tomorrow.';

    case 'ip_rate_limit':
      if (lang === 'hi') {
        return 'इस नेटवर्क से बहुत अधिक OTP अनुरोध किए गए हैं। कृपया कुछ देर बाद प्रयास करें।';
      }
      if (lang === 'hinglish') {
        return 'Is network se bahut zyada OTP requests aa chuki hain. Kripya kuch der baad try karein.';
      }
      return 'Too many OTP requests from this network. Please wait and try again later.';

    case 'device_rate_limit':
      if (lang === 'hi') {
        return 'इस डिवाइस से बहुत अधिक OTP अनुरोध किए गए हैं। कृपया कुछ देर बाद प्रयास करें।';
      }
      if (lang === 'hinglish') {
        return 'Is device se bahut zyada OTP requests ho chuki hain. Kripya kuch der baad try karein.';
      }
      return 'Too many OTP requests from this device. Please wait and try again later.';

    case 'invalid_otp_format':
      if (lang === 'hi') {
        return 'कृपया 6 अंकों का OTP कोड दर्ज करें।';
      }
      if (lang === 'hinglish') {
        return 'Kripya 6-digit OTP code daalein.';
      }
      return 'Please enter the 6-digit OTP code.';

    case 'wrong_otp':
      if (lang === 'hi') {
        return 'यह 6 अंकों का कोड मेल नहीं खाया। कृपया जाँच कर फिर से दर्ज करें।';
      }
      if (lang === 'hinglish') {
        return 'Yeh 6-digit code match nahi hua. Kripya check karke dobara daalein.';
      }
      return 'That 6-digit code did not match. Please check and try again.';

    case 'expired_otp':
      if (lang === 'hi') {
        return 'इस कोड की समय-सीमा समाप्त हो गई है। नया कोड पाने के लिए फिर भेजें पर टैप करें।';
      }
      if (lang === 'hinglish') {
        return 'Is code ka time khatam ho gaya hai. Naya code paane ke liye dobara bhejein par tap karein.';
      }
      return 'That code has expired. Tap Resend code to get a fresh one.';

    case 'verify_locked':
      if (lang === 'hi') {
        return `लगातार 5 गलत प्रयासों के कारण सत्यापन अस्थायी रूप से रोका गया है। कृपया ${waitMin} मिनट बाद प्रयास करें।`;
      }
      if (lang === 'hinglish') {
        return `Lagataar 5 galat tries ke baad verification temporary roki gayi hai. Kripya ${waitMin} minute baad try karein.`;
      }
      return `Too many incorrect attempts. Verification is locked for ${waitMin} minute${waitMin === 1 ? '' : 's'}.`;

    case 'verify_service_error':
      if (lang === 'hi') {
        return 'कोड की पुष्टि अभी नहीं हो सकी। कृपया थोड़ी देर में फिर प्रयास करें।';
      }
      if (lang === 'hinglish') {
        return 'Abhi code verify nahi ho paaya. Kripya thodi der mein dobara try karein.';
      }
      return 'Could not verify the code right now. Please try again in a moment.';

    case 'send_fallback_notice':
      if (lang === 'hi') {
        return 'वैकल्पिक SMS सेवा के माध्यम से OTP भेजा जा रहा है।';
      }
      if (lang === 'hinglish') {
        return 'Backup SMS service ke zariye OTP bheja ja raha hai.';
      }
      return 'Switching to backup SMS delivery for your OTP.';
  }
}

// ---------------------------------------------------------------------------
// Daily Telemetry Helpers (IST date key -> Firestore `otpMetricsDaily/{dateIst}`)
// ---------------------------------------------------------------------------

function makeEmptyDailyMetrics(dateIst: string, nowIso: string): Msg91DailyMetricsDoc {
  return {
    dateIst,
    sends: 0,
    resends: 0,
    verifiesSucceeded: 0,
    verifiesFailed: 0,
    fallbacksToFirebase: 0,
    rateLimitBlocks: 0,
    capHits: 0,
    lastCapHitAt: null,
    updatedAt: nowIso,
  };
}

function normalizeMetricsDoc(dateIst: string, raw?: Record<string, unknown> | null): Msg91DailyMetricsDoc {
  const num = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  return {
    dateIst,
    sends: num(raw?.sends),
    resends: num(raw?.resends),
    verifiesSucceeded: num(raw?.verifiesSucceeded),
    verifiesFailed: num(raw?.verifiesFailed),
    fallbacksToFirebase: num(raw?.fallbacksToFirebase),
    rateLimitBlocks: num(raw?.rateLimitBlocks),
    capHits: num(raw?.capHits),
    lastCapHitAt: typeof raw?.lastCapHitAt === 'string' ? raw.lastCapHitAt : null,
    updatedAt:
      typeof raw?.updatedAt === 'string' && raw.updatedAt.trim()
        ? raw.updatedAt
        : new Date().toISOString(),
  };
}

async function loadDailyMetricsDoc(dateIst: string, nowIso: string): Promise<Msg91DailyMetricsDoc> {
  const cached = dailyMetricsMemory.get(dateIst);
  if (cached) return cached;
  try {
    const db = getAdminDb();
    const snap = await db.collection(OTP_METRICS_DAILY_COLLECTION).doc(dateIst).get();
    if (snap.exists) {
      const parsed = normalizeMetricsDoc(dateIst, snap.data() as Record<string, unknown>);
      dailyMetricsMemory.set(dateIst, parsed);
      return parsed;
    }
  } catch {
    // Non-fatal: fall back to empty memory doc
  }
  const fresh = makeEmptyDailyMetrics(dateIst, nowIso);
  dailyMetricsMemory.set(dateIst, fresh);
  return fresh;
}

type MetricField =
  | 'sends'
  | 'resends'
  | 'verifiesSucceeded'
  | 'verifiesFailed'
  | 'fallbacksToFirebase'
  | 'rateLimitBlocks'
  | 'capHits';

export async function recordMsg91DailyMetrics(
  deltas: Partial<Record<MetricField, number>>,
  nowMs: number = Date.now()
): Promise<Msg91DailyMetricsDoc> {
  const nowIso = new Date(nowMs).toISOString();
  const dateIst = getIstDateString(new Date(nowMs));
  const current = await loadDailyMetricsDoc(dateIst, nowIso);
  const next: Msg91DailyMetricsDoc = {
    ...current,
    sends: current.sends + (deltas.sends ?? 0),
    resends: current.resends + (deltas.resends ?? 0),
    verifiesSucceeded: current.verifiesSucceeded + (deltas.verifiesSucceeded ?? 0),
    verifiesFailed: current.verifiesFailed + (deltas.verifiesFailed ?? 0),
    fallbacksToFirebase: current.fallbacksToFirebase + (deltas.fallbacksToFirebase ?? 0),
    rateLimitBlocks: current.rateLimitBlocks + (deltas.rateLimitBlocks ?? 0),
    capHits: current.capHits + (deltas.capHits ?? 0),
    lastCapHitAt: (deltas.capHits ?? 0) > 0 ? nowIso : current.lastCapHitAt ?? null,
    updatedAt: nowIso,
  };
  dailyMetricsMemory.set(dateIst, next);

  try {
    const db = getAdminDb();
    await db.collection(OTP_METRICS_DAILY_COLLECTION).doc(dateIst).set(next, {merge: true});
  } catch {
    // Non-fatal: memory cache retains accurate counter for the active instance
  }
  return next;
}

export async function getMsg91TodaySendsCount(nowMs: number = Date.now()): Promise<number> {
  const nowIso = new Date(nowMs).toISOString();
  const dateIst = getIstDateString(new Date(nowMs));
  const doc = await loadDailyMetricsDoc(dateIst, nowIso);
  return doc.sends + doc.resends;
}

export async function getMsg91DailyMetricsForDates(
  datesIst: string[]
): Promise<Msg91DailyMetricsDoc[]> {
  const nowIso = new Date().toISOString();
  const out: Msg91DailyMetricsDoc[] = [];
  let db: ReturnType<typeof getAdminDb> | null = null;
  try {
    db = getAdminDb();
  } catch {
    db = null;
  }

  for (const dateIst of datesIst) {
    let fromDb: Msg91DailyMetricsDoc | null = null;
    if (db) {
      try {
        const snap = await db.collection(OTP_METRICS_DAILY_COLLECTION).doc(dateIst).get();
        if (snap.exists) {
          fromDb = normalizeMetricsDoc(dateIst, snap.data() as Record<string, unknown>);
        }
      } catch {
        // ignore read error
      }
    }
    const fromMem = dailyMetricsMemory.get(dateIst) ?? null;
    if (fromDb && fromMem) {
      // Take the higher count per field so live instance increments are never lost
      out.push({
        dateIst,
        sends: Math.max(fromDb.sends, fromMem.sends),
        resends: Math.max(fromDb.resends, fromMem.resends),
        verifiesSucceeded: Math.max(fromDb.verifiesSucceeded, fromMem.verifiesSucceeded),
        verifiesFailed: Math.max(fromDb.verifiesFailed, fromMem.verifiesFailed),
        fallbacksToFirebase: Math.max(fromDb.fallbacksToFirebase, fromMem.fallbacksToFirebase),
        rateLimitBlocks: Math.max(fromDb.rateLimitBlocks, fromMem.rateLimitBlocks),
        capHits: Math.max(fromDb.capHits, fromMem.capHits),
        lastCapHitAt: fromMem.lastCapHitAt || fromDb.lastCapHitAt || null,
        updatedAt: fromMem.updatedAt > fromDb.updatedAt ? fromMem.updatedAt : fromDb.updatedAt,
      });
    } else if (fromDb) {
      out.push(fromDb);
    } else if (fromMem) {
      out.push(fromMem);
    } else {
      out.push(makeEmptyDailyMetrics(dateIst, nowIso));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Rate Limiting Helpers
// ---------------------------------------------------------------------------

function checkSlidingBucket(
  map: Map<string, number[]>,
  key: string,
  maxAllowed: number,
  windowMs: number,
  nowMs: number
): {allowed: boolean; retryAfterSec: number} {
  if (!key) return {allowed: true, retryAfterSec: 0};
  const cutoff = nowMs - windowMs;
  const recent = (map.get(key) ?? []).filter((ts) => ts > cutoff);
  if (recent.length === 0) {
    map.delete(key);
  } else {
    map.set(key, recent);
  }
  if (recent.length >= maxAllowed) {
    const oldest = recent[0] ?? nowMs;
    const waitMs = Math.max(1000, windowMs - (nowMs - oldest));
    return {allowed: false, retryAfterSec: Math.ceil(waitMs / 1000)};
  }
  return {allowed: true, retryAfterSec: 0};
}

function pushSlidingBucket(
  map: Map<string, number[]>,
  key: string,
  windowMs: number,
  nowMs: number
): void {
  if (!key) return;
  const cutoff = nowMs - windowMs;
  const recent = (map.get(key) ?? []).filter((ts) => ts > cutoff);
  recent.push(nowMs);
  map.set(key, recent);
}

function checkDailyBucket(
  map: Map<string, {dateIst: string; count: number}>,
  key: string,
  maxAllowed: number,
  dateIst: string
): boolean {
  if (!key) return true;
  const entry = map.get(key);
  if (!entry || entry.dateIst !== dateIst) return true;
  return entry.count < maxAllowed;
}

function incrementDailyBucket(
  map: Map<string, {dateIst: string; count: number}>,
  key: string,
  dateIst: string
): void {
  if (!key) return;
  const entry = map.get(key);
  if (!entry || entry.dateIst !== dateIst) {
    map.set(key, {dateIst, count: 1});
  } else {
    entry.count += 1;
  }
}

function cleanRateLimitId(raw?: string | null, maxLen = 80): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.trim().slice(0, maxLen);
  if (!cleaned || cleaned.toLowerCase() === 'unknown' || cleaned.toLowerCase() === 'anon') {
    return '';
  }
  return cleaned;
}

// ---------------------------------------------------------------------------
// Low-Level MSG91 HTTP Transport (with timeout, zero secret/OTP logging)
// ---------------------------------------------------------------------------

interface Msg91HttpOutcome {
  ok: boolean;
  httpStatus: number;
  providerType?: string;
  providerMessage?: string;
  timedOut?: boolean;
  networkError?: boolean;
}

async function callMsg91Http(params: {
  method: 'GET' | 'POST';
  path: string;
  query: Record<string, string>;
  authKey: string;
  body?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<Msg91HttpOutcome> {
  const url = new URL(`${MSG91_API_BASE}${params.path}`);
  for (const [k, v] of Object.entries(params.query)) {
    url.searchParams.set(k, v);
  }

  const controller = new AbortController();
  const timeoutMs = params.timeoutMs ?? MSG91_REQUEST_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const fetchFn = getMsg91Fetch();
    const res = await fetchFn(url.toString(), {
      method: params.method,
      headers: {
        authkey: params.authKey,
        Accept: 'application/json',
        ...(params.method === 'POST' ? {'Content-Type': 'application/json'} : {}),
      },
      ...(params.method === 'POST' ? {body: JSON.stringify(params.body ?? {})} : {}),
      signal: controller.signal,
    });

    const parsed = (await res.json().catch(() => ({}))) as {
      type?: unknown;
      message?: unknown;
    };
    const providerType = typeof parsed.type === 'string' ? parsed.type.trim().toLowerCase() : '';
    const providerMessage = typeof parsed.message === 'string' ? parsed.message.trim() : '';

    const isSuccess = res.ok && (providerType === '' || providerType === 'success');
    return {
      ok: isSuccess,
      httpStatus: res.status,
      providerType: providerType || undefined,
      providerMessage: providerMessage || undefined,
    };
  } catch (err) {
    const isAbort =
      err instanceof Error && (err.name === 'AbortError' || /abort|timeout/i.test(err.message));
    return {
      ok: false,
      httpStatus: 0,
      timedOut: isAbort,
      networkError: !isAbort,
    };
  } finally {
    clearTimeout(timer);
  }
}

function classifyMsg91VerifyFailure(
  providerMessage?: string
): 'wrong_otp' | 'expired_otp' | 'verify_service_error' {
  const msg = (providerMessage ?? '').toLowerCase();
  if (/expir|timeout|not\s+found|already\s+verified|no\s+otp/.test(msg)) {
    return 'expired_otp';
  }
  if (/not\s*match|mismatch|invalid\s*otp|wrong|incorrect|max\s*limit/.test(msg)) {
    return 'wrong_otp';
  }
  return 'verify_service_error';
}

// ---------------------------------------------------------------------------
// Public API 1: Send OTP (+91 via MSG91, automatic Firebase fallback)
// ---------------------------------------------------------------------------

export async function sendMsg91Otp(params: {
  phone: string;
  clientIp?: string;
  deviceId?: string | null;
  hostHeader?: string;
  language?: string | null;
  nowMs?: number;
  timeoutMs?: number;
}): Promise<Msg91SendResult> {
  const nowMs = params.nowMs ?? Date.now();
  const dateIst = getIstDateString(new Date(nowMs));
  const lang = normalizeLanguage(params.language);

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
      error:
        eligibility.code === 'shared_test_number_blocked'
          ? eligibility.reason || 'This shared test number is not available on the live app.'
          : getMsg91LocalizedError('invalid_indian_mobile', lang),
    };
  }

  const normalizedPhone = eligibility.normalizedPhone;
  const activeMode = getAuthMode(undefined, params.hostHeader);

  if (activeMode !== 'sms') {
    return {
      ok: true,
      statusCode: 200,
      flow: 'fixed_code',
      provider: 'fixed_code',
      normalizedPhone,
      cooldownSec: MSG91_RESEND_COOLDOWN_SEC,
    };
  }

  // Allowlisted reviewer number stays on static tester flow (never burns MSG91 SMS)
  if (isPhoneInTestPhoneAllowlist(normalizedPhone)) {
    return {
      ok: true,
      statusCode: 200,
      flow: 'static_tester',
      provider: 'static_tester',
      normalizedPhone,
      cooldownSec: MSG91_RESEND_COOLDOWN_SEC,
    };
  }

  // Non-+91 numbers keep Firebase OTP unchanged
  if (!normalizedPhone.startsWith('+91')) {
    return {
      ok: false,
      statusCode: 200,
      code: 'non_indian_route_firebase',
      error: 'Use Firebase phone authentication for non-Indian numbers.',
      fallbackToFirebase: true,
      fallbackReason: 'non_indian_number',
      normalizedPhone,
    };
  }

  // Strict Indian mobile pattern check: +91 followed by 10 digits starting with 6-9
  const msg91Mobile = toMsg91IndianMobile(normalizedPhone);
  if (!msg91Mobile) {
    await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
    return {
      ok: false,
      statusCode: 400,
      code: 'invalid_indian_mobile',
      error: getMsg91LocalizedError('invalid_indian_mobile', lang),
    };
  }

  // Check if verify lockout is active on this number
  const lock = phoneVerifyLockouts.get(normalizedPhone);
  if (lock && lock.lockedUntilMs > nowMs) {
    const retryAfterSec = Math.ceil((lock.lockedUntilMs - nowMs) / 1000);
    await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
    return {
      ok: false,
      statusCode: 429,
      code: 'otp_verify_locked',
      retryAfterSec,
      error: getMsg91LocalizedError('verify_locked', lang, {retryAfterSec}),
    };
  }

  // 30-second cooldown between sends for the same number
  const lastSend = phoneLastSendMs.get(normalizedPhone);
  if (lastSend && nowMs - lastSend < MSG91_RESEND_COOLDOWN_SEC * 1000) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((MSG91_RESEND_COOLDOWN_SEC * 1000 - (nowMs - lastSend)) / 1000)
    );
    await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
    return {
      ok: false,
      statusCode: 429,
      code: 'otp_cooldown',
      retryAfterSec,
      error: getMsg91LocalizedError('cooldown_active', lang, {retryAfterSec}),
    };
  }

  // Per-phone hourly (5/hr) & daily (10/day IST) limits
  const phoneHour = checkSlidingBucket(
    phoneSendHourBuckets,
    normalizedPhone,
    MSG91_MAX_SENDS_PER_PHONE_PER_HOUR,
    HOUR_MS,
    nowMs
  );
  if (!phoneHour.allowed) {
    await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
    return {
      ok: false,
      statusCode: 429,
      code: 'otp_rate_limited',
      retryAfterSec: phoneHour.retryAfterSec,
      error: getMsg91LocalizedError('phone_hourly_limit', lang, {
        retryAfterSec: phoneHour.retryAfterSec,
      }),
    };
  }

  if (!checkDailyBucket(phoneSendDayBuckets, normalizedPhone, MSG91_MAX_SENDS_PER_PHONE_PER_DAY, dateIst)) {
    await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
    return {
      ok: false,
      statusCode: 429,
      code: 'otp_daily_limit',
      retryAfterSec: 3600,
      error: getMsg91LocalizedError('phone_daily_limit', lang),
    };
  }

  // Per-IP hourly (20/hr) & daily (60/day IST) limits
  const cleanIp = cleanRateLimitId(params.clientIp, 80);
  if (cleanIp) {
    const ipHour = checkSlidingBucket(
      ipSendHourBuckets,
      cleanIp,
      MSG91_MAX_SENDS_PER_IP_PER_HOUR,
      HOUR_MS,
      nowMs
    );
    if (!ipHour.allowed) {
      await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
      return {
        ok: false,
        statusCode: 429,
        code: 'otp_ip_rate_limited',
        retryAfterSec: ipHour.retryAfterSec,
        error: getMsg91LocalizedError('ip_rate_limit', lang, {retryAfterSec: ipHour.retryAfterSec}),
      };
    }
    if (!checkDailyBucket(ipSendDayBuckets, cleanIp, MSG91_MAX_SENDS_PER_IP_PER_DAY, dateIst)) {
      await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
      return {
        ok: false,
        statusCode: 429,
        code: 'otp_ip_daily_limited',
        retryAfterSec: 3600,
        error: getMsg91LocalizedError('ip_rate_limit', lang),
      };
    }
  }

  // Per-device hourly (10/hr) & daily (25/day IST) limits
  const cleanDevice = cleanRateLimitId(params.deviceId, 80);
  if (cleanDevice) {
    const deviceHour = checkSlidingBucket(
      deviceSendHourBuckets,
      cleanDevice,
      MSG91_MAX_SENDS_PER_DEVICE_PER_HOUR,
      HOUR_MS,
      nowMs
    );
    if (!deviceHour.allowed) {
      await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
      return {
        ok: false,
        statusCode: 429,
        code: 'otp_device_rate_limited',
        retryAfterSec: deviceHour.retryAfterSec,
        error: getMsg91LocalizedError('device_rate_limit', lang, {
          retryAfterSec: deviceHour.retryAfterSec,
        }),
      };
    }
    if (
      !checkDailyBucket(
        deviceSendDayBuckets,
        cleanDevice,
        MSG91_MAX_SENDS_PER_DEVICE_PER_DAY,
        dateIst
      )
    ) {
      await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
      return {
        ok: false,
        statusCode: 429,
        code: 'otp_device_daily_limited',
        retryAfterSec: 3600,
        error: getMsg91LocalizedError('device_rate_limit', lang),
      };
    }
  }

  // Check MSG91 secrets presence (server-only) -> fallback cleanly to Firebase if unconfigured
  const secrets = readMsg91Secrets();
  if (!secrets) {
    console.warn(
      `[auth][msg91] fallback_to_firebase reason=unconfigured phone=${maskPhoneForLogs(normalizedPhone)}`
    );
    await recordMsg91DailyMetrics({fallbacksToFirebase: 1}, nowMs);
    return {
      ok: false,
      statusCode: 200,
      code: 'msg91_unconfigured',
      error: getMsg91LocalizedError('send_fallback_notice', lang),
      fallbackToFirebase: true,
      fallbackReason: 'unconfigured',
      normalizedPhone,
    };
  }

  // Global daily cap on MSG91 sends -> auto-switch to Firebase fallback & surface console alert
  const dailyCap = getMsg91GlobalDailyCap();
  const todayTotal = await getMsg91TodaySendsCount(nowMs);
  if (todayTotal >= dailyCap) {
    console.warn(
      `[auth][msg91] fallback_to_firebase reason=daily_cap_reached todayTotal=${todayTotal} cap=${dailyCap} phone=${maskPhoneForLogs(normalizedPhone)}`
    );
    await recordMsg91DailyMetrics({fallbacksToFirebase: 1, capHits: 1}, nowMs);
    return {
      ok: false,
      statusCode: 200,
      code: 'msg91_daily_cap_reached',
      error: getMsg91LocalizedError('send_fallback_notice', lang),
      fallbackToFirebase: true,
      fallbackReason: 'daily_cap_reached',
      normalizedPhone,
    };
  }

  // Call MSG91 SendOTP v5 POST /api/v5/otp
  const outcome = await callMsg91Http({
    method: 'POST',
    path: '/otp',
    query: {
      template_id: secrets.templateId,
      mobile: msg91Mobile,
      otp_length: String(MSG91_OTP_LENGTH),
      otp_expiry: String(MSG91_OTP_EXPIRY_MINUTES),
    },
    authKey: secrets.authKey,
    body: {},
    timeoutMs: params.timeoutMs,
  });

  if (!outcome.ok) {
    const reason = outcome.timedOut
      ? 'timeout'
      : outcome.networkError
        ? 'network_error'
        : `provider_http_${outcome.httpStatus || 0}`;
    console.warn(
      `[auth][msg91] fallback_to_firebase reason=${reason} phone=${maskPhoneForLogs(normalizedPhone)}`
    );
    await recordMsg91DailyMetrics({fallbacksToFirebase: 1}, nowMs);
    return {
      ok: false,
      statusCode: 200,
      code: outcome.timedOut ? 'msg91_timeout' : 'msg91_provider_error',
      error: getMsg91LocalizedError('send_fallback_notice', lang),
      fallbackToFirebase: true,
      fallbackReason: reason,
      normalizedPhone,
    };
  }

  // Record successful send rate-limit counters and daily metrics
  phoneLastSendMs.set(normalizedPhone, nowMs);
  pushSlidingBucket(phoneSendHourBuckets, normalizedPhone, HOUR_MS, nowMs);
  incrementDailyBucket(phoneSendDayBuckets, normalizedPhone, dateIst);
  if (cleanIp) {
    pushSlidingBucket(ipSendHourBuckets, cleanIp, HOUR_MS, nowMs);
    incrementDailyBucket(ipSendDayBuckets, cleanIp, dateIst);
  }
  if (cleanDevice) {
    pushSlidingBucket(deviceSendHourBuckets, cleanDevice, HOUR_MS, nowMs);
    incrementDailyBucket(deviceSendDayBuckets, cleanDevice, dateIst);
  }
  await recordMsg91DailyMetrics({sends: 1}, nowMs);

  return {
    ok: true,
    statusCode: 200,
    flow: 'msg91_sms',
    provider: 'msg91',
    normalizedPhone,
    cooldownSec: MSG91_RESEND_COOLDOWN_SEC,
  };
}

// ---------------------------------------------------------------------------
// Public API 2: Resend OTP (GET /api/v5/otp/retry?mobile=...&retrytype=text)
// ---------------------------------------------------------------------------

export async function resendMsg91Otp(params: {
  phone: string;
  clientIp?: string;
  deviceId?: string | null;
  hostHeader?: string;
  language?: string | null;
  nowMs?: number;
  timeoutMs?: number;
}): Promise<Msg91ResendResult> {
  const nowMs = params.nowMs ?? Date.now();
  const dateIst = getIstDateString(new Date(nowMs));
  const lang = normalizeLanguage(params.language);

  const normalizedPhone = normalizeE164Phone(params.phone);
  if (!normalizedPhone) {
    return {
      ok: false,
      statusCode: 400,
      code: 'invalid_indian_mobile',
      error: getMsg91LocalizedError('invalid_indian_mobile', lang),
    };
  }

  const activeMode = getAuthMode(undefined, params.hostHeader);
  if (activeMode !== 'sms') {
    return {
      ok: true,
      statusCode: 200,
      provider: 'fixed_code',
      normalizedPhone,
      cooldownSec: MSG91_RESEND_COOLDOWN_SEC,
    };
  }

  if (isPhoneInTestPhoneAllowlist(normalizedPhone)) {
    return {
      ok: true,
      statusCode: 200,
      provider: 'static_tester',
      normalizedPhone,
      cooldownSec: MSG91_RESEND_COOLDOWN_SEC,
    };
  }

  const msg91Mobile = toMsg91IndianMobile(normalizedPhone);
  if (!msg91Mobile) {
    await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
    return {
      ok: false,
      statusCode: 400,
      code: 'invalid_indian_mobile',
      error: getMsg91LocalizedError('invalid_indian_mobile', lang),
    };
  }

  // 30-second cooldown before resend
  const lastSend = phoneLastSendMs.get(normalizedPhone);
  if (lastSend && nowMs - lastSend < MSG91_RESEND_COOLDOWN_SEC * 1000) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((MSG91_RESEND_COOLDOWN_SEC * 1000 - (nowMs - lastSend)) / 1000)
    );
    await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
    return {
      ok: false,
      statusCode: 429,
      code: 'otp_cooldown',
      retryAfterSec,
      error: getMsg91LocalizedError('cooldown_active', lang, {retryAfterSec}),
    };
  }

  // Max 3 resends per number per 15 minutes
  const resendCheck = checkSlidingBucket(
    phoneResendWindowBuckets,
    normalizedPhone,
    MSG91_MAX_RESENDS_PER_15M,
    MSG91_RESEND_WINDOW_MS,
    nowMs
  );
  if (!resendCheck.allowed) {
    await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
    return {
      ok: false,
      statusCode: 429,
      code: 'otp_resend_limit',
      retryAfterSec: resendCheck.retryAfterSec,
      error: getMsg91LocalizedError('resend_limit', lang, {
        retryAfterSec: resendCheck.retryAfterSec,
      }),
    };
  }

  // Hourly / daily per-phone, per-IP, per-device limits still apply on resends
  const phoneHour = checkSlidingBucket(
    phoneSendHourBuckets,
    normalizedPhone,
    MSG91_MAX_SENDS_PER_PHONE_PER_HOUR,
    HOUR_MS,
    nowMs
  );
  if (!phoneHour.allowed) {
    await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
    return {
      ok: false,
      statusCode: 429,
      code: 'otp_rate_limited',
      retryAfterSec: phoneHour.retryAfterSec,
      error: getMsg91LocalizedError('phone_hourly_limit', lang, {
        retryAfterSec: phoneHour.retryAfterSec,
      }),
    };
  }

  if (!checkDailyBucket(phoneSendDayBuckets, normalizedPhone, MSG91_MAX_SENDS_PER_PHONE_PER_DAY, dateIst)) {
    await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
    return {
      ok: false,
      statusCode: 429,
      code: 'otp_daily_limit',
      retryAfterSec: 3600,
      error: getMsg91LocalizedError('phone_daily_limit', lang),
    };
  }

  const cleanIp = cleanRateLimitId(params.clientIp, 80);
  if (cleanIp) {
    const ipHour = checkSlidingBucket(
      ipSendHourBuckets,
      cleanIp,
      MSG91_MAX_SENDS_PER_IP_PER_HOUR,
      HOUR_MS,
      nowMs
    );
    if (!ipHour.allowed) {
      await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
      return {
        ok: false,
        statusCode: 429,
        code: 'otp_ip_rate_limited',
        retryAfterSec: ipHour.retryAfterSec,
        error: getMsg91LocalizedError('ip_rate_limit', lang, {retryAfterSec: ipHour.retryAfterSec}),
      };
    }
    if (!checkDailyBucket(ipSendDayBuckets, cleanIp, MSG91_MAX_SENDS_PER_IP_PER_DAY, dateIst)) {
      await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
      return {
        ok: false,
        statusCode: 429,
        code: 'otp_ip_daily_limited',
        retryAfterSec: 3600,
        error: getMsg91LocalizedError('ip_rate_limit', lang),
      };
    }
  }

  const cleanDevice = cleanRateLimitId(params.deviceId, 80);
  if (cleanDevice) {
    const deviceHour = checkSlidingBucket(
      deviceSendHourBuckets,
      cleanDevice,
      MSG91_MAX_SENDS_PER_DEVICE_PER_HOUR,
      HOUR_MS,
      nowMs
    );
    if (!deviceHour.allowed) {
      await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
      return {
        ok: false,
        statusCode: 429,
        code: 'otp_device_rate_limited',
        retryAfterSec: deviceHour.retryAfterSec,
        error: getMsg91LocalizedError('device_rate_limit', lang, {
          retryAfterSec: deviceHour.retryAfterSec,
        }),
      };
    }
    if (
      !checkDailyBucket(
        deviceSendDayBuckets,
        cleanDevice,
        MSG91_MAX_SENDS_PER_DEVICE_PER_DAY,
        dateIst
      )
    ) {
      await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
      return {
        ok: false,
        statusCode: 429,
        code: 'otp_device_daily_limited',
        retryAfterSec: 3600,
        error: getMsg91LocalizedError('device_rate_limit', lang),
      };
    }
  }

  const secrets = readMsg91Secrets();
  if (!secrets) {
    console.warn(
      `[auth][msg91] resend fallback_to_firebase reason=unconfigured phone=${maskPhoneForLogs(normalizedPhone)}`
    );
    await recordMsg91DailyMetrics({fallbacksToFirebase: 1}, nowMs);
    return {
      ok: false,
      statusCode: 200,
      code: 'msg91_unconfigured',
      error: getMsg91LocalizedError('send_fallback_notice', lang),
      fallbackToFirebase: true,
      fallbackReason: 'unconfigured',
    };
  }

  const dailyCap = getMsg91GlobalDailyCap();
  const todayTotal = await getMsg91TodaySendsCount(nowMs);
  if (todayTotal >= dailyCap) {
    console.warn(
      `[auth][msg91] resend fallback_to_firebase reason=daily_cap_reached todayTotal=${todayTotal} cap=${dailyCap} phone=${maskPhoneForLogs(normalizedPhone)}`
    );
    await recordMsg91DailyMetrics({fallbacksToFirebase: 1, capHits: 1}, nowMs);
    return {
      ok: false,
      statusCode: 200,
      code: 'msg91_daily_cap_reached',
      error: getMsg91LocalizedError('send_fallback_notice', lang),
      fallbackToFirebase: true,
      fallbackReason: 'daily_cap_reached',
    };
  }

  const outcome = await callMsg91Http({
    method: 'GET',
    path: '/otp/retry',
    query: {
      mobile: msg91Mobile,
      retrytype: 'text',
    },
    authKey: secrets.authKey,
    timeoutMs: params.timeoutMs,
  });

  if (!outcome.ok) {
    const reason = outcome.timedOut
      ? 'timeout'
      : outcome.networkError
        ? 'network_error'
        : `provider_http_${outcome.httpStatus || 0}`;
    console.warn(
      `[auth][msg91] resend fallback_to_firebase reason=${reason} phone=${maskPhoneForLogs(normalizedPhone)}`
    );
    await recordMsg91DailyMetrics({fallbacksToFirebase: 1}, nowMs);
    return {
      ok: false,
      statusCode: 200,
      code: outcome.timedOut ? 'msg91_timeout' : 'msg91_provider_error',
      error: getMsg91LocalizedError('send_fallback_notice', lang),
      fallbackToFirebase: true,
      fallbackReason: reason,
    };
  }

  phoneLastSendMs.set(normalizedPhone, nowMs);
  pushSlidingBucket(phoneResendWindowBuckets, normalizedPhone, MSG91_RESEND_WINDOW_MS, nowMs);
  pushSlidingBucket(phoneSendHourBuckets, normalizedPhone, HOUR_MS, nowMs);
  incrementDailyBucket(phoneSendDayBuckets, normalizedPhone, dateIst);
  if (cleanIp) {
    pushSlidingBucket(ipSendHourBuckets, cleanIp, HOUR_MS, nowMs);
    incrementDailyBucket(ipSendDayBuckets, cleanIp, dateIst);
  }
  if (cleanDevice) {
    pushSlidingBucket(deviceSendHourBuckets, cleanDevice, HOUR_MS, nowMs);
    incrementDailyBucket(deviceSendDayBuckets, cleanDevice, dateIst);
  }
  await recordMsg91DailyMetrics({resends: 1}, nowMs);

  return {
    ok: true,
    statusCode: 200,
    provider: 'msg91',
    normalizedPhone,
    cooldownSec: MSG91_RESEND_COOLDOWN_SEC,
  };
}

// ---------------------------------------------------------------------------
// Firebase Auth Adapter + Canonical UID Resolution (Zero Duplicate Accounts)
// ---------------------------------------------------------------------------

function getFirebaseAuthAdapter(): Msg91FirebaseAuthAdapter {
  if (customMsg91AuthAdapter) return customMsg91AuthAdapter;
  const auth = getAuth(getAdminApp());
  return {
    getUserByPhoneNumber: async (phoneNumber: string) => {
      try {
        const u = await auth.getUserByPhoneNumber(phoneNumber);
        return {uid: u.uid, phoneNumber: u.phoneNumber};
      } catch (err) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as {code?: unknown}).code || '')
            : '';
        if (code === 'auth/user-not-found') return null;
        throw err;
      }
    },
    getUser: async (uid: string) => {
      try {
        const u = await auth.getUser(uid);
        return {uid: u.uid, phoneNumber: u.phoneNumber};
      } catch {
        return null;
      }
    },
    createUser: async (properties: {phoneNumber: string; uid?: string}) => {
      const u = await auth.createUser(properties);
      return {uid: u.uid};
    },
    createCustomToken: async (uid: string, developerClaims?: Record<string, unknown>) =>
      auth.createCustomToken(uid, developerClaims),
  };
}

// ---------------------------------------------------------------------------
// Public API 3: Verify OTP (GET /api/v5/otp/verify?mobile=...&otp=...) + Sign In
// ---------------------------------------------------------------------------

export async function verifyMsg91OtpAndSignIn(params: {
  phone: string;
  otp: string;
  hostHeader?: string;
  language?: string | null;
  visitorKey?: string | null;
  firstTouch?: unknown;
  lastTouch?: unknown;
  attribution?: unknown;
  cookieHeader?: string | null;
  userAgent?: string | null;
  nowMs?: number;
  timeoutMs?: number;
}): Promise<Msg91VerifyResult> {
  const nowMs = params.nowMs ?? Date.now();
  const lang = normalizeLanguage(params.language);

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
      error:
        eligibility.code === 'shared_test_number_blocked'
          ? eligibility.reason || 'This phone number cannot sign in right now.'
          : getMsg91LocalizedError('invalid_indian_mobile', lang),
    };
  }

  const normalizedPhone = eligibility.normalizedPhone;
  const msg91Mobile = toMsg91IndianMobile(normalizedPhone);
  if (!msg91Mobile) {
    return {
      ok: false,
      statusCode: 400,
      code: 'invalid_indian_mobile',
      error: getMsg91LocalizedError('invalid_indian_mobile', lang),
    };
  }

  // Enforce 15-minute verify lockout after 5 wrong attempts
  const existingLock = phoneVerifyLockouts.get(normalizedPhone);
  if (existingLock && existingLock.lockedUntilMs > nowMs) {
    const retryAfterSec = Math.ceil((existingLock.lockedUntilMs - nowMs) / 1000);
    await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
    return {
      ok: false,
      statusCode: 429,
      code: 'otp_verify_locked',
      retryAfterSec,
      error: getMsg91LocalizedError('verify_locked', lang, {retryAfterSec}),
    };
  }

  const cleanOtp = (params.otp ?? '').trim().replace(/\D/g, '');
  if (!/^\d{6}$/.test(cleanOtp)) {
    return {
      ok: false,
      statusCode: 400,
      code: 'invalid_otp_format',
      error: getMsg91LocalizedError('invalid_otp_format', lang),
    };
  }

  const secrets = readMsg91Secrets();
  if (!secrets) {
    return {
      ok: false,
      statusCode: 502,
      code: 'msg91_unconfigured',
      error: getMsg91LocalizedError('verify_service_error', lang),
    };
  }

  // Call MSG91 SendOTP v5 GET /api/v5/otp/verify (NEVER log cleanOtp or authKey)
  const outcome = await callMsg91Http({
    method: 'GET',
    path: '/otp/verify',
    query: {
      mobile: msg91Mobile,
      otp: cleanOtp,
    },
    authKey: secrets.authKey,
    timeoutMs: params.timeoutMs,
  });

  if (!outcome.ok) {
    await recordMsg91DailyMetrics({verifiesFailed: 1}, nowMs);

    if (outcome.timedOut || outcome.networkError || outcome.httpStatus >= 500) {
      return {
        ok: false,
        statusCode: 502,
        code: outcome.timedOut ? 'msg91_verify_timeout' : 'msg91_verify_unavailable',
        error: getMsg91LocalizedError('verify_service_error', lang),
      };
    }

    const kind = classifyMsg91VerifyFailure(outcome.providerMessage);
    if (kind === 'expired_otp') {
      return {
        ok: false,
        statusCode: 400,
        code: 'otp_expired',
        error: getMsg91LocalizedError('expired_otp', lang),
      };
    }

    if (kind === 'wrong_otp') {
      const prev = phoneVerifyLockouts.get(normalizedPhone);
      const withinWindow = prev && nowMs - prev.windowStartMs <= MSG91_VERIFY_LOCKOUT_MS;
      const failedAttempts = (withinWindow ? prev.failedAttempts : 0) + 1;
      const windowStartMs = withinWindow ? prev.windowStartMs : nowMs;
      const lockedUntilMs =
        failedAttempts >= MSG91_MAX_WRONG_VERIFY_ATTEMPTS ? nowMs + MSG91_VERIFY_LOCKOUT_MS : 0;

      phoneVerifyLockouts.set(normalizedPhone, {
        failedAttempts,
        windowStartMs,
        lockedUntilMs,
      });

      if (lockedUntilMs > nowMs) {
        const retryAfterSec = Math.ceil(MSG91_VERIFY_LOCKOUT_MS / 1000);
        await recordMsg91DailyMetrics({rateLimitBlocks: 1}, nowMs);
        return {
          ok: false,
          statusCode: 429,
          code: 'otp_verify_locked',
          retryAfterSec,
          attemptsRemaining: 0,
          error: getMsg91LocalizedError('verify_locked', lang, {retryAfterSec}),
        };
      }

      return {
        ok: false,
        statusCode: 401,
        code: 'invalid_code',
        attemptsRemaining: Math.max(0, MSG91_MAX_WRONG_VERIFY_ATTEMPTS - failedAttempts),
        error: getMsg91LocalizedError('wrong_otp', lang),
      };
    }

    return {
      ok: false,
      statusCode: 400,
      code: 'msg91_verify_failed',
      error: getMsg91LocalizedError('verify_service_error', lang),
    };
  }

  // Verified! Clear any failed verify counter for this phone and record metric
  phoneVerifyLockouts.delete(normalizedPhone);
  await recordMsg91DailyMetrics({verifiesSucceeded: 1}, nowMs);

  // -------------------------------------------------------------------------
  // Canonical UID Resolution (strictly zero duplicate accounts!)
  // 1. Check existing Firebase Auth user by phone
  // 2. Check existing Firestore user doc by phone / firebaseAuthUid / stableUid / visitorKey
  // 3. Reuse existing canonical UID if found; otherwise create ONE Firebase Auth user
  //    and use its UID for users/{uid}.
  // -------------------------------------------------------------------------
  const authAdapter = getFirebaseAuthAdapter();
  const stableUid = deriveStablePhoneUid(normalizedPhone);
  const nowIso = new Date(nowMs).toISOString();

  const safeVisitorKey =
    typeof params.visitorKey === 'string' &&
    params.visitorKey.trim() &&
    params.visitorKey.trim() !== 'anon'
      ? params.visitorKey.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
      : undefined;

  let existingAuthUser: {uid: string; phoneNumber?: string} | null = null;
  try {
    existingAuthUser = await authAdapter.getUserByPhoneNumber(normalizedPhone);
  } catch {
    // Non-fatal in preview environments without Firebase Auth IAM
    existingAuthUser = null;
  }

  let canonicalUid = existingAuthUser?.uid || stableUid;
  let preservedExistingUser = false;
  let existingData: Record<string, unknown> | null = null;

  try {
    const db = getAdminDb();
    const resolved = await resolveCanonicalUserDocForLogin(db, {
      normalizedPhone,
      firebaseAuthUid: existingAuthUser?.uid ?? null,
      stableUid,
      visitorKey: safeVisitorKey,
    });
    canonicalUid = resolved.canonicalUid;
    preservedExistingUser = resolved.preservedExistingUser;
    existingData = resolved.existingData;
  } catch {
    // Non-fatal: continue with best resolved UID
  }

  // For a brand-new user with no existing Firestore doc and no existing Firebase Auth user,
  // create ONE Firebase Auth user and use its exact UID for Firestore users/{uid}.
  let firebaseAuthUid = existingAuthUser?.uid ?? null;
  if (!preservedExistingUser && !existingAuthUser) {
    try {
      const created = await authAdapter.createUser({phoneNumber: normalizedPhone});
      if (created?.uid) {
        canonicalUid = created.uid;
        firebaseAuthUid = created.uid;
      }
    } catch {
      // If IAM createUser isn't available in preview dev, fall back cleanly to stableUid
      firebaseAuthUid = null;
    }
  } else if (preservedExistingUser && !existingAuthUser && canonicalUid) {
    // Existing Firestore user doc (e.g., from legacy phone login): ensure Firebase Auth user exists for that UID if possible
    try {
      const byUid = authAdapter.getUser ? await authAdapter.getUser(canonicalUid) : null;
      if (byUid?.uid) {
        firebaseAuthUid = byUid.uid;
      } else {
        const created = await authAdapter.createUser({
          uid: canonicalUid,
          phoneNumber: normalizedPhone,
        });
        firebaseAuthUid = created?.uid ?? canonicalUid;
      }
    } catch {
      // Non-fatal: createCustomToken still signs in cleanly under canonicalUid
    }
  }

  // Preserve existing admin/guide roles from both ADMIN_PHONES and Firestore admins/guides docs
  let isAdmin = isPhoneInAdminPhones(normalizedPhone);
  let isGuide = isAdmin;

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

    if (!isAdmin || !isGuide) {
      const [adminSnap, guideSnap] = await Promise.all([
        db.collection('admins').doc(canonicalUid).get().catch(() => null),
        db.collection('guides').doc(canonicalUid).get().catch(() => null),
      ]);
      if (adminSnap?.exists) {
        isAdmin = true;
        isGuide = true;
      } else if (guideSnap?.exists) {
        isGuide = true;
      }
    }

    const attrFields = buildUserAttributionWriteFields({
      existingData,
      firstTouch: reqAttr.firstTouch,
      lastTouch: reqAttr.lastTouch,
      nowIso,
    });

    const userWrite: Record<string, unknown> = {
      uid: canonicalUid,
      phone: normalizedPhone,
      ...(firebaseAuthUid ? {firebaseAuthUid} : {}),
      lastPhoneLoginAt: nowIso,
      lastOtpProvider: 'msg91',
      updatedAt: nowIso,
      ...(safeVisitorKey && !existingData?.visitorKey ? {visitorKey: safeVisitorKey} : {}),
      ...(!existingData?.createdAt ? {createdAt: nowIso} : {}),
      ...attrFields,
    };

    // Write ONLY to the single canonical user doc (never creating a duplicate record)
    await db.collection('users').doc(canonicalUid).set(userWrite, {merge: true});

    if (isAdmin && isPhoneInAdminPhones(normalizedPhone)) {
      await Promise.all([
        db.collection('admins').doc(canonicalUid).set(
          {uid: canonicalUid, phone: normalizedPhone, grantedVia: 'ADMIN_PHONES', updatedAt: nowIso},
          {merge: true}
        ),
        db.collection('guides').doc(canonicalUid).set(
          {uid: canonicalUid, phone: normalizedPhone, grantedVia: 'ADMIN_PHONES', updatedAt: nowIso},
          {merge: true}
        ),
      ]).catch(() => {});
    }
  } catch {
    // Non-fatal: continue issuing tokens for canonicalUid
  }

  // Always issue signed server session token AND mint Firebase custom token for canonicalUid
  const sessionToken = issueBetaSessionToken({
    uid: canonicalUid,
    normalizedPhone,
    isAdmin,
    isGuide,
    authMode: 'msg91_sms',
    nowMs,
  });

  let customToken: string | undefined;
  let sessionMode: 'firebase_custom_token' | 'beta_token' = 'beta_token';
  try {
    const claims: Record<string, unknown> = {
      verified_phone: normalizedPhone,
      phone_number: normalizedPhone,
      auth_mode: 'msg91_sms',
      ...(isAdmin ? {role: 'admin', admin: true, guide: true} : isGuide ? {guide: true} : {}),
    };
    customToken = await authAdapter.createCustomToken(canonicalUid, claims);
    if (customToken) {
      sessionMode = 'firebase_custom_token';
    }
  } catch {
    // Preview environment without IAM signBlob falls back cleanly to signed sessionToken
    customToken = undefined;
    sessionMode = 'beta_token';
  }

  return {
    ok: true,
    statusCode: 200,
    uid: canonicalUid,
    phone: normalizedPhone,
    normalizedPhone,
    preservedExistingUser,
    isNewUser: !preservedExistingUser,
    sessionToken,
    ...(customToken ? {customToken} : {}),
    sessionMode,
    isAdmin,
    isGuide,
    provider: 'msg91',
  };
}

export function isMsg91Enabled(): boolean {
  return isMsg91Configured();
}
