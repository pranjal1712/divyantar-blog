import crypto from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import {
  decodeAttributionDisplayValue,
  isBotOrAutomatedTraffic,
  normalizeAcquisitionSource,
  normalizeDeviceType,
  pickBestAttribution,
  UNKNOWN_ACQUISITION_SOURCE,
  type SourceAttributionInput,
} from '../../config/sourceAttribution.ts';
import type {
  ConsoleAnalyticsAdRow,
  ConsoleAnalyticsBookingFunnel,
  ConsoleAnalyticsBreakdownItem,
  ConsoleAnalyticsCohortRow,
  ConsoleAnalyticsDailyPoint,
  ConsoleAnalyticsDashboardResponse,
  ConsoleAnalyticsFunnelStep,
  ConsoleAnalyticsInsightItem,
  ConsoleAnalyticsLandingPageRow,
  ConsoleAnalyticsOtpDailyRow,
  ConsoleAnalyticsOtpHealth,
  ConsoleAnalyticsRangePreset,
  ConsoleAnalyticsReportSaleRow,
  ConsoleAnalyticsSourceRow,
  ConsoleDailyAdBucket,
  ConsoleDailyBookingFunnel,
  ConsoleDailyRollupDoc,
  ConsoleDailyRollupFunnel,
  ConsoleDailySourceBucket,
  ConsoleKpiMetric,
} from '../../src/types/consoleData.ts';
import {USD_TO_INR_RATE} from '../ask/traceBuilder.ts';
import {extractExistingAttributionFromUserDoc} from '../auth/attributionServer.ts';
import {deriveStablePhoneUid} from '../auth/fixedCode.ts';
import {getMsg91DailyMetricsForDates} from '../auth/msg91Service.ts';
import {RAZORPAY_SUBSCRIPTION_PLANS} from '../billing/razorpaySubscriptions.ts';
import {
  getConsoleAdminEmails,
  getConsoleAstrologerEmails,
  getMsg91GlobalDailyCap,
  getPaymentsTestPhones,
  getTestPhoneAllowlist,
} from '../config/launchFlags.ts';
import {getIstDateString} from '../daily/ist.ts';
import {
  getAdminDb,
  isPhoneInAdminPhones,
  normalizeE164Phone,
} from '../firebaseAdmin.ts';

export const ANALYTICS_ROLLUP_COLLECTION = 'analyticsDailyRollups';
export const ANALYTICS_ROLLUP_SCHEMA_VERSION = 4;
export const SESSION_INACTIVITY_MS = 30 * 60 * 1000;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const TODAY_ROLLUP_TTL_MS = 2 * 60 * 1000;
const PAST_ROLLUP_MEMORY_TTL_MS = 15 * 60 * 1000;
const MAX_CUSTOM_RANGE_DAYS = 180;
const MAX_HASHES_PER_DAY = 5000;
const BOOTSTRAP_OWNER_EMAIL = (
  process.env.CONSOLE_BOOTSTRAP_OWNER_EMAIL || 'ankit.iitv@gmail.com'
)
  .trim()
  .toLowerCase();

interface CachedRollupEntry {
  doc: ConsoleDailyRollupDoc;
  cachedAt: number;
}

const rollupMemoryCache = new Map<string, CachedRollupEntry>();

export function clearAnalyticsRollupCacheForTest(): void {
  rollupMemoryCache.clear();
}

// ---------------------------------------------------------------------------
// Pure IST Date & Math Helpers
// ---------------------------------------------------------------------------

export function isValidIstDate(value?: string | null): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
}

export function addDaysIst(dateIst: string, deltaDays: number): string {
  const [y, m, d] = dateIst.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffDaysIst(fromIst: string, toIst: string): number {
  const [y1, m1, d1] = fromIst.split('-').map(Number);
  const [y2, m2, d2] = toIst.split('-').map(Number);
  const t1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const t2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  return Math.round((t2 - t1) / DAY_MS);
}

export function listIstDatesBetween(fromIst: string, toIst: string): string[] {
  const diff = diffDaysIst(fromIst, toIst);
  if (diff < 0) return [];
  const count = Math.min(diff + 1, MAX_CUSTOM_RANGE_DAYS + 120);
  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    dates.push(addDaysIst(fromIst, i));
  }
  return dates;
}

export function istDateRangeToUtcIsoBounds(
  fromIst: string,
  toIst: string
): {startUtcIso: string; endUtcIso: string} {
  const [y1, m1, d1] = fromIst.split('-').map(Number);
  const [y2, m2, d2] = toIst.split('-').map(Number);
  const startUtcMs = Date.UTC(y1, (m1 || 1) - 1, d1 || 1, 0, 0, 0, 0) - IST_OFFSET_MS;
  const endUtcMs = Date.UTC(y2, (m2 || 1) - 1, d2 || 1, 23, 59, 59, 999) - IST_OFFSET_MS;
  return {
    startUtcIso: new Date(startUtcMs).toISOString(),
    endUtcIso: new Date(endUtcMs).toISOString(),
  };
}

export function formatShortIstLabel(dateIst: string): string {
  const [y, m, d] = dateIst.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d || 1} ${months[(m || 1) - 1] ?? ''}`.trim();
}

export interface ResolvedAnalyticsDateRange {
  preset: ConsoleAnalyticsRangePreset;
  fromIst: string;
  toIst: string;
  previousFromIst: string;
  previousToIst: string;
  daysCount: number;
  todayIst: string;
}

export function resolveAnalyticsDateRange(params: {
  preset?: string | null;
  from?: string | null;
  to?: string | null;
  now?: Date;
}): ResolvedAnalyticsDateRange {
  const now = params.now ?? new Date();
  const todayIst = getIstDateString(now);
  const rawPreset = String(params.preset ?? '7d').trim().toLowerCase();

  let preset: ConsoleAnalyticsRangePreset = '7d';
  let fromIst = addDaysIst(todayIst, -6);
  let toIst = todayIst;

  if (rawPreset === 'today' || rawPreset === '1d') {
    preset = 'today';
    fromIst = todayIst;
    toIst = todayIst;
  } else if (rawPreset === '30d') {
    preset = '30d';
    fromIst = addDaysIst(todayIst, -29);
    toIst = todayIst;
  } else if (rawPreset === '90d') {
    preset = '90d';
    fromIst = addDaysIst(todayIst, -89);
    toIst = todayIst;
  } else if (rawPreset === 'custom' && isValidIstDate(params.from) && isValidIstDate(params.to)) {
    preset = 'custom';
    let a = params.from.trim();
    let b = params.to.trim();
    if (a > b) {
      [a, b] = [b, a];
    }
    if (b > todayIst) {
      b = todayIst;
    }
    if (a > b) {
      a = b;
    }
    const span = diffDaysIst(a, b) + 1;
    if (span > MAX_CUSTOM_RANGE_DAYS) {
      a = addDaysIst(b, -(MAX_CUSTOM_RANGE_DAYS - 1));
    }
    fromIst = a;
    toIst = b;
  } else if (rawPreset === '7d') {
    preset = '7d';
    fromIst = addDaysIst(todayIst, -6);
    toIst = todayIst;
  }

  const daysCount = Math.max(1, diffDaysIst(fromIst, toIst) + 1);
  const previousToIst = addDaysIst(fromIst, -1);
  const previousFromIst = addDaysIst(previousToIst, -(daysCount - 1));

  return {
    preset,
    fromIst,
    toIst,
    previousFromIst,
    previousToIst,
    daysCount,
    todayIst,
  };
}

export function round1(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10) / 10;
}

export function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function computeDeltaPct(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous === 0) {
    if (current === 0) return null;
    return current > 0 ? 100 : -100;
  }
  return round1(((current - previous) / Math.abs(previous)) * 100);
}

export function makeKpiMetric(
  current: number,
  previous: number,
  decimals = 0,
  sparkline?: number[]
): ConsoleKpiMetric {
  const c = decimals === 2 ? round2(current) : decimals === 1 ? round1(current) : Math.round(current);
  const p = decimals === 2 ? round2(previous) : decimals === 1 ? round1(previous) : Math.round(previous);
  return {
    current: c,
    previous: p,
    deltaPct: computeDeltaPct(c, p),
    ...(sparkline && sparkline.length > 0 ? {sparkline} : {}),
  };
}

/**
 * Counts distinct sessions for a single visitor given event timestamps in ms.
 * Events within `inactivityWindowMs` (default 30 minutes) of the previous event
 * belong to the same session; any gap strictly greater than 30 minutes starts a new session.
 */
export function countSessionsFromTimestamps(
  timestampsMs: number[],
  inactivityWindowMs: number = SESSION_INACTIVITY_MS
): number {
  const valid = timestampsMs.filter((t) => Number.isFinite(t)).sort((a, b) => a - b);
  if (valid.length === 0) return 0;
  let sessions = 1;
  let lastTs = valid[0];
  for (let i = 1; i < valid.length; i++) {
    if (valid[i] - lastTs > inactivityWindowMs) {
      sessions += 1;
    }
    lastTs = valid[i];
  }
  return sessions;
}

function hashUidForRollup(uid: string): string {
  return crypto
    .createHash('sha256')
    .update(`divyantar_rollup_uid_v1:${uid}`)
    .digest('hex')
    .slice(0, 12);
}

function isQaTestUid(uid: string | null | undefined, raw?: Record<string, unknown>): boolean {
  const clean = String(uid ?? '').trim().toLowerCase();
  if (clean.startsWith('qa_') || clean.startsWith('test_') || clean.startsWith('smoke_')) {
    return true;
  }
  if (raw && (raw.isTestAccount === true || raw.isInternal === true || raw.isStaff === true)) {
    return true;
  }
  return false;
}

export interface InternalIdentitySets {
  uids: Set<string>;
  phones: Set<string>;
  emails: Set<string>;
  visitorKeys: Set<string>;
}

async function resolveInternalAndTestIdentitySets(db: Firestore): Promise<InternalIdentitySets> {
  const uids = new Set<string>();
  const phones = new Set<string>();
  const emails = new Set<string>();
  const visitorKeys = new Set<string>();

  const addPhone = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    const norm = normalizeE164Phone(raw);
    if (!norm) return;
    phones.add(norm);
    uids.add(deriveStablePhoneUid(norm));
  };
  const addEmail = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    const clean = raw.trim().toLowerCase();
    if (clean) emails.add(clean);
  };

  for (const e of getConsoleAdminEmails()) addEmail(e);
  for (const e of getConsoleAstrologerEmails()) addEmail(e);
  if (BOOTSTRAP_OWNER_EMAIL) addEmail(BOOTSTRAP_OWNER_EMAIL);
  for (const p of getTestPhoneAllowlist()) addPhone(p);
  for (const p of getPaymentsTestPhones()) addPhone(p);

  const [adminDocs, guideDocs] = await Promise.all([
    safeGetCollectionDocs(() => db.collection('admins').get()),
    safeGetCollectionDocs(() => db.collection('guides').get()),
  ]);

  for (const doc of [...adminDocs, ...guideDocs]) {
    const data = (doc.data() ?? {}) as Record<string, unknown>;
    if (doc.id && !doc.id.includes('@') && !doc.id.startsWith('email_')) {
      uids.add(doc.id);
    }
    if (typeof data.uid === 'string' && data.uid.trim()) {
      uids.add(data.uid.trim());
    }
    addEmail(data.email);
    addPhone(data.phone);
  }

  return {uids, phones, emails, visitorKeys};
}

function isInternalOrTestRecord(params: {
  uid?: string | null;
  visitorKey?: string | null;
  raw?: Record<string, unknown>;
  internalSets?: InternalIdentitySets | null;
}): boolean {
  const uid = typeof params.uid === 'string' ? params.uid.trim() : '';
  const raw = params.raw;
  if (isQaTestUid(uid, raw)) return true;

  const sets = params.internalSets;
  if (!sets) return false;
  if (uid && sets.uids.has(uid)) return true;

  const vk = typeof params.visitorKey === 'string' ? params.visitorKey.trim() : '';
  if (vk && sets.visitorKeys.has(vk)) return true;

  if (raw) {
    const rawPhone =
      typeof raw.phone === 'string'
        ? raw.phone
        : typeof raw.phoneNumber === 'string'
          ? raw.phoneNumber
          : null;
    if (rawPhone) {
      const norm = normalizeE164Phone(rawPhone);
      if (norm && (sets.phones.has(norm) || isPhoneInAdminPhones(norm))) {
        return true;
      }
    }
    const rawEmail = typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : '';
    if (rawEmail && sets.emails.has(rawEmail)) {
      return true;
    }
  }
  return false;
}

function isBotAnalyticsEventDoc(data: Record<string, unknown>): boolean {
  if (data.isBot === true || data.isPrerender === true) return true;
  const ua = typeof data.userAgent === 'string' ? data.userAgent : '';
  if (ua && isBotOrAutomatedTraffic(ua)) return true;
  const vk = typeof data.visitorKey === 'string' ? data.visitorKey.trim().toLowerCase() : '';
  if (vk && (vk.startsWith('bot_') || vk.startsWith('prerender_') || vk.startsWith('crawler_'))) {
    return true;
  }
  return false;
}

function toIsoSafe(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (val && typeof val === 'object') {
    const obj = val as {toDate?: () => Date; seconds?: number; _seconds?: number};
    if (typeof obj.toDate === 'function') {
      try {
        return obj.toDate().toISOString();
      } catch {
        return '';
      }
    }
    const sec = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    if (typeof sec === 'number') {
      return new Date(sec * 1000).toISOString();
    }
  }
  return '';
}

function toIstDateFromUnknown(val: unknown): string | null {
  const iso = toIsoSafe(val);
  if (!iso) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return getIstDateString(new Date(ms));
}

function extractAttributionFromDoc(data: Record<string, unknown>): SourceAttributionInput | null {
  return extractExistingAttributionFromUserDoc(data);
}

function normalizeTopicKey(raw: unknown): string {
  const cleaned = String(raw ?? 'general').trim().toLowerCase();
  if (!cleaned || cleaned === 'general') return 'general';
  if (cleaned === 'work' || cleaned === 'job' || cleaned === 'career') return 'career';
  if (cleaned === 'love' || cleaned === 'relationships' || cleaned === 'marriage') return 'marriage';
  if (cleaned === 'finance' || cleaned === 'wealth' || cleaned === 'money') return 'money';
  if (cleaned === 'health-general' || cleaned === 'health') return 'health';
  if (cleaned === 'family' || cleaned === 'home') return 'family';
  if (cleaned === 'education' || cleaned === 'studies') return 'education';
  if (cleaned === 'travel' || cleaned === 'relocation') return 'travel';
  if (cleaned === 'property' || cleaned === 'assets') return 'property';
  if (cleaned === 'timing' || cleaned === 'decisions') return 'timing';
  if (cleaned === 'off_topic') return 'off_topic';
  return cleaned.replace(/[^a-z0-9_-]/g, '_').slice(0, 32) || 'general';
}

const TOPIC_LABELS: Record<string, string> = {
  career: 'Career & Work',
  marriage: 'Marriage & Love',
  money: 'Money & Finance',
  health: 'Health & Energy',
  family: 'Family & Home',
  education: 'Education',
  travel: 'Travel & Relocation',
  property: 'Property & Assets',
  timing: 'Timing & Decisions',
  general: 'General',
  off_topic: 'Off-topic',
};

function formatTopicLabel(key: string): string {
  return (
    TOPIC_LABELS[key] ??
    key.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

function normalizeLanguageBucket(raw: unknown): 'en' | 'hi' | 'hinglish' {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'hi' || s === 'hindi') return 'hi';
  if (s === 'en' || s === 'english') return 'en';
  return 'hinglish';
}

function createEmptySourceBucket(): ConsoleDailySourceBucket {
  return {
    visits: 0,
    signups: 0,
    firstAnswers: 0,
    purchases: 0,
    revenueInr: 0,
  };
}

export function createEmptyDailyRollupDoc(dateIst: string, todayIst: string): ConsoleDailyRollupDoc {
  return {
    dateIst,
    schemaVersion: ANALYTICS_ROLLUP_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    isCompleteDay: dateIst < todayIst,
    newUsers: 0,
    activeUsersCount: 0,
    activeUserHashes: [],
    signupUserHashes: [],
    sessions: 0,
    freeQuestions: 0,
    paidQuestions: 0,
    firstAnswersShown: 0,
    purchasesCount: 0,
    refundsCount: 0,
    refundsInr: 0,
    grossRevenueInr: 0,
    netRevenueInr: 0,
    revenueByKind: {
      packsInr: 0,
      reportsInr: 0,
      subscriptionsInr: 0,
    },
    reportSales: {
      yearlyCount: 0,
      yearlyInr: 0,
      monthlyCount: 0,
      monthlyInr: 0,
      coupleCount: 0,
      coupleInr: 0,
    },
    funnel: {
      landingVisit: 0,
      questionTyped: 0,
      otpSent: 0,
      loginSuccess: 0,
      birthDetailsSaved: 0,
      firstAnswerShown: 0,
      paywallView: 0,
      checkoutOpen: 0,
      paymentSuccess: 0,
    },
    bookingFunnel: {
      bookingView: 0,
      detailsDone: 0,
      checkoutOpen: 0,
      paymentSuccess: 0,
      paymentFailed: 0,
      preBookingWhatsapp: 0,
      postBookingWhatsapp: 0,
    },
    bySource: {},
    byAd: {},
    byLandingPage: {},
    byTopic: {},
    byLanguage: {en: 0, hi: 0, hinglish: 0},
    byDevice: {mobile: 0, tablet: 0, desktop: 0, unknown: 0},
    safetyTriggers: {
      crisis_self_harm: 0,
      medical_symptom: 0,
      safety_redirect: 0,
      health_disclaimer: 0,
      legal_financial_disclaimer: 0,
    },
    aiCostInr: 0,
  };
}

// ---------------------------------------------------------------------------
// Daily Rollup Computation (single bounded scan across missing IST dates)
// ---------------------------------------------------------------------------

interface MutableDayAccumulator {
  doc: ConsoleDailyRollupDoc;
  activeHashes: Set<string>;
  signupHashes: Set<string>;
  visitorEventTimestamps: Map<string, number[]>;
  activeUidsWithEvents: Set<string>;
  activeUidsWithoutEvents: Set<string>;
  deviceSeenVisitors: Set<string>;
  funnelSets: Record<keyof ConsoleDailyRollupFunnel, Set<string>>;
  sourceVisitVisitors: Map<string, Set<string>>;
  adVisitVisitors: Map<string, Set<string>>;
  landingVisitVisitors: Map<string, Set<string>>;
  firstAnswerUsers: Set<string>;
  hasAiUsageCost: boolean;
  askFallbackCostInr: number;
}

function createMutableDay(dateIst: string, todayIst: string): MutableDayAccumulator {
  return {
    doc: createEmptyDailyRollupDoc(dateIst, todayIst),
    activeHashes: new Set<string>(),
    signupHashes: new Set<string>(),
    visitorEventTimestamps: new Map<string, number[]>(),
    activeUidsWithEvents: new Set<string>(),
    activeUidsWithoutEvents: new Set<string>(),
    deviceSeenVisitors: new Set<string>(),
    funnelSets: {
      landingVisit: new Set<string>(),
      questionTyped: new Set<string>(),
      otpSent: new Set<string>(),
      loginSuccess: new Set<string>(),
      birthDetailsSaved: new Set<string>(),
      firstAnswerShown: new Set<string>(),
      paywallView: new Set<string>(),
      checkoutOpen: new Set<string>(),
      paymentSuccess: new Set<string>(),
    },
    sourceVisitVisitors: new Map<string, Set<string>>(),
    adVisitVisitors: new Map<string, Set<string>>(),
    landingVisitVisitors: new Map<string, Set<string>>(),
    firstAnswerUsers: new Set<string>(),
    hasAiUsageCost: false,
    askFallbackCostInr: 0,
  };
}

function ensureSourceBucket(
  map: Record<string, ConsoleDailySourceBucket>,
  key: string
): ConsoleDailySourceBucket {
  if (!map[key]) {
    map[key] = createEmptySourceBucket();
  }
  return map[key];
}

function buildAdBucketKey(source: string, campaign: string, adName: string): string {
  return `${source}|||${campaign}|||${adName}`;
}

function ensureAdBucket(
  map: Record<string, ConsoleDailyAdBucket>,
  source: string,
  campaign: string,
  adName: string
): ConsoleDailyAdBucket {
  const key = buildAdBucketKey(source, campaign, adName);
  if (!map[key]) {
    map[key] = {
      source,
      campaign,
      adName,
      visits: 0,
      signups: 0,
      purchases: 0,
      revenueInr: 0,
    };
  }
  return map[key];
}

function classifyPurchaseRevenueKind(
  productId: string,
  kind?: string
): {bucket: 'packs' | 'reports' | 'subscriptions'; reportType?: 'yearly' | 'monthly' | 'couple'} {
  const pid = productId.trim().toLowerCase();
  if (
    kind === 'subscription' ||
    pid.startsWith('sub_') ||
    pid === 'addon_extra_member' ||
    pid === 'plus' ||
    pid === 'family'
  ) {
    return {bucket: 'subscriptions'};
  }
  if (pid.startsWith('report_') || pid.includes('report')) {
    if (pid.includes('couple')) return {bucket: 'reports', reportType: 'couple'};
    if (pid.includes('month')) return {bucket: 'reports', reportType: 'monthly'};
    return {bucket: 'reports', reportType: 'yearly'};
  }
  return {bucket: 'packs'};
}

function isPaidAskDoc(data: Record<string, unknown>): boolean {
  if (data.isPaid === true || data.paidWithCredit === true || data.creditUsed === true) return true;
  if (typeof data.creditCost === 'number' && data.creditCost > 0) return true;
  const billingSource = String(data.billingSource ?? data.chargeType ?? '').trim().toLowerCase();
  if (
    billingSource === 'credit' ||
    billingSource === 'pack' ||
    billingSource === 'subscription' ||
    billingSource === 'paid'
  ) {
    return true;
  }
  return false;
}

async function safeGetCollectionDocs(
  queryFn: () => Promise<FirebaseFirestore.QuerySnapshot>,
  fallbackFn?: () => Promise<FirebaseFirestore.QuerySnapshot>
): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> {
  try {
    const snap = await queryFn();
    return snap.docs;
  } catch {
    if (fallbackFn) {
      try {
        const snap = await fallbackFn();
        return snap.docs;
      } catch {
        return [];
      }
    }
    return [];
  }
}

/**
 * Computes daily rollups for a set of IST dates using ONE bounded read per source
 * collection across [minDate..maxDate], then persists each day to
 * `analyticsDailyRollups/{dateIst}` so future dashboard loads skip raw scans.
 */
export async function computeAndPersistDailyRollups(params: {
  datesToCompute: string[];
  todayIst: string;
  excludeInternal?: boolean;
  includeTestData?: boolean;
  internalSets?: InternalIdentitySets;
  db?: Firestore;
  persist?: boolean;
}): Promise<Map<string, ConsoleDailyRollupDoc>> {
  const uniqueDates = Array.from(new Set(params.datesToCompute)).sort();
  const result = new Map<string, ConsoleDailyRollupDoc>();
  if (uniqueDates.length === 0) return result;

  const db = params.db ?? getAdminDb();
  const excludeInternal =
    typeof params.excludeInternal === 'boolean'
      ? params.excludeInternal
      : params.includeTestData !== true;
  const minDate = uniqueDates[0];
  const maxDate = uniqueDates[uniqueDates.length - 1];
  const {startUtcIso, endUtcIso} = istDateRangeToUtcIsoBounds(minDate, maxDate);

  const days = new Map<string, MutableDayAccumulator>();
  for (const d of uniqueDates) {
    days.set(d, createMutableDay(d, params.todayIst));
  }

  // Bounded parallel reads (read-only) — scan users with limit(5000) so sibling docs for the same phone
  // (including stub docs without createdAt or earlier docs) always group to 1 person without any DB writes.
  const [userDocs, askDocs, eventDocs, purchaseDocs, aiUsageDocs, resolvedInternalSets] =
    await Promise.all([
      safeGetCollectionDocs(() => db.collection('users').limit(5000).get()),
      safeGetCollectionDocs(
        () =>
          db
            .collection('asks')
            .where('createdAt', '>=', startUtcIso)
            .where('createdAt', '<=', endUtcIso)
            .get(),
        () => db.collection('asks').limit(10000).get()
      ),
      safeGetCollectionDocs(
        () =>
          db
            .collection('analyticsEvents')
            .where('dateIst', '>=', minDate)
            .where('dateIst', '<=', maxDate)
            .get(),
        () => db.collection('analyticsEvents').limit(15000).get()
      ),
      safeGetCollectionDocs(
        () =>
          db
            .collection('purchases')
            .where('createdAt', '>=', startUtcIso)
            .where('createdAt', '<=', endUtcIso)
            .get(),
        () => db.collection('purchases').limit(5000).get()
      ),
      safeGetCollectionDocs(
        () =>
          db
            .collection('aiUsage')
            .where('dateIst', '>=', minDate)
            .where('dateIst', '<=', maxDate)
            .get(),
        () => db.collection('aiUsage').limit(365).get()
      ),
      excludeInternal
        ? params.internalSets
          ? Promise.resolve(params.internalSets)
          : resolveInternalAndTestIdentitySets(db)
        : Promise.resolve<InternalIdentitySets | null>(null),
    ]);

  // Enrich internal identity set with any user docs matching staff emails/phones/test flags
  // AND any visitorKeys linked to an internal/test UID in analyticsEvents.
  if (excludeInternal && resolvedInternalSets) {
    for (const doc of userDocs) {
      const data = (doc.data() ?? {}) as Record<string, unknown>;
      if (isInternalOrTestRecord({uid: doc.id, raw: data, internalSets: resolvedInternalSets})) {
        resolvedInternalSets.uids.add(doc.id);
        const rawPhone =
          typeof data.phone === 'string'
            ? data.phone
            : typeof data.phoneNumber === 'string'
              ? data.phoneNumber
              : '';
        const normPhone = rawPhone ? normalizeE164Phone(rawPhone) : null;
        if (normPhone) resolvedInternalSets.phones.add(normPhone);
      }
    }
    for (const doc of eventDocs) {
      const data = (doc.data() ?? {}) as Record<string, unknown>;
      const uid = typeof data.uid === 'string' && data.uid.trim() ? data.uid.trim() : null;
      const vk =
        typeof data.visitorKey === 'string' && data.visitorKey.trim()
          ? data.visitorKey.trim()
          : null;
      if (uid && isInternalOrTestRecord({uid, raw: data, internalSets: resolvedInternalSets})) {
        resolvedInternalSets.uids.add(uid);
        if (vk && vk !== 'anon') {
          resolvedInternalSets.visitorKeys.add(vk);
        }
      }
    }
  }

  // Group user docs by normalized E.164 phone number (read-only) so duplicate records for 1 person
  // count as 1 signup, 1 active user, and inherit the best attribution across all their records.
  const uidToPersonKey = new Map<string, string>();
  const personGroups = new Map<
    string,
    Array<{uid: string; data: Record<string, unknown>}>
  >();

  for (const doc of userDocs) {
    const data = (doc.data() ?? {}) as Record<string, unknown>;
    const uid = doc.id;
    if (
      excludeInternal &&
      isInternalOrTestRecord({uid, raw: data, internalSets: resolvedInternalSets})
    ) {
      continue;
    }
    const rawPhone =
      typeof data.phone === 'string'
        ? data.phone
        : typeof data.phoneNumber === 'string'
          ? data.phoneNumber
          : '';
    const normPhone = rawPhone ? normalizeE164Phone(rawPhone) : null;
    const personKey = normPhone ? `phone:${normPhone}` : `uid:${uid}`;
    uidToPersonKey.set(uid, personKey);
    const group = personGroups.get(personKey);
    if (group) {
      group.push({uid, data});
    } else {
      personGroups.set(personKey, [{uid, data}]);
    }
  }

  const resolvePersonKeyForUid = (uid: string | null | undefined): string | null => {
    const clean = typeof uid === 'string' ? uid.trim() : '';
    if (!clean) return null;
    return uidToPersonKey.get(clean) ?? `uid:${clean}`;
  };

  // Map visitorKey -> personKey across non-bot events so pre-login + post-login events within 30m merge into 1 session
  const visitorKeyToPersonKey = new Map<string, string>();
  const eventAttrsByPersonKey = new Map<string, SourceAttributionInput[]>();
  const sortedEventDocs = [...eventDocs].sort((a, b) => {
    const ta = toIsoSafe((a.data() as Record<string, unknown>)?.createdAt);
    const tb = toIsoSafe((b.data() as Record<string, unknown>)?.createdAt);
    return ta.localeCompare(tb);
  });

  for (const doc of sortedEventDocs) {
    const data = (doc.data() ?? {}) as Record<string, unknown>;
    if (isBotAnalyticsEventDoc(data)) continue;
    const uid = typeof data.uid === 'string' && data.uid.trim() ? data.uid.trim() : null;
    const vk =
      typeof data.visitorKey === 'string' && data.visitorKey.trim() ? data.visitorKey.trim() : null;
    if (
      excludeInternal &&
      isInternalOrTestRecord({uid, visitorKey: vk, raw: data, internalSets: resolvedInternalSets})
    ) {
      continue;
    }
    const personKey = resolvePersonKeyForUid(uid);
    if (personKey && vk && vk !== 'anon' && !visitorKeyToPersonKey.has(vk)) {
      visitorKeyToPersonKey.set(vk, personKey);
    }
    if (personKey) {
      const attr = extractAttributionFromDoc(data);
      if (attr) {
        const list = eventAttrsByPersonKey.get(personKey);
        if (list) list.push(attr);
        else eventAttrsByPersonKey.set(personKey, [attr]);
      }
    }
  }

  // 1. Process Grouped People (newUsers, signup cohorts, acquisition source signups — 1 per phone)
  const personAttributionByKey = new Map<string, SourceAttributionInput>();
  const personCreatedAtByKey = new Map<string, string>();

  for (const [personKey, group] of personGroups.entries()) {
    let earliestCreatedAtIso = '';
    const lastActiveDates = new Set<string>();
    const docAttrs: Array<SourceAttributionInput | null> = [];

    for (const entry of group) {
      docAttrs.push(extractAttributionFromDoc(entry.data));
      const createdCandidate =
        toIsoSafe(entry.data.createdAt) ||
        toIsoSafe(entry.data.signedUpAt) ||
        toIsoSafe(entry.data.lastPhoneLoginAt) ||
        toIsoSafe(entry.data.updatedAt);
      if (createdCandidate && (!earliestCreatedAtIso || createdCandidate < earliestCreatedAtIso)) {
        earliestCreatedAtIso = createdCandidate;
      }
      const activeDate = toIstDateFromUnknown(entry.data.lastActiveAt);
      if (activeDate) lastActiveDates.add(activeDate);
    }

    const bestAttr = pickBestAttribution([
      ...docAttrs,
      ...(eventAttrsByPersonKey.get(personKey) ?? []),
    ]);
    if (bestAttr) {
      personAttributionByKey.set(personKey, bestAttr);
    }
    if (earliestCreatedAtIso) {
      personCreatedAtByKey.set(personKey, earliestCreatedAtIso);
    }

    const personHash = hashUidForRollup(personKey);
    const signupDate = toIstDateFromUnknown(earliestCreatedAtIso);
    if (signupDate && days.has(signupDate)) {
      const acc = days.get(signupDate)!;
      acc.doc.newUsers += 1;
      acc.signupHashes.add(personHash);
      acc.activeHashes.add(personHash);
      acc.activeUidsWithoutEvents.add(personKey);

      const source = normalizeAcquisitionSource(bestAttr, {
        createdAt: earliestCreatedAtIso || undefined,
      });
      ensureSourceBucket(acc.doc.bySource, source).signups += 1;

      const decodedAdName = decodeAttributionDisplayValue(bestAttr?.utmContent);
      if (decodedAdName) {
        const decodedCampaign = decodeAttributionDisplayValue(bestAttr?.utmCampaign) || '—';
        if (!acc.doc.byAd) acc.doc.byAd = {};
        ensureAdBucket(acc.doc.byAd, source, decodedCampaign, decodedAdName).signups += 1;
      }

      const landingPath = bestAttr?.landingPath ? bestAttr.landingPath.trim() : '';
      if (landingPath) {
        ensureSourceBucket(acc.doc.byLandingPage, landingPath).signups += 1;
      }
    }

    for (const lastActiveDate of lastActiveDates) {
      if (days.has(lastActiveDate)) {
        const activeDay = days.get(lastActiveDate)!;
        activeDay.activeHashes.add(personHash);
        activeDay.activeUidsWithoutEvents.add(personKey);
      }
    }
  }

  // 2. Process Asks (free vs paid questions, active users, topics, language, safety triggers, fallback AI cost)
  for (const doc of askDocs) {
    const data = (doc.data() ?? {}) as Record<string, unknown>;
    const uid = String(data.uid ?? '').trim();
    if (
      excludeInternal &&
      isInternalOrTestRecord({uid, raw: data, internalSets: resolvedInternalSets})
    ) {
      continue;
    }

    const askDate = toIstDateFromUnknown(data.createdAt);
    if (!askDate || !days.has(askDate)) continue;
    const acc = days.get(askDate)!;

    const personKey = resolvePersonKeyForUid(uid);
    if (personKey) {
      acc.activeHashes.add(hashUidForRollup(personKey));
      acc.activeUidsWithoutEvents.add(personKey);
    }

    if (isPaidAskDoc(data)) {
      acc.doc.paidQuestions += 1;
    } else {
      acc.doc.freeQuestions += 1;
    }

    // Topic breakdown (aggregate counts only — NEVER reads or stores question text!)
    const answerObj =
      data.answer && typeof data.answer === 'object'
        ? (data.answer as Record<string, unknown>)
        : null;
    const topicKey = normalizeTopicKey(
      data.rulesArea ?? answerObj?.lifeArea ?? data.pillar ?? data.topic ?? 'general'
    );
    acc.doc.byTopic[topicKey] = (acc.doc.byTopic[topicKey] ?? 0) + 1;

    // Language breakdown
    const lang = normalizeLanguageBucket(data.language);
    acc.doc.byLanguage[lang] += 1;

    // Safety-gate triggers by category
    const safetyKind = String(data.safetyKind ?? '').trim().toLowerCase();
    const disclaimerKind = String(data.disclaimerKind ?? data.safetyCategory ?? '').trim().toLowerCase();
    if (safetyKind === 'crisis_self_harm' || safetyKind === 'self_harm') {
      acc.doc.safetyTriggers.crisis_self_harm += 1;
    } else if (safetyKind === 'medical_symptom' || safetyKind === 'medical_emergency') {
      acc.doc.safetyTriggers.medical_symptom += 1;
    } else if (data.safetyRedirect === true || data.safetyIntercepted === true) {
      acc.doc.safetyTriggers.safety_redirect += 1;
    }
    if (disclaimerKind === 'health_disclaimer' || data.healthDisclaimerShown === true) {
      acc.doc.safetyTriggers.health_disclaimer += 1;
    }
    if (
      disclaimerKind === 'legal_financial_disclaimer' ||
      data.legalFinancialDisclaimerShown === true
    ) {
      acc.doc.safetyTriggers.legal_financial_disclaimer += 1;
    }

    // Fallback AI cost from asks if aiUsage doc is absent
    const answerTrace =
      data.answerTrace && typeof data.answerTrace === 'object'
        ? (data.answerTrace as {generation?: {costInr?: number; costUsd?: number}})
        : null;
    const costInr =
      typeof answerTrace?.generation?.costInr === 'number' && Number.isFinite(answerTrace.generation.costInr)
        ? answerTrace.generation.costInr
        : typeof data.costInr === 'number' && Number.isFinite(data.costInr)
          ? data.costInr
          : typeof data.costUsd === 'number' && Number.isFinite(data.costUsd)
            ? data.costUsd * USD_TO_INR_RATE
            : 0;
    if (costInr > 0) {
      acc.askFallbackCostInr += costInr;
    }
  }

  // 3. Process Funnel Events (30-min sessions, bot exclusion, 9-step funnel, source visits, landing pages, device split, first answers)
  for (const doc of sortedEventDocs) {
    const data = (doc.data() ?? {}) as Record<string, unknown>;
    if (isBotAnalyticsEventDoc(data)) continue;

    const rawUid = typeof data.uid === 'string' && data.uid.trim() ? data.uid.trim() : null;
    const rawVisitorKey =
      typeof data.visitorKey === 'string' && data.visitorKey.trim()
        ? data.visitorKey.trim()
        : null;
    const resolvedPersonKey =
      resolvePersonKeyForUid(rawUid) ||
      (rawVisitorKey && rawVisitorKey !== 'anon'
        ? visitorKeyToPersonKey.get(rawVisitorKey) ?? null
        : null);

    if (
      excludeInternal &&
      isInternalOrTestRecord({
        uid: rawUid,
        visitorKey: rawVisitorKey,
        raw: data,
        internalSets: resolvedInternalSets,
      })
    ) {
      continue;
    }

    const eventDate =
      (typeof data.dateIst === 'string' && isValidIstDate(data.dateIst)
        ? data.dateIst
        : toIstDateFromUnknown(data.createdAt)) ?? null;
    if (!eventDate || !days.has(eventDate)) continue;

    const acc = days.get(eventDate)!;
    const eventName = String(data.event ?? '').trim();
    const visitorKey =
      rawVisitorKey && rawVisitorKey !== 'anon' ? rawVisitorKey : resolvedPersonKey || doc.id;
    const sessionActorKey = resolvedPersonKey ? `p:${resolvedPersonKey}` : `v:${visitorKey}`;
    const actorKey = sessionActorKey;

    const eventTsMs = Date.parse(toIsoSafe(data.createdAt));
    const tsList = acc.visitorEventTimestamps.get(sessionActorKey) ?? [];
    tsList.push(Number.isFinite(eventTsMs) ? eventTsMs : 0);
    acc.visitorEventTimestamps.set(sessionActorKey, tsList);

    if (resolvedPersonKey) {
      acc.activeHashes.add(hashUidForRollup(resolvedPersonKey));
      acc.activeUidsWithEvents.add(resolvedPersonKey);
    }

    // Device split (mobile / tablet / desktop / unknown, deduplicated per visitor per day)
    if (!acc.deviceSeenVisitors.has(sessionActorKey)) {
      const dev = normalizeDeviceType(
        data.deviceType,
        typeof data.userAgent === 'string' ? data.userAgent : null
      );
      if (dev === 'mobile' || dev === 'tablet' || dev === 'desktop') {
        acc.deviceSeenVisitors.add(sessionActorKey);
        acc.doc.byDevice[dev] += 1;
      } else if (eventName === 'page_visit' || eventName === 'hero_view') {
        acc.deviceSeenVisitors.add(sessionActorKey);
        acc.doc.byDevice.unknown += 1;
      }
    }

    const attr = pickBestAttribution([
      extractAttributionFromDoc(data),
      resolvedPersonKey ? personAttributionByKey.get(resolvedPersonKey) ?? null : null,
    ]);
    const eventCreatedAt =
      (resolvedPersonKey ? personCreatedAtByKey.get(resolvedPersonKey) : undefined) ||
      toIsoSafe(data.createdAt) ||
      undefined;
    const source = normalizeAcquisitionSource(attr, {
      createdAt: eventCreatedAt,
      userAgent: typeof data.userAgent === 'string' ? data.userAgent : undefined,
    });
    const landingPath = attr?.landingPath ? attr.landingPath.trim() : '';

    // Map events to the 9 conversion funnel steps + astrologer call booking funnel
    if (eventName === 'page_visit' || eventName === 'hero_view' || eventName === 'link_opened') {
      acc.funnelSets.landingVisit.add(sessionActorKey);
      let sVisitors = acc.sourceVisitVisitors.get(source);
      if (!sVisitors) {
        sVisitors = new Set<string>();
        acc.sourceVisitVisitors.set(source, sVisitors);
      }
      if (!sVisitors.has(sessionActorKey)) {
        sVisitors.add(sessionActorKey);
        ensureSourceBucket(acc.doc.bySource, source).visits += 1;
      }
      const decodedAdName = decodeAttributionDisplayValue(attr?.utmContent);
      if (decodedAdName) {
        const decodedCampaign = decodeAttributionDisplayValue(attr?.utmCampaign) || '—';
        const adKey = buildAdBucketKey(source, decodedCampaign, decodedAdName);
        let adVisitors = acc.adVisitVisitors.get(adKey);
        if (!adVisitors) {
          adVisitors = new Set<string>();
          acc.adVisitVisitors.set(adKey, adVisitors);
        }
        if (!adVisitors.has(sessionActorKey)) {
          adVisitors.add(sessionActorKey);
          if (!acc.doc.byAd) acc.doc.byAd = {};
          ensureAdBucket(acc.doc.byAd, source, decodedCampaign, decodedAdName).visits += 1;
        }
      }
      if (landingPath) {
        let lVisitors = acc.landingVisitVisitors.get(landingPath);
        if (!lVisitors) {
          lVisitors = new Set<string>();
          acc.landingVisitVisitors.set(landingPath, lVisitors);
        }
        if (!lVisitors.has(sessionActorKey)) {
          lVisitors.add(sessionActorKey);
          ensureSourceBucket(acc.doc.byLandingPage, landingPath).visits += 1;
        }
      }
    } else if (
      eventName === 'hero_input_focus' ||
      eventName === 'chip_tap' ||
      eventName === 'hero_submit'
    ) {
      acc.funnelSets.questionTyped.add(sessionActorKey);
    } else if (eventName === 'otp_sent') {
      acc.funnelSets.otpSent.add(sessionActorKey);
    } else if (eventName === 'otp_verified') {
      acc.funnelSets.loginSuccess.add(actorKey);
    } else if (eventName === 'birth_details_done') {
      acc.funnelSets.birthDetailsSaved.add(actorKey);
    } else if (eventName === 'first_answer_shown' || eventName === 'first_reading_shown') {
      if (!acc.firstAnswerUsers.has(actorKey)) {
        acc.firstAnswerUsers.add(actorKey);
        acc.funnelSets.firstAnswerShown.add(actorKey);
        acc.doc.firstAnswersShown += 1;
        ensureSourceBucket(acc.doc.bySource, source).firstAnswers += 1;
        if (landingPath) {
          ensureSourceBucket(acc.doc.byLandingPage, landingPath).firstAnswers += 1;
        }
      }
    } else if (eventName === 'paywall_view') {
      acc.funnelSets.paywallView.add(actorKey);
    } else if (eventName === 'checkout_started') {
      acc.funnelSets.checkoutOpen.add(actorKey);
    } else if (eventName === 'payment_succeeded') {
      acc.funnelSets.paymentSuccess.add(actorKey);
    } else if (eventName === 'booking_view') {
      if (acc.doc.bookingFunnel) acc.doc.bookingFunnel.bookingView += 1;
    } else if (eventName === 'details_done') {
      if (acc.doc.bookingFunnel) acc.doc.bookingFunnel.detailsDone += 1;
    } else if (eventName === 'checkout_open') {
      if (acc.doc.bookingFunnel) acc.doc.bookingFunnel.checkoutOpen += 1;
    } else if (eventName === 'payment_success') {
      if (acc.doc.bookingFunnel) acc.doc.bookingFunnel.paymentSuccess += 1;
    } else if (eventName === 'payment_failed') {
      if (acc.doc.bookingFunnel) acc.doc.bookingFunnel.paymentFailed += 1;
    } else if (eventName === 'pre_booking_whatsapp') {
      if (acc.doc.bookingFunnel) acc.doc.bookingFunnel.preBookingWhatsapp += 1;
    } else if (eventName === 'post_booking_whatsapp') {
      if (acc.doc.bookingFunnel) acc.doc.bookingFunnel.postBookingWhatsapp += 1;
    }
  }

  // 4. Process Purchases (revenue by kind, report sales, refunds, source & landing revenue)
  for (const doc of purchaseDocs) {
    const data = (doc.data() ?? {}) as Record<string, unknown>;
    const uid = String(data.uid ?? '').trim();
    if (
      excludeInternal &&
      isInternalOrTestRecord({uid, raw: data, internalSets: resolvedInternalSets})
    ) {
      continue;
    }

    const personKey = resolvePersonKeyForUid(uid);
    const status = String(data.status ?? '').trim().toLowerCase();
    const amountInr =
      typeof data.amountInr === 'number' && Number.isFinite(data.amountInr)
        ? data.amountInr
        : typeof data.amountPaise === 'number' && Number.isFinite(data.amountPaise)
          ? data.amountPaise / 100
          : 0;
    const productId = String(data.productId ?? 'pack_1');
    const kind = typeof data.kind === 'string' ? data.kind : undefined;
    const attr = pickBestAttribution([
      extractAttributionFromDoc(data),
      personKey ? personAttributionByKey.get(personKey) ?? null : null,
    ]);
    const purchaseCreatedAt =
      (personKey ? personCreatedAtByKey.get(personKey) : undefined) ||
      toIsoSafe(data.paidAt ?? data.createdAt) ||
      undefined;
    const source = normalizeAcquisitionSource(attr, {
      createdAt: purchaseCreatedAt,
    });
    const landingPath = attr?.landingPath ? attr.landingPath.trim() : '';

    if (status === 'paid' || status === 'refunded') {
      const paidDate = toIstDateFromUnknown(data.paidAt ?? data.createdAt);
      if (paidDate && days.has(paidDate)) {
        const acc = days.get(paidDate)!;
        if (personKey) {
          acc.activeHashes.add(hashUidForRollup(personKey));
          acc.activeUidsWithoutEvents.add(personKey);
        }
        if (status === 'paid') {
          acc.doc.purchasesCount += 1;
          acc.doc.grossRevenueInr = round2(acc.doc.grossRevenueInr + amountInr);
          acc.funnelSets.paymentSuccess.add(personKey ? `p:${personKey}` : `order:${doc.id}`);

          const classified = classifyPurchaseRevenueKind(productId, kind);
          if (classified.bucket === 'packs') {
            acc.doc.revenueByKind.packsInr = round2(acc.doc.revenueByKind.packsInr + amountInr);
          } else if (classified.bucket === 'reports') {
            acc.doc.revenueByKind.reportsInr = round2(acc.doc.revenueByKind.reportsInr + amountInr);
            if (classified.reportType === 'yearly') {
              acc.doc.reportSales.yearlyCount += 1;
              acc.doc.reportSales.yearlyInr = round2(acc.doc.reportSales.yearlyInr + amountInr);
            } else if (classified.reportType === 'monthly') {
              acc.doc.reportSales.monthlyCount += 1;
              acc.doc.reportSales.monthlyInr = round2(acc.doc.reportSales.monthlyInr + amountInr);
            } else if (classified.reportType === 'couple') {
              acc.doc.reportSales.coupleCount += 1;
              acc.doc.reportSales.coupleInr = round2(acc.doc.reportSales.coupleInr + amountInr);
            }
          } else {
            acc.doc.revenueByKind.subscriptionsInr = round2(
              acc.doc.revenueByKind.subscriptionsInr + amountInr
            );
          }

          const srcBucket = ensureSourceBucket(acc.doc.bySource, source);
          srcBucket.purchases += 1;
          srcBucket.revenueInr = round2(srcBucket.revenueInr + amountInr);

          const decodedAdName = decodeAttributionDisplayValue(attr?.utmContent);
          if (decodedAdName) {
            const decodedCampaign = decodeAttributionDisplayValue(attr?.utmCampaign) || '—';
            if (!acc.doc.byAd) acc.doc.byAd = {};
            const adBucket = ensureAdBucket(acc.doc.byAd, source, decodedCampaign, decodedAdName);
            adBucket.purchases += 1;
            adBucket.revenueInr = round2(adBucket.revenueInr + amountInr);
          }

          if (landingPath) {
            const lpBucket = ensureSourceBucket(acc.doc.byLandingPage, landingPath);
            lpBucket.purchases += 1;
            lpBucket.revenueInr = round2(lpBucket.revenueInr + amountInr);
          }
        } else if (status === 'refunded' && data.paidAt) {
          // Include original paid amount in grossRevenue on paidDate so refundedDate subtracts it cleanly
          acc.doc.grossRevenueInr = round2(acc.doc.grossRevenueInr + amountInr);
        }
      }
    }

    if (status === 'refunded') {
      const refundDate = toIstDateFromUnknown(data.refundedAt ?? data.updatedAt ?? data.createdAt);
      if (refundDate && days.has(refundDate)) {
        const acc = days.get(refundDate)!;
        acc.doc.refundsCount += 1;
        acc.doc.refundsInr = round2(acc.doc.refundsInr + amountInr);
      }
    }
  }

  // 5. Process AI Usage daily cost docs
  for (const doc of aiUsageDocs) {
    const data = (doc.data() ?? {}) as Record<string, unknown>;
    const dateIst =
      (typeof data.dateIst === 'string' && isValidIstDate(data.dateIst)
        ? data.dateIst
        : isValidIstDate(doc.id)
          ? doc.id
          : null) ?? null;
    if (!dateIst || !days.has(dateIst)) continue;
    const acc = days.get(dateIst)!;
    const costInr =
      typeof data.estimatedCostInr === 'number' && Number.isFinite(data.estimatedCostInr)
        ? data.estimatedCostInr
        : typeof data.totalCostUsd === 'number' && Number.isFinite(data.totalCostUsd)
          ? data.totalCostUsd * USD_TO_INR_RATE
          : 0;
    if (costInr > 0) {
      acc.doc.aiCostInr = round2(costInr);
      acc.hasAiUsageCost = true;
    }
  }

  // 6. Finalize each day's rollup document
  const nowIso = new Date().toISOString();
  const persistPromises: Array<Promise<unknown>> = [];

  for (const [dateIst, acc] of days.entries()) {
    acc.doc.updatedAt = nowIso;
    acc.doc.isCompleteDay = dateIst < params.todayIst;
    acc.doc.activeUserHashes = Array.from(acc.activeHashes).slice(0, MAX_HASHES_PER_DAY);
    acc.doc.signupUserHashes = Array.from(acc.signupHashes).slice(0, MAX_HASHES_PER_DAY);
    acc.doc.activeUsersCount = acc.activeHashes.size;

    // 30-minute inactivity session count across all non-bot visitors, plus 1 session for active users without client events
    let totalSessions = 0;
    for (const timestamps of acc.visitorEventTimestamps.values()) {
      totalSessions += countSessionsFromTimestamps(timestamps, SESSION_INACTIVITY_MS);
    }
    for (const uid of acc.activeUidsWithoutEvents) {
      if (!acc.activeUidsWithEvents.has(uid)) {
        totalSessions += 1;
      }
    }
    acc.doc.sessions = totalSessions;

    acc.doc.netRevenueInr = round2(Math.max(0, acc.doc.grossRevenueInr - acc.doc.refundsInr));

    acc.doc.funnel = {
      landingVisit: acc.funnelSets.landingVisit.size,
      questionTyped: acc.funnelSets.questionTyped.size,
      otpSent: acc.funnelSets.otpSent.size,
      loginSuccess: acc.funnelSets.loginSuccess.size,
      birthDetailsSaved: acc.funnelSets.birthDetailsSaved.size,
      firstAnswerShown: acc.funnelSets.firstAnswerShown.size,
      paywallView: acc.funnelSets.paywallView.size,
      checkoutOpen: acc.funnelSets.checkoutOpen.size,
      paymentSuccess: acc.funnelSets.paymentSuccess.size,
    };

    if (!acc.hasAiUsageCost && acc.askFallbackCostInr > 0) {
      acc.doc.aiCostInr = round2(acc.askFallbackCostInr);
    }

    result.set(dateIst, acc.doc);

    const cacheKey = excludeInternal ? dateIst : `all:${dateIst}`;
    rollupMemoryCache.set(cacheKey, {doc: acc.doc, cachedAt: Date.now()});

    if (params.persist !== false && excludeInternal) {
      persistPromises.push(
        db
          .collection(ANALYTICS_ROLLUP_COLLECTION)
          .doc(dateIst)
          .set(acc.doc, {merge: false})
          .catch(() => {})
      );
    }
  }

  if (persistPromises.length > 0) {
    await Promise.all(persistPromises);
  }

  return result;
}

/**
 * Loads daily rollups for [minDate..maxDate], reading cached/persisted
 * `analyticsDailyRollups/{dateIst}` docs first and only recomputing missing
 * or stale days.
 */
export async function loadDailyRollupsForRange(params: {
  dates: string[];
  todayIst: string;
  forceRefresh?: boolean;
  excludeInternal?: boolean;
  includeTestData?: boolean;
  internalSets?: InternalIdentitySets;
  db?: Firestore;
}): Promise<{
  rollups: Map<string, ConsoleDailyRollupDoc>;
  cacheHits: number;
  computedCount: number;
}> {
  const uniqueDates = Array.from(new Set(params.dates)).sort();
  const rollups = new Map<string, ConsoleDailyRollupDoc>();
  if (uniqueDates.length === 0) {
    return {rollups, cacheHits: 0, computedCount: 0};
  }

  const db = params.db ?? getAdminDb();
  const forceRefresh = params.forceRefresh === true;
  const excludeInternal =
    typeof params.excludeInternal === 'boolean'
      ? params.excludeInternal
      : params.includeTestData !== true;
  const nowMs = Date.now();
  const datesToFetchFromFirestore: string[] = [];

  if (!forceRefresh) {
    for (const dateIst of uniqueDates) {
      const cacheKey = excludeInternal ? dateIst : `all:${dateIst}`;
      const mem = rollupMemoryCache.get(cacheKey);
      if (mem) {
        const ttl = dateIst >= params.todayIst ? TODAY_ROLLUP_TTL_MS : PAST_ROLLUP_MEMORY_TTL_MS;
        if (nowMs - mem.cachedAt < ttl) {
          rollups.set(dateIst, mem.doc);
          continue;
        }
      }
      datesToFetchFromFirestore.push(dateIst);
    }
  } else {
    datesToFetchFromFirestore.push(...uniqueDates);
  }

  const missingOrStaleDates: string[] = [];
  let cacheHits = rollups.size;

  if (!forceRefresh && excludeInternal && datesToFetchFromFirestore.length > 0) {
    const minFetch = datesToFetchFromFirestore[0];
    const maxFetch = datesToFetchFromFirestore[datesToFetchFromFirestore.length - 1];
    const storedDocs = await safeGetCollectionDocs(() =>
      db
        .collection(ANALYTICS_ROLLUP_COLLECTION)
        .where('dateIst', '>=', minFetch)
        .where('dateIst', '<=', maxFetch)
        .get()
    );
    const storedMap = new Map<string, ConsoleDailyRollupDoc>();
    for (const snap of storedDocs) {
      const d = snap.data() as Partial<ConsoleDailyRollupDoc> | undefined;
      if (!d || d.schemaVersion !== ANALYTICS_ROLLUP_SCHEMA_VERSION) continue;
      const key = typeof d.dateIst === 'string' ? d.dateIst : snap.id;
      storedMap.set(key, d as ConsoleDailyRollupDoc);
    }

    for (const dateIst of datesToFetchFromFirestore) {
      const stored = storedMap.get(dateIst);
      if (stored) {
        const isPastComplete = dateIst < params.todayIst && stored.isCompleteDay === true;
        const updatedMs = Date.parse(stored.updatedAt || '');
        const isFreshToday =
          dateIst >= params.todayIst &&
          Number.isFinite(updatedMs) &&
          nowMs - updatedMs < TODAY_ROLLUP_TTL_MS;
        if (isPastComplete || isFreshToday) {
          rollups.set(dateIst, stored);
          rollupMemoryCache.set(dateIst, {doc: stored, cachedAt: nowMs});
          cacheHits += 1;
          continue;
        }
      }
      missingOrStaleDates.push(dateIst);
    }
  } else {
    missingOrStaleDates.push(...datesToFetchFromFirestore);
  }

  let computedCount = 0;
  if (missingOrStaleDates.length > 0) {
    const computed = await computeAndPersistDailyRollups({
      datesToCompute: missingOrStaleDates,
      todayIst: params.todayIst,
      excludeInternal,
      internalSets: params.internalSets,
      db,
      persist: excludeInternal,
    });
    for (const [dateIst, doc] of computed.entries()) {
      rollups.set(dateIst, doc);
      computedCount += 1;
    }
  }

  // Fill any still-missing dates with empty rollup objects
  for (const dateIst of uniqueDates) {
    if (!rollups.has(dateIst)) {
      rollups.set(dateIst, createEmptyDailyRollupDoc(dateIst, params.todayIst));
    }
  }

  return {rollups, cacheHits, computedCount};
}

// ---------------------------------------------------------------------------
// Active Subscriptions & MRR Snapshot
// ---------------------------------------------------------------------------

interface SubscriptionMrrSnapshot {
  plusCount: number;
  familyCount: number;
  totalActive: number;
  mrrInr: number;
  previousTotalActive: number;
  previousMrrInr: number;
}

async function computeActiveSubscriptionsSnapshot(params: {
  db: Firestore;
  toIst: string;
  previousToIst: string;
  excludeInternal?: boolean;
  internalSets?: InternalIdentitySets | null;
}): Promise<SubscriptionMrrSnapshot> {
  const docs = await safeGetCollectionDocs(() =>
    params.db.collection('subscriptions').limit(5000).get()
  );

  const activeStatuses = new Set(['active', 'authenticated', 'grace']);
  const {endUtcIso: curEndIso} = istDateRangeToUtcIsoBounds(params.toIst, params.toIst);
  const {endUtcIso: prevEndIso} = istDateRangeToUtcIsoBounds(
    params.previousToIst,
    params.previousToIst
  );

  let plusCount = 0;
  let familyCount = 0;
  let mrrInr = 0;
  let previousTotalActive = 0;
  let previousMrrInr = 0;

  for (const snap of docs) {
    const d = (snap.data() ?? {}) as Record<string, unknown>;
    const uid = String(d.uid ?? '').trim();
    if (
      params.excludeInternal !== false &&
      isInternalOrTestRecord({uid, raw: d, internalSets: params.internalSets})
    ) {
      continue;
    }

    const status = String(d.status ?? '').trim().toLowerCase();
    const planKey = String(d.planKey ?? d.plan ?? '').trim().toUpperCase();
    const extraMembers =
      typeof d.extraMembers === 'number' && Number.isFinite(d.extraMembers)
        ? Math.max(0, Math.floor(d.extraMembers))
        : 0;
    const monthlyValue =
      planKey === 'FAMILY'
        ? RAZORPAY_SUBSCRIPTION_PLANS.FAMILY.baseAmountInr +
          extraMembers * RAZORPAY_SUBSCRIPTION_PLANS.FAMILY.extraMemberAddonInr
        : RAZORPAY_SUBSCRIPTION_PLANS.PLUS.baseAmountInr;

    const createdIso = toIsoSafe(d.createdAt ?? d.startedAt);
    const endedIso = toIsoSafe(d.endedAt ?? d.cancelledAt);

    const activeNow =
      activeStatuses.has(status) && (!createdIso || createdIso <= curEndIso);
    if (activeNow) {
      if (planKey === 'FAMILY') familyCount += 1;
      else plusCount += 1;
      mrrInr += monthlyValue;
    }

    const wasActiveAtPrevEnd =
      Boolean(createdIso && createdIso <= prevEndIso) &&
      (activeStatuses.has(status) || Boolean(endedIso && endedIso > prevEndIso));
    if (wasActiveAtPrevEnd) {
      previousTotalActive += 1;
      previousMrrInr += monthlyValue;
    }
  }

  return {
    plusCount,
    familyCount,
    totalActive: plusCount + familyCount,
    mrrInr: round2(mrrInr),
    previousTotalActive,
    previousMrrInr: round2(previousMrrInr),
  };
}

// ---------------------------------------------------------------------------
// Window Aggregation, Funnel, Cohort Retention & Deterministic Insights
// ---------------------------------------------------------------------------

interface PeriodAggregate {
  newUsers: number;
  avgDau: number;
  uniqueActiveUsers: number;
  sessions: number;
  freeQuestions: number;
  paidQuestions: number;
  firstAnswersShown: number;
  purchasesCount: number;
  refundsCount: number;
  refundsInr: number;
  grossRevenueInr: number;
  netRevenueInr: number;
  aiCostInr: number;
  funnel: ConsoleDailyRollupFunnel;
  bookingFunnel: ConsoleDailyBookingFunnel;
  bySource: Record<string, ConsoleDailySourceBucket>;
  byAd: Record<string, ConsoleDailyAdBucket>;
  byLandingPage: Record<string, ConsoleDailySourceBucket>;
  byTopic: Record<string, number>;
  byLanguage: {en: number; hi: number; hinglish: number};
  byDevice: {mobile: number; tablet: number; desktop: number; unknown: number};
  safetyTriggers: ConsoleDailyRollupDoc['safetyTriggers'];
  reportSales: ConsoleDailyRollupDoc['reportSales'];
}

function aggregateRollupsForDates(
  dates: string[],
  rollups: Map<string, ConsoleDailyRollupDoc>
): PeriodAggregate {
  const uniqueActiveSet = new Set<string>();
  let dauSum = 0;

  const agg: PeriodAggregate = {
    newUsers: 0,
    avgDau: 0,
    uniqueActiveUsers: 0,
    sessions: 0,
    freeQuestions: 0,
    paidQuestions: 0,
    firstAnswersShown: 0,
    purchasesCount: 0,
    refundsCount: 0,
    refundsInr: 0,
    grossRevenueInr: 0,
    netRevenueInr: 0,
    aiCostInr: 0,
    funnel: {
      landingVisit: 0,
      questionTyped: 0,
      otpSent: 0,
      loginSuccess: 0,
      birthDetailsSaved: 0,
      firstAnswerShown: 0,
      paywallView: 0,
      checkoutOpen: 0,
      paymentSuccess: 0,
    },
    bookingFunnel: {
      bookingView: 0,
      detailsDone: 0,
      checkoutOpen: 0,
      paymentSuccess: 0,
      paymentFailed: 0,
      preBookingWhatsapp: 0,
      postBookingWhatsapp: 0,
    },
    bySource: {},
    byAd: {},
    byLandingPage: {},
    byTopic: {},
    byLanguage: {en: 0, hi: 0, hinglish: 0},
    byDevice: {mobile: 0, tablet: 0, desktop: 0, unknown: 0},
    safetyTriggers: {
      crisis_self_harm: 0,
      medical_symptom: 0,
      safety_redirect: 0,
      health_disclaimer: 0,
      legal_financial_disclaimer: 0,
    },
    reportSales: {
      yearlyCount: 0,
      yearlyInr: 0,
      monthlyCount: 0,
      monthlyInr: 0,
      coupleCount: 0,
      coupleInr: 0,
    },
  };

  for (const d of dates) {
    const r = rollups.get(d);
    if (!r) continue;
    agg.newUsers += r.newUsers;
    dauSum += r.activeUsersCount;
    for (const h of r.activeUserHashes ?? []) uniqueActiveSet.add(h);
    agg.sessions += r.sessions;
    agg.freeQuestions += r.freeQuestions;
    agg.paidQuestions += r.paidQuestions;
    agg.firstAnswersShown += r.firstAnswersShown;
    agg.purchasesCount += r.purchasesCount;
    agg.refundsCount += r.refundsCount;
    agg.refundsInr = round2(agg.refundsInr + r.refundsInr);
    agg.grossRevenueInr = round2(agg.grossRevenueInr + r.grossRevenueInr);
    agg.netRevenueInr = round2(agg.netRevenueInr + r.netRevenueInr);
    agg.aiCostInr = round2(agg.aiCostInr + r.aiCostInr);

    agg.funnel.landingVisit += r.funnel.landingVisit;
    agg.funnel.questionTyped += r.funnel.questionTyped;
    agg.funnel.otpSent += r.funnel.otpSent;
    agg.funnel.loginSuccess += r.funnel.loginSuccess;
    agg.funnel.birthDetailsSaved += r.funnel.birthDetailsSaved;
    agg.funnel.firstAnswerShown += r.funnel.firstAnswerShown;
    agg.funnel.paywallView += r.funnel.paywallView;
    agg.funnel.checkoutOpen += r.funnel.checkoutOpen;
    agg.funnel.paymentSuccess += r.funnel.paymentSuccess;

    if (r.bookingFunnel) {
      agg.bookingFunnel.bookingView += r.bookingFunnel.bookingView ?? 0;
      agg.bookingFunnel.detailsDone += r.bookingFunnel.detailsDone ?? 0;
      agg.bookingFunnel.checkoutOpen += r.bookingFunnel.checkoutOpen ?? 0;
      agg.bookingFunnel.paymentSuccess += r.bookingFunnel.paymentSuccess ?? 0;
      agg.bookingFunnel.paymentFailed += r.bookingFunnel.paymentFailed ?? 0;
      agg.bookingFunnel.preBookingWhatsapp += r.bookingFunnel.preBookingWhatsapp ?? 0;
      agg.bookingFunnel.postBookingWhatsapp += r.bookingFunnel.postBookingWhatsapp ?? 0;
    }

    for (const [src, b] of Object.entries(r.bySource ?? {})) {
      const target = ensureSourceBucket(agg.bySource, src);
      target.visits += b.visits;
      target.signups += b.signups;
      target.firstAnswers += b.firstAnswers;
      target.purchases += b.purchases;
      target.revenueInr = round2(target.revenueInr + b.revenueInr);
    }

    for (const b of Object.values(r.byAd ?? {})) {
      const target = ensureAdBucket(agg.byAd, b.source, b.campaign, b.adName);
      target.visits += b.visits;
      target.signups += b.signups;
      target.purchases += b.purchases;
      target.revenueInr = round2(target.revenueInr + b.revenueInr);
    }

    for (const [lp, b] of Object.entries(r.byLandingPage ?? {})) {
      const target = ensureSourceBucket(agg.byLandingPage, lp);
      target.visits += b.visits;
      target.signups += b.signups;
      target.firstAnswers += b.firstAnswers;
      target.purchases += b.purchases;
      target.revenueInr = round2(target.revenueInr + b.revenueInr);
    }

    for (const [topic, count] of Object.entries(r.byTopic ?? {})) {
      agg.byTopic[topic] = (agg.byTopic[topic] ?? 0) + count;
    }

    agg.byLanguage.en += r.byLanguage?.en ?? 0;
    agg.byLanguage.hi += r.byLanguage?.hi ?? 0;
    agg.byLanguage.hinglish += r.byLanguage?.hinglish ?? 0;

    agg.byDevice.mobile += r.byDevice?.mobile ?? 0;
    agg.byDevice.tablet += r.byDevice?.tablet ?? 0;
    agg.byDevice.desktop += r.byDevice?.desktop ?? 0;
    agg.byDevice.unknown += r.byDevice?.unknown ?? 0;

    agg.safetyTriggers.crisis_self_harm += r.safetyTriggers?.crisis_self_harm ?? 0;
    agg.safetyTriggers.medical_symptom += r.safetyTriggers?.medical_symptom ?? 0;
    agg.safetyTriggers.safety_redirect += r.safetyTriggers?.safety_redirect ?? 0;
    agg.safetyTriggers.health_disclaimer += r.safetyTriggers?.health_disclaimer ?? 0;
    agg.safetyTriggers.legal_financial_disclaimer +=
      r.safetyTriggers?.legal_financial_disclaimer ?? 0;

    agg.reportSales.yearlyCount += r.reportSales?.yearlyCount ?? 0;
    agg.reportSales.yearlyInr = round2(agg.reportSales.yearlyInr + (r.reportSales?.yearlyInr ?? 0));
    agg.reportSales.monthlyCount += r.reportSales?.monthlyCount ?? 0;
    agg.reportSales.monthlyInr = round2(
      agg.reportSales.monthlyInr + (r.reportSales?.monthlyInr ?? 0)
    );
    agg.reportSales.coupleCount += r.reportSales?.coupleCount ?? 0;
    agg.reportSales.coupleInr = round2(agg.reportSales.coupleInr + (r.reportSales?.coupleInr ?? 0));
  }

  agg.avgDau = dates.length > 0 ? round1(dauSum / dates.length) : 0;
  agg.uniqueActiveUsers = uniqueActiveSet.size;
  return agg;
}

export function buildBookingFunnelWithDropOff(
  bf: ConsoleDailyBookingFunnel
): ConsoleAnalyticsBookingFunnel {
  const ordered: Array<{
    key: 'bookingView' | 'detailsDone' | 'checkoutOpen' | 'paymentSuccess';
    label: string;
  }> = [
    {key: 'bookingView', label: 'Booking page viewed'},
    {key: 'detailsDone', label: 'Details completed'},
    {key: 'checkoutOpen', label: 'Checkout opened'},
    {key: 'paymentSuccess', label: 'Payment succeeded'},
  ];
  const topCount = Math.max(bf.bookingView, ...ordered.map((s) => bf[s.key]));
  const steps = ordered.map((step, idx) => {
    const count = bf[step.key];
    const pctOfTop = topCount > 0 ? round1((count / topCount) * 100) : 0;
    let dropOffPct: number | null = null;
    if (idx > 0) {
      const prevCount = bf[ordered[idx - 1].key];
      if (prevCount > 0) {
        dropOffPct = round1(Math.max(0, ((prevCount - count) / prevCount) * 100));
      }
    }
    return {
      key: step.key,
      label: step.label,
      count,
      pctOfTop,
      dropOffPct,
    };
  });
  return {
    steps,
    paymentFailed: bf.paymentFailed,
    preBookingWhatsapp: bf.preBookingWhatsapp,
    postBookingWhatsapp: bf.postBookingWhatsapp,
  };
}

export function buildFunnelStepsWithDropOff(
  funnel: ConsoleDailyRollupFunnel
): ConsoleAnalyticsFunnelStep[] {
  const ordered: Array<{key: keyof ConsoleDailyRollupFunnel; label: string}> = [
    {key: 'landingVisit', label: 'Landing visit'},
    {key: 'questionTyped', label: 'Question typed'},
    {key: 'otpSent', label: 'OTP sent'},
    {key: 'loginSuccess', label: 'Login success'},
    {key: 'birthDetailsSaved', label: 'Birth details saved'},
    {key: 'firstAnswerShown', label: 'First answer shown'},
    {key: 'paywallView', label: 'Paywall view'},
    {key: 'checkoutOpen', label: 'Checkout open'},
    {key: 'paymentSuccess', label: 'Payment success'},
  ];

  const topCount = Math.max(funnel.landingVisit, ...ordered.map((s) => funnel[s.key]));

  return ordered.map((step, idx) => {
    const count = funnel[step.key];
    const pctOfTop = topCount > 0 ? round1((count / topCount) * 100) : 0;
    let dropOffPct: number | null = null;
    if (idx > 0) {
      const prevCount = funnel[ordered[idx - 1].key];
      if (prevCount > 0) {
        dropOffPct = round1(Math.max(0, ((prevCount - count) / prevCount) * 100));
      }
    }
    return {
      key: step.key,
      label: step.label,
      count,
      pctOfTop,
      dropOffPct,
    };
  });
}

function countUniqueActiveOverTrailingDays(
  endIst: string,
  numDays: number,
  rollups: Map<string, ConsoleDailyRollupDoc>
): number {
  const startIst = addDaysIst(endIst, -(numDays - 1));
  const dates = listIstDatesBetween(startIst, endIst);
  const hashes = new Set<string>();
  for (const d of dates) {
    const r = rollups.get(d);
    if (!r) continue;
    for (const h of r.activeUserHashes ?? []) {
      hashes.add(h);
    }
  }
  return hashes.size;
}

/**
 * Computes weekly signup cohort retention: users returning in
 * Week 1 (days 7..13), Week 2 (days 14..20), and Week 4 (days 28..34)
 * after their signup date.
 */
export function computeWeeklyCohortRetention(params: {
  endIst: string;
  rollups: Map<string, ConsoleDailyRollupDoc>;
  numWeeks?: number;
}): ConsoleAnalyticsCohortRow[] {
  const numWeeks = params.numWeeks ?? 5;
  const rows: ConsoleAnalyticsCohortRow[] = [];

  for (let w = numWeeks; w >= 1; w--) {
    const cohortStart = addDaysIst(params.endIst, -(w * 7) + 1);
    const cohortEnd = addDaysIst(cohortStart, 6);
    const cohortDates = listIstDatesBetween(cohortStart, cohortEnd);

    // Track each user's earliest signup day in this cohort week
    const userSignupDay = new Map<string, string>();
    for (const d of cohortDates) {
      const r = params.rollups.get(d);
      if (!r) continue;
      for (const h of r.signupUserHashes ?? []) {
        if (!userSignupDay.has(h)) userSignupDay.set(h, d);
      }
    }

    const cohortSize = userSignupDay.size;
    let w1Eligible = 0;
    let w1Retained = 0;
    let w2Eligible = 0;
    let w2Retained = 0;
    let w4Eligible = 0;
    let w4Retained = 0;

    for (const [uHash, sDate] of userSignupDay.entries()) {
      const checkWindow = (startOffset: number, endOffset: number): {eligible: boolean; retained: boolean} => {
        const wStart = addDaysIst(sDate, startOffset);
        if (wStart > params.endIst) return {eligible: false, retained: false};
        const wEnd = addDaysIst(sDate, endOffset);
        const boundedEnd = wEnd > params.endIst ? params.endIst : wEnd;
        const windowDates = listIstDatesBetween(wStart, boundedEnd);
        for (const wd of windowDates) {
          const wr = params.rollups.get(wd);
          if (wr && wr.activeUserHashes?.includes(uHash)) {
            return {eligible: true, retained: true};
          }
        }
        return {eligible: true, retained: false};
      };

      const r1 = checkWindow(7, 13);
      if (r1.eligible) {
        w1Eligible += 1;
        if (r1.retained) w1Retained += 1;
      }
      const r2 = checkWindow(14, 20);
      if (r2.eligible) {
        w2Eligible += 1;
        if (r2.retained) w2Retained += 1;
      }
      const r4 = checkWindow(28, 34);
      if (r4.eligible) {
        w4Eligible += 1;
        if (r4.retained) w4Retained += 1;
      }
    }

    rows.push({
      cohortWeekLabel: `${formatShortIstLabel(cohortStart)} – ${formatShortIstLabel(cohortEnd)}`,
      cohortStartIst: cohortStart,
      cohortSize,
      week1Count: w1Retained,
      week1Pct: w1Eligible > 0 ? round1((w1Retained / w1Eligible) * 100) : null,
      week2Count: w2Retained,
      week2Pct: w2Eligible > 0 ? round1((w2Retained / w2Eligible) * 100) : null,
      week4Count: w4Retained,
      week4Pct: w4Eligible > 0 ? round1((w4Retained / w4Eligible) * 100) : null,
    });
  }

  return rows;
}

/**
 * Generates 3–5 structured, plain-English insight items deterministically from
 * aggregated metrics (ZERO LLM calls, ZERO question text or PII).
 * Keeps 'Unknown (before tracking)' out of insight lines unless it is the ONLY
 * acquisition source with data.
 */
export function generateStructuredAnalyticsInsights(input: {
  funnel: ConsoleAnalyticsFunnelStep[];
  acquisitionBySource: ConsoleAnalyticsSourceRow[];
  questionTopics: ConsoleAnalyticsBreakdownItem[];
  deviceSplit: ConsoleAnalyticsBreakdownItem[];
  kpis: ConsoleAnalyticsDashboardResponse['kpis'];
}): ConsoleAnalyticsInsightItem[] {
  const insights: ConsoleAnalyticsInsightItem[] = [];

  // Exclude 'Unknown (before tracking)' from acquisition insights whenever tracked sources exist
  const trackedSources = input.acquisitionBySource.filter(
    (row) => row.source !== UNKNOWN_ACQUISITION_SOURCE
  );
  const insightSources = trackedSources.length > 0 ? trackedSources : input.acquisitionBySource;

  // 1. Source signup share vs purchase share mismatch (or best-converting channel)
  const totalSignups = insightSources.reduce((acc, s) => acc + s.signups, 0);
  const totalPurchases = insightSources.reduce((acc, s) => acc + s.purchases, 0);
  if (totalSignups > 0 && totalPurchases > 0) {
    let biggestGapRow: ConsoleAnalyticsSourceRow | null = null;
    let biggestGap = 0;
    for (const row of insightSources) {
      const signupShare = (row.signups / totalSignups) * 100;
      const purchaseShare = (row.purchases / totalPurchases) * 100;
      const gap = signupShare - purchaseShare;
      if (signupShare >= 20 && gap >= 12 && gap > biggestGap) {
        biggestGap = gap;
        biggestGapRow = row;
      }
    }
    if (biggestGapRow) {
      const signupSharePct = Math.round((biggestGapRow.signups / totalSignups) * 100);
      const purchaseSharePct = Math.round((biggestGapRow.purchases / totalPurchases) * 100);
      insights.push({
        id: 'source_gap',
        tone: 'bad',
        icon: 'trend_down',
        text: `${biggestGapRow.source} brought ${signupSharePct}% of signups but ${purchaseSharePct}% of purchases.`,
        targetSection: 'acquisition',
      });
    } else {
      const topRevenueSource = [...insightSources].sort((a, b) => b.revenueInr - a.revenueInr)[0];
      if (topRevenueSource && topRevenueSource.revenueInr > 0) {
        insights.push({
          id: 'top_revenue_source',
          tone: 'good',
          icon: 'trend_up',
          text: `${topRevenueSource.source} led revenue with ₹${Math.round(topRevenueSource.revenueInr).toLocaleString('en-IN')} across ${topRevenueSource.purchases} purchases (${topRevenueSource.conversionPct}% conversion).`,
          targetSection: 'acquisition',
        });
      }
    }
  } else if (totalSignups > 0) {
    const topSignupSource = [...insightSources].sort((a, b) => b.signups - a.signups)[0];
    if (topSignupSource) {
      const share = Math.round((topSignupSource.signups / totalSignups) * 100);
      insights.push({
        id: 'top_signup_source',
        tone: 'neutral',
        icon: 'users',
        text: `${topSignupSource.source} drove ${share}% of tracked signups (${topSignupSource.signups}), with no paid orders recorded in this window yet.`,
        targetSection: 'acquisition',
      });
    }
  }

  // 2. Biggest conversion funnel leak
  let worstDropStep: {fromLabel: string; toLabel: string; dropPct: number} | null = null;
  for (let i = 1; i < input.funnel.length; i++) {
    const prev = input.funnel[i - 1];
    const curr = input.funnel[i];
    if (prev.count > 0 && curr.dropOffPct !== null && curr.dropOffPct > 0) {
      if (!worstDropStep || curr.dropOffPct > worstDropStep.dropPct) {
        worstDropStep = {
          fromLabel: prev.label,
          toLabel: curr.label,
          dropPct: curr.dropOffPct,
        };
      }
    }
  }
  if (worstDropStep) {
    insights.push({
      id: 'funnel_leak',
      tone: worstDropStep.dropPct >= 50 ? 'bad' : 'neutral',
      icon: 'funnel',
      text: `${worstDropStep.fromLabel}-to-${worstDropStep.toLabel.toLowerCase()} drop is ${Math.round(worstDropStep.dropPct)}%, the biggest leak in the funnel.`,
      targetSection: 'funnel',
    });
  }

  // 3. Unit economics: net revenue, AI cost & gross margin
  const netRev = input.kpis.netRevenueInr.current;
  const aiCost = input.kpis.aiCostInr.current;
  const marginPct = input.kpis.grossMarginPct.current;
  if (netRev > 0) {
    insights.push({
      id: 'unit_economics',
      tone: marginPct >= 70 ? 'good' : marginPct >= 40 ? 'neutral' : 'bad',
      icon: 'revenue',
      text: `Net revenue was ₹${Math.round(netRev).toLocaleString('en-IN')} against ₹${aiCost.toFixed(0)} in AI cost (${marginPct}% gross margin after AI cost).`,
      targetSection: 'revenue',
    });
  } else if (aiCost > 0) {
    insights.push({
      id: 'ai_cost_only',
      tone: 'neutral',
      icon: 'alert',
      text: `AI spend was ₹${aiCost.toFixed(2)} across ${input.kpis.freeQuestions.current + input.kpis.paidQuestions.current} questions with ₹0 net revenue in this period.`,
      targetSection: 'revenue',
    });
  }

  // 4. Refunds or Free-to-paid conversion signal
  if (input.kpis.refundsCount.current > 0) {
    insights.push({
      id: 'refunds_signal',
      tone: 'bad',
      icon: 'alert',
      text: `${input.kpis.refundsCount.current} refund${input.kpis.refundsCount.current === 1 ? '' : 's'} totaled ₹${Math.round(input.kpis.refundsInr.current).toLocaleString('en-IN')} in this window.`,
      targetSection: 'revenue',
    });
  } else if (input.kpis.firstAnswersShown.current > 0) {
    insights.push({
      id: 'conversion_signal',
      tone: input.kpis.freeToPaidConversionPct.current >= 5 ? 'good' : 'neutral',
      icon: 'spark',
      text: `${input.kpis.freeToPaidConversionPct.current}% of users who saw a first answer purchased (${input.kpis.purchases.current} orders, ARPU ₹${input.kpis.arpuInr.current}).`,
      targetSection: 'funnel',
    });
  }

  // 5. Top question topic + mobile device share
  const topTopic = input.questionTopics[0];
  const mobileRow = input.deviceSplit.find((d) => d.key === 'mobile');
  if (topTopic && topTopic.count > 0) {
    const mobileNote =
      mobileRow && mobileRow.pct > 0 ? ` and ${Math.round(mobileRow.pct)}% of sessions came from mobile` : '';
    insights.push({
      id: 'topic_demand',
      tone: 'neutral',
      icon: 'spark',
      text: `${topTopic.label} led demand at ${Math.round(topTopic.pct)}% of questions${mobileNote}.`,
      targetSection: 'engagement',
    });
  } else if (mobileRow && mobileRow.count > 0) {
    insights.push({
      id: 'device_share',
      tone: 'neutral',
      icon: 'users',
      text: `Mobile accounted for ${Math.round(mobileRow.pct)}% of tracked visitor sessions.`,
      targetSection: 'engagement',
    });
  }

  // Ensure 3–5 clean factual lines even when a brand-new window has low traffic
  if (insights.length < 3) {
    const fallbackItems: ConsoleAnalyticsInsightItem[] = [
      {
        id: 'traffic_summary',
        tone: 'neutral',
        icon: 'users',
        text: `${input.kpis.newUsers.current} new users and ${input.kpis.sessions.current} sessions were recorded in the selected IST window.`,
        targetSection: 'overview',
      },
      {
        id: 'subs_summary',
        tone: input.kpis.activeSubscriptionsTotal.current > 0 ? 'good' : 'neutral',
        icon: 'revenue',
        text: `${input.kpis.activeSubscriptionsTotal.current} active subscriptions generate ₹${Math.round(input.kpis.mrrInr.current).toLocaleString('en-IN')} in monthly recurring revenue.`,
        targetSection: 'revenue',
      },
      {
        id: 'funnel_hint',
        tone: 'neutral',
        icon: 'funnel',
        text: `Funnel drop-off and channel conversion comparisons sharpen automatically as visitor and purchase events accrue.`,
        targetSection: 'funnel',
      },
    ];
    for (const item of fallbackItems) {
      if (insights.length >= 3) break;
      insights.push(item);
    }
  }

  return insights.slice(0, 5);
}

/**
 * Backward-compatible string-only insights helper.
 */
export function generateDeterministicAnalyticsInsights(input: {
  funnel: ConsoleAnalyticsFunnelStep[];
  acquisitionBySource: ConsoleAnalyticsSourceRow[];
  questionTopics: ConsoleAnalyticsBreakdownItem[];
  deviceSplit: ConsoleAnalyticsBreakdownItem[];
  kpis: ConsoleAnalyticsDashboardResponse['kpis'];
}): string[] {
  return generateStructuredAnalyticsInsights(input).map((item) => item.text);
}

// ---------------------------------------------------------------------------
// Main Owner Analytics Dashboard Entry Point
// ---------------------------------------------------------------------------

export async function getConsoleAnalyticsDashboard(params: {
  preset?: string | null;
  from?: string | null;
  to?: string | null;
  forceRefresh?: boolean;
  excludeInternal?: boolean;
  includeTestData?: boolean;
  now?: Date;
  db?: Firestore;
}): Promise<ConsoleAnalyticsDashboardResponse> {
  const db = params.db ?? getAdminDb();
  const excludeInternal =
    typeof params.excludeInternal === 'boolean'
      ? params.excludeInternal
      : params.includeTestData !== true;

  const range = resolveAnalyticsDateRange({
    preset: params.preset,
    from: params.from,
    to: params.to,
    now: params.now,
  });

  const currentDates = listIstDatesBetween(range.fromIst, range.toIst);
  const previousDates = listIstDatesBetween(range.previousFromIst, range.previousToIst);

  // Also include trailing 60 days from `toIst` for exact WAU/MAU (current & prior) and 5-week cohort retention
  const retentionEarliest = addDaysIst(range.toIst, -41);
  const mauPrevEarliest = addDaysIst(range.toIst, -59);
  const earliestNeeded = [range.previousFromIst, retentionEarliest, mauPrevEarliest].sort()[0];
  const allNeededDates = listIstDatesBetween(earliestNeeded, range.toIst);

  const internalSets = excludeInternal
    ? await resolveInternalAndTestIdentitySets(db)
    : undefined;

  const [{rollups, cacheHits, computedCount}, subsSnapshot] = await Promise.all([
    loadDailyRollupsForRange({
      dates: allNeededDates,
      todayIst: range.todayIst,
      forceRefresh: params.forceRefresh,
      excludeInternal,
      internalSets,
      db,
    }),
    computeActiveSubscriptionsSnapshot({
      db,
      toIst: range.toIst,
      previousToIst: range.previousToIst,
      excludeInternal,
      internalSets: internalSets ?? null,
    }),
  ]);

  const cur = aggregateRollupsForDates(currentDates, rollups);
  const prev = aggregateRollupsForDates(previousDates, rollups);

  // WAU & MAU ending at `toIst` vs trailing window immediately preceding
  const curWau = countUniqueActiveOverTrailingDays(range.toIst, 7, rollups);
  const prevWau = countUniqueActiveOverTrailingDays(addDaysIst(range.toIst, -7), 7, rollups);
  const curMau = countUniqueActiveOverTrailingDays(range.toIst, 30, rollups);
  const prevMau = countUniqueActiveOverTrailingDays(addDaysIst(range.toIst, -30), 30, rollups);

  const curFreeToPaid =
    cur.firstAnswersShown > 0
      ? round1((cur.purchasesCount / cur.firstAnswersShown) * 100)
      : cur.newUsers > 0
        ? round1((cur.purchasesCount / cur.newUsers) * 100)
        : 0;
  const prevFreeToPaid =
    prev.firstAnswersShown > 0
      ? round1((prev.purchasesCount / prev.firstAnswersShown) * 100)
      : prev.newUsers > 0
        ? round1((prev.purchasesCount / prev.newUsers) * 100)
        : 0;

  const curArpuDenom = Math.max(cur.uniqueActiveUsers, cur.newUsers);
  const prevArpuDenom = Math.max(prev.uniqueActiveUsers, prev.newUsers);
  const curArpu = curArpuDenom > 0 ? round2(cur.netRevenueInr / curArpuDenom) : 0;
  const prevArpu = prevArpuDenom > 0 ? round2(prev.netRevenueInr / prevArpuDenom) : 0;

  const curGrossMarginInr = round2(cur.netRevenueInr - cur.aiCostInr);
  const prevGrossMarginInr = round2(prev.netRevenueInr - prev.aiCostInr);
  const curGrossMarginPct =
    cur.netRevenueInr > 0 ? round1((curGrossMarginInr / cur.netRevenueInr) * 100) : 0;
  const prevGrossMarginPct =
    prev.netRevenueInr > 0 ? round1((prevGrossMarginInr / prev.netRevenueInr) * 100) : 0;

  // Sparkline window: 7 to 30 daily points ending at `toIst`
  const sparklineDates =
    currentDates.length >= 7
      ? currentDates.slice(-30)
      : listIstDatesBetween(addDaysIst(range.toIst, -6), range.toIst);
  const sparkDocs = sparklineDates.map(
    (d) => rollups.get(d) ?? createEmptyDailyRollupDoc(d, range.todayIst)
  );
  const spark = (fn: (r: ConsoleDailyRollupDoc) => number): number[] => sparkDocs.map(fn);

  const kpis: ConsoleAnalyticsDashboardResponse['kpis'] = {
    newUsers: makeKpiMetric(cur.newUsers, prev.newUsers, 0, spark((r) => r.newUsers)),
    dau: makeKpiMetric(cur.avgDau, prev.avgDau, 1, spark((r) => r.activeUsersCount)),
    wau: makeKpiMetric(
      curWau,
      prevWau,
      0,
      sparklineDates.map((d) => countUniqueActiveOverTrailingDays(d, 7, rollups))
    ),
    mau: makeKpiMetric(
      curMau,
      prevMau,
      0,
      sparklineDates.map((d) => countUniqueActiveOverTrailingDays(d, 30, rollups))
    ),
    sessions: makeKpiMetric(cur.sessions, prev.sessions, 0, spark((r) => r.sessions)),
    freeQuestions: makeKpiMetric(
      cur.freeQuestions,
      prev.freeQuestions,
      0,
      spark((r) => r.freeQuestions)
    ),
    paidQuestions: makeKpiMetric(
      cur.paidQuestions,
      prev.paidQuestions,
      0,
      spark((r) => r.paidQuestions)
    ),
    firstAnswersShown: makeKpiMetric(
      cur.firstAnswersShown,
      prev.firstAnswersShown,
      0,
      spark((r) => r.firstAnswersShown)
    ),
    freeToPaidConversionPct: makeKpiMetric(
      curFreeToPaid,
      prevFreeToPaid,
      1,
      spark((r) =>
        r.firstAnswersShown > 0
          ? round1((r.purchasesCount / r.firstAnswersShown) * 100)
          : r.newUsers > 0
            ? round1((r.purchasesCount / r.newUsers) * 100)
            : 0
      )
    ),
    purchases: makeKpiMetric(
      cur.purchasesCount,
      prev.purchasesCount,
      0,
      spark((r) => r.purchasesCount)
    ),
    netRevenueInr: makeKpiMetric(
      cur.netRevenueInr,
      prev.netRevenueInr,
      2,
      spark((r) => round2(r.netRevenueInr))
    ),
    arpuInr: makeKpiMetric(
      curArpu,
      prevArpu,
      2,
      spark((r) => {
        const denom = Math.max(r.activeUsersCount, r.newUsers);
        return denom > 0 ? round2(r.netRevenueInr / denom) : 0;
      })
    ),
    activeSubscriptionsTotal: makeKpiMetric(
      subsSnapshot.totalActive,
      subsSnapshot.previousTotalActive,
      0,
      spark((r) => (r.revenueByKind.subscriptionsInr > 0 ? subsSnapshot.totalActive : subsSnapshot.totalActive))
    ),
    activeSubscriptionsPlus: subsSnapshot.plusCount,
    activeSubscriptionsFamily: subsSnapshot.familyCount,
    mrrInr: makeKpiMetric(
      subsSnapshot.mrrInr,
      subsSnapshot.previousMrrInr,
      2,
      spark((r) => round2(r.revenueByKind.subscriptionsInr))
    ),
    refundsCount: makeKpiMetric(
      cur.refundsCount,
      prev.refundsCount,
      0,
      spark((r) => r.refundsCount)
    ),
    refundsInr: makeKpiMetric(
      cur.refundsInr,
      prev.refundsInr,
      2,
      spark((r) => round2(r.refundsInr))
    ),
    aiCostInr: makeKpiMetric(
      cur.aiCostInr,
      prev.aiCostInr,
      2,
      spark((r) => round2(r.aiCostInr))
    ),
    grossMarginInr: makeKpiMetric(
      curGrossMarginInr,
      prevGrossMarginInr,
      2,
      spark((r) => round2(r.netRevenueInr - r.aiCostInr))
    ),
    grossMarginPct: makeKpiMetric(
      curGrossMarginPct,
      prevGrossMarginPct,
      1,
      spark((r) =>
        r.netRevenueInr > 0 ? round1(((r.netRevenueInr - r.aiCostInr) / r.netRevenueInr) * 100) : 0
      )
    ),
  };

  const dailySeries: ConsoleAnalyticsDailyPoint[] = currentDates.map((dateIst) => {
    const r = rollups.get(dateIst) ?? createEmptyDailyRollupDoc(dateIst, range.todayIst);
    return {
      dateIst,
      label: formatShortIstLabel(dateIst),
      newUsers: r.newUsers,
      activeUsers: r.activeUsersCount,
      sessions: r.sessions,
      questions: r.freeQuestions + r.paidQuestions,
      freeQuestions: r.freeQuestions,
      paidQuestions: r.paidQuestions,
      firstAnswersShown: r.firstAnswersShown,
      purchases: r.purchasesCount,
      packsInr: round2(r.revenueByKind.packsInr),
      reportsInr: round2(r.revenueByKind.reportsInr),
      subscriptionsInr: round2(r.revenueByKind.subscriptionsInr),
      netRevenueInr: round2(r.netRevenueInr),
      refundsInr: round2(r.refundsInr),
      aiCostInr: round2(r.aiCostInr),
    };
  });

  const funnel = buildFunnelStepsWithDropOff(cur.funnel);
  const bookingFunnel = buildBookingFunnelWithDropOff(cur.bookingFunnel);

  const acquisitionByAd: ConsoleAnalyticsAdRow[] = Object.values(cur.byAd)
    .map((b) => {
      const denom = b.signups > 0 ? b.signups : b.visits;
      return {
        source: b.source,
        campaign: b.campaign,
        adName: b.adName,
        visits: b.visits,
        signups: b.signups,
        purchases: b.purchases,
        revenueInr: round2(b.revenueInr),
        conversionPct: denom > 0 ? round1((b.purchases / denom) * 100) : 0,
      };
    })
    .sort((a, b) => b.signups - a.signups || b.visits - a.visits || b.revenueInr - a.revenueInr)
    .slice(0, 50);

  const topAdNamesBySource = new Map<string, string[]>();
  for (const ad of acquisitionByAd) {
    const existing = topAdNamesBySource.get(ad.source) ?? [];
    if (!existing.includes(ad.adName) && existing.length < 3) {
      existing.push(ad.adName);
      topAdNamesBySource.set(ad.source, existing);
    }
  }

  const acquisitionBySource: ConsoleAnalyticsSourceRow[] = Object.entries(cur.bySource)
    .map(([source, b]) => {
      const denom = b.signups > 0 ? b.signups : b.visits;
      const topAdNames = topAdNamesBySource.get(source);
      return {
        source,
        visits: b.visits,
        signups: b.signups,
        firstAnswers: b.firstAnswers,
        purchases: b.purchases,
        revenueInr: round2(b.revenueInr),
        conversionPct: denom > 0 ? round1((b.purchases / denom) * 100) : 0,
        ...(topAdNames && topAdNames.length > 0 ? {topAdNames} : {}),
      };
    })
    .sort((a, b) => b.signups - a.signups || b.visits - a.visits || b.revenueInr - a.revenueInr);

  const topLandingPages: ConsoleAnalyticsLandingPageRow[] = Object.entries(cur.byLandingPage)
    .map(([landingPath, b]) => {
      const denom = b.visits > 0 ? b.visits : b.signups;
      return {
        landingPath,
        visits: b.visits,
        signups: b.signups,
        firstAnswers: b.firstAnswers,
        purchases: b.purchases,
        revenueInr: round2(b.revenueInr),
        conversionPct: denom > 0 ? round1((b.purchases / denom) * 100) : 0,
      };
    })
    .sort((a, b) => b.visits - a.visits || b.signups - a.signups)
    .slice(0, 15);

  const totalTopicQuestions = Object.values(cur.byTopic).reduce((s, n) => s + n, 0);
  const questionTopics: ConsoleAnalyticsBreakdownItem[] = Object.entries(cur.byTopic)
    .map(([key, count]) => ({
      key,
      label: formatTopicLabel(key),
      count,
      pct: totalTopicQuestions > 0 ? round1((count / totalTopicQuestions) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const totalLang = cur.byLanguage.en + cur.byLanguage.hi + cur.byLanguage.hinglish;
  const languageSplit: ConsoleAnalyticsBreakdownItem[] = [
    {
      key: 'en',
      label: 'English',
      count: cur.byLanguage.en,
      pct: totalLang > 0 ? round1((cur.byLanguage.en / totalLang) * 100) : 0,
    },
    {
      key: 'hinglish',
      label: 'Hinglish',
      count: cur.byLanguage.hinglish,
      pct: totalLang > 0 ? round1((cur.byLanguage.hinglish / totalLang) * 100) : 0,
    },
    {
      key: 'hi',
      label: 'Hindi',
      count: cur.byLanguage.hi,
      pct: totalLang > 0 ? round1((cur.byLanguage.hi / totalLang) * 100) : 0,
    },
  ];

  const totalDevices =
    cur.byDevice.mobile + cur.byDevice.tablet + cur.byDevice.desktop + cur.byDevice.unknown;
  const deviceSplit: ConsoleAnalyticsBreakdownItem[] = [
    {
      key: 'mobile',
      label: 'Mobile',
      count: cur.byDevice.mobile,
      pct: totalDevices > 0 ? round1((cur.byDevice.mobile / totalDevices) * 100) : 0,
    },
    {
      key: 'tablet',
      label: 'Tablet',
      count: cur.byDevice.tablet,
      pct: totalDevices > 0 ? round1((cur.byDevice.tablet / totalDevices) * 100) : 0,
    },
    {
      key: 'desktop',
      label: 'Desktop',
      count: cur.byDevice.desktop,
      pct: totalDevices > 0 ? round1((cur.byDevice.desktop / totalDevices) * 100) : 0,
    },
    ...(cur.byDevice.unknown > 0
      ? [
          {
            key: 'unknown',
            label: 'Unknown',
            count: cur.byDevice.unknown,
            pct: totalDevices > 0 ? round1((cur.byDevice.unknown / totalDevices) * 100) : 0,
          },
        ]
      : []),
  ];

  const cohortRetention = computeWeeklyCohortRetention({
    endIst: range.toIst,
    rollups,
    numWeeks: 5,
  });

  const safetyTriggers = [
    {
      key: 'crisis_self_harm',
      label: 'Self-harm / Crisis',
      count: cur.safetyTriggers.crisis_self_harm,
    },
    {
      key: 'medical_symptom',
      label: 'Medical symptom / Emergency',
      count: cur.safetyTriggers.medical_symptom,
    },
    {
      key: 'safety_redirect',
      label: 'General safety redirect',
      count: cur.safetyTriggers.safety_redirect,
    },
    {
      key: 'health_disclaimer',
      label: 'Health disclaimer',
      count: cur.safetyTriggers.health_disclaimer,
    },
    {
      key: 'legal_financial_disclaimer',
      label: 'Legal / Financial disclaimer',
      count: cur.safetyTriggers.legal_financial_disclaimer,
    },
  ];

  const reportSales: ConsoleAnalyticsReportSaleRow[] = [
    {
      key: 'yearly',
      label: 'Annual report',
      count: cur.reportSales.yearlyCount,
      revenueInr: round2(cur.reportSales.yearlyInr),
    },
    {
      key: 'monthly',
      label: 'Monthly report',
      count: cur.reportSales.monthlyCount,
      revenueInr: round2(cur.reportSales.monthlyInr),
    },
    {
      key: 'couple',
      label: 'Couple report',
      count: cur.reportSales.coupleCount,
      revenueInr: round2(cur.reportSales.coupleInr),
    },
  ];

  const dailyCap = getMsg91GlobalDailyCap();
  const otpDateSet = new Set<string>(currentDates);
  otpDateSet.add(range.todayIst);
  const rawOtpDocs = await getMsg91DailyMetricsForDates(Array.from(otpDateSet));
  const otpByDate = new Map(rawOtpDocs.map((d) => [d.dateIst, d]));

  const otpDailyRows: ConsoleAnalyticsOtpDailyRow[] = currentDates.map((dateIst) => {
    const doc = otpByDate.get(dateIst);
    const sends = doc?.sends ?? 0;
    const resends = doc?.resends ?? 0;
    const totalSends = sends + resends;
    const verifiesSucceeded = doc?.verifiesSucceeded ?? 0;
    const verifiesFailed = doc?.verifiesFailed ?? 0;
    const totalVerifies = verifiesSucceeded + verifiesFailed;
    return {
      dateIst,
      label: formatShortIstLabel(dateIst),
      sends,
      resends,
      totalSends,
      verifiesSucceeded,
      verifiesFailed,
      verifySuccessRatePct:
        totalVerifies > 0 ? round1((verifiesSucceeded / totalVerifies) * 100) : null,
      fallbacksToFirebase: doc?.fallbacksToFirebase ?? 0,
      rateLimitBlocks: doc?.rateLimitBlocks ?? 0,
      capHits: doc?.capHits ?? 0,
    };
  });

  const otpTotalsRaw = otpDailyRows.reduce(
    (acc, row) => ({
      sends: acc.sends + row.sends,
      resends: acc.resends + row.resends,
      totalSends: acc.totalSends + row.totalSends,
      verifiesSucceeded: acc.verifiesSucceeded + row.verifiesSucceeded,
      verifiesFailed: acc.verifiesFailed + row.verifiesFailed,
      fallbacksToFirebase: acc.fallbacksToFirebase + row.fallbacksToFirebase,
      rateLimitBlocks: acc.rateLimitBlocks + row.rateLimitBlocks,
      capHits: acc.capHits + row.capHits,
    }),
    {
      sends: 0,
      resends: 0,
      totalSends: 0,
      verifiesSucceeded: 0,
      verifiesFailed: 0,
      fallbacksToFirebase: 0,
      rateLimitBlocks: 0,
      capHits: 0,
    }
  );
  const otpTotalVerifies = otpTotalsRaw.verifiesSucceeded + otpTotalsRaw.verifiesFailed;
  const todayOtpDoc = otpByDate.get(range.todayIst);
  const todaySends = (todayOtpDoc?.sends ?? 0) + (todayOtpDoc?.resends ?? 0);
  const todayCapHits = todayOtpDoc?.capHits ?? 0;
  const capHitToday = todayCapHits > 0 || todaySends >= dailyCap;
  const nearCapToday = !capHitToday && dailyCap > 0 && todaySends >= Math.ceil(dailyCap * 0.8);

  const otpHealth: ConsoleAnalyticsOtpHealth = {
    dailyCap,
    todaySends,
    todayCapHits,
    capHitToday,
    nearCapToday,
    totals: {
      ...otpTotalsRaw,
      verifySuccessRatePct:
        otpTotalVerifies > 0
          ? round1((otpTotalsRaw.verifiesSucceeded / otpTotalVerifies) * 100)
          : null,
    },
    daily: otpDailyRows,
  };

  const insightItems = generateStructuredAnalyticsInsights({
    funnel,
    acquisitionBySource,
    questionTopics,
    deviceSplit,
    kpis,
  });
  if (capHitToday) {
    insightItems.unshift({
      id: 'msg91-daily-cap-hit',
      tone: 'bad',
      icon: 'alert',
      text: `MSG91 hit its daily cap (${todaySends}/${dailyCap} sends today IST) and switched +91 OTP logins to Firebase fallback.`,
      targetSection: 'quality',
    });
  }
  const insights = insightItems.map((item) => item.text);

  return {
    generatedAt: new Date().toISOString(),
    timezone: 'IST',
    preset: range.preset,
    fromIst: range.fromIst,
    toIst: range.toIst,
    previousFromIst: range.previousFromIst,
    previousToIst: range.previousToIst,
    daysCount: range.daysCount,
    excludeInternal,
    rollupsCacheHits: cacheHits,
    rollupsComputed: computedCount,
    insights,
    insightItems,
    kpis,
    dailySeries,
    funnel,
    bookingFunnel,
    acquisitionBySource,
    acquisitionByAd,
    topLandingPages,
    questionTopics,
    languageSplit,
    deviceSplit,
    cohortRetention,
    safetyTriggers,
    otpHealth,
    reportSales,
  };
}
