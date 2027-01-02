import crypto from 'crypto';
import {DateTime} from 'luxon';
import type {
  ClientDetailResponse,
  ClientListItem,
  ClientPackSummary,
  CohortLanguageSplitItem,
  CohortSectionAccuracy,
  CohortSummaryMetrics,
  CohortTopQuestion,
  ConsoleCounts,
  ConsoleTestersResponse,
  CsvExportKind,
  DashboardDailyPoint,
  DashboardResponse,
  DashboardWindowMetrics,
  GuideNoteRecord,
  RefundRequestRecord,
  TesterRow,
  TesterSectionRatingSummary,
} from '../../src/types/console.ts';
import type {PillarKey} from '../../src/types/compass.ts';
import type {LanguageCode, SituationKey} from '../../src/types/divtara.ts';
import type {ClarityProductKey, ReportFeedbackRecord} from '../../src/types/pack.ts';
import {getPillarLocalizedName, isPillarKey, mapSituationToPillar} from '../compass/pillars.ts';
import {deleteUserCompassData} from '../personalContext/service.ts';
import {
  computeTopAskChips,
  deleteUserAskChipClicks,
  listAllAskChipClicks,
} from '../ask/chipClicks.ts';
import {deleteUserAsks, listAllAsks, listUserAsks} from '../ask/service.ts';
import {deleteUserSuggestedCache} from '../ask/suggestedQuestions.ts';
import {deleteUserCallRequests, getAllCallRequestsRaw} from '../calls/service.ts';
import {deleteUserChartCache, getAnyCachedUserChart} from '../chart/cache.ts';
import {deleteUserFamilyMembers} from '../family/service.ts';
import {deleteUserMoments} from '../moments/service.ts';
import {deleteUserOnboardingMemory} from '../onboarding/service.ts';
import {deleteUserPricingData} from '../pricing/service.ts';
import {
  getContentBundle,
  getContextLabelsAndChips,
  getSituationRow,
} from '../content/store.ts';
import {computeConsecutiveStreak, getIstDateString} from '../daily/ist.ts';
import {
  deleteUserDailyData,
  listAllDailyNotes,
  listAllMoods,
  listUserMoodsLastNDays,
} from '../daily/service.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {
  deleteUserOrdersAndEntitlements,
  listAllOrders,
  listUserOrders,
} from '../orders/service.ts';
import {
  REPORT_FEEDBACK_SECTIONS,
  computeReportFeedbackSectionTotals,
  deleteUserReportFeedback,
  listAllReportFeedback,
  listUserReportFeedback,
} from '../packs/reportFeedback.ts';
import {deleteUserPacks, listPacksForReview} from '../packs/service.ts';
import {deleteUserFcmTokens} from '../push/service.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {deleteUserLearningData} from '../guidance/learningLoop.ts';
import {
  buildSummaryChips,
  deleteUserFeedback,
  deleteUserSummaryCache,
  listAllFeedback,
  listAllSummaries,
} from '../summary/service.ts';
import {getAiCostSummary} from '../ai/costControl.ts';
import {deleteUserV2RoomData} from '../rooms/service.ts';
import {assertSafeBulkDelete, assertSafeUserSeed} from '../safety/dataSafetyGuard.ts';
import {deleteUserSurveysAndEvents} from '../surveys/service.ts';
import {deleteUserWaQueueItems, listWaQueue} from '../whatsapp/service.ts';

export interface StoredUserDoc {
  uid: string;
  name?: string;
  phone?: string;
  birthDate?: string;
  birthTime?: string;
  timeConfidence?: 'exact' | 'approximate' | 'unknown';
  birthPlace?: {city?: string; state?: string; country?: string};
  situation?: SituationKey;
  primaryFocus?: PillarKey;
  secondaryFocus?: PillarKey | null;
  contextAnswers?: number[];
  intakeAnswers?: Record<string, string>;
  note?: string;
  language?: LanguageCode;
  cohort?: string;
  testerSince?: unknown;
  onboardingCompleted?: boolean;
  consent?: {acceptedAt?: unknown; policyVersion?: string};
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const DEFAULT_BETA_COHORT = 'beta-1';

const guideNotesMemory = new Map<string, GuideNoteRecord>();
const refundRequestsMemory = new Map<string, RefundRequestRecord>();
const testUsersMemory = new Map<string, StoredUserDoc>();

export function seedConsoleUserForTest(
  user: StoredUserDoc,
  options?: {forceEnforce?: boolean}
): void {
  assertSafeUserSeed(user.uid, user.phone, options);
  testUsersMemory.set(user.uid, user);
}

/**
 * Masks phone number except last 4 digits for non-admin (guide) console views.
 * Admins receive the full E.164 phone number.
 */
export function maskPhoneForGuide(phone: string): string {
  const cleaned = (phone ?? '').trim();
  if (!cleaned) return '';
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return `••••••${digits.slice(-4)}`;
}

export function formatPhoneForRole(phone: string, isAdmin: boolean): string {
  if (isAdmin) return (phone ?? '').trim();
  return maskPhoneForGuide(phone);
}

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeCsvRows(headers: readonly string[], rows: unknown[][]): string {
  const lines = [headers.map((h) => escapeCsvCell(h)).join(',')];
  for (const row of rows) {
    lines.push(row.map((cell) => escapeCsvCell(cell)).join(','));
  }
  return `${lines.join('\n')}\n`;
}

export const CSV_EXPORT_HEADERS: Record<CsvExportKind, readonly string[]> = {
  testers: [
    'uid',
    'name',
    'phone',
    'city',
    'cohort',
    'testerSince',
    'pillar',
    'situation',
    'language',
    'onboardingCompleted',
    'intakeFilled',
    'reportOpened',
    'ratingsAccurate',
    'ratingsPartly',
    'ratingsNotReally',
    'ratingComments',
    'asksCount',
    'redirectsCount',
    'dailyNotesOpened',
    'streak',
    'guideCallRequested',
    'lastActiveAt',
  ],
  reportFeedback: [
    'id',
    'uid',
    'testerName',
    'packId',
    'section',
    'rating',
    'comment',
    'createdAt',
  ],
  asks: [
    'id',
    'uid',
    'testerName',
    'dateIst',
    'question',
    'topic',
    'language',
    'redirect',
    'offTopicReason',
    'rating',
    'createdAt',
  ],
  askChipClicks: [
    'id',
    'uid',
    'testerName',
    'chipId',
    'chipText',
    'topic',
    'situation',
    'ageBand',
    'language',
    'dateIst',
    'createdAt',
  ],
};

function toIsoStringSafe(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && 'toDate' in value && typeof (value as {toDate: () => Date}).toDate === 'function') {
    try {
      return (value as {toDate: () => Date}).toDate().toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

function isoToIstDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const dt = DateTime.fromISO(iso, {zone: 'utc'}).setZone('Asia/Kolkata');
  if (!dt.isValid) return null;
  return dt.toISODate();
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return Math.round(sorted[mid] * 10) / 10;
  }
  return Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10;
}

// =========================================================================
// Guide Notes (guideNotes/{uid}) — guide/admin only
// =========================================================================

export async function getGuideNote(uid: string): Promise<GuideNoteRecord | null> {
  try {
    const db = getAdminDb();
    const snap = await db.collection('guideNotes').doc(uid).get();
    if (snap.exists) {
      const data = snap.data() as GuideNoteRecord;
      const rec: GuideNoteRecord = {
        uid,
        note: typeof data.note === 'string' ? data.note : '',
        updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : 'guide',
        updatedAt: toIsoStringSafe(data.updatedAt) ?? new Date().toISOString(),
      };
      guideNotesMemory.set(uid, rec);
      return rec;
    }
  } catch {
    // Graceful fallback to memory mirror
  }
  return guideNotesMemory.get(uid) ?? null;
}

export async function saveGuideNote(
  uid: string,
  noteRaw: string,
  updatedBy: string
): Promise<{record: GuideNoteRecord; persistedToFirestore: boolean}> {
  const note = noteRaw.trim().slice(0, 2000);
  const record: GuideNoteRecord = {
    uid,
    note,
    updatedBy: updatedBy.trim().slice(0, 120) || 'guide',
    updatedAt: new Date().toISOString(),
  };

  guideNotesMemory.set(uid, record);

  let persistedToFirestore = false;
  try {
    const db = getAdminDb();
    await db.collection('guideNotes').doc(uid).set(record, {merge: false});
    recordFirestoreWriteSuccess();
    persistedToFirestore = true;
  } catch (err) {
    handleFirestoreWriteError('guideNotes.set', err);
    persistedToFirestore = false;
  }

  return {record, persistedToFirestore};
}

export async function deleteGuideNote(uid: string): Promise<void> {
  guideNotesMemory.delete(uid);
  try {
    const db = getAdminDb();
    await db.collection('guideNotes').doc(uid).delete();
  } catch {
    // Best-effort cleanup
  }
}

// =========================================================================
// Refund Requests (refundRequests/{id}) — placeholder, no payment action
// =========================================================================

export async function listUserRefundRequests(uid: string): Promise<RefundRequestRecord[]> {
  const merged = new Map<string, RefundRequestRecord>();
  for (const item of refundRequestsMemory.values()) {
    if (item.uid === uid) merged.set(item.id, item);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('refundRequests').where('uid', '==', uid).get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as RefundRequestRecord;
      const id = data.id || docSnap.id;
      const rec = {...data, id};
      merged.set(id, rec);
      refundRequestsMemory.set(id, rec);
    }
  } catch {
    // Graceful fallback to memory mirror
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createRefundRequest(input: {
  uid: string;
  orderId?: string | null;
  reason?: string;
  recordedBy: string;
}): Promise<{record: RefundRequestRecord; persistedToFirestore: boolean}> {
  const id = `ref_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const record: RefundRequestRecord = {
    id,
    uid: input.uid,
    orderId:
      typeof input.orderId === 'string' && input.orderId.trim()
        ? input.orderId.trim().slice(0, 120)
        : null,
    reason: (input.reason ?? '').trim().slice(0, 400) || 'Marked refund requested from console',
    status: 'requested',
    recordedBy: input.recordedBy.trim().slice(0, 120) || 'guide',
    createdAt: new Date().toISOString(),
  };

  refundRequestsMemory.set(id, record);

  let persistedToFirestore = false;
  try {
    const db = getAdminDb();
    await db.collection('refundRequests').doc(id).set(record, {merge: false});
    recordFirestoreWriteSuccess();
    persistedToFirestore = true;
  } catch (err) {
    handleFirestoreWriteError('refundRequests.set', err);
    persistedToFirestore = false;
  }

  return {record, persistedToFirestore};
}

export async function deleteUserRefundRequests(uid: string): Promise<void> {
  for (const [id, rec] of refundRequestsMemory.entries()) {
    if (rec.uid === uid) refundRequestsMemory.delete(id);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('refundRequests').where('uid', '==', uid).get();
    for (const docSnap of snap.docs) {
      await docSnap.ref.delete();
    }
  } catch {
    // Best-effort cleanup
  }
}

function buildAnonymisedRefundDoc(
  raw: Record<string, unknown>,
  erasedUid: string,
  nowIso: string
): Record<string, unknown> {
  const kept: Record<string, unknown> = {
    id: raw.id,
    uid: erasedUid,
    orderId: raw.orderId ?? null,
    status: raw.status ?? 'requested',
    recordedBy: raw.recordedBy ?? 'owner',
    createdAt: raw.createdAt ?? nowIso,
    anonymisedAt: nowIso,
    erased: true,
  };
  for (const key of [
    'purchaseId',
    'razorpayOrderId',
    'razorpayPaymentId',
    'razorpayRefundId',
    'amount',
    'amountInr',
    'currency',
    'updatedAt',
  ] as const) {
    if (raw[key] !== undefined && raw[key] !== null) {
      kept[key] = raw[key];
    }
  }
  return kept;
}

export async function anonymiseUserRefundRequests(
  uid: string,
  erasedUid: string,
  nowIso: string = new Date().toISOString()
): Promise<number> {
  let count = 0;
  const seenIds = new Set<string>();
  const db = getAdminDb();
  const snap = await db.collection('refundRequests').where('uid', '==', uid).get();
  for (const docSnap of snap.docs) {
    const raw = (docSnap.data() ?? {}) as Record<string, unknown>;
    const id = typeof raw.id === 'string' && raw.id ? raw.id : docSnap.id;
    const cleaned = buildAnonymisedRefundDoc({...raw, id}, erasedUid, nowIso);
    await docSnap.ref.set(cleaned, {merge: false});
    refundRequestsMemory.set(id, cleaned as unknown as RefundRequestRecord);
    seenIds.add(id);
    count += 1;
  }
  for (const [id, rec] of refundRequestsMemory.entries()) {
    if (rec.uid === uid && !seenIds.has(id)) {
      const cleaned = buildAnonymisedRefundDoc(
        rec as unknown as Record<string, unknown>,
        erasedUid,
        nowIso
      );
      refundRequestsMemory.set(id, cleaned as unknown as RefundRequestRecord);
      count += 1;
    }
  }
  return count;
}

// =========================================================================
// Console Counts
// =========================================================================

export async function getConsoleCounts(): Promise<ConsoleCounts> {
  const [inReviewPacks, allCalls, pendingWa] = await Promise.all([
    listPacksForReview('in_review'),
    getAllCallRequestsRaw(),
    listWaQueue('pending'),
  ]);

  const callsNeedingScheduling = allCalls.filter(
    (c) => c.status === 'requested' || c.status === 'confirming'
  ).length;

  return {
    inReviewPacks: inReviewPacks.length,
    callsNeedingScheduling,
    pendingWhatsapp: pendingWa.length,
  };
}

// =========================================================================
// Client Discovery & Detail (/console/clients & /console/clients/:uid)
// =========================================================================

export async function fetchFirestoreUsers(): Promise<Map<string, StoredUserDoc>> {
  const map = new Map<string, StoredUserDoc>();
  for (const [uid, doc] of testUsersMemory.entries()) {
    map.set(uid, doc);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('users').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as StoredUserDoc;
      const uid = data.uid || docSnap.id;
      map.set(uid, {...data, uid});
    }
  } catch {
    // Preview fallback: synthesize client list from in-memory activity stores
  }
  return map;
}

export async function searchClients(rawQuery = ''): Promise<ClientListItem[]> {
  const todayIst = getIstDateString(new Date());
  const [
    usersMap,
    packs,
    calls,
    orders,
    summaries,
    dailyNotes,
    asks,
    waItems,
    {bundle},
  ] = await Promise.all([
    fetchFirestoreUsers(),
    listPacksForReview('all'),
    getAllCallRequestsRaw(),
    listAllOrders(),
    listAllSummaries(),
    listAllDailyNotes(),
    listAllAsks(),
    listWaQueue('all'),
    getContentBundle(false),
  ]);

  const uidSet = new Set<string>(usersMap.keys());
  for (const p of packs) uidSet.add(p.uid);
  for (const c of calls) uidSet.add(c.uid);
  for (const o of orders) uidSet.add(o.uid);
  for (const s of summaries) uidSet.add(s.uid);
  for (const d of dailyNotes) uidSet.add(d.uid);
  for (const a of asks) uidSet.add(a.uid);
  for (const w of waItems) uidSet.add(w.uid);

  const items: ClientListItem[] = [];

  for (const uid of uidSet) {
    if (uid.startsWith('__safety_lab_')) continue;
    const uDoc = usersMap.get(uid);
    const userPacks = packs.filter((p) => p.uid === uid);
    const userCalls = calls.filter((c) => c.uid === uid);
    const userSummary = summaries.find((s) => s.uid === uid) ?? null;
    const userNotes = dailyNotes.filter((n) => n.uid === uid);
    const userAsks = asks.filter((a) => a.uid === uid);
    const userWa = waItems.filter((w) => w.uid === uid);

    const name =
      (uDoc?.name ?? '').trim() ||
      userPacks.find((p) => p.userName)?.userName ||
      userCalls.find((c) => c.userName)?.userName ||
      userWa.find((w) => w.recipientName && w.recipientName !== 'Friend')?.recipientName ||
      'Member';

    const phone =
      (uDoc?.phone ?? '').trim() ||
      userPacks.find((p) => p.userPhone)?.userPhone ||
      userCalls.find((c) => c.userPhone)?.userPhone ||
      userWa.find((w) => w.recipientPhone)?.recipientPhone ||
      '';

    const city = (uDoc?.birthPlace?.city ?? '').trim();
    const situation: SituationKey | null =
      uDoc?.situation ?? userSummary?.situation ?? userPacks[0]?.situation ?? userNotes[0]?.situation ?? null;
    const situationLabel = situation ? getSituationRow(bundle, situation).label : 'Not set';

    const openedDates = userNotes.filter((n) => Boolean(n.readAt)).map((n) => n.dateIst);
    const streak = computeConsecutiveStreak(openedDates, todayIst);

    const timestamps = [
      toIsoStringSafe(uDoc?.updatedAt),
      toIsoStringSafe(uDoc?.createdAt),
      userPacks[0]?.updatedAt ?? null,
      userCalls[0]?.updatedAt ?? null,
      userSummary?.updatedAt ?? null,
      userNotes[0]?.updatedAt ?? null,
      userAsks[0]?.createdAt ?? null,
    ].filter((t): t is string => Boolean(t));
    timestamps.sort((a, b) => b.localeCompare(a));

    const pillar: PillarKey | null =
      (uDoc?.primaryFocus && isPillarKey(uDoc.primaryFocus) ? uDoc.primaryFocus : null) ??
      userPacks[0]?.pillar ??
      (situation ? mapSituationToPillar(situation) : null);
    const pillarLabel = pillar ? getPillarLocalizedName(pillar, 'en') : 'Not set';

    items.push({
      uid,
      name,
      phone,
      city,
      situation,
      situationLabel,
      pillar,
      pillarLabel,
      onboardingCompleted: Boolean(uDoc?.onboardingCompleted || userSummary || userPacks.length > 0),
      consentDate: toIsoStringSafe(uDoc?.consent?.acceptedAt) ?? toIsoStringSafe(uDoc?.createdAt),
      packsCount: userPacks.length,
      latestPackStatus: userPacks[0]?.status ?? null,
      callsCount: userCalls.length,
      streak,
      lastActiveAt: timestamps[0] ?? null,
    });
  }

  const q = rawQuery.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, '');

  const filtered = q
    ? items.filter((item) => {
        const nameMatch = item.name.toLowerCase().includes(q);
        const uidMatch = item.uid.toLowerCase().includes(q);
        const cityMatch = item.city.toLowerCase().includes(q);
        const phoneMatch =
          item.phone.toLowerCase().includes(q) ||
          (qDigits.length >= 3 && item.phone.replace(/\D/g, '').includes(qDigits));
        return nameMatch || uidMatch || cityMatch || phoneMatch;
      })
    : items;

  return filtered.sort((a, b) => (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? ''));
}

export async function getClientDetail(
  uid: string,
  now: Date = new Date()
): Promise<ClientDetailResponse | null> {
  const todayIst = getIstDateString(now);

  let uDoc: StoredUserDoc | null = null;
  try {
    const db = getAdminDb();
    const snap = await db.collection('users').doc(uid).get();
    if (snap.exists) {
      uDoc = {...(snap.data() as StoredUserDoc), uid};
    }
  } catch {
    // Graceful fallback when Firestore IAM is unavailable
  }

  const [
    allPacks,
    allCalls,
    userAsks,
    moodsLast14Days,
    userOrders,
    allWa,
    allNotes,
    allSummaries,
    cachedChart,
    guideNote,
    refundRequests,
    reportFeedback,
    {bundle},
  ] = await Promise.all([
    listPacksForReview('all'),
    getAllCallRequestsRaw(),
    listUserAsks(uid),
    listUserMoodsLastNDays(uid, 14, now),
    listUserOrders(uid),
    listWaQueue('all'),
    listAllDailyNotes(),
    listAllSummaries(),
    getAnyCachedUserChart(uid),
    getGuideNote(uid),
    listUserRefundRequests(uid),
    listUserReportFeedback(uid),
    getContentBundle(false),
  ]);

  const userPacks = allPacks.filter((p) => p.uid === uid);
  const userCalls = allCalls
    .filter((c) => c.uid === uid)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const userWa = allWa.filter((w) => w.uid === uid);
  const userNotes = allNotes.filter((n) => n.uid === uid);
  const userSummary = allSummaries.find((s) => s.uid === uid) ?? null;

  const hasAnyRecord = Boolean(
    uDoc ||
      userPacks.length ||
      userCalls.length ||
      userAsks.length ||
      moodsLast14Days.length ||
      userOrders.length ||
      userWa.length ||
      userNotes.length ||
      userSummary ||
      cachedChart ||
      guideNote ||
      refundRequests.length
  );

  if (!hasAnyRecord) {
    return null;
  }

  const situation: SituationKey | null =
    uDoc?.situation ?? userSummary?.situation ?? userPacks[0]?.situation ?? userNotes[0]?.situation ?? null;
  const situationLabel = situation ? getSituationRow(bundle, situation).label : 'Not set';

  let contextChips: string[] = [];
  if (situation && Array.isArray(uDoc?.contextAnswers) && uDoc.contextAnswers.length > 0) {
    contextChips = getContextLabelsAndChips(bundle, situation, uDoc.contextAnswers).chips;
  } else if (userSummary?.contextChips?.length) {
    contextChips = userSummary.contextChips;
  } else if (userPacks[0]?.contextChips?.length) {
    contextChips = userPacks[0].contextChips;
  }

  const name =
    (uDoc?.name ?? '').trim() ||
    userPacks.find((p) => p.userName)?.userName ||
    userCalls.find((c) => c.userName)?.userName ||
    userWa.find((w) => w.recipientName && w.recipientName !== 'Friend')?.recipientName ||
    'Member';

  const phone =
    (uDoc?.phone ?? '').trim() ||
    userPacks.find((p) => p.userPhone)?.userPhone ||
    userCalls.find((c) => c.userPhone)?.userPhone ||
    userWa.find((w) => w.recipientPhone)?.recipientPhone ||
    '';

  const cityParts = [uDoc?.birthPlace?.city, uDoc?.birthPlace?.state]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim());

  const chartSummaryChips: string[] = userSummary?.chips?.length
    ? [...userSummary.chips]
    : cachedChart
      ? [...buildSummaryChips(cachedChart)]
      : [];

  const packSummaries: ClientPackSummary[] = userPacks.map((pack) => {
    const totalSteps = pack.stepCompletions.length || 5;
    const completedSteps = pack.stepCompletions.filter(Boolean).length;
    const completionPct = Math.round((completedSteps / totalSteps) * 100);
    return {pack, completedSteps, totalSteps, completionPct};
  });

  const openedDates = userNotes.filter((n) => Boolean(n.readAt)).map((n) => n.dateIst);
  const streak = computeConsecutiveStreak(openedDates, todayIst);

  const intakeAnswers =
    uDoc?.intakeAnswers && Object.keys(uDoc.intakeAnswers).length > 0
      ? uDoc.intakeAnswers
      : userPacks[0]?.intakeAnswers;

  return {
    profile: {
      uid,
      name,
      phone,
      city: cityParts.join(', ') || 'Not set',
      birthDate: uDoc?.birthDate ?? cachedChart?.input.birthDate ?? null,
      situation,
      situationLabel,
      pillar:
        (uDoc?.primaryFocus && isPillarKey(uDoc.primaryFocus) ? uDoc.primaryFocus : null) ??
        userPacks[0]?.pillar ??
        (situation ? mapSituationToPillar(situation) : null),
      pillarLabel: (() => {
        const p =
          (uDoc?.primaryFocus && isPillarKey(uDoc.primaryFocus) ? uDoc.primaryFocus : null) ??
          userPacks[0]?.pillar ??
          (situation ? mapSituationToPillar(situation) : null);
        return p ? getPillarLocalizedName(p, 'en') : 'Not set';
      })(),
      contextChips,
      ...(intakeAnswers ? {intakeAnswers} : {}),
      ...(uDoc?.language ? {language: uDoc.language} : {}),
      userNote: (uDoc?.note ?? userPacks[0]?.userNote ?? '').trim(),
      onboardingCompleted: Boolean(uDoc?.onboardingCompleted || userSummary || userPacks.length > 0),
      consentDate: toIsoStringSafe(uDoc?.consent?.acceptedAt) ?? toIsoStringSafe(uDoc?.createdAt),
      createdAt: toIsoStringSafe(uDoc?.createdAt) ?? userSummary?.createdAt ?? userPacks[0]?.createdAt ?? null,
    },
    chartSummaryChips,
    packs: packSummaries,
    callRequests: userCalls,
    asks: userAsks,
    dailyNotes: userNotes.slice(0, 14),
    moodsLast14Days,
    streak,
    orders: userOrders,
    waItems: userWa,
    guideNote,
    refundRequests,
    reportFeedback,
  };
}

// =========================================================================
// Dashboard Metrics (IST Today & Last 7 Days + 7-day bar series)
// =========================================================================

export async function getDashboardMetrics(now: Date = new Date()): Promise<DashboardResponse> {
  const nowIst = DateTime.fromJSDate(now, {zone: 'utc'}).setZone('Asia/Kolkata').startOf('day');
  const todayIst = nowIst.toISODate() ?? getIstDateString(now);

  const last7Dates: string[] = [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = nowIst.minus({days: offset});
    last7Dates.push(d.toISODate() ?? todayIst);
  }
  const last7Set = new Set(last7Dates);

  const [
    usersMap,
    summaries,
    dailyNotes,
    asks,
    orders,
    packs,
    calls,
    waItems,
    feedbackList,
    reportFeedbackList,
    askChipClicksList,
  ] = await Promise.all([
    fetchFirestoreUsers(),
    listAllSummaries(),
    listAllDailyNotes(),
    listAllAsks(),
    listAllOrders(),
    listPacksForReview('all'),
    getAllCallRequestsRaw(),
    listWaQueue('all'),
    listAllFeedback(),
    listAllReportFeedback(),
    listAllAskChipClicks(),
  ]);

  const cleanAsks = asks.filter((a) => !a.uid.startsWith('__safety_lab_'));

  // Synthesize signup timestamps from Firestore users or earliest activity per uid
  const userRecords = new Map<
    string,
    {signupIst: string | null; onboardingCompleted: boolean}
  >();

  for (const [uid, u] of usersMap.entries()) {
    userRecords.set(uid, {
      signupIst: isoToIstDate(toIsoStringSafe(u.createdAt)),
      onboardingCompleted: Boolean(u.onboardingCompleted),
    });
  }
  for (const s of summaries) {
    if (!userRecords.has(s.uid)) {
      userRecords.set(s.uid, {
        signupIst: isoToIstDate(s.createdAt),
        onboardingCompleted: true,
      });
    }
  }
  for (const p of packs) {
    if (!userRecords.has(p.uid)) {
      userRecords.set(p.uid, {
        signupIst: isoToIstDate(p.createdAt),
        onboardingCompleted: true,
      });
    }
  }
  for (const o of orders) {
    if (!userRecords.has(o.uid)) {
      userRecords.set(o.uid, {
        signupIst: isoToIstDate(o.createdAt),
        onboardingCompleted: true,
      });
    }
  }

  // Group opened daily note dates per user for streak calculation
  const openedByUid = new Map<string, string[]>();
  for (const note of dailyNotes) {
    if (!note.readAt) continue;
    const arr = openedByUid.get(note.uid) ?? [];
    arr.push(note.dateIst);
    openedByUid.set(note.uid, arr);
  }

  function computeWindow(inWindow: (dateIst: string | null) => boolean): DashboardWindowMetrics {
    let signups = 0;
    let onboardingCompleted = 0;
    for (const rec of userRecords.values()) {
      if (inWindow(rec.signupIst)) {
        signups++;
        if (rec.onboardingCompleted) onboardingCompleted++;
      }
    }
    const onboardingCompletionPct =
      signups > 0 ? Math.round((onboardingCompleted / signups) * 100) : 0;

    const freeSummaries = summaries.filter((s) => inWindow(isoToIstDate(s.createdAt))).length;

    const openedNotesInWindow = dailyNotes.filter(
      (n) => Boolean(n.readAt) && inWindow(n.dateIst)
    );
    const dailyNotesOpened = openedNotesInWindow.length;

    const activeUidsInWindow = new Set(openedNotesInWindow.map((n) => n.uid));
    let avgStreak = 0;
    if (activeUidsInWindow.size > 0) {
      let sum = 0;
      for (const uid of activeUidsInWindow) {
        sum += computeConsecutiveStreak(openedByUid.get(uid) ?? [], todayIst);
      }
      avgStreak = Math.round((sum / activeUidsInWindow.size) * 10) / 10;
    }

    const asksInWindow = cleanAsks.filter((a) => inWindow(a.dateIst));
    const asksTotal = asksInWindow.length;
    const asksRedirected = asksInWindow.filter((a) => a.offTopic).length;
    const asksRedirectedPct =
      asksTotal > 0 ? Math.round((asksRedirected / asksTotal) * 100) : 0;

    const testUnlocksByProduct: Record<ClarityProductKey, number> = {
      clarity_pack: 0,
      clarity_pack_call: 0,
      guide_call: 0,
    };
    const ordersInWindow = orders.filter((o) => inWindow(isoToIstDate(o.createdAt)));
    for (const ord of ordersInWindow) {
      if (ord.product in testUnlocksByProduct) {
        testUnlocksByProduct[ord.product] += 1;
      }
    }
    const testUnlocksTotal = ordersInWindow.length;

    const packsInReview = packs.filter(
      (p) => p.status === 'in_review' && inWindow(isoToIstDate(p.createdAt))
    ).length;
    const releasedInWindow = packs.filter(
      (p) => p.status === 'released' && inWindow(isoToIstDate(p.releasedAt ?? p.updatedAt))
    );
    const packsReleased = releasedInWindow.length;

    const reviewDurationsMin: number[] = [];
    for (const p of releasedInWindow) {
      const startMs = Date.parse(p.createdAt);
      const endMs = Date.parse(p.releasedAt ?? p.updatedAt);
      if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
        reviewDurationsMin.push((endMs - startMs) / 60000);
      }
    }
    const medianReviewTimeMinutes = median(reviewDurationsMin);

    const callsRequested = calls.filter((c) => inWindow(isoToIstDate(c.createdAt))).length;
    const callsScheduled = calls.filter(
      (c) =>
        (c.status === 'scheduled' || c.status === 'completed') &&
        inWindow(isoToIstDate(c.updatedAt))
    ).length;
    const callsCompleted = calls.filter(
      (c) => c.status === 'completed' && inWindow(isoToIstDate(c.updatedAt))
    ).length;

    const waPending = waItems.filter(
      (w) => w.status === 'pending' && inWindow(isoToIstDate(w.createdAt))
    ).length;
    const waSent = waItems.filter(
      (w) => w.status === 'sent' && inWindow(isoToIstDate(w.sentAt ?? w.updatedAt))
    ).length;

    const feedbackInWindow = feedbackList.filter((f) => inWindow(isoToIstDate(f.createdAt)));
    const fitYes = feedbackInWindow.filter((f) => f.fit === 'yes').length;
    const fitNotQuite = feedbackInWindow.filter((f) => f.fit === 'no').length;

    const reportFeedbackInWindow = reportFeedbackList.filter((rf) =>
      inWindow(isoToIstDate(rf.createdAt))
    );
    const reportFeedbackBySection = computeReportFeedbackSectionTotals(reportFeedbackInWindow);
    const reportFeedbackTotal = reportFeedbackInWindow.length;

    const chipClicksInWindow = askChipClicksList.filter((c) => inWindow(c.dateIst));
    const askChipClicksTotal = chipClicksInWindow.length;
    const topAskChips = computeTopAskChips(chipClicksInWindow, 10);

    return {
      signups,
      onboardingCompleted,
      onboardingCompletionPct,
      freeSummaries,
      dailyNotesOpened,
      avgStreak,
      asksTotal,
      asksRedirected,
      asksRedirectedPct,
      testUnlocksTotal,
      testUnlocksByProduct,
      packsInReview,
      packsReleased,
      medianReviewTimeMinutes,
      callsRequested,
      callsScheduled,
      callsCompleted,
      waPending,
      waSent,
      fitYes,
      fitNotQuite,
      reportFeedbackTotal,
      reportFeedbackBySection,
      askChipClicksTotal,
      topAskChips,
    };
  }

  const today = computeWindow((d) => d === todayIst);
  const last7Days = computeWindow((d) => Boolean(d && last7Set.has(d)));

  const dailySeries: DashboardDailyPoint[] = last7Dates.map((dateIst) => {
    const dt = DateTime.fromISO(dateIst, {zone: 'Asia/Kolkata'});
    const label = dt.isValid ? dt.toFormat('d LLL') : dateIst;
    let signups = 0;
    for (const rec of userRecords.values()) {
      if (rec.signupIst === dateIst) signups++;
    }
    const summariesCount = summaries.filter((s) => isoToIstDate(s.createdAt) === dateIst).length;
    const notesCount = dailyNotes.filter((n) => Boolean(n.readAt) && n.dateIst === dateIst).length;
    const asksCount = cleanAsks.filter((a) => a.dateIst === dateIst).length;
    const unlocksCount = orders.filter((o) => isoToIstDate(o.createdAt) === dateIst).length;

    return {
      dateIst,
      label,
      signups,
      summaries: summariesCount,
      dailyNotes: notesCount,
      asks: asksCount,
      testUnlocks: unlocksCount,
    };
  });

  const betaData = await buildBetaTestersDataset({
    isAdmin: true,
    cohort: DEFAULT_BETA_COHORT,
    now,
    preloaded: {
      usersMap,
      packs,
      calls,
      summaries,
      dailyNotes,
      asks: cleanAsks,
      waItems,
      reportFeedback: reportFeedbackList,
    },
  });

  const aiCost = await getAiCostSummary({
    now,
    testerCount: Math.max(betaData.cohortSummary.testersSignedUp, userRecords.size),
  });

  return {
    todayIst,
    generatedAt: now.toISOString(),
    today,
    last7Days,
    dailySeries,
    cohortSummary: betaData.cohortSummary,
    aiCost,
  };
}

// =========================================================================
// Beta Cohort Testers (/console/testers) & CSV Exports
// =========================================================================

const SECTION_LABEL_BY_KEY = new Map(REPORT_FEEDBACK_SECTIONS.map((s) => [s.key, s.label]));

const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  en: 'English',
  hinglish: 'Hinglish',
  hi: 'Hindi',
};

function hasFilledIntake(intakeAnswers: Record<string, string> | undefined): boolean {
  if (!intakeAnswers || typeof intakeAnswers !== 'object') return false;
  return Object.values(intakeAnswers).some((v) => typeof v === 'string' && v.trim().length > 0);
}

async function buildBetaTestersDataset(options: {
  isAdmin: boolean;
  cohort?: string;
  now?: Date;
  preloaded?: {
    usersMap: Map<string, StoredUserDoc>;
    packs: Awaited<ReturnType<typeof listPacksForReview>>;
    calls: Awaited<ReturnType<typeof getAllCallRequestsRaw>>;
    summaries: Awaited<ReturnType<typeof listAllSummaries>>;
    dailyNotes: Awaited<ReturnType<typeof listAllDailyNotes>>;
    asks: Awaited<ReturnType<typeof listAllAsks>>;
    waItems: Awaited<ReturnType<typeof listWaQueue>>;
    reportFeedback: ReportFeedbackRecord[];
  };
}): Promise<{
  testers: TesterRow[];
  cohortSummary: CohortSummaryMetrics;
  nameByUid: Map<string, string>;
  ratingsSummaryByUid: Map<string, string>;
}> {
  const now = options.now ?? new Date();
  const todayIst = getIstDateString(now);
  const cohort = (options.cohort ?? DEFAULT_BETA_COHORT).trim() || DEFAULT_BETA_COHORT;

  const [
    usersMap,
    packs,
    calls,
    summaries,
    dailyNotes,
    asksAll,
    waItems,
    reportFeedback,
    {bundle},
  ] = options.preloaded
    ? [
        options.preloaded.usersMap,
        options.preloaded.packs,
        options.preloaded.calls,
        options.preloaded.summaries,
        options.preloaded.dailyNotes,
        options.preloaded.asks,
        options.preloaded.waItems,
        options.preloaded.reportFeedback,
        await getContentBundle(false),
      ]
    : await Promise.all([
        fetchFirestoreUsers(),
        listPacksForReview('all'),
        getAllCallRequestsRaw(),
        listAllSummaries(),
        listAllDailyNotes(),
        listAllAsks(),
        listWaQueue('all'),
        listAllReportFeedback(),
        getContentBundle(false),
      ]);

  const cleanAsks = asksAll.filter((a) => !a.uid.startsWith('__safety_lab_'));

  const candidateUids = new Set<string>();
  for (const [uid, u] of usersMap.entries()) {
    if (uid.startsWith('__safety_lab_')) continue;
    if (u.cohort === cohort) {
      candidateUids.add(uid);
    }
  }
  // Include auto-released test packs whose user doc doesn't specify a different cohort
  for (const p of packs) {
    if (p.uid.startsWith('__safety_lab_')) continue;
    const u = usersMap.get(p.uid);
    if (p.releasedBy === 'auto-test' && (!u?.cohort || u.cohort === cohort)) {
      candidateUids.add(p.uid);
    }
  }

  const nameByUid = new Map<string, string>();
  const ratingsSummaryByUid = new Map<string, string>();
  const testers: TesterRow[] = [];

  for (const uid of candidateUids) {
    const uDoc = usersMap.get(uid);
    const userPacks = packs.filter((p) => p.uid === uid);
    const latestPack = userPacks[0] ?? null;
    const userCalls = calls
      .filter((c) => c.uid === uid)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const userSummary = summaries.find((s) => s.uid === uid) ?? null;
    const userNotes = dailyNotes.filter((n) => n.uid === uid);
    const userAsks = cleanAsks.filter((a) => a.uid === uid);
    const userWa = waItems.filter((w) => w.uid === uid);
    const userFeedback = reportFeedback
      .filter((rf) => rf.uid === uid)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const name =
      (uDoc?.name ?? '').trim() ||
      latestPack?.userName ||
      userCalls[0]?.userName ||
      userWa.find((w) => w.recipientName && w.recipientName !== 'Friend')?.recipientName ||
      'Tester';
    nameByUid.set(uid, name);

    const rawPhone =
      (uDoc?.phone ?? '').trim() ||
      latestPack?.userPhone ||
      userCalls[0]?.userPhone ||
      userWa.find((w) => w.recipientPhone)?.recipientPhone ||
      '';
    const phone = formatPhoneForRole(rawPhone, options.isAdmin);

    const city = (uDoc?.birthPlace?.city ?? '').trim();
    const situation: SituationKey | null =
      uDoc?.situation ?? userSummary?.situation ?? latestPack?.situation ?? userNotes[0]?.situation ?? null;
    const situationLabel = situation ? getSituationRow(bundle, situation).label : 'Not set';
    const pillar: PillarKey | null =
      (uDoc?.primaryFocus && isPillarKey(uDoc.primaryFocus) ? uDoc.primaryFocus : null) ??
      latestPack?.pillar ??
      (situation ? mapSituationToPillar(situation) : null);
    const pillarLabel = pillar ? getPillarLocalizedName(pillar, 'en') : 'Not set';
    const language = normalizeLanguage(uDoc?.language ?? latestPack?.language ?? userAsks[0]?.language);

    const onboardingCompleted = Boolean(
      uDoc?.onboardingCompleted || userSummary || userPacks.length > 0
    );
    const intakeFilled =
      hasFilledIntake(uDoc?.intakeAnswers) ||
      userPacks.some((p) => hasFilledIntake(p.intakeAnswers));
    const reportOpened = Boolean(
      userPacks.some(
        (p) => p.status === 'released' || p.stepCompletions.some(Boolean)
      ) || userFeedback.length > 0
    );

    // Keep latest rating per section for display in the row
    const latestBySection = new Map<string, TesterSectionRatingSummary>();
    for (const rf of userFeedback) {
      if (!latestBySection.has(rf.section)) {
        latestBySection.set(rf.section, {
          section: rf.section,
          label: SECTION_LABEL_BY_KEY.get(rf.section) ?? rf.section,
          rating: rf.rating,
          comment: rf.comment,
          createdAt: rf.createdAt,
        });
      }
    }
    const sectionRatings = Array.from(latestBySection.values());
    let accurate = 0;
    let partly = 0;
    let notReally = 0;
    for (const r of sectionRatings) {
      if (r.rating === 'accurate') accurate += 1;
      else if (r.rating === 'partly') partly += 1;
      else if (r.rating === 'not_really') notReally += 1;
    }
    const totalRatings = sectionRatings.length;
    if (totalRatings > 0) {
      const parts: string[] = [];
      if (accurate > 0) parts.push(`${accurate} accurate`);
      if (partly > 0) parts.push(`${partly} partly`);
      if (notReally > 0) parts.push(`${notReally} not_really`);
      ratingsSummaryByUid.set(uid, parts.join('; '));
    }

    const asksCount = userAsks.length;
    const redirectsCount = userAsks.filter((a) => a.offTopic).length;
    const openedDates = userNotes.filter((n) => Boolean(n.readAt)).map((n) => n.dateIst);
    const dailyNotesOpened = openedDates.length;
    const streak = computeConsecutiveStreak(openedDates, todayIst);

    const timestamps = [
      toIsoStringSafe(uDoc?.updatedAt),
      toIsoStringSafe(uDoc?.testerSince),
      toIsoStringSafe(uDoc?.createdAt),
      latestPack?.updatedAt ?? null,
      userCalls[0]?.updatedAt ?? null,
      userSummary?.updatedAt ?? null,
      userNotes[0]?.updatedAt ?? null,
      userAsks[0]?.createdAt ?? null,
      userFeedback[0]?.createdAt ?? null,
    ].filter((t): t is string => Boolean(t));
    timestamps.sort((a, b) => b.localeCompare(a));

    testers.push({
      uid,
      name,
      phone,
      phoneMasked: !options.isAdmin,
      city,
      cohort: uDoc?.cohort ?? cohort,
      testerSince:
        toIsoStringSafe(uDoc?.testerSince) ??
        toIsoStringSafe(uDoc?.createdAt) ??
        latestPack?.createdAt ??
        null,
      situation,
      situationLabel,
      pillar,
      pillarLabel,
      language,
      onboardingCompleted,
      intakeFilled,
      reportOpened,
      latestPackId: latestPack?.id ?? null,
      latestPackStatus: latestPack?.status ?? null,
      sectionRatings,
      ratingsSummary: {
        accurate,
        partly,
        notReally,
        total: totalRatings,
      },
      asksCount,
      redirectsCount,
      dailyNotesOpened,
      streak,
      guideCallRequested: userCalls.length > 0,
      guideCallStatus: userCalls[0]?.status ?? null,
      lastActiveAt: timestamps[0] ?? null,
    });
  }

  testers.sort((a, b) => (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? ''));

  // Build Cohort Summary metrics
  const testersSignedUp = testers.length;
  const onboardingCompletedCount = testers.filter((t) => t.onboardingCompleted).length;
  const intakeFilledCount = testers.filter((t) => t.intakeFilled).length;
  const onboardingCompletedPct =
    testersSignedUp > 0 ? Math.round((onboardingCompletedCount / testersSignedUp) * 100) : 0;
  const intakeFilledPct =
    testersSignedUp > 0 ? Math.round((intakeFilledCount / testersSignedUp) * 100) : 0;

  const cohortFeedback = reportFeedback.filter((rf) => candidateUids.has(rf.uid));
  const rawSectionTotals = computeReportFeedbackSectionTotals(cohortFeedback);
  const sectionAccuracy: CohortSectionAccuracy[] = rawSectionTotals.map((sec) => ({
    ...sec,
    accuratePct: sec.total > 0 ? Math.round((sec.accurate / sec.total) * 100) : 0,
  }));

  const questionCounter = new Map<string, {question: string; count: number; topic: string}>();
  for (const ask of cleanAsks) {
    if (!candidateUids.has(ask.uid) || ask.offTopic) continue;
    const key = (ask.normalizedQuestion || ask.question).trim().toLowerCase();
    if (!key) continue;
    const prev = questionCounter.get(key);
    if (prev) {
      prev.count += 1;
    } else {
      questionCounter.set(key, {
        question: ask.question,
        count: 1,
        topic: ask.topic,
      });
    }
  }
  const topQuestions: CohortTopQuestion[] = Array.from(questionCounter.values())
    .sort((a, b) => b.count - a.count || a.question.localeCompare(b.question))
    .slice(0, 5);

  const langCounts: Record<LanguageCode, number> = {en: 0, hinglish: 0, hi: 0};
  for (const t of testers) {
    langCounts[t.language] = (langCounts[t.language] ?? 0) + 1;
  }
  const languageSplit: CohortLanguageSplitItem[] = (['en', 'hinglish', 'hi'] as LanguageCode[]).map(
    (lang) => ({
      language: lang,
      label: LANGUAGE_LABELS[lang],
      count: langCounts[lang],
      pct: testersSignedUp > 0 ? Math.round((langCounts[lang] / testersSignedUp) * 100) : 0,
    })
  );

  return {
    testers,
    cohortSummary: {
      cohort,
      testersSignedUp,
      onboardingCompletedCount,
      onboardingCompletedPct,
      intakeFilledCount,
      intakeFilledPct,
      sectionAccuracy,
      topQuestions,
      languageSplit,
    },
    nameByUid,
    ratingsSummaryByUid,
  };
}

export async function listBetaTesters(options: {
  isAdmin: boolean;
  cohort?: string;
  pillar?: string;
  situation?: string;
  language?: string;
  rating?: string;
  now?: Date;
}): Promise<ConsoleTestersResponse> {
  const cohort = (options.cohort ?? DEFAULT_BETA_COHORT).trim() || DEFAULT_BETA_COHORT;
  const {testers} = await buildBetaTestersDataset({
    isAdmin: options.isAdmin,
    cohort,
    now: options.now,
  });

  const pillarFilter = (options.pillar ?? 'all').trim().toLowerCase();
  const sitFilter = (options.situation ?? 'all').trim().toLowerCase();
  const langFilter = (options.language ?? 'all').trim().toLowerCase();
  const ratingFilter = (options.rating ?? 'all').trim().toLowerCase();

  const filtered = testers.filter((row) => {
    if (pillarFilter && pillarFilter !== 'all' && row.pillar !== pillarFilter) {
      return false;
    }
    if (sitFilter && sitFilter !== 'all' && row.situation !== sitFilter) {
      return false;
    }
    if (langFilter && langFilter !== 'all' && row.language !== langFilter) {
      return false;
    }
    if (ratingFilter && ratingFilter !== 'all') {
      if (ratingFilter === 'accurate' && row.ratingsSummary.accurate === 0) return false;
      if (ratingFilter === 'partly' && row.ratingsSummary.partly === 0) return false;
      if (ratingFilter === 'not_really' && row.ratingsSummary.notReally === 0) return false;
      if (ratingFilter === 'unrated' && row.ratingsSummary.total > 0) return false;
    }
    return true;
  });

  return {
    cohort,
    total: filtered.length,
    phoneMasked: !options.isAdmin,
    testers: filtered,
  };
}

export async function buildConsoleCsvExport(
  kind: CsvExportKind,
  options: {isAdmin: boolean; cohort?: string; now?: Date}
): Promise<{
  kind: CsvExportKind;
  filename: string;
  headers: readonly string[];
  rowCount: number;
  csv: string;
}> {
  const now = options.now ?? new Date();
  const dateStamp = getIstDateString(now);
  const headers = CSV_EXPORT_HEADERS[kind];

  const [dataset, reportFeedback, allAsks, chipClicks] = await Promise.all([
    buildBetaTestersDataset({
      isAdmin: options.isAdmin,
      cohort: options.cohort ?? DEFAULT_BETA_COHORT,
      now,
    }),
    kind === 'reportFeedback' ? listAllReportFeedback() : Promise.resolve([]),
    kind === 'asks' ? listAllAsks() : Promise.resolve([]),
    kind === 'askChipClicks' ? listAllAskChipClicks() : Promise.resolve([]),
  ]);

  let rows: unknown[][] = [];

  if (kind === 'testers') {
    rows = dataset.testers.map((t) => {
      const comments = t.sectionRatings
        .filter((r) => r.comment.trim().length > 0)
        .map((r) => `${r.section}: ${r.comment.trim()}`)
        .join(' | ');
      return [
        t.uid,
        t.name,
        t.phone,
        t.city,
        t.cohort,
        t.testerSince ?? '',
        t.pillar ?? '',
        t.situation ?? '',
        t.language,
        t.onboardingCompleted ? 'yes' : 'no',
        t.intakeFilled ? 'yes' : 'no',
        t.reportOpened ? 'yes' : 'no',
        t.ratingsSummary.accurate,
        t.ratingsSummary.partly,
        t.ratingsSummary.notReally,
        comments,
        t.asksCount,
        t.redirectsCount,
        t.dailyNotesOpened,
        t.streak,
        t.guideCallRequested ? 'yes' : 'no',
        t.lastActiveAt ?? '',
      ];
    });
  } else if (kind === 'reportFeedback') {
    rows = reportFeedback.map((rf) => [
      rf.id,
      rf.uid,
      dataset.nameByUid.get(rf.uid) ?? '',
      rf.packId,
      rf.section,
      rf.rating,
      rf.comment,
      rf.createdAt,
    ]);
  } else if (kind === 'asks') {
    const cleanAsks = allAsks.filter((a) => !a.uid.startsWith('__safety_lab_'));
    rows = cleanAsks.map((a) => [
      a.id,
      a.uid,
      dataset.nameByUid.get(a.uid) ?? '',
      a.dateIst,
      a.question,
      a.topic,
      a.language ?? 'en',
      a.offTopic ? 'yes' : 'no',
      a.offTopicReason ?? '',
      dataset.ratingsSummaryByUid.get(a.uid) ?? '',
      a.createdAt,
    ]);
  } else if (kind === 'askChipClicks') {
    rows = chipClicks.map((c) => [
      c.id,
      c.uid,
      dataset.nameByUid.get(c.uid) ?? '',
      c.chipId,
      c.chipText,
      c.topic,
      c.situation,
      c.ageBand,
      c.language,
      c.dateIst,
      c.createdAt,
    ]);
  }

  return {
    kind,
    filename: `divyantar-${kind}-${dateStamp}.csv`,
    headers,
    rowCount: rows.length,
    csv: serializeCsvRows(headers, rows),
  };
}

// =========================================================================
// Complete DPDP "Delete my data" across ALL collections (Step 15)
// =========================================================================

export async function deleteAllUserAccountData(
  uid: string,
  phone?: string | null
): Promise<{
  ok: true;
  uid: string;
  deletedCollections: string[];
}> {
  deleteUserOnboardingMemory(uid, phone);
  testUsersMemory.delete(uid);

  await Promise.all([
    deleteUserChartCache(uid),
    deleteUserSummaryCache(uid),
    deleteUserFeedback(uid),
    deleteUserOrdersAndEntitlements(uid),
    deleteUserPacks(uid),
    deleteUserCallRequests(uid),
    deleteUserDailyData(uid),
    deleteUserAsks(uid),
    deleteUserAskChipClicks(uid),
    deleteUserSuggestedCache(uid),
    deleteUserMoments(uid),
    deleteUserPricingData(uid),
    deleteUserFcmTokens(uid),
    deleteGuideNote(uid),
    deleteUserWaQueueItems(uid),
    deleteUserRefundRequests(uid),
    deleteUserReportFeedback(uid),
    deleteUserLearningData(uid),
    deleteUserSurveysAndEvents(uid),
    deleteUserCompassData(uid),
    deleteUserV2RoomData(uid),
    deleteUserFamilyMembers(uid),
  ]);

  // Best-effort server-side cleanup of users/{uid} and its consentLogs subcollection
  try {
    const db = getAdminDb();
    const userRef = db.collection('users').doc(uid);
    const consentSnap = await userRef.collection('consentLogs').get();
    for (const docSnap of consentSnap.docs) {
      await docSnap.ref.delete();
    }
    await userRef.delete();
  } catch {
    // Client SDK also deletes users/{uid} & subcollections during deleteAccountAndData
  }

  return {
    ok: true,
    uid,
    deletedCollections: [
      'users',
      'members',
      'consentLogs',
      'fcmTokens',
      'charts',
      'summaries',
      'feedback',
      'orders',
      'entitlements',
      'packs',
      'callRequests',
      'dailyNotes',
      'moods',
      'asks',
      'askChipClicks',
      'suggestedQuestions',
      'moments',
      'pricingEvents',
      'pricingUnlocks',
      'guideNotes',
      'waQueue',
      'refundRequests',
      'reportFeedback',
      'surveys',
      'analyticsEvents',
      'pillarRatings',
      'focusChanges',
      'checkIns',
      'personalContext',
      'dishaEvents',
      'trackRecords',
      'trackRecord',
      'notificationPrefs',
      'plans',
      'planWeeks',
      'recaps',
      'pushLogs',
      'openLoops',
      'dailyMoves',
      'cashRunway',
      'savedDecisions',
      'careerPipeline',
      'careerLocks',
      'roomMeasures',
    ],
  };
}

/**
 * Bulk-deletes QA test accounts ONLY. In production and preview, strictly refuses
 * any UID that does not begin with "qa_" (throws DataSafetyGuardError / HTTP 403).
 */
export async function bulkDeleteQaAccounts(
  uids: string[],
  options?: {forceEnforce?: boolean}
): Promise<{ok: true; deletedUids: string[]}> {
  assertSafeBulkDelete(uids, {forceEnforce: options?.forceEnforce});
  const cleaned = uids.map((u) => u.trim()).filter((u) => u.length > 0);
  for (const uid of cleaned) {
    await deleteAllUserAccountData(uid);
  }
  return {ok: true, deletedUids: cleaned};
}

/**
 * Invalidates in-memory server caches for a user on sign-out (without deleting Firestore records).
 */
export async function invalidateServerSessionCachesForUser(
  uid: string,
  phone?: string | null
): Promise<void> {
  deleteUserOnboardingMemory(uid, phone);
  await deleteUserSuggestedCache(uid).catch(() => {});
}

export function clearTestUserMemoryForUid(uid: string): void {
  testUsersMemory.delete(uid);
}

export function resetConsoleMemoryForTest(): void {
  guideNotesMemory.clear();
  refundRequestsMemory.clear();
  testUsersMemory.clear();
}
