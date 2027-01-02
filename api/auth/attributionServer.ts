import type {Firestore} from 'firebase-admin/firestore';
import {
  detectInAppBrowserFromUserAgent,
  FIRST_TOUCH_COOKIE_NAME,
  hasAttributionData,
  LAST_TOUCH_COOKIE_NAME,
  parseAttributionCookieFromHeader,
  pickBestAttribution,
  sanitizeAttributionPayload,
  scoreAttributionRichness,
  type SourceAttributionInput,
} from '../../config/sourceAttribution.ts';
import {normalizeE164Phone} from '../firebaseAdmin.ts';

export interface RequestAttributionPair {
  firstTouch: SourceAttributionInput | null;
  lastTouch: SourceAttributionInput | null;
}

function readHeaderValue(
  headers: Record<string, string | string[] | undefined> | undefined,
  key: string
): string {
  if (!headers) return '';
  const val = headers[key] ?? headers[key.toLowerCase()];
  if (Array.isArray(val)) return String(val[0] ?? '').trim();
  return typeof val === 'string' ? val.trim() : '';
}

/**
 * Extracts sanitized first-touch and last-touch attribution from a request body,
 * falling back to first-party cookies (`divyantar_ft_attr_v1`, `divyantar_lt_attr_v1`)
 * and in-app browser User-Agent signature (`Instagram`, `FBAN`, `FBAV`, `FB_IAB`, `WhatsApp`).
 * Never stores raw User-Agent strings or PII.
 */
export function extractRequestAttribution(params: {
  body?: Record<string, unknown> | null;
  cookieHeader?: string | null;
  userAgent?: string | null;
  headers?: Record<string, string | string[] | undefined>;
}): RequestAttributionPair {
  const body = params.body && typeof params.body === 'object' ? params.body : {};
  const cookieHeader = params.cookieHeader ?? readHeaderValue(params.headers, 'cookie');
  const userAgent = params.userAgent ?? readHeaderValue(params.headers, 'user-agent');

  const bodyFirst = sanitizeAttributionPayload(
    body.firstTouch ?? body.firstTouchAttribution ?? body.attribution ?? null,
    userAgent
  );
  const bodyLast = sanitizeAttributionPayload(
    body.lastTouch ?? body.lastTouchAttribution ?? null,
    userAgent
  );
  const cookieFirst = parseAttributionCookieFromHeader(
    cookieHeader,
    FIRST_TOUCH_COOKIE_NAME,
    userAgent
  );
  const cookieLast = parseAttributionCookieFromHeader(
    cookieHeader,
    LAST_TOUCH_COOKIE_NAME,
    userAgent
  );

  // Also check top-level flat fields (e.g. from /api/analytics/event)
  const flatBody = sanitizeAttributionPayload(body, userAgent);

  // First-touch priority: first-party cookie or body firstTouch (pick richer if one is bare), then flatBody
  const firstCandidates = [cookieFirst, bodyFirst, flatBody].filter(
    (c): c is SourceAttributionInput => Boolean(c && hasAttributionData(c))
  );
  let firstTouch: SourceAttributionInput | null = null;
  if (firstCandidates.length > 0) {
    // Prefer explicit firstTouch from body/cookie; backfill missing fields from siblings
    firstTouch = pickBestAttribution(firstCandidates);
  } else {
    const uaSig = detectInAppBrowserFromUserAgent(userAgent);
    if (uaSig) {
      firstTouch = {inAppBrowser: uaSig};
    }
  }

  const lastCandidates = [bodyLast, cookieLast, firstTouch].filter(
    (c): c is SourceAttributionInput => Boolean(c && hasAttributionData(c))
  );
  const lastTouch = lastCandidates.length > 0 ? lastCandidates[0] : firstTouch;

  return {firstTouch, lastTouch};
}

export function extractExistingAttributionFromUserDoc(
  data?: Record<string, unknown> | null
): SourceAttributionInput | null {
  if (!data || typeof data !== 'object') return null;
  const firstNested =
    data.firstTouchAttribution && typeof data.firstTouchAttribution === 'object'
      ? sanitizeAttributionPayload(data.firstTouchAttribution)
      : null;
  const legacyNested =
    data.attribution && typeof data.attribution === 'object'
      ? sanitizeAttributionPayload(data.attribution)
      : null;
  const flat = sanitizeAttributionPayload(data);
  return pickBestAttribution([firstNested, legacyNested, flat]);
}

/**
 * Builds merge-safe Firestore user fields for first-touch (write-once, never overwritten)
 * and last-touch (updated when a new touch arrives).
 */
export function buildUserAttributionWriteFields(params: {
  existingData?: Record<string, unknown> | null;
  firstTouch?: SourceAttributionInput | null;
  lastTouch?: SourceAttributionInput | null;
  nowIso?: string;
}): Record<string, unknown> {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const out: Record<string, unknown> = {};

  const existingFirst = extractExistingAttributionFromUserDoc(params.existingData);
  const incomingFirst = params.firstTouch && hasAttributionData(params.firstTouch)
    ? {
        ...params.firstTouch,
        capturedAt: params.firstTouch.capturedAt || nowIso,
      }
    : null;

  // Strictly write-once for first-touch attribution unless absent on the user doc
  if (!existingFirst && incomingFirst) {
    out.attribution = incomingFirst;
    out.firstTouchAttribution = incomingFirst;
  } else if (existingFirst && !params.existingData?.firstTouchAttribution) {
    // Keep existing first-touch mirrored without overwriting it
    out.firstTouchAttribution = existingFirst;
  }

  const incomingLast =
    params.lastTouch && hasAttributionData(params.lastTouch)
      ? {
          ...params.lastTouch,
          capturedAt: params.lastTouch.capturedAt || nowIso,
        }
      : incomingFirst;

  if (incomingLast) {
    out.lastTouchAttribution = incomingLast;
  }

  return out;
}

export interface CanonicalUserResolution {
  canonicalUid: string;
  existingData: Record<string, unknown> | null;
  preservedExistingUser: boolean;
  matchedDocsCount: number;
}

function scoreExistingUserDoc(
  uid: string,
  data: Record<string, unknown>,
  preferredUids: {firebaseAuthUid?: string; stableUid?: string}
): number {
  let score = 0;
  if (data.onboardingCompleted === true) score += 100;
  if (typeof data.name === 'string' && data.name.trim()) score += 40;
  if (typeof data.birthDate === 'string' && data.birthDate.trim()) score += 40;
  if (data.consent && typeof data.consent === 'object') score += 20;
  const attr = extractExistingAttributionFromUserDoc(data);
  if (attr) score += 15 + Math.min(35, scoreAttributionRichness(attr));
  if (typeof data.createdAt === 'string' && data.createdAt.trim()) score += 10;
  if (preferredUids.firebaseAuthUid && uid === preferredUids.firebaseAuthUid) score += 5;
  if (preferredUids.stableUid && uid === preferredUids.stableUid) score += 3;
  return score;
}

/**
 * Resolves the SINGLE canonical user document for a phone number (or visitorKey)
 * across existing Firestore records, strictly READ-ONLY.
 *
 * - If one or more existing user docs match the phone, attaches to the richest primary doc
 *   (never creating a second duplicate record).
 * - If no existing user doc matches, returns `firebaseAuthUid` (when provided, so Firebase Auth
 *   UID matches Firestore UID with zero mismatch) or `stableUid`.
 */
export async function resolveCanonicalUserDocForLogin(
  db: Firestore,
  params: {
    normalizedPhone: string;
    firebaseAuthUid?: string | null;
    stableUid: string;
    visitorKey?: string | null;
  }
): Promise<CanonicalUserResolution> {
  const normalizedPhone = normalizeE164Phone(params.normalizedPhone) ?? params.normalizedPhone;
  const firebaseAuthUid =
    typeof params.firebaseAuthUid === 'string' && params.firebaseAuthUid.trim()
      ? params.firebaseAuthUid.trim()
      : undefined;
  const stableUid = params.stableUid.trim();
  const safeVisitorKey =
    typeof params.visitorKey === 'string' && params.visitorKey.trim() && params.visitorKey.trim() !== 'anon'
      ? params.visitorKey.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
      : undefined;

  const [fbSnap, stableSnap, byPhoneSnap, byPhoneNumSnap, byVisitorSnap] = await Promise.all([
    firebaseAuthUid
      ? db.collection('users').doc(firebaseAuthUid).get().catch(() => null)
      : Promise.resolve(null),
    stableUid && stableUid !== firebaseAuthUid
      ? db.collection('users').doc(stableUid).get().catch(() => null)
      : Promise.resolve(null),
    db
      .collection('users')
      .where('phone', '==', normalizedPhone)
      .limit(10)
      .get()
      .catch(() => null),
    db
      .collection('users')
      .where('phoneNumber', '==', normalizedPhone)
      .limit(5)
      .get()
      .catch(() => null),
    safeVisitorKey
      ? db
          .collection('users')
          .where('visitorKey', '==', safeVisitorKey)
          .limit(3)
          .get()
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  const candidates = new Map<string, Record<string, unknown>>();

  const addIfMatchesPhoneOrUnclaimed = (
    id: string,
    data: Record<string, unknown>,
    allowUnclaimedPhone = false
  ) => {
    const rawPhone =
      typeof data.phone === 'string'
        ? data.phone
        : typeof data.phoneNumber === 'string'
          ? data.phoneNumber
          : '';
    const docPhone = normalizeE164Phone(rawPhone);
    if (docPhone && docPhone !== normalizedPhone) {
      return; // Never attach to a different person's phone doc!
    }
    if (!docPhone && !allowUnclaimedPhone) {
      return;
    }
    candidates.set(id, data);
  };

  if (fbSnap?.exists) {
    addIfMatchesPhoneOrUnclaimed(fbSnap.id, (fbSnap.data() ?? {}) as Record<string, unknown>, true);
  }
  if (stableSnap?.exists) {
    addIfMatchesPhoneOrUnclaimed(
      stableSnap.id,
      (stableSnap.data() ?? {}) as Record<string, unknown>,
      true
    );
  }
  if (byPhoneSnap && !byPhoneSnap.empty) {
    for (const d of byPhoneSnap.docs) {
      addIfMatchesPhoneOrUnclaimed(d.id, (d.data() ?? {}) as Record<string, unknown>, false);
    }
  }
  if (byPhoneNumSnap && !byPhoneNumSnap.empty) {
    for (const d of byPhoneNumSnap.docs) {
      addIfMatchesPhoneOrUnclaimed(d.id, (d.data() ?? {}) as Record<string, unknown>, false);
    }
  }
  // Attach to an unclaimed visitor doc ONLY if no phone-matched doc exists yet
  if (candidates.size === 0 && byVisitorSnap && !byVisitorSnap.empty) {
    for (const d of byVisitorSnap.docs) {
      addIfMatchesPhoneOrUnclaimed(d.id, (d.data() ?? {}) as Record<string, unknown>, true);
    }
  }

  if (candidates.size === 0) {
    // Brand-new user: use Firebase Auth UID directly when available so Firebase Auth UID === Firestore doc UID
    // (eliminating the ph_<hash> vs firebaseAuthUid duplicate-record split forever).
    return {
      canonicalUid: firebaseAuthUid || stableUid,
      existingData: null,
      preservedExistingUser: false,
      matchedDocsCount: 0,
    };
  }

  // Pick the richest existing doc as canonical (tie-breaking on earliest createdAt)
  const ranked = Array.from(candidates.entries()).sort(([uidA, dataA], [uidB, dataB]) => {
    const scoreDiff =
      scoreExistingUserDoc(uidB, dataB, {firebaseAuthUid, stableUid}) -
      scoreExistingUserDoc(uidA, dataA, {firebaseAuthUid, stableUid});
    if (scoreDiff !== 0) return scoreDiff;
    const ca = typeof dataA.createdAt === 'string' ? dataA.createdAt : '9999';
    const cb = typeof dataB.createdAt === 'string' ? dataB.createdAt : '9999';
    return ca.localeCompare(cb) || uidA.localeCompare(uidB);
  });

  const [canonicalUid, existingData] = ranked[0];
  return {
    canonicalUid,
    existingData,
    preservedExistingUser: true,
    matchedDocsCount: candidates.size,
  };
}
