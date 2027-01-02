import crypto from 'crypto';
import type {
  AnalyticsEventName,
  ExitSurveyRecord,
  FunnelEventRecord,
  SurveyEligibilityResponse,
} from '../../src/types/insights.ts';
import {listUserAsks} from '../ask/service.ts';
import {getIstDateString} from '../daily/ist.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';

const surveysMemory = new Map<string, ExitSurveyRecord>();
const funnelEventsMemory = new Map<string, FunnelEventRecord>();
const surveySnoozesMemory = new Map<string, {uid: string; snoozedAt: string; snoozedUntil: string}>();
const SURVEY_LIST_CACHE_TTL_MS = 2 * 60 * 1000;
let surveysListFetchedAt = 0;
let funnelEventsListFetchedAt = 0;

export const SURVEY_SNOOZE_DAYS = 7;

export function computeDaysSince(isoTimestamp: string | null | undefined, now: Date = new Date()): number {
  if (!isoTimestamp) return 0;
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) return 0;
  const diff = now.getTime() - ms;
  if (diff <= 0) return 0;
  return Math.floor(diff / (24 * 60 * 60 * 1000));
}

export async function getSurveySnooze(
  uid: string
): Promise<{uid: string; snoozedAt: string; snoozedUntil: string} | null> {
  const mem = surveySnoozesMemory.get(uid);
  if (mem) return mem;
  try {
    const db = getAdminDb();
    const snap = await db.collection('surveySnoozes').doc(uid).get();
    if (snap.exists) {
      const data = snap.data() as {uid?: string; snoozedAt?: string; snoozedUntil?: string};
      if (typeof data.snoozedUntil === 'string') {
        const rec = {
          uid,
          snoozedAt: typeof data.snoozedAt === 'string' ? data.snoozedAt : data.snoozedUntil,
          snoozedUntil: data.snoozedUntil,
        };
        surveySnoozesMemory.set(uid, rec);
        return rec;
      }
    }
  } catch {
    // Graceful memory fallback
  }
  return null;
}

export async function snoozeExitSurvey(
  uid: string,
  now: Date = new Date(),
  days: number = SURVEY_SNOOZE_DAYS
): Promise<{uid: string; snoozedAt: string; snoozedUntil: string}> {
  const snoozedAt = now.toISOString();
  const snoozedUntil = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
  const rec = {uid, snoozedAt, snoozedUntil};
  surveySnoozesMemory.set(uid, rec);
  try {
    const db = getAdminDb();
    await db.collection('surveySnoozes').doc(uid).set(rec, {merge: false});
    recordFirestoreWriteSuccess();
  } catch (err) {
    handleFirestoreWriteError('surveySnoozes.set', err);
  }
  return rec;
}

export function clearSurveySnoozeMemoryOnlyForTest(): void {
  surveySnoozesMemory.clear();
}

export async function getUserSurvey(uid: string): Promise<ExitSurveyRecord | null> {
  for (const s of surveysMemory.values()) {
    if (s.uid === uid) return s;
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('surveys').where('uid', '==', uid).limit(1).get();
    if (!snap.empty) {
      const docSnap = snap.docs[0];
      const rec = {id: docSnap.id, ...(docSnap.data() as Omit<ExitSurveyRecord, 'id'>)};
      surveysMemory.set(rec.id, rec);
      return rec;
    }
  } catch {
    // Graceful memory fallback
  }
  return null;
}

export async function getSurveyEligibility(
  uid: string,
  signupIso?: string | null,
  now: Date = new Date()
): Promise<SurveyEligibilityResponse> {
  const [existing, asks, snooze] = await Promise.all([
    getUserSurvey(uid),
    listUserAsks(uid),
    getSurveySnooze(uid),
  ]);
  let effectiveSignupIso = signupIso ?? null;

  if (!effectiveSignupIso) {
    try {
      const db = getAdminDb();
      const userSnap = await db.collection('users').doc(uid).get();
      if (userSnap.exists) {
        const data = userSnap.data() as Record<string, unknown>;
        const rawTs = data.testerSince ?? data.createdAt;
        if (typeof rawTs === 'string') {
          effectiveSignupIso = rawTs;
        } else if (rawTs && typeof rawTs === 'object' && 'toDate' in rawTs) {
          effectiveSignupIso = (rawTs as {toDate: () => Date}).toDate().toISOString();
        }
      }
    } catch {
      // ignore
    }
  }

  const daysSinceSignup = computeDaysSince(effectiveSignupIso, now);
  const asksCount = asks.filter((a) => !a.offTopic && !a.safetyIntercepted).length;

  if (existing) {
    return {
      eligible: false,
      alreadySubmitted: true,
      triggerReason: null,
      daysSinceSignup,
      asksCount,
      snoozedUntil: null,
    };
  }

  // At most once per 7 days: respect server-persisted snooze window
  if (snooze && Date.parse(snooze.snoozedUntil) > now.getTime()) {
    return {
      eligible: false,
      alreadySubmitted: false,
      triggerReason: null,
      daysSinceSignup,
      asksCount,
      snoozedUntil: snooze.snoozedUntil,
    };
  }

  // Trigger on Day 3 (daysSinceSignup >= 2 -> calendar day 3 of testing) OR after 5 asks
  if (asksCount >= 5) {
    return {
      eligible: true,
      alreadySubmitted: false,
      triggerReason: 'five_asks',
      daysSinceSignup,
      asksCount,
      snoozedUntil: null,
    };
  }
  if (daysSinceSignup >= 2) {
    return {
      eligible: true,
      alreadySubmitted: false,
      triggerReason: 'day_3',
      daysSinceSignup,
      asksCount,
      snoozedUntil: null,
    };
  }

  return {
    eligible: false,
    alreadySubmitted: false,
    triggerReason: null,
    daysSinceSignup,
    asksCount,
    snoozedUntil: null,
  };
}

export async function submitExitSurvey(input: {
  uid: string;
  nps: number;
  decisionUsefulness?: number;
  /** @deprecated legacy fallback */
  wouldPay499?: 'yes' | 'maybe' | 'no';
  comment?: string;
  mostAccurate?: string;
  whatFeltOff?: string;
  whatsMissing?: string;
  triggerReason?: 'day_3' | 'five_asks' | 'manual';
  now?: Date;
}): Promise<ExitSurveyRecord> {
  const nps = Number(input.nps);
  if (!Number.isInteger(nps) || nps < 0 || nps > 10) {
    throw new Error('NPS score must be an integer between 0 and 10.');
  }

  let usefulness = Number(input.decisionUsefulness);
  if (!Number.isInteger(usefulness) || usefulness < 1 || usefulness > 5) {
    if (input.wouldPay499 === 'yes') usefulness = 5;
    else if (input.wouldPay499 === 'maybe') usefulness = 3;
    else if (input.wouldPay499 === 'no') usefulness = 1;
    else if (input.decisionUsefulness === undefined) {
      // 2-tap simplified survey: derive 1-5 usefulness cleanly from 0-10 NPS when omitted
      usefulness = Math.max(1, Math.min(5, Math.ceil((nps + 1) / 2.2)));
    } else {
      throw new Error('How useful was this for a real decision must be an integer between 1 and 5.');
    }
  }

  const existing = await getUserSurvey(input.uid);
  const nowIso = (input.now ?? new Date()).toISOString();
  const id = existing?.id ?? `srv_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

  const primaryComment = (input.comment ?? input.mostAccurate ?? '').trim().slice(0, 500);
  const record: ExitSurveyRecord = {
    id,
    uid: input.uid,
    nps,
    decisionUsefulness: usefulness,
    mostAccurate: primaryComment,
    whatFeltOff: (input.whatFeltOff ?? '').trim().slice(0, 500),
    whatsMissing: (input.whatsMissing ?? '').trim().slice(0, 500),
    triggerReason: input.triggerReason ?? 'manual',
    createdAt: existing?.createdAt ?? nowIso,
  };

  surveysMemory.set(record.id, record);
  try {
    const db = getAdminDb();
    await db.collection('surveys').doc(record.id).set(record, {merge: false});
    recordFirestoreWriteSuccess();
  } catch (err) {
    handleFirestoreWriteError('surveys.set', err);
  }
  return record;
}

export async function listAllSurveys(): Promise<ExitSurveyRecord[]> {
  const merged = new Map<string, ExitSurveyRecord>();
  for (const s of surveysMemory.values()) {
    merged.set(s.id, s);
  }
  if (surveysListFetchedAt > 0 && Date.now() - surveysListFetchedAt < SURVEY_LIST_CACHE_TTL_MS) {
    return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('surveys').limit(1000).get();
    surveysListFetchedAt = Date.now();
    for (const d of snap.docs) {
      const data = d.data() as ExitSurveyRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      surveysMemory.set(rec.id, rec);
    }
  } catch {
    // memory fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const NON_DEDUPLICATED_EVENTS = new Set<AnalyticsEventName>([
  'onboarding_save_failed',
  'client_error',
  'otp_sent',
  'otp_verified',
  'paywall_view',
  'checkout_started',
  'payment_succeeded',
  'payment_failed',
  'ask_submitted',
  'ask_failed',
  'call_whatsapp_handoff_click',
  'booking_view',
  'details_done',
  'checkout_open',
  'payment_success',
  'pre_booking_whatsapp',
  'post_booking_whatsapp',
]);

export async function recordFunnelEvent(input: {
  event: AnalyticsEventName;
  visitorKey: string;
  uid?: string | null;
  landingPath?: string | null;
  referrerDomain?: string | null;
  fbclid?: string | null;
  gclid?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  inAppBrowser?: string | null;
  deviceType?: 'mobile' | 'tablet' | 'desktop' | 'unknown' | null;
  errorCode?: string | null;
  screen?: string | null;
  httpStatus?: number | null;
  timeToFirstReadingMs?: number | null;
  now?: Date;
}): Promise<FunnelEventRecord> {
  const now = input.now ?? new Date();
  const dateIst = getIstDateString(now);
  const safeVisitor = input.visitorKey.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'anon';
  const safeLandingPath =
    typeof input.landingPath === 'string' && input.landingPath.trim()
      ? (() => {
          const stripped = input.landingPath
            .split('?')[0]
            .split('#')[0]
            .trim()
            .replace(/\/{2,}/g, '/')
            .replace(/[^a-zA-Z0-9/_-]/g, '')
            .replace(/\/+$/, '');
          if (!stripped) return '/';
          return (stripped.startsWith('/') ? stripped : `/${stripped}`).slice(0, 100);
        })()
      : null;
  const safeReferrerDomain =
    typeof input.referrerDomain === 'string' && input.referrerDomain.trim()
      ? input.referrerDomain
          .trim()
          .toLowerCase()
          .replace(/^www\./, '')
          .replace(/[^a-z0-9.-]/g, '')
          .slice(0, 80) || 'direct'
      : null;
  const sanitizeCampaignVal = (raw?: string | null, maxLen = 100): string | null => {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/\S+@\S+\.\S+/.test(trimmed) || /\+?\d[\d\s-]{8,}/.test(trimmed)) return null;
    const clean = trimmed.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, maxLen);
    return clean || null;
  };
  const safeFbclid = sanitizeCampaignVal(input.fbclid, 120);
  const safeGclid = sanitizeCampaignVal(input.gclid, 120);
  const safeUtmSource = sanitizeCampaignVal(input.utmSource, 80);
  const safeUtmMedium = sanitizeCampaignVal(input.utmMedium, 80);
  const safeUtmCampaign = sanitizeCampaignVal(input.utmCampaign, 100);
  const safeUtmContent = sanitizeCampaignVal(input.utmContent, 100);
  const safeUtmTerm = sanitizeCampaignVal(input.utmTerm, 100);
  const safeInAppBrowser =
    input.inAppBrowser === 'instagram' ||
    input.inAppBrowser === 'facebook' ||
    input.inAppBrowser === 'whatsapp'
      ? input.inAppBrowser
      : null;
  const safeDeviceType: 'mobile' | 'tablet' | 'desktop' | 'unknown' | null =
    input.deviceType === 'mobile' ||
    input.deviceType === 'tablet' ||
    input.deviceType === 'desktop' ||
    input.deviceType === 'unknown'
      ? input.deviceType
      : null;

  const isUniquePerOccurrence = NON_DEDUPLICATED_EVENTS.has(input.event);
  const id = isUniquePerOccurrence
    ? `${input.event}_${dateIst}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`
    : `${input.event}_${safeVisitor}_${dateIst}`;

  if (!isUniquePerOccurrence) {
    const existing = funnelEventsMemory.get(id);
    if (existing) {
      const needsUid = Boolean(input.uid && !existing.uid);
      const needsLanding = Boolean(safeLandingPath && !existing.landingPath);
      const needsRef = Boolean(safeReferrerDomain && !existing.referrerDomain);
      const needsCampaign = Boolean(
        (safeFbclid && !existing.fbclid) ||
          (safeGclid && !existing.gclid) ||
          (safeUtmSource && !existing.utmSource) ||
          (safeUtmMedium && !existing.utmMedium) ||
          (safeUtmCampaign && !existing.utmCampaign) ||
          (safeUtmContent && !existing.utmContent) ||
          (safeUtmTerm && !existing.utmTerm) ||
          (safeInAppBrowser && !existing.inAppBrowser) ||
          (safeDeviceType && !existing.deviceType)
      );
      if (needsUid || needsLanding || needsRef || needsCampaign) {
        const updated: FunnelEventRecord = {
          ...existing,
          ...(needsUid ? {uid: input.uid ?? null} : {}),
          ...(needsLanding ? {landingPath: safeLandingPath} : {}),
          ...(needsRef ? {referrerDomain: safeReferrerDomain} : {}),
          ...(safeFbclid && !existing.fbclid ? {fbclid: safeFbclid} : {}),
          ...(safeGclid && !existing.gclid ? {gclid: safeGclid} : {}),
          ...(safeUtmSource && !existing.utmSource ? {utmSource: safeUtmSource} : {}),
          ...(safeUtmMedium && !existing.utmMedium ? {utmMedium: safeUtmMedium} : {}),
          ...(safeUtmCampaign && !existing.utmCampaign ? {utmCampaign: safeUtmCampaign} : {}),
          ...(safeUtmContent && !existing.utmContent ? {utmContent: safeUtmContent} : {}),
          ...(safeUtmTerm && !existing.utmTerm ? {utmTerm: safeUtmTerm} : {}),
          ...(safeInAppBrowser && !existing.inAppBrowser ? {inAppBrowser: safeInAppBrowser} : {}),
          ...(safeDeviceType && !existing.deviceType ? {deviceType: safeDeviceType} : {}),
          ...(typeof input.timeToFirstReadingMs === 'number' && !existing.timeToFirstReadingMs
            ? {timeToFirstReadingMs: input.timeToFirstReadingMs}
            : {}),
        };
        funnelEventsMemory.set(id, updated);
        try {
          const db = getAdminDb();
          await db.collection('analyticsEvents').doc(id).set(updated, {merge: true});
        } catch {
          // best effort
        }
        return updated;
      }
      return existing;
    }
  }

  const safeTtfMs =
    typeof input.timeToFirstReadingMs === 'number' &&
    Number.isFinite(input.timeToFirstReadingMs) &&
    input.timeToFirstReadingMs >= 0
      ? Math.min(3_600_000, Math.round(input.timeToFirstReadingMs))
      : null;

  const record: FunnelEventRecord = {
    id,
    event: input.event,
    visitorKey: safeVisitor,
    uid: input.uid ?? null,
    ...(safeLandingPath ? {landingPath: safeLandingPath} : {}),
    ...(safeReferrerDomain ? {referrerDomain: safeReferrerDomain} : {}),
    ...(safeFbclid ? {fbclid: safeFbclid} : {}),
    ...(safeGclid ? {gclid: safeGclid} : {}),
    ...(safeUtmSource ? {utmSource: safeUtmSource} : {}),
    ...(safeUtmMedium ? {utmMedium: safeUtmMedium} : {}),
    ...(safeUtmCampaign ? {utmCampaign: safeUtmCampaign} : {}),
    ...(safeUtmContent ? {utmContent: safeUtmContent} : {}),
    ...(safeUtmTerm ? {utmTerm: safeUtmTerm} : {}),
    ...(safeInAppBrowser ? {inAppBrowser: safeInAppBrowser} : {}),
    ...(safeDeviceType ? {deviceType: safeDeviceType} : {}),
    ...(input.errorCode ? {errorCode: input.errorCode.slice(0, 64)} : {}),
    ...(input.screen ? {screen: input.screen.slice(0, 40)} : {}),
    ...(typeof input.httpStatus === 'number' ? {httpStatus: input.httpStatus} : {}),
    ...(safeTtfMs !== null ? {timeToFirstReadingMs: safeTtfMs} : {}),
    dateIst,
    createdAt: now.toISOString(),
  };

  funnelEventsMemory.set(id, record);
  try {
    const db = getAdminDb();
    await db.collection('analyticsEvents').doc(id).set(record, {merge: true});
    recordFirestoreWriteSuccess();

    // Stamp first-touch attribution on users/{uid} once if absent (never overwrites existing attribution)
    if (
      input.uid &&
      (safeLandingPath ||
        safeReferrerDomain ||
        safeFbclid ||
        safeGclid ||
        safeUtmSource ||
        safeUtmCampaign ||
        safeInAppBrowser)
    ) {
      const userRef = db.collection('users').doc(input.uid);
      const userSnap = await userRef.get().catch(() => null);
      if (userSnap && userSnap.exists) {
        const userData = (userSnap.data() ?? {}) as Record<string, unknown>;
        if (!userData.attribution && !userData.firstTouchAttribution) {
          const attrPayload = {
            ...(safeLandingPath ? {landingPath: safeLandingPath} : {}),
            ...(safeReferrerDomain ? {referrerDomain: safeReferrerDomain} : {}),
            ...(safeFbclid ? {fbclid: safeFbclid} : {}),
            ...(safeGclid ? {gclid: safeGclid} : {}),
            ...(safeUtmSource ? {utmSource: safeUtmSource} : {}),
            ...(safeUtmMedium ? {utmMedium: safeUtmMedium} : {}),
            ...(safeUtmCampaign ? {utmCampaign: safeUtmCampaign} : {}),
            ...(safeUtmContent ? {utmContent: safeUtmContent} : {}),
            ...(safeUtmTerm ? {utmTerm: safeUtmTerm} : {}),
            ...(safeInAppBrowser ? {inAppBrowser: safeInAppBrowser} : {}),
            capturedAt: now.toISOString(),
          };
          await userRef
            .set(
              {
                attribution: attrPayload,
                firstTouchAttribution: attrPayload,
              },
              {merge: true}
            )
            .catch(() => {});
        }
      }
    }
  } catch (err) {
    handleFirestoreWriteError('analyticsEvents.set', err);
  }
  return record;
}

export const recordAnalyticsEvent = recordFunnelEvent;

export async function listAllFunnelEvents(): Promise<FunnelEventRecord[]> {
  const merged = new Map<string, FunnelEventRecord>();
  for (const ev of funnelEventsMemory.values()) {
    merged.set(ev.id, ev);
  }
  if (
    funnelEventsListFetchedAt > 0 &&
    Date.now() - funnelEventsListFetchedAt < SURVEY_LIST_CACHE_TTL_MS
  ) {
    return Array.from(merged.values());
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('analyticsEvents').limit(1000).get();
    funnelEventsListFetchedAt = Date.now();
    for (const d of snap.docs) {
      const data = d.data() as FunnelEventRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      funnelEventsMemory.set(rec.id, rec);
    }
  } catch {
    // memory fallback
  }
  return Array.from(merged.values());
}

export async function deleteUserSurveysAndEvents(uid: string): Promise<void> {
  for (const [id, rec] of surveysMemory.entries()) {
    if (rec.uid === uid) surveysMemory.delete(id);
  }
  for (const [id, ev] of funnelEventsMemory.entries()) {
    if (ev.uid === uid) funnelEventsMemory.delete(id);
  }
  surveySnoozesMemory.delete(uid);
  surveysListFetchedAt = 0;
  funnelEventsListFetchedAt = 0;
  try {
    const db = getAdminDb();
    const [sSnap, eSnap] = await Promise.all([
      db.collection('surveys').where('uid', '==', uid).get(),
      db.collection('analyticsEvents').where('uid', '==', uid).get(),
    ]);
    for (const d of sSnap.docs) await d.ref.delete();
    for (const d of eSnap.docs) await d.ref.delete();
    await db.collection('surveySnoozes').doc(uid).delete();
  } catch {
    // Best-effort cleanup
  }
}

export function resetSurveysMemoryForTest(): void {
  surveysMemory.clear();
  funnelEventsMemory.clear();
  surveySnoozesMemory.clear();
  surveysListFetchedAt = 0;
  funnelEventsListFetchedAt = 0;
}
