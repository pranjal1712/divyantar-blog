import crypto from 'crypto';
import {DateTime} from 'luxon';
import {getMessaging} from 'firebase-admin/messaging';
import type {
  InAppReminderBanner,
  NotificationPreferences,
  PushLogRecord,
  PushNotificationCategory,
} from '../../src/types/compass.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import type {FcmTokenRecord, PushConfigResponse} from '../../src/types/ops.ts';
import {getAllCallRequestsRaw} from '../calls/service.ts';
import {resolveUserChart} from '../chart/resolveUserChart.ts';
import {getContentBundle} from '../content/store.ts';
import {getIstDateString} from '../daily/ist.ts';
import {getOrCreateDailyPayload} from '../daily/payloadService.ts';
import {getIstWeekKey} from '../disha/service.ts';
import {getAdminApp, getAdminDb} from '../firebaseAdmin.ts';
import {DAILY_NOTE_PUSH_BY_LANG, normalizeLanguage} from '../guidance/language.ts';
import {
  getShortMomentPushName,
  listMomentsDueForFollowUp,
  markMomentFollowUpPushSent,
} from '../moments/service.ts';
import {getUserProfileAdmin} from '../onboarding/service.ts';
import {getOrRebuildPersonalContext, listAllWeeklyCheckIns} from '../personalContext/service.ts';
import {isWindowFutureInIst} from '../../src/lib/istTime.ts';
import {listAllPlans, listAllPlanWeeks} from '../plans/service.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {containsPastTodayTimeRecommendation} from '../timing/futureIst.ts';

interface StoredFcmTokenRecord extends FcmTokenRecord {
  language?: LanguageCode;
}

export type PushNotificationType =
  | 'dailyNote'
  | 'weeklyCheckIn'
  | 'guideCallUpdates'
  | 'windowOpeningAlerts'
  | 'trackRecordFollowUp';

const fcmTokensMemoryStore = new Map<string, StoredFcmTokenRecord>();
const notificationPrefsMemoryStore = new Map<string, NotificationPreferences>();
const pushLogsMemoryStore = new Map<string, PushLogRecord>();

export const DAILY_NOTE_PUSH_TITLE = DAILY_NOTE_PUSH_BY_LANG.en.title;
export const DAILY_NOTE_PUSH_BODY = DAILY_NOTE_PUSH_BY_LANG.en.body;

export const QUIET_HOURS_START_IST = 21; // 9:00 PM IST
export const QUIET_HOURS_END_IST = 8; // 8:00 AM IST
export const MAX_PUSHES_PER_USER_PER_DAY = 2;

/**
 * Returns true if the given timestamp falls inside IST quiet hours: 9:00 PM – 8:00 AM IST.
 * No Web Push notifications are dispatched during quiet hours.
 */
export function isWithinIstQuietHours(now: Date = new Date()): boolean {
  const ist = DateTime.fromJSDate(now, {zone: 'utc'}).setZone('Asia/Kolkata');
  const hour = ist.hour;
  return hour >= QUIET_HOURS_START_IST || hour < QUIET_HOURS_END_IST;
}

/**
 * Returns IST day of week in JS convention: 0 = Sun, 1 = Mon, ..., 6 = Sat.
 */
export function getIstDayOfWeek(now: Date = new Date()): number {
  const ist = DateTime.fromJSDate(now, {zone: 'utc'}).setZone('Asia/Kolkata');
  // Luxon weekday: 1 = Mon .. 7 = Sun
  return ist.weekday % 7;
}

export function buildDefaultNotificationPreferences(uid: string): NotificationPreferences {
  return {
    uid,
    dailyNote: true,
    weeklyCheckIn: false,
    guideCallUpdates: true,
    windowOpeningAlerts: true,
    trackRecordFollowUp: false,
    checkInDayOfWeek: 0, // Sunday IST by default
    quietHoursStartIst: '21:00',
    quietHoursEndIst: '08:00',
    updatedAt: new Date().toISOString(),
  };
}

export async function getUserNotificationPreferences(
  uid: string
): Promise<NotificationPreferences> {
  const mem = notificationPrefsMemoryStore.get(uid);
  if (mem) return mem;
  try {
    const db = getAdminDb();
    const snap = await db.collection('notificationPrefs').doc(uid).get();
    if (snap.exists) {
      const data = snap.data() as Partial<NotificationPreferences>;
      const merged: NotificationPreferences = {
        ...buildDefaultNotificationPreferences(uid),
        ...data,
        uid,
        trackRecordFollowUp:
          typeof data.trackRecordFollowUp === 'boolean' ? data.trackRecordFollowUp : true,
        checkInDayOfWeek:
          typeof data.checkInDayOfWeek === 'number' &&
          Number.isInteger(data.checkInDayOfWeek) &&
          data.checkInDayOfWeek >= 0 &&
          data.checkInDayOfWeek <= 6
            ? data.checkInDayOfWeek
            : 0,
        quietHoursStartIst: '21:00',
        quietHoursEndIst: '08:00',
      };
      notificationPrefsMemoryStore.set(uid, merged);
      return merged;
    }
  } catch {
    // Graceful fallback to default preferences
  }
  return buildDefaultNotificationPreferences(uid);
}

export async function saveUserNotificationPreferences(
  uid: string,
  patch: Partial<
    Pick<
      NotificationPreferences,
      | 'dailyNote'
      | 'weeklyCheckIn'
      | 'guideCallUpdates'
      | 'windowOpeningAlerts'
      | 'trackRecordFollowUp'
      | 'checkInDayOfWeek'
    >
  >
): Promise<{preferences: NotificationPreferences; persistedToFirestore: boolean}> {
  const existing = await getUserNotificationPreferences(uid);
  const nextDay =
    typeof patch.checkInDayOfWeek === 'number' &&
    Number.isInteger(patch.checkInDayOfWeek) &&
    patch.checkInDayOfWeek >= 0 &&
    patch.checkInDayOfWeek <= 6
      ? patch.checkInDayOfWeek
      : existing.checkInDayOfWeek ?? 0;

  const updated: NotificationPreferences = {
    ...existing,
    dailyNote: typeof patch.dailyNote === 'boolean' ? patch.dailyNote : existing.dailyNote,
    weeklyCheckIn:
      typeof patch.weeklyCheckIn === 'boolean' ? patch.weeklyCheckIn : existing.weeklyCheckIn,
    guideCallUpdates:
      typeof patch.guideCallUpdates === 'boolean'
        ? patch.guideCallUpdates
        : existing.guideCallUpdates,
    windowOpeningAlerts:
      typeof patch.windowOpeningAlerts === 'boolean'
        ? patch.windowOpeningAlerts
        : existing.windowOpeningAlerts,
    trackRecordFollowUp:
      typeof patch.trackRecordFollowUp === 'boolean'
        ? patch.trackRecordFollowUp
        : existing.trackRecordFollowUp ?? true,
    checkInDayOfWeek: nextDay,
    quietHoursStartIst: '21:00',
    quietHoursEndIst: '08:00',
    updatedAt: new Date().toISOString(),
  };

  notificationPrefsMemoryStore.set(uid, updated);

  let persistedToFirestore = false;
  try {
    const db = getAdminDb();
    await db.collection('notificationPrefs').doc(uid).set(updated, {merge: true});
    recordFirestoreWriteSuccess();
    persistedToFirestore = true;
  } catch (err) {
    handleFirestoreWriteError('notificationPrefs.set', err);
  }
  return {preferences: updated, persistedToFirestore};
}

export async function deleteUserNotificationPreferences(uid: string): Promise<void> {
  notificationPrefsMemoryStore.delete(uid);
  try {
    const db = getAdminDb();
    await db.collection('notificationPrefs').doc(uid).delete();
  } catch {
    // Best-effort cleanup
  }
}

// =========================================================================
// Push Logs (pushLogs/{logId}) — Tracks sends, daily caps, and opens
// =========================================================================

async function persistPushLog(log: PushLogRecord): Promise<void> {
  pushLogsMemoryStore.set(log.id, log);
  try {
    const db = getAdminDb();
    await db.collection('pushLogs').doc(log.id).set(log, {merge: false});
    recordFirestoreWriteSuccess();
  } catch (err) {
    handleFirestoreWriteError('pushLogs.set', err);
  }
}

export async function listUserPushLogs(uid: string): Promise<PushLogRecord[]> {
  const merged = new Map<string, PushLogRecord>();
  for (const log of pushLogsMemoryStore.values()) {
    if (log.uid === uid) merged.set(log.id, log);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('pushLogs').where('uid', '==', uid).get();
    for (const d of snap.docs) {
      const data = d.data() as PushLogRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      pushLogsMemoryStore.set(rec.id, rec);
    }
  } catch {
    // memory mirror fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.sentAt.localeCompare(a.sentAt));
}

export async function listAllPushLogs(): Promise<PushLogRecord[]> {
  const merged = new Map<string, PushLogRecord>();
  for (const log of pushLogsMemoryStore.values()) merged.set(log.id, log);
  try {
    const db = getAdminDb();
    const snap = await db.collection('pushLogs').get();
    for (const d of snap.docs) {
      const data = d.data() as PushLogRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      pushLogsMemoryStore.set(rec.id, rec);
    }
  } catch {
    // memory fallback
  }
  return Array.from(merged.values());
}

export async function deleteUserPushLogs(uid: string): Promise<void> {
  for (const [id, log] of pushLogsMemoryStore.entries()) {
    if (log.uid === uid) pushLogsMemoryStore.delete(id);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('pushLogs').where('uid', '==', uid).get();
    for (const d of snap.docs) await d.ref.delete();
  } catch {
    // Best-effort cleanup
  }
}

export async function recordPushOpen(
  uid: string,
  notificationId: string,
  now: Date = new Date()
): Promise<{recorded: boolean; log: PushLogRecord | null}> {
  const cleanId = (notificationId ?? '').trim().slice(0, 80);
  if (!cleanId) return {recorded: false, log: null};

  const userLogs = await listUserPushLogs(uid);
  const target = userLogs.find((l) => l.id === cleanId) ?? null;
  if (!target) {
    return {recorded: false, log: null};
  }
  if (target.openedAt) {
    return {recorded: true, log: target};
  }
  const updated: PushLogRecord = {
    ...target,
    openedAt: now.toISOString(),
  };
  await persistPushLog(updated);
  return {recorded: true, log: updated};
}

export function buildPushDeepLink(
  type: PushNotificationCategory,
  logId: string,
  options?: {weekNumber?: number; momentId?: string}
): string {
  const n = encodeURIComponent(logId);
  switch (type) {
    case 'daily_note':
      return `/?overlay=today&n=${n}`;
    case 'weekly_checkin_due':
    case 'weekly_checkin_overdue':
      return `/?overlay=checkin&n=${n}`;
    case 'track_record_followup':
      return `/?overlay=checkin&focus=track&n=${n}`;
    case 'window_opens_tomorrow':
      return options?.weekNumber
        ? `/disha?week=${options.weekNumber}&n=${n}`
        : `/disha?n=${n}`;
    case 'guide_call_update':
      return `/?tab=guide&n=${n}`;
    case 'moment_followup':
      return options?.momentId
        ? `/?moment=${encodeURIComponent(options.momentId)}&followup=1&n=${n}`
        : `/?followup=1&n=${n}`;
    default:
      return `/?n=${n}`;
  }
}

function mapCategoryToPrefKey(category: PushNotificationCategory): PushNotificationType {
  switch (category) {
    case 'daily_note':
    case 'moment_followup':
      return 'dailyNote';
    case 'weekly_checkin_due':
    case 'weekly_checkin_overdue':
      return 'weeklyCheckIn';
    case 'window_opens_tomorrow':
      return 'windowOpeningAlerts';
    case 'track_record_followup':
      return 'trackRecordFollowUp';
    case 'guide_call_update':
      return 'guideCallUpdates';
  }
}

/**
 * Timing-safe verification of the X-Job-Secret header against process.env.JOB_SECRET.
 */
export function verifyJobSecret(
  headerValue: string | string[] | undefined,
  envSecret: string | undefined = process.env.JOB_SECRET
): {ok: true} | {ok: false; statusCode: 401 | 503; error: string} {
  const expected = (envSecret ?? '').trim();
  if (!expected) {
    return {
      ok: false,
      statusCode: 503,
      error: 'JOB_SECRET is not configured on the server.',
    };
  }

  const provided = (Array.isArray(headerValue) ? headerValue[0] : headerValue ?? '').trim();
  if (!provided) {
    return {
      ok: false,
      statusCode: 401,
      error: 'Missing X-Job-Secret header.',
    };
  }

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return {
      ok: false,
      statusCode: 401,
      error: 'Invalid X-Job-Secret header.',
    };
  }

  return {ok: true};
}

export function getPushClientConfig(
  rawVapidKey: string | undefined = process.env.FCM_VAPID_KEY
): PushConfigResponse {
  const vapidKey = (rawVapidKey ?? '').trim();
  if (!vapidKey) {
    return {enabled: false, vapidKey: null};
  }
  return {enabled: true, vapidKey};
}

export function hashFcmTokenId(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex').slice(0, 32);
}

export async function saveUserFcmToken(
  uid: string,
  tokenRaw: string,
  userAgent = '',
  language: LanguageCode = 'en'
): Promise<{record: FcmTokenRecord; persistedToFirestore: boolean}> {
  const token = tokenRaw.trim();
  if (token.length < 20 || token.length > 512) {
    throw new Error('Invalid FCM registration token.');
  }

  const id = hashFcmTokenId(token);
  const nowIso = new Date().toISOString();
  const record: StoredFcmTokenRecord = {
    id,
    uid,
    token,
    userAgent: userAgent.trim().slice(0, 180),
    language: normalizeLanguage(language),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  fcmTokensMemoryStore.set(`${uid}:${id}`, record);

  let persistedToFirestore = false;
  try {
    const db = getAdminDb();
    await db
      .collection('users')
      .doc(uid)
      .collection('fcmTokens')
      .doc(id)
      .set(record, {merge: true});
    recordFirestoreWriteSuccess();
    persistedToFirestore = true;
  } catch (err) {
    handleFirestoreWriteError('fcmTokens.set', err);
    persistedToFirestore = false;
  }

  return {record, persistedToFirestore};
}

export async function deleteUserFcmTokens(uid: string): Promise<void> {
  for (const [key, rec] of fcmTokensMemoryStore.entries()) {
    if (rec.uid === uid) fcmTokensMemoryStore.delete(key);
  }
  await Promise.all([deleteUserNotificationPreferences(uid), deleteUserPushLogs(uid)]);
  try {
    const db = getAdminDb();
    const snap = await db.collection('users').doc(uid).collection('fcmTokens').get();
    for (const docSnap of snap.docs) {
      await docSnap.ref.delete();
    }
  } catch {
    // Best-effort cleanup
  }
}

export async function collectAllFcmTokens(): Promise<StoredFcmTokenRecord[]> {
  const deduped = new Map<string, StoredFcmTokenRecord>();
  for (const rec of fcmTokensMemoryStore.values()) {
    deduped.set(rec.token, rec);
  }

  try {
    const db = getAdminDb();
    const snap = await db.collectionGroup('fcmTokens').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as Partial<StoredFcmTokenRecord>;
      if (typeof data.token === 'string' && data.token.length >= 20) {
        const rec: StoredFcmTokenRecord = {
          id: data.id || docSnap.id,
          uid: data.uid || docSnap.ref.parent.parent?.id || '',
          token: data.token,
          userAgent: typeof data.userAgent === 'string' ? data.userAgent : '',
          language: normalizeLanguage(data.language),
          createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
          updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
        };
        deduped.set(rec.token, rec);
      }
    }
  } catch {
    // Graceful fallback to memory mirror
  }

  return Array.from(deduped.values());
}

export type PushMulticastSender = (payload: {
  tokens: string[];
  title: string;
  body: string;
  link: string;
  tag: string;
}) => Promise<{successCount: number; failureCount: number}>;

async function defaultMulticastSender(payload: {
  tokens: string[];
  title: string;
  body: string;
  link: string;
  tag: string;
}): Promise<{successCount: number; failureCount: number}> {
  const messaging = getMessaging(getAdminApp());
  const res = await messaging.sendEachForMulticast({
    tokens: payload.tokens,
    notification: {
      title: payload.title,
      body: payload.body,
    },
    data: {
      url: payload.link,
      tag: payload.tag,
    },
    webpush: {
      notification: {
        title: payload.title,
        body: payload.body,
        icon: '/pwa-192x192.png',
      },
      fcmOptions: {
        link: payload.link,
      },
    },
  });
  return {successCount: res.successCount, failureCount: res.failureCount};
}

/**
 * Dispatches a single typed push with full enforcement of:
 * 1) Quiet hours (9 PM – 8 AM IST)
 * 2) Per-type user toggle
 * 3) Deduplication (`dedupeKey`)
 * 4) Shared max 2 pushes / user / IST day cap (including the 8 AM daily note push)
 * 5) Deep-link `?n=<logId>` and persistent `pushLogs` record
 */
export async function dispatchCappedPushNotification(params: {
  uid: string;
  category: PushNotificationCategory;
  title: string;
  body: string;
  dedupeKey: string;
  weekNumber?: number;
  momentId?: string;
  now?: Date;
  allTokens?: StoredFcmTokenRecord[];
  sender?: PushMulticastSender;
}): Promise<{
  sent: boolean;
  log: PushLogRecord | null;
  skippedReason:
    | 'quiet_hours'
    | 'opted_out'
    | 'deduplicated'
    | 'daily_cap_reached'
    | 'no_tokens'
    | 'fcm_error'
    | null;
}> {
  const now = params.now ?? new Date();
  if (isWithinIstQuietHours(now)) {
    return {sent: false, log: null, skippedReason: 'quiet_hours'};
  }

  const prefs = await getUserNotificationPreferences(params.uid);
  const prefKey = mapCategoryToPrefKey(params.category);
  const enabled = prefKey === 'trackRecordFollowUp' ? prefs.trackRecordFollowUp !== false : Boolean(prefs[prefKey]);
  if (!enabled) {
    return {sent: false, log: null, skippedReason: 'opted_out'};
  }

  const dateIst = getIstDateString(now);
  const weekKey = getIstWeekKey(now);
  const existingLogs = await listUserPushLogs(params.uid);

  if (existingLogs.some((l) => l.dedupeKey === params.dedupeKey)) {
    return {sent: false, log: null, skippedReason: 'deduplicated'};
  }

  const sentTodayCount = existingLogs.filter(
    (l) => l.dateIst === dateIst && l.deliveryStatus !== 'fcm_error'
  ).length;
  if (sentTodayCount >= MAX_PUSHES_PER_USER_PER_DAY) {
    return {sent: false, log: null, skippedReason: 'daily_cap_reached'};
  }

  const allTokens = params.allTokens ?? (await collectAllFcmTokens());
  const userTokens = allTokens.filter((t) => t.uid === params.uid);
  if (userTokens.length === 0) {
    return {sent: false, log: null, skippedReason: 'no_tokens'};
  }

  const logId = `push_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const deepLink = buildPushDeepLink(params.category, logId, {
    weekNumber: params.weekNumber,
    momentId: params.momentId,
  });
  const sender = params.sender ?? defaultMulticastSender;

  let deliveryStatus: PushLogRecord['deliveryStatus'] = 'sent';
  let sentOk = false;
  try {
    const res = await sender({
      tokens: userTokens.map((t) => t.token),
      title: params.title,
      body: params.body,
      link: deepLink,
      tag: `divyantar-${params.category}`,
    });
    sentOk = res.successCount > 0;
    deliveryStatus = sentOk ? 'sent' : 'fcm_error';
  } catch {
    sentOk = false;
    deliveryStatus = 'fcm_error';
  }

  const log: PushLogRecord = {
    id: logId,
    uid: params.uid,
    type: params.category,
    dateIst,
    weekKey,
    title: params.title.slice(0, 120),
    body: params.body.slice(0, 220),
    deepLink,
    dedupeKey: params.dedupeKey.slice(0, 140),
    deliveryStatus,
    sentAt: now.toISOString(),
    openedAt: null,
  };
  await persistPushLog(log);

  return {
    sent: sentOk,
    log,
    skippedReason: sentOk ? null : 'fcm_error',
  };
}

/**
 * Legacy helper preserved for direct callers.
 */
export async function sendTypedPushToUser(
  uid: string,
  type: PushNotificationType,
  payload: {title: string; body: string; link?: string},
  now: Date = new Date()
): Promise<{
  sent: boolean;
  skippedReason:
    | 'quiet_hours'
    | 'opted_out'
    | 'deduplicated'
    | 'daily_cap_reached'
    | 'no_tokens'
    | 'fcm_error'
    | null;
}> {
  const category: PushNotificationCategory =
    type === 'dailyNote'
      ? 'daily_note'
      : type === 'weeklyCheckIn'
        ? 'weekly_checkin_due'
        : type === 'windowOpeningAlerts'
          ? 'window_opens_tomorrow'
          : type === 'trackRecordFollowUp'
            ? 'track_record_followup'
            : 'guide_call_update';

  const res = await dispatchCappedPushNotification({
    uid,
    category,
    title: payload.title,
    body: payload.body,
    dedupeKey: `direct:${uid}:${category}:${getIstDateString(now)}:${crypto.randomBytes(2).toString('hex')}`,
    now,
  });
  return {sent: res.sent, skippedReason: res.skippedReason};
}

/**
 * 8:00 AM IST Daily Note push job — shares the exact same pushLogs & 2/user/day cap with push-queue.
 */
export async function sendDailyNotePushJob(
  now: Date = new Date(),
  options?: {sender?: PushMulticastSender}
): Promise<{
  totalTokens: number;
  successCount: number;
  failureCount: number;
  prunedInvalidCount: number;
  skippedQuietHours: boolean;
  skippedOptedOut: number;
  skippedDailyCap: number;
  warning: string | null;
}> {
  if (isWithinIstQuietHours(now)) {
    return {
      totalTokens: 0,
      successCount: 0,
      failureCount: 0,
      prunedInvalidCount: 0,
      skippedQuietHours: true,
      skippedOptedOut: 0,
      skippedDailyCap: 0,
      warning: 'Skipped during IST quiet hours (9 PM – 8 AM IST).',
    };
  }

  const allRecords = await collectAllFcmTokens();
  if (allRecords.length === 0) {
    return {
      totalTokens: 0,
      successCount: 0,
      failureCount: 0,
      prunedInvalidCount: 0,
      skippedQuietHours: false,
      skippedOptedOut: 0,
      skippedDailyCap: 0,
      warning: null,
    };
  }

  const dateIst = getIstDateString(now);
  const byUid = new Map<string, StoredFcmTokenRecord[]>();
  for (const rec of allRecords) {
    if (!rec.uid) continue;
    const list = byUid.get(rec.uid) ?? [];
    list.push(rec);
    byUid.set(rec.uid, list);
  }

  let successCount = 0;
  let failureCount = 0;
  let skippedOptedOut = 0;
  let skippedDailyCap = 0;

  const {bundle} = await getContentBundle(false);

  for (const [uid, userTokens] of byUid.entries()) {
    const lang = normalizeLanguage(userTokens[0]?.language);
    const copy = DAILY_NOTE_PUSH_BY_LANG[lang] ?? DAILY_NOTE_PUSH_BY_LANG.en;
    let pushTitle = copy.title;
    let pushBody = copy.body;
    try {
      const [profile, personalContext] = await Promise.all([
        getUserProfileAdmin(uid),
        getOrRebuildPersonalContext(uid),
      ]);
      if (profile) {
        const focus = profile.activeHomeTab ?? personalContext.primaryFocus ?? 'dharma';
        const chart = await resolveUserChart({uid, dateIst, profile});
        const payload = await getOrCreateDailyPayload({
          uid,
          focus,
          language: lang,
          chart,
          personalContext,
          now,
        });
        if (payload.noteTitle) pushTitle = payload.noteTitle;
        const futurePushHour = isWindowFutureInIst(payload.bestHour, now)
          ? payload.bestHour
          : payload.bestDayThisWeek?.displaySlot || '';
        const pushSummary = payload.calmStep || payload.coldStartPrompt || copy.body;
        if (futurePushHour && pushSummary) {
          const candidateBody = `${futurePushHour} · ${pushSummary}`.slice(0, 180);
          if (!containsPastTodayTimeRecommendation(candidateBody, now).hasPastTime) {
            pushBody = candidateBody;
          }
        }
      }
    } catch {
      // Keep default localized push copy on error
    }
    const res = await dispatchCappedPushNotification({
      uid,
      category: 'daily_note',
      title: pushTitle,
      body: pushBody,
      dedupeKey: `daily_note:${uid}:${dateIst}`,
      now,
      allTokens: userTokens,
      sender: options?.sender,
    });
    if (res.sent) {
      successCount += 1;
    } else if (res.skippedReason === 'opted_out') {
      skippedOptedOut += 1;
    } else if (res.skippedReason === 'daily_cap_reached') {
      skippedDailyCap += 1;
    } else if (res.skippedReason === 'fcm_error') {
      failureCount += 1;
    }
  }

  return {
    totalTokens: allRecords.length,
    successCount,
    failureCount,
    prunedInvalidCount: 0,
    skippedQuietHours: false,
    skippedOptedOut,
    skippedDailyCap,
    warning: null,
  };
}

export interface PushQueueJobResult {
  whatsappDisabled: true;
  dateIst: string;
  weekKey: string;
  skippedQuietHours: boolean;
  evaluatedUsers: number;
  sentCount: number;
  sentByType: Record<PushNotificationCategory, number>;
  skippedOptedOut: number;
  skippedDailyCap: number;
  skippedDeduplicated: number;
  failedCount: number;
  warning: string | null;
}

/**
 * ONE unified Push-Only reminder job (`POST /api/jobs/push-queue` and aliased `POST /api/jobs/wa-queue`).
 * Evaluates and dispatches due reminders across:
 *   1) Weekly check-in due (user's chosen day of week in IST) + 1 overdue reminder (2 days later)
 *   2) 'Window opens tomorrow' alert (supportive/active week starting tomorrow IST)
 *   3) Track record follow-up (when a plan week ended and track item is unresolved)
 *   4) Guide call updates (scheduled/completed calls)
 * Enforces: quiet hours 9 PM – 8 AM IST, max 2 pushes / user / IST day (including 8 AM daily note),
 * per-type toggles, deep links with ?n=<logId>, and logs every send in `pushLogs`.
 */
export async function runPushQueueJob(
  now: Date = new Date(),
  options?: {sender?: PushMulticastSender}
): Promise<PushQueueJobResult> {
  const dateIst = getIstDateString(now);
  const weekKey = getIstWeekKey(now);
  const sentByType: Record<PushNotificationCategory, number> = {
    daily_note: 0,
    weekly_checkin_due: 0,
    weekly_checkin_overdue: 0,
    window_opens_tomorrow: 0,
    track_record_followup: 0,
    guide_call_update: 0,
    moment_followup: 0,
  };

  if (isWithinIstQuietHours(now)) {
    return {
      whatsappDisabled: true,
      dateIst,
      weekKey,
      skippedQuietHours: true,
      evaluatedUsers: 0,
      sentCount: 0,
      sentByType,
      skippedOptedOut: 0,
      skippedDailyCap: 0,
      skippedDeduplicated: 0,
      failedCount: 0,
      warning: 'Skipped during IST quiet hours (9 PM – 8 AM IST).',
    };
  }

  const istNow = DateTime.fromJSDate(now, {zone: 'utc'}).setZone('Asia/Kolkata');
  const todayDow = getIstDayOfWeek(now);
  const tomorrowIst = istNow.plus({days: 1}).toISODate() ?? dateIst;

  const [allTokens, allCheckIns, allPlans, allPlanWeeks, allCalls, dueMoments] = await Promise.all([
    collectAllFcmTokens(),
    listAllWeeklyCheckIns(),
    listAllPlans(),
    listAllPlanWeeks(),
    getAllCallRequestsRaw(),
    listMomentsDueForFollowUp(now),
  ]);

  // Unique users who have registered push tokens
  const uids = Array.from(new Set(allTokens.map((t) => t.uid).filter(Boolean)));

  let sentCount = 0;
  let skippedOptedOut = 0;
  let skippedDailyCap = 0;
  let skippedDeduplicated = 0;
  let failedCount = 0;

  for (const uid of uids) {
    const prefs = await getUserNotificationPreferences(uid);
    const chosenDay = prefs.checkInDayOfWeek ?? 0;
    const overdueDay = (chosenDay + 2) % 7;

    const userCheckIns = allCheckIns.filter((c) => c.uid === uid);
    const checkedInThisWeek = userCheckIns.some((c) => c.weekKey === weekKey);

    const activePrimaryPlan = allPlans.find(
      (p) => p.uid === uid && p.kind === 'primary_90d' && p.status === 'active'
    );
    const userWeeks = activePrimaryPlan
      ? allPlanWeeks.filter((w) => w.planId === activePrimaryPlan.id)
      : [];
    const userCalls = allCalls.filter((c) => c.uid === uid);
    const userDueMoments = dueMoments.filter((m) => m.uid === uid);

    // Build prioritized candidate notifications for this user
    const candidates: Array<{
      category: PushNotificationCategory;
      title: string;
      body: string;
      dedupeKey: string;
      weekNumber?: number;
      momentId?: string;
    }> = [];

    // 1) Guide call updates (scheduled / completed) — highest urgency
    for (const call of userCalls) {
      if (call.status === 'scheduled' && call.scheduledAt) {
        candidates.push({
          category: 'guide_call_update',
          title: 'Your Divyantar guide call is confirmed',
          body: `Your 20-minute session with ${call.guideName || 'your guide'} is scheduled. Tap to view details.`,
          dedupeKey: `guide_call:${uid}:${call.id}:scheduled`,
        });
      } else if (call.status === 'completed') {
        candidates.push({
          category: 'guide_call_update',
          title: 'Your guide call summary is ready',
          body: call.nextStep
            ? `Next step from ${call.guideName || 'your guide'}: ${call.nextStep.slice(0, 90)}`
            : 'Tap to review your next step from your Divyantar guide.',
          dedupeKey: `guide_call:${uid}:${call.id}:completed`,
        });
      }
    }

    // 1b) Moment follow-up ~2 hours after a saved "What's happening today?" eventTime
    for (const mom of userDueMoments) {
      const shortName = getShortMomentPushName(mom);
      candidates.push({
        category: 'moment_followup',
        title: 'Divyantar',
        body:
          mom.eventType === 'something_else'
            ? 'How did it go?'
            : `How did the ${shortName} go?`,
        dedupeKey: `moment_followup:${uid}:${mom.id}`,
        momentId: mom.id,
      });
    }

    // 2) Phase 4: Weekly check-in push nudges are intentionally disabled to keep guidance calm and non-nagging.
    void checkedInThisWeek;
    void todayDow;
    void chosenDay;
    void overdueDay;

    // 3) 'Window opens tomorrow' alert
    const openingTomorrow = userWeeks.find(
      (w) => w.startDateIst === tomorrowIst && w.windowStrength !== 'lower-energy'
    );
    if (openingTomorrow) {
      candidates.push({
        category: 'window_opens_tomorrow',
        title: `Your good window opens tomorrow · Week ${openingTomorrow.weekNumber}`,
        body: `${openingTomorrow.windowLabel} starts tomorrow (${openingTomorrow.dateRangeLabel}): ${openingTomorrow.goal.slice(0, 90)}`,
        dedupeKey: `window_tomorrow:${uid}:${openingTomorrow.id}`,
        weekNumber: openingTomorrow.weekNumber,
      });
    }

    // 4) Track record follow-up when a week/window ended and outcome is still unlogged
    const endedUnresolvedWeek = userWeeks.find(
      (w) => w.trackItem.outcome === null && w.trackItem.verifyAfterIst <= dateIst
    );
    if (endedUnresolvedWeek) {
      candidates.push({
        category: 'track_record_followup',
        title: `Track record check · Week ${endedUnresolvedWeek.weekNumber}`,
        body: `How did your ${endedUnresolvedWeek.dateRangeLabel} window play out? Tap Happened, Partly, or Didn’t.`,
        dedupeKey: `track_followup:${uid}:${endedUnresolvedWeek.id}`,
        weekNumber: endedUnresolvedWeek.weekNumber,
      });
    }

    for (const cand of candidates) {
      const res = await dispatchCappedPushNotification({
        uid,
        category: cand.category,
        title: cand.title,
        body: cand.body,
        dedupeKey: cand.dedupeKey,
        weekNumber: cand.weekNumber,
        momentId: cand.momentId,
        now,
        allTokens,
        sender: options?.sender,
      });

      if (res.sent) {
        sentCount += 1;
        sentByType[cand.category] += 1;
        if (cand.category === 'moment_followup' && cand.momentId) {
          await markMomentFollowUpPushSent(cand.momentId, now.toISOString());
        }
      } else if (res.skippedReason === 'opted_out') {
        skippedOptedOut += 1;
      } else if (res.skippedReason === 'daily_cap_reached') {
        skippedDailyCap += 1;
        break; // Reached 2 pushes today for this user
      } else if (res.skippedReason === 'deduplicated') {
        skippedDeduplicated += 1;
      } else if (res.skippedReason === 'fcm_error') {
        failedCount += 1;
      }
    }
  }

  return {
    whatsappDisabled: true,
    dateIst,
    weekKey,
    skippedQuietHours: false,
    evaluatedUsers: uids.length,
    sentCount,
    sentByType,
    skippedOptedOut,
    skippedDailyCap,
    skippedDeduplicated,
    failedCount,
    warning: null,
  };
}

/**
 * In-app banner fallback reminders (used alongside Web Push so every reminder type
 * reaches the user even when browser push is declined or unsupported).
 */
export function buildInAppReminders(input: {
  prefs: NotificationPreferences;
  todayNoteRead: boolean;
  weeklyCheckInDue: boolean;
  weeklyCheckInOverdue: boolean;
  scheduledCallSummary?: string | null;
  openingWindowLabel?: string | null;
  now?: Date;
}): InAppReminderBanner[] {
  const nowIso = (input.now ?? new Date()).toISOString();
  const banners: InAppReminderBanner[] = [];

  if (input.prefs.guideCallUpdates && input.scheduledCallSummary) {
    banners.push({
      id: `rem_call_${nowIso.slice(0, 10)}`,
      type: 'guide_call_update',
      title: 'Guide call update',
      body: input.scheduledCallSummary,
      actionLabel: 'View call details',
      actionTarget: 'guide',
      createdAt: nowIso,
    });
  }

  // Phase 4: Weekly check-in reminder banners removed from UI.
  void input.weeklyCheckInDue;
  void input.weeklyCheckInOverdue;

  const refNow = input.now ?? new Date();
  if (
    input.prefs.windowOpeningAlerts &&
    input.openingWindowLabel &&
    !containsPastTodayTimeRecommendation(input.openingWindowLabel, refNow).hasPastTime
  ) {
    banners.push({
      id: `rem_window_${nowIso.slice(0, 10)}`,
      type: 'window_opening',
      title: 'Supportive window active',
      body: input.openingWindowLabel,
      actionLabel: 'See timing window',
      actionTarget: 'season',
      createdAt: nowIso,
    });
  }

  if (input.prefs.dailyNote && !input.todayNoteRead) {
    banners.push({
      id: `rem_daily_${nowIso.slice(0, 10)}`,
      type: 'daily_note',
      title: 'Today’s Disha note is ready',
      body: 'One clear timing window and one small action for today.',
      actionLabel: 'Open note',
      actionTarget: 'today',
      createdAt: nowIso,
    });
  }

  // Return at most 2 calm banners so UI stays uncluttered
  return banners.slice(0, 2);
}

/**
 * Product v2 scheduled push candidate generator.
 * Covers:
 * - Day-before open-loop deadlines
 * - Day-after decision journal check-ins
 * - Next-morning "How did it go?" for accepted Today's Move
 * - Sunday 6 PM IST Weekly Review
 * - Career locked dates (2 nights before + morning of)
 * - Career pipeline day-6 follow-up
 * Always respects quiet hours (9 PM–8 AM IST) and max 2 pushes/day via dispatchCappedPushNotification.
 */
export async function buildV2ScheduledPushCandidates(
  uid: string,
  now: Date = new Date()
): Promise<
  Array<{
    category: PushNotificationCategory;
    title: string;
    body: string;
    dedupeKey: string;
  }>
> {
  if (isWithinIstQuietHours(now)) return [];
  const istNow = DateTime.fromJSDate(now, {zone: 'utc'}).setZone('Asia/Kolkata');
  const todayIst = istNow.toISODate() ?? getIstDateString(now);
  const tomorrowIst = istNow.plus({days: 1}).toISODate() ?? todayIst;
  const yesterdayIst = istNow.minus({days: 1}).toISODate() ?? todayIst;

  const {
    listUserOpenLoops,
    listUserDailyMoves,
    listSavedDecisions,
    listCareerLocks,
    listCareerPipeline,
  } = await import('../rooms/service.ts');

  const [loops, moves, decisions, locks, pipeline] = await Promise.all([
    listUserOpenLoops(uid),
    listUserDailyMoves(uid),
    listSavedDecisions(uid),
    listCareerLocks(uid),
    listCareerPipeline(uid),
  ]);

  const out: Array<{
    category: PushNotificationCategory;
    title: string;
    body: string;
    dedupeKey: string;
  }> = [];

  // 1) Open loop deadline tomorrow (alertEnabled)
  for (const loop of loops) {
    if (loop.status === 'open' && loop.alertEnabled && loop.dueDate === tomorrowIst) {
      out.push({
        category: 'window_opens_tomorrow',
        title: `Tomorrow: ${loop.text.slice(0, 48)}`,
        body: (loop.halvedStep || loop.text).slice(0, 96),
        dedupeKey: `v2_loop_due:${uid}:${loop.id}:${tomorrowIst}`,
      });
    }
  }

  // 2) Next-morning "How did it go?" for yesterday's accepted Today's Move
  const unratedYesterdayMove = moves.find(
    (m) => m.dateIst === yesterdayIst && m.outcome === null
  );
  if (unratedYesterdayMove && istNow.hour >= 8 && istNow.hour <= 12) {
    out.push({
      category: 'moment_followup',
      title: 'How did it go?',
      body: `Yesterday’s step: ${unratedYesterdayMove.text.slice(0, 88)}`,
      dedupeKey: `v2_move_followup:${uid}:${unratedYesterdayMove.id}`,
    });
  }

  // 3) Day-after (or 30-day) decision journal check-in
  for (const dec of decisions) {
    if (dec.checkInOutcome === null && dec.checkInDueDate === todayIst) {
      out.push({
        category: 'track_record_followup',
        title: `Check-in: ${dec.title.slice(0, 48)}`,
        body: 'How did it go — as planned, better, worse, or not yet?',
        dedupeKey: `v2_decision_checkin:${uid}:${dec.id}:${todayIst}`,
      });
    }
  }

  // 4) Locked career date reminders (2 nights before + morning of)
  for (const lock of locks) {
    if (lock.reminderTwoNightsBefore === todayIst && istNow.hour >= 18) {
      out.push({
        category: 'window_opens_tomorrow',
        title: `Prep in 2 days: ${lock.label.slice(0, 42)}`,
        body: `Your locked slot on ${lock.dateIst} (${lock.bestSlot}) is 2 days away.`,
        dedupeKey: `v2_career_lock_2d:${uid}:${lock.id}`,
      });
    } else if (lock.reminderMorningOf === todayIst && istNow.hour >= 8 && istNow.hour <= 11) {
      out.push({
        category: 'window_opens_tomorrow',
        title: `Today: ${lock.label.slice(0, 48)}`,
        body: `Calm prep for your ${lock.bestSlot} slot today.`,
        dedupeKey: `v2_career_lock_day:${uid}:${lock.id}`,
      });
    }
  }

  // 5) Career pipeline day-6 follow-up
  for (const item of pipeline) {
    if (item.stage !== 'closed' && item.followUpDateIst === todayIst) {
      out.push({
        category: 'track_record_followup',
        title: `Follow-up day: ${item.company.slice(0, 40)}`,
        body: `Day 6 nudge for ${item.role} — send a brief, polite check-in.`,
        dedupeKey: `v2_pipeline_d6:${uid}:${item.id}`,
      });
    }
  }

  // 6) Sunday 6 PM IST review when user has open loops
  const hasOpenLoops = loops.some((l) => l.status === 'open');
  if (hasOpenLoops && istNow.weekday === 7 && istNow.hour >= 18 && istNow.hour < 21) {
    out.push({
      category: 'daily_note',
      title: 'Sunday 6 PM review',
      body: 'Take 2 minutes to settle what finished and lighten next week.',
      dedupeKey: `v2_sunday_review:${uid}:${todayIst}`,
    });
  }

  return out.slice(0, MAX_PUSHES_PER_USER_PER_DAY);
}

export function resetFcmTokensMemoryForTest(): void {
  fcmTokensMemoryStore.clear();
  notificationPrefsMemoryStore.clear();
  pushLogsMemoryStore.clear();
}
