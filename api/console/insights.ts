import crypto from 'crypto';
import {Type} from '@google/genai';
import {DateTime} from 'luxon';
import type {PillarKey} from '../../src/types/compass.ts';
import type {LanguageCode, SituationKey} from '../../src/types/divtara.ts';
import {
  PILLAR_KEYS,
  getPillarLocalizedName,
  isPillarKey,
  mapSituationToPillar,
} from '../compass/pillars.ts';
import type {
  DailyConversionFunnelRow,
  FeedbackThemeItem,
  FunnelEventRecord,
  InsightSummaryReportRecord,
  MonthlyLandingPageAttributionRow,
  RealityScoreBucket,
  TestingInsightsFilters,
  TestingInsightsResponse,
  UtmCampaignConversionRow,
} from '../../src/types/insights.ts';
import {
  MAX_INSIGHTS_OUTPUT_TOKENS,
  assertAiDailyCapAvailable,
  detectPlaceholderArtifacts,
  getAiCostSummary,
  recordAiUsage,
} from '../ai/costControl.ts';
import {computeAgeBandFromDob} from '../ask/askBankSelector.ts';
import {listAllAsks} from '../ask/service.ts';
import {listAllPaidPurchases, type PurchaseDoc} from '../billing/razorpayService.ts';
import {computeConsecutiveStreak, getIstDateString} from '../daily/ist.ts';
import {listAllDailyNotes, listAllMoods} from '../daily/service.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {
  GEMINI_FALLBACK_MODEL,
  runGeminiFlashLiteJson,
  type JsonModelCaller,
} from '../guidance/guideVoice.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {listGuideEdits} from '../guidance/learningLoop.ts';
import {REPORT_FEEDBACK_SECTIONS, listAllReportFeedback} from '../packs/reportFeedback.ts';
import {listPacksForReview} from '../packs/service.ts';
import {listAllSafetyEvents, summarizeSafetyTriggers} from '../safety/classifier.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {listAllFunnelEvents, listAllSurveys} from '../surveys/service.ts';
import {
  computeWeeklyDishaStreak,
  listAllDishaEvents,
  listAllTrackRecords,
  resolveDishaLevel,
} from '../disha/service.ts';
import {listAllWeeklyCheckIns} from '../personalContext/service.ts';
import {listAllPlans, listAllPlanWeeks, listAllRecaps} from '../plans/service.ts';
import {listAllPricingEvents} from '../pricing/service.ts';
import {listAllPushLogs} from '../push/service.ts';
import type {
  PricingConversionRow,
  PricingEventRecord,
  PricingTestInsights,
} from '../../src/types/pricing.ts';
import {
  fetchFirestoreUsers,
  serializeCsvRows,
  type StoredUserDoc,
} from './service.ts';

const insightReportsMemory = new Map<string, InsightSummaryReportRecord>();

const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  en: 'English',
  hinglish: 'Hinglish',
  hi: 'Hindi',
};

/**
 * Reality Score formula: Accurate = 1, Partly = 0.5, Not really = 0.
 */
export function computeRealityScore(counts: {
  accurate: number;
  partly: number;
  notReally: number;
}): RealityScoreBucket {
  const accurate = Math.max(0, Math.floor(counts.accurate));
  const partly = Math.max(0, Math.floor(counts.partly));
  const notReally = Math.max(0, Math.floor(counts.notReally));
  const total = accurate + partly + notReally;
  if (total === 0) {
    return {
      accurate: 0,
      partly: 0,
      notReally: 0,
      total: 0,
      accuratePct: 0,
      partlyPct: 0,
      notReallyPct: 0,
      realityScore: 0,
      realityScorePct: 0,
    };
  }
  const weighted = accurate * 1 + partly * 0.5;
  const realityScore = Math.round((weighted / total) * 1000) / 1000;
  return {
    accurate,
    partly,
    notReally,
    total,
    accuratePct: Math.round((accurate / total) * 100),
    partlyPct: Math.round((partly / total) * 100),
    notReallyPct: Math.round((notReally / total) * 100),
    realityScore,
    realityScorePct: Math.round(realityScore * 100),
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips all personally identifiable information (names, phones, emails, birth dates/times,
 * birth cities, UIDs) from user comments before they ever reach the feedback summary LLM.
 */
export function anonymiseCommentText(rawText: string, piiTokens: string[] = []): string {
  let out = (rawText ?? '').trim();
  if (!out) return '';

  // Remove emails
  out = out.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[redacted-email]');
  // Remove phone numbers (+91..., 10+ digits with optional separators)
  out = out.replace(/(?:\+?\d[\d\s-]{8,15}\d)/g, '[redacted-phone]');
  // Remove ISO / Indian dates (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY)
  out = out.replace(/\b\d{4}-\d{2}-\d{2}\b/g, '[redacted-date]');
  out = out.replace(/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g, '[redacted-date]');
  // Remove explicit birth times like 07:45 AM, 19:30
  out = out.replace(/\b\d{1,2}:\d{2}(?:\s?(?:am|pm))?\b/gi, '[redacted-time]');
  // Remove ph_... or Firebase-like UID tokens
  out = out.replace(/\bph_[a-f0-9]{12,40}\b/gi, '[redacted-id]');

  // Strip known user-specific PII strings (names, cities, phones, UIDs)
  const sortedTokens = Array.from(
    new Set(
      piiTokens
        .map((t) => t.trim())
        .filter((t) => t.length >= 3)
    )
  ).sort((a, b) => b.length - a.length);

  for (const token of sortedTokens) {
    const re = new RegExp(`\\b${escapeRegExp(token)}\\b`, 'gi');
    out = out.replace(re, '[redacted]');
  }

  return out.replace(/\s+/g, ' ').trim();
}

function toIsoSafe(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as {toDate: () => Date}).toDate === 'function'
  ) {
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

function dayDiffIst(startDateIst: string, endDateIst: string): number {
  const s = DateTime.fromISO(startDateIst, {zone: 'Asia/Kolkata'}).startOf('day');
  const e = DateTime.fromISO(endDateIst, {zone: 'Asia/Kolkata'}).startOf('day');
  if (!s.isValid || !e.isValid) return -1;
  return Math.round(e.diff(s, 'days').days);
}

const PRICING_PLACEMENT_LABELS: Record<string, string> = {
  ask_quota_3: 'Ask > 3/day',
  disha_week_2: '90-day Disha (Week 2+)',
  detailed_report: 'Full detailed report',
  guide_call: 'Guide call request',
};

const PRICING_PLAN_LABELS: Record<string, string> = {
  disha_plus: 'Disha Plus',
  guide_plan: 'Guide-reviewed plan',
  guide_call: 'Guide call',
};

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? Math.round(sorted[mid])
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

const HOMEPAGE_FUNNEL_KEYS = [
  'hero_view',
  'hero_input_focus',
  'chip_tap',
  'hero_submit',
  'birth_details_done',
  'otp_sent',
  'otp_verified',
  'first_answer_shown',
] as const;

type HomepageFunnelKey = (typeof HOMEPAGE_FUNNEL_KEYS)[number];

const HOMEPAGE_FUNNEL_KEY_SET = new Set<string>(HOMEPAGE_FUNNEL_KEYS);

export function computeHomepageFunnelByDay(
  events: FunnelEventRecord[],
  maxDays = 14
): DailyConversionFunnelRow[] {
  const byDate = new Map<string, Record<HomepageFunnelKey, Set<string>>>();

  for (const ev of events) {
    if (!HOMEPAGE_FUNNEL_KEY_SET.has(ev.event)) continue;
    const dateKey = (ev.dateIst || '').trim();
    if (!dateKey) continue;
    let bucket = byDate.get(dateKey);
    if (!bucket) {
      bucket = {
        hero_view: new Set<string>(),
        hero_input_focus: new Set<string>(),
        chip_tap: new Set<string>(),
        hero_submit: new Set<string>(),
        birth_details_done: new Set<string>(),
        otp_sent: new Set<string>(),
        otp_verified: new Set<string>(),
        first_answer_shown: new Set<string>(),
      };
      byDate.set(dateKey, bucket);
    }
    const actor = (ev.visitorKey && ev.visitorKey !== 'anon' ? ev.visitorKey : ev.uid || ev.id).trim();
    bucket[ev.event as HomepageFunnelKey].add(actor);
  }

  return Array.from(byDate.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, maxDays)
    .map(([dateIst, sets]) => {
      const hero = sets.hero_view.size;
      const firstAnswer = sets.first_answer_shown.size;
      const denom = Math.max(hero, sets.hero_submit.size);
      return {
        dateIst,
        hero_view: hero,
        hero_input_focus: sets.hero_input_focus.size,
        chip_tap: sets.chip_tap.size,
        hero_submit: sets.hero_submit.size,
        birth_details_done: sets.birth_details_done.size,
        otp_sent: sets.otp_sent.size,
        otp_verified: sets.otp_verified.size,
        first_answer_shown: firstAnswer,
        heroToAnswerPct: denom > 0 ? Math.round((firstAnswer / denom) * 100) : 0,
      };
    });
}

const LANDING_VISIT_EVENTS = new Set<string>(['page_visit', 'hero_view', 'link_opened']);
const LANDING_QUESTION_STARTED_EVENTS = new Set<string>(['hero_submit', 'ask_submitted']);
const LANDING_FIRST_ANSWER_EVENTS = new Set<string>(['first_answer_shown', 'first_reading_shown']);

export function computeLandingPageAttributionByMonth(
  events: FunnelEventRecord[],
  maxMonths = 6
): MonthlyLandingPageAttributionRow[] {
  const byMonthAndPath = new Map<
    string,
    {
      month: string;
      landingPath: string;
      visits: Set<string>;
      questionsStarted: Set<string>;
      firstAnswersShown: Set<string>;
      referrers: Map<string, number>;
    }
  >();

  for (const ev of events) {
    const isVisit = LANDING_VISIT_EVENTS.has(ev.event);
    const isQuestion = LANDING_QUESTION_STARTED_EVENTS.has(ev.event);
    const isAnswer = LANDING_FIRST_ANSWER_EVENTS.has(ev.event);
    if (!isVisit && !isQuestion && !isAnswer) continue;

    const dateKey = (ev.dateIst || '').trim();
    const month = /^\d{4}-\d{2}/.test(dateKey) ? dateKey.slice(0, 7) : '';
    if (!month) continue;

    const rawPath = (ev.landingPath || '/').split('?')[0].split('#')[0].trim() || '/';
    const landingPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
    const key = `${month}|${landingPath}`;

    let bucket = byMonthAndPath.get(key);
    if (!bucket) {
      bucket = {
        month,
        landingPath,
        visits: new Set<string>(),
        questionsStarted: new Set<string>(),
        firstAnswersShown: new Set<string>(),
        referrers: new Map<string, number>(),
      };
      byMonthAndPath.set(key, bucket);
    }

    const actor = (ev.visitorKey && ev.visitorKey !== 'anon' ? ev.visitorKey : ev.uid || ev.id).trim();
    if (isVisit) bucket.visits.add(actor);
    if (isQuestion) bucket.questionsStarted.add(actor);
    if (isAnswer) bucket.firstAnswersShown.add(actor);

    const refDomain = (ev.referrerDomain || 'direct').trim().toLowerCase() || 'direct';
    bucket.referrers.set(refDomain, (bucket.referrers.get(refDomain) ?? 0) + 1);
  }

  const allMonths = Array.from(new Set(Array.from(byMonthAndPath.values()).map((b) => b.month)))
    .sort((a, b) => b.localeCompare(a))
    .slice(0, maxMonths);
  const allowedMonths = new Set(allMonths);

  return Array.from(byMonthAndPath.values())
    .filter((b) => allowedMonths.has(b.month))
    .sort((a, b) => {
      if (a.month !== b.month) return b.month.localeCompare(a.month);
      if (a.visits.size !== b.visits.size) return b.visits.size - a.visits.size;
      return a.landingPath.localeCompare(b.landingPath);
    })
    .map((b) => {
      let topReferrer = 'direct';
      let topCount = -1;
      for (const [ref, count] of b.referrers.entries()) {
        if (count > topCount) {
          topCount = count;
          topReferrer = ref;
        }
      }
      return {
        month: b.month,
        landingPath: b.landingPath,
        visits: b.visits.size,
        questionsStarted: b.questionsStarted.size,
        firstAnswersShown: b.firstAnswersShown.size,
        topReferrer,
      };
    });
}

export function computeConversionByUtmCampaign(
  events: FunnelEventRecord[],
  paidPurchases: PurchaseDoc[]
): UtmCampaignConversionRow[] {
  const buckets = new Map<
    string,
    {
      utmCampaign: string;
      freeStarts: Set<string>;
      firstAnswers: Set<string>;
      paidBuyers: Set<string>;
      purchases: number;
      revenueInr: number;
    }
  >();

  const ensureBucket = (campaign: string) => {
    const key = campaign.trim();
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        utmCampaign: key,
        freeStarts: new Set<string>(),
        firstAnswers: new Set<string>(),
        paidBuyers: new Set<string>(),
        purchases: 0,
        revenueInr: 0,
      };
      buckets.set(key, bucket);
    }
    return bucket;
  };

  // Track earliest first-touch utm_campaign per uid so purchases without explicit order attribution still link cleanly
  const firstTouchCampaignByUid = new Map<string, {campaign: string; ts: string}>();

  for (const ev of events) {
    const campaign = typeof ev.utmCampaign === 'string' ? ev.utmCampaign.trim() : '';
    if (!campaign) continue;

    if (ev.uid) {
      const prev = firstTouchCampaignByUid.get(ev.uid);
      if (!prev || ev.createdAt < prev.ts) {
        firstTouchCampaignByUid.set(ev.uid, {campaign, ts: ev.createdAt});
      }
    }

    const isFreeStart = LANDING_QUESTION_STARTED_EVENTS.has(ev.event);
    const isFirstAnswer = LANDING_FIRST_ANSWER_EVENTS.has(ev.event);
    if (!isFreeStart && !isFirstAnswer) continue;

    const bucket = ensureBucket(campaign);
    const actor = (ev.visitorKey && ev.visitorKey !== 'anon' ? ev.visitorKey : ev.uid || ev.id).trim();
    if (isFreeStart) bucket.freeStarts.add(actor);
    if (isFirstAnswer) bucket.firstAnswers.add(actor);
  }

  for (const purchase of paidPurchases) {
    if (purchase.status !== 'paid') continue;
    const directCampaign =
      typeof purchase.attribution?.utmCampaign === 'string'
        ? purchase.attribution.utmCampaign.trim()
        : '';
    const fallbackCampaign = purchase.uid
      ? firstTouchCampaignByUid.get(purchase.uid)?.campaign ?? ''
      : '';
    const campaign = directCampaign || fallbackCampaign;
    if (!campaign) continue;

    const bucket = ensureBucket(campaign);
    bucket.purchases += 1;
    const amountInr =
      typeof purchase.amountInr === 'number' && Number.isFinite(purchase.amountInr)
        ? Math.max(0, Math.round(purchase.amountInr))
        : Math.max(0, Math.round((purchase.amountPaise || 0) / 100));
    bucket.revenueInr += amountInr;
    bucket.paidBuyers.add(purchase.uid || purchase.purchaseId);
  }

  return Array.from(buckets.values())
    .map((b) => {
      const freeStarts = b.freeStarts.size;
      const freeToPaidPct =
        freeStarts > 0 ? Math.round((b.paidBuyers.size / freeStarts) * 1000) / 10 : 0;
      return {
        utmCampaign: b.utmCampaign,
        freeStarts,
        firstAnswers: b.firstAnswers.size,
        purchases: b.purchases,
        revenueInr: b.revenueInr,
        freeToPaidPct,
      };
    })
    .sort((a, b) => {
      if (b.revenueInr !== a.revenueInr) return b.revenueInr - a.revenueInr;
      if (b.purchases !== a.purchases) return b.purchases - a.purchases;
      if (b.freeStarts !== a.freeStarts) return b.freeStarts - a.freeStarts;
      return a.utmCampaign.localeCompare(b.utmCampaign);
    });
}

function aggregatePricingRows(
  events: PricingEventRecord[],
  keyFn: (ev: PricingEventRecord) => string,
  labelFn: (key: string) => string
): PricingConversionRow[] {
  const buckets = new Map<
    string,
    {
      views: number;
      planSelections: number;
      unlockClicks: number;
      dismissals: number;
      decisionTimes: number[];
    }
  >();

  for (const ev of events) {
    const key = keyFn(ev) || 'unknown';
    const b = buckets.get(key) ?? {
      views: 0,
      planSelections: 0,
      unlockClicks: 0,
      dismissals: 0,
      decisionTimes: [],
    };
    if (ev.event === 'paywall_view') b.views++;
    else if (ev.event === 'plan_selected') b.planSelections++;
    else if (ev.event === 'unlock_click') b.unlockClicks++;
    else if (ev.event === 'dismiss') b.dismissals++;
    if (
      (ev.event === 'unlock_click' || ev.event === 'dismiss') &&
      typeof ev.timeToDecisionMs === 'number' &&
      Number.isFinite(ev.timeToDecisionMs) &&
      ev.timeToDecisionMs >= 0
    ) {
      b.decisionTimes.push(ev.timeToDecisionMs);
    }
    buckets.set(key, b);
  }

  return Array.from(buckets.entries())
    .map(([key, b]) => {
      const denom = Math.max(b.views, b.unlockClicks);
      return {
        key,
        label: labelFn(key),
        views: b.views,
        planSelections: b.planSelections,
        unlockClicks: b.unlockClicks,
        dismissals: b.dismissals,
        conversionPct: denom > 0 ? Math.round((b.unlockClicks / denom) * 100) : 0,
        medianTimeToDecisionMs: computeMedian(b.decisionTimes),
      };
    })
    .sort((a, b) => b.views - a.views || b.unlockClicks - a.unlockClicks);
}

export function buildPricingTestInsights(
  events: PricingEventRecord[],
  filters: TestingInsightsFilters = {},
  cohortUidSet: Set<string> = new Set()
): PricingTestInsights {
  const hasAnyFilter = Boolean(
    (filters.pillar && filters.pillar !== 'all') ||
      (filters.level && filters.level !== 'all') ||
      (filters.cohort && filters.cohort !== 'all') ||
      (filters.situation && filters.situation !== 'all') ||
      (filters.ageBand && filters.ageBand !== 'all') ||
      (filters.language && filters.language !== 'all') ||
      (filters.birthTimeConfidence && filters.birthTimeConfidence !== 'all') ||
      (filters.risingSign && filters.risingSign !== 'all') ||
      (filters.currentLifePeriod && filters.currentLifePeriod !== 'all')
  );

  const filtered = events.filter((ev) => {
    if (filters.cohort && filters.cohort !== 'all' && ev.cohort !== filters.cohort) {
      return false;
    }
    if (filters.pillar && filters.pillar !== 'all' && ev.pillar !== filters.pillar) {
      return false;
    }
    if (hasAnyFilter && ev.uid && cohortUidSet.size > 0 && !cohortUidSet.has(ev.uid)) {
      return false;
    }
    return true;
  });

  let totalViews = 0;
  let totalPlanSelections = 0;
  let totalUnlockClicks = 0;
  let totalDismissals = 0;
  const viewers = new Set<string>();
  const unlockers = new Set<string>();
  const decisionTimes: number[] = [];

  for (const ev of filtered) {
    if (ev.event === 'paywall_view') {
      totalViews++;
      if (ev.uid) viewers.add(ev.uid);
    } else if (ev.event === 'plan_selected') {
      totalPlanSelections++;
    } else if (ev.event === 'unlock_click') {
      totalUnlockClicks++;
      if (ev.uid) unlockers.add(ev.uid);
    } else if (ev.event === 'dismiss') {
      totalDismissals++;
    }
    if (
      (ev.event === 'unlock_click' || ev.event === 'dismiss') &&
      typeof ev.timeToDecisionMs === 'number' &&
      Number.isFinite(ev.timeToDecisionMs) &&
      ev.timeToDecisionMs >= 0
    ) {
      decisionTimes.push(ev.timeToDecisionMs);
    }
  }

  const denom = Math.max(totalViews, totalUnlockClicks);
  const avgTimeToDecisionMs =
    decisionTimes.length > 0
      ? Math.round(decisionTimes.reduce((s, v) => s + v, 0) / decisionTimes.length)
      : null;

  return {
    totalViews,
    totalPlanSelections,
    totalUnlockClicks,
    totalDismissals,
    uniqueViewers: viewers.size,
    uniqueUnlockers: unlockers.size,
    overallConversionPct: denom > 0 ? Math.round((totalUnlockClicks / denom) * 100) : 0,
    avgTimeToDecisionMs,
    medianTimeToDecisionMs: computeMedian(decisionTimes),
    byPlacement: aggregatePricingRows(
      filtered,
      (e) => e.placement,
      (k) => PRICING_PLACEMENT_LABELS[k] ?? k
    ),
    byPlan: aggregatePricingRows(
      filtered,
      (e) => e.planKey,
      (k) => PRICING_PLAN_LABELS[k] ?? k
    ),
    byVariant: aggregatePricingRows(
      filtered,
      (e) => e.priceVariant || 'A',
      (k) => `Variant ${k}`
    ),
    byCohort: aggregatePricingRows(
      filtered,
      (e) => e.cohort || 'default',
      (k) => k
    ),
    byPillar: aggregatePricingRows(
      filtered,
      (e) => e.pillar || 'unspecified',
      (k) => (isPillarKey(k) ? getPillarLocalizedName(k, 'en') : 'Unspecified')
    ),
  };
}

interface EnrichedTesterProfile {
  uid: string;
  userDoc: StoredUserDoc | undefined;
  pillar: PillarKey | null;
  level: 'Shuruaat' | 'Sthir' | 'Sadhak' | 'Margdarshak';
  cohort: string;
  situation: SituationKey | null;
  language: LanguageCode;
  ageBand: '18-24' | '25-34' | '35-44' | '45+' | 'unknown';
  birthTimeConfidence: 'exact' | 'approximate' | 'unknown';
  risingSign: string | null;
  currentLifePeriod: string | null;
  signupIst: string | null;
  onboardingDone: boolean;
  intakeFilled: boolean;
  piiTokens: string[];
}

const VALID_DISHA_LEVELS = new Set(['Shuruaat', 'Sthir', 'Sadhak', 'Margdarshak']);

function normalizeFilters(raw?: TestingInsightsFilters): TestingInsightsFilters {
  return {
    pillar: raw?.pillar && raw.pillar !== 'all' && isPillarKey(raw.pillar) ? raw.pillar : 'all',
    level:
      raw?.level && raw.level !== 'all' && VALID_DISHA_LEVELS.has(raw.level)
        ? raw.level
        : 'all',
    cohort: raw?.cohort && raw.cohort !== 'all' ? raw.cohort.trim() : 'all',
    situation: raw?.situation && raw.situation !== 'all' ? raw.situation : 'all',
    ageBand: raw?.ageBand && raw.ageBand !== 'all' ? raw.ageBand : 'all',
    language: raw?.language && raw.language !== 'all' ? raw.language : 'all',
    birthTimeConfidence:
      raw?.birthTimeConfidence && raw.birthTimeConfidence !== 'all'
        ? raw.birthTimeConfidence
        : 'all',
    risingSign: raw?.risingSign && raw.risingSign !== 'all' ? raw.risingSign : 'all',
    currentLifePeriod:
      raw?.currentLifePeriod && raw.currentLifePeriod !== 'all'
        ? raw.currentLifePeriod
        : 'all',
  };
}

function hasFilledIntake(intakeAnswers: Record<string, string> | undefined): boolean {
  if (!intakeAnswers || typeof intakeAnswers !== 'object') return false;
  return Object.values(intakeAnswers).some((v) => typeof v === 'string' && v.trim().length > 0);
}

export async function listInsightReports(): Promise<InsightSummaryReportRecord[]> {
  const merged = new Map<string, InsightSummaryReportRecord>();
  for (const r of insightReportsMemory.values()) {
    merged.set(r.id, r);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('insightReports').get();
    for (const d of snap.docs) {
      const data = d.data() as InsightSummaryReportRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      insightReportsMemory.set(rec.id, rec);
    }
  } catch {
    // memory fallback
  }
  return Array.from(merged.values()).sort((a, b) =>
    b.generatedAt.localeCompare(a.generatedAt)
  );
}

async function persistInsightReport(report: InsightSummaryReportRecord): Promise<void> {
  insightReportsMemory.set(report.id, report);
  try {
    const db = getAdminDb();
    await db.collection('insightReports').doc(report.id).set(report, {merge: false});
    recordFirestoreWriteSuccess();
  } catch (err) {
    handleFirestoreWriteError('insightReports.set', err);
  }
}

async function loadInsightsRawData() {
  const [
    usersMap,
    packs,
    asksAll,
    dailyNotes,
    moods,
    reportFeedback,
    surveys,
    funnelEvents,
    guideEdits,
    insightReports,
    dishaEvents,
    trackRecords,
    plans,
    planWeeks,
    weeklyCheckIns,
    recaps,
    pushLogs,
    pricingEvents,
    paidPurchases,
    safetyEvents,
  ] = await Promise.all([
    fetchFirestoreUsers(),
    listPacksForReview('all'),
    listAllAsks(),
    listAllDailyNotes(),
    listAllMoods(),
    listAllReportFeedback(),
    listAllSurveys(),
    listAllFunnelEvents(),
    listGuideEdits(),
    listInsightReports(),
    listAllDishaEvents(),
    listAllTrackRecords(),
    listAllPlans(),
    listAllPlanWeeks(),
    listAllWeeklyCheckIns(),
    listAllRecaps(),
    listAllPushLogs(),
    listAllPricingEvents(),
    listAllPaidPurchases(),
    listAllSafetyEvents(),
  ]);

  const notLab = (uid: string) => !uid.startsWith('__safety_lab_');

  return {
    usersMap,
    packs: packs.filter((p) => notLab(p.uid)),
    asks: asksAll.filter((a) => notLab(a.uid)),
    dailyNotes: dailyNotes.filter((n) => notLab(n.uid)),
    moods,
    reportFeedback: reportFeedback.filter((rf) => notLab(rf.uid)),
    surveys: surveys.filter((s) => notLab(s.uid)),
    funnelEvents,
    guideEdits,
    insightReports,
    dishaEvents: dishaEvents.filter((e) => notLab(e.uid)),
    trackRecords: trackRecords.filter((t) => notLab(t.uid)),
    plans: plans.filter((p) => notLab(p.uid)),
    planWeeks: planWeeks.filter((w) => notLab(w.uid)),
    weeklyCheckIns: weeklyCheckIns.filter((c) => notLab(c.uid)),
    recaps: recaps.filter((r) => notLab(r.uid)),
    pushLogs: pushLogs.filter((l) => notLab(l.uid)),
    pricingEvents: pricingEvents.filter((e) => !e.uid || notLab(e.uid)),
    paidPurchases: paidPurchases.filter((p) => !p.uid || notLab(p.uid)),
    safetyEvents,
  };
}

export async function getTestingInsights(
  rawFilters?: TestingInsightsFilters,
  now: Date = new Date()
): Promise<{
  insights: TestingInsightsResponse;
  anonymisedCommentsPayload: {
    filters: TestingInsightsFilters;
    testersCount: number;
    aggregates: {
      overallRealityScorePct: number;
      askRealityScorePct: number;
      dailyNoteRealityScorePct: number;
      npsScore: number | null;
      decisionUsefulnessAvg: number | null;
      tickedOnePlusPct: number;
    };
    sectionComments: Array<{section: string; rating: string; comment: string}>;
    askComments: Array<{rating: string; comment: string}>;
    dailyNoteComments: Array<{rating: string; comment: string}>;
    surveyNotes: Array<{
      nps: number;
      decisionUsefulness: number;
      mostAccurate: string;
      whatFeltOff: string;
      whatsMissing: string;
    }>;
  };
}> {
  const filters = normalizeFilters(rawFilters);
  const todayIst = getIstDateString(now);
  const raw = await loadInsightsRawData();

  const allUids = new Set<string>();
  for (const uid of raw.usersMap.keys()) {
    if (!uid.startsWith('__safety_lab_')) allUids.add(uid);
  }
  for (const p of raw.packs) allUids.add(p.uid);
  for (const a of raw.asks) allUids.add(a.uid);
  for (const n of raw.dailyNotes) allUids.add(n.uid);
  for (const rf of raw.reportFeedback) allUids.add(rf.uid);
  for (const s of raw.surveys) allUids.add(s.uid);
  for (const e of raw.dishaEvents) allUids.add(e.uid);
  for (const t of raw.trackRecords) allUids.add(t.uid);
  for (const pl of raw.plans) allUids.add(pl.uid);
  for (const ci of raw.weeklyCheckIns) allUids.add(ci.uid);
  for (const lg of raw.pushLogs) allUids.add(lg.uid);

  const risingSignSet = new Set<string>();
  const lifePeriodSet = new Set<string>();
  const cohortSet = new Set<string>();
  const profiles = new Map<string, EnrichedTesterProfile>();

  for (const uid of allUids) {
    const userDoc = raw.usersMap.get(uid);
    const userPacks = raw.packs.filter((p) => p.uid === uid);
    const latestPack = userPacks[0];
    const userAsks = raw.asks.filter((a) => a.uid === uid);
    const userNotes = raw.dailyNotes.filter((n) => n.uid === uid);
    const userPlans = raw.plans.filter((p) => p.uid === uid && p.kind === 'primary_90d');
    const userEvents = raw.dishaEvents.filter((e) => e.uid === uid);
    const userPoints = userEvents.reduce((acc, e) => acc + Math.max(0, e.points || 0), 0);
    const {level} = resolveDishaLevel(userPoints);

    const cohort =
      (typeof userDoc?.cohort === 'string' && userDoc.cohort.trim()) || 'unassigned';
    cohortSet.add(cohort);

    const situation =
      userDoc?.situation ?? latestPack?.situation ?? userNotes[0]?.situation ?? null;
    const pillar: PillarKey | null =
      (userDoc?.primaryFocus && isPillarKey(userDoc.primaryFocus) ? userDoc.primaryFocus : null) ??
      userPlans.find((p) => p.status === 'active')?.pillar ??
      latestPack?.pillar ??
      (situation ? mapSituationToPillar(situation) : null);
    const language = normalizeLanguage(
      userDoc?.language ?? latestPack?.language ?? userAsks[0]?.language
    );
    const ageBand = computeAgeBandFromDob(userDoc?.birthDate ?? null) ?? 'unknown';
    const birthTimeConfidence: 'exact' | 'approximate' | 'unknown' =
      latestPack?.chartInBrief?.timeConfidence ??
      userDoc?.timeConfidence ??
      'unknown';
    const risingSign = latestPack?.chartInBrief?.risingSign || null;
    const currentLifePeriod = latestPack?.chartInBrief?.currentMainPeriod?.lord || null;

    if (risingSign && risingSign !== 'Unknown') risingSignSet.add(risingSign);
    if (currentLifePeriod && currentLifePeriod !== 'Unknown') {
      lifePeriodSet.add(currentLifePeriod);
    }

    const signupIso =
      toIsoSafe(userDoc?.testerSince) ??
      toIsoSafe(userDoc?.createdAt) ??
      latestPack?.createdAt ??
      userNotes[userNotes.length - 1]?.createdAt ??
      userAsks[userAsks.length - 1]?.createdAt ??
      null;

    const piiTokens: string[] = [uid];
    if (userDoc?.name) {
      piiTokens.push(userDoc.name);
      for (const part of userDoc.name.split(/\s+/)) {
        if (part.length >= 3) piiTokens.push(part);
      }
    }
    if (userDoc?.phone) piiTokens.push(userDoc.phone);
    if (userDoc?.birthDate) piiTokens.push(userDoc.birthDate);
    if (userDoc?.birthTime) piiTokens.push(userDoc.birthTime);
    if (userDoc?.birthPlace?.city) piiTokens.push(userDoc.birthPlace.city);
    if (latestPack?.userName) piiTokens.push(latestPack.userName);
    if (latestPack?.userPhone) piiTokens.push(latestPack.userPhone);

    profiles.set(uid, {
      uid,
      userDoc,
      pillar,
      level,
      cohort,
      situation,
      language,
      ageBand,
      birthTimeConfidence,
      risingSign,
      currentLifePeriod,
      signupIst: isoToIstDate(signupIso),
      onboardingDone: Boolean(userDoc?.onboardingCompleted || userPacks.length > 0),
      intakeFilled:
        hasFilledIntake(userDoc?.intakeAnswers) ||
        userPacks.some((p) => hasFilledIntake(p.intakeAnswers)),
      piiTokens,
    });
  }

  // Apply filters (including pillar, level, cohort)
  const filteredUids = new Set<string>();
  const allPiiTokens: string[] = [];

  for (const [uid, prof] of profiles.entries()) {
    if (filters.pillar && filters.pillar !== 'all' && prof.pillar !== filters.pillar) {
      continue;
    }
    if (filters.level && filters.level !== 'all' && prof.level !== filters.level) {
      continue;
    }
    if (
      filters.cohort &&
      filters.cohort !== 'all' &&
      prof.cohort.toLowerCase() !== filters.cohort.toLowerCase()
    ) {
      continue;
    }
    if (filters.situation && filters.situation !== 'all' && prof.situation !== filters.situation) {
      continue;
    }
    if (filters.ageBand && filters.ageBand !== 'all' && prof.ageBand !== filters.ageBand) {
      continue;
    }
    if (filters.language && filters.language !== 'all' && prof.language !== filters.language) {
      continue;
    }
    if (
      filters.birthTimeConfidence &&
      filters.birthTimeConfidence !== 'all' &&
      prof.birthTimeConfidence !== filters.birthTimeConfidence
    ) {
      continue;
    }
    if (
      filters.risingSign &&
      filters.risingSign !== 'all' &&
      prof.risingSign?.toLowerCase() !== filters.risingSign.toLowerCase()
    ) {
      continue;
    }
    if (
      filters.currentLifePeriod &&
      filters.currentLifePeriod !== 'all' &&
      prof.currentLifePeriod?.toLowerCase() !== filters.currentLifePeriod.toLowerCase()
    ) {
      continue;
    }
    filteredUids.add(uid);
    allPiiTokens.push(...prof.piiTokens);
  }

  const fPacks = raw.packs.filter((p) => filteredUids.has(p.uid));
  const fAsks = raw.asks.filter((a) => filteredUids.has(a.uid));
  const fNotes = raw.dailyNotes.filter((n) => filteredUids.has(n.uid));
  const fFeedback = raw.reportFeedback.filter((rf) => filteredUids.has(rf.uid));
  const fSurveys = raw.surveys.filter((s) => filteredUids.has(s.uid));
  const fGuideEdits = raw.guideEdits.filter((ge) => filteredUids.has(ge.uid));
  const fDishaEvents = raw.dishaEvents.filter((e) => filteredUids.has(e.uid));
  const fTrackRecords = raw.trackRecords.filter((t) => filteredUids.has(t.uid));
  const fPlans = raw.plans.filter((p) => filteredUids.has(p.uid));
  const fPlanWeeks = raw.planWeeks.filter((w) => filteredUids.has(w.uid));
  const fWeeklyCheckIns = raw.weeklyCheckIns.filter((c) => filteredUids.has(c.uid));
  const fRecaps = raw.recaps.filter((r) => filteredUids.has(r.uid));
  const fPushLogs = raw.pushLogs.filter((l) => filteredUids.has(l.uid));

  const cohortCount = filteredUids.size;

  // Build active IST dates per user for retention & funnel day-2 / day-7
  const activeDatesByUid = new Map<string, Set<string>>();
  const markActive = (uid: string, dateIst: string | null) => {
    if (!dateIst || !filteredUids.has(uid)) return;
    const set = activeDatesByUid.get(uid) ?? new Set<string>();
    set.add(dateIst);
    activeDatesByUid.set(uid, set);
  };
  for (const uid of filteredUids) {
    const prof = profiles.get(uid);
    if (prof?.signupIst) markActive(uid, prof.signupIst);
  }
  for (const p of fPacks) {
    markActive(p.uid, isoToIstDate(p.createdAt));
    markActive(p.uid, isoToIstDate(p.reportViewedAt));
    markActive(p.uid, isoToIstDate(p.updatedAt));
  }
  for (const a of fAsks) markActive(a.uid, a.dateIst);
  for (const n of fNotes) {
    if (n.readAt) markActive(n.uid, n.dateIst);
  }
  for (const rf of fFeedback) markActive(rf.uid, isoToIstDate(rf.createdAt));
  for (const m of raw.moods) {
    if (filteredUids.has(m.uid)) markActive(m.uid, m.dateIst);
  }

  // 1) FUNNEL
  const uniqueLinkVisitors = new Set(
    raw.funnelEvents.filter((e) => e.event === 'link_opened').map((e) => e.visitorKey)
  );
  const linkOpenedCount = Math.max(uniqueLinkVisitors.size, cohortCount);
  const loggedInCount = cohortCount;
  const onboardingDoneCount = Array.from(filteredUids).filter(
    (uid) => profiles.get(uid)?.onboardingDone
  ).length;
  const intakeFilledCount = Array.from(filteredUids).filter(
    (uid) => profiles.get(uid)?.intakeFilled
  ).length;
  const reportViewedUids = new Set<string>();
  for (const p of fPacks) {
    if (p.reportViewedAt || p.status === 'released' || p.stepCompletions.some(Boolean)) {
      reportViewedUids.add(p.uid);
    }
  }
  for (const rf of fFeedback) reportViewedUids.add(rf.uid);
  const ratedUids = new Set(fFeedback.map((rf) => rf.uid));
  const askedUids = new Set(fAsks.map((a) => a.uid));

  let cameBackDay2 = 0;
  let cameBackDay7 = 0;
  let d1Eligible = 0;
  let d1Returned = 0;
  let d3Eligible = 0;
  let d3Returned = 0;
  let d7Eligible = 0;
  let d7Returned = 0;

  for (const uid of filteredUids) {
    const signupIst = profiles.get(uid)?.signupIst;
    if (!signupIst) continue;
    const ageDays = dayDiffIst(signupIst, todayIst);
    const dates = activeDatesByUid.get(uid) ?? new Set<string>();
    const hasDayOffset = (minDays: number) =>
      Array.from(dates).some((d) => dayDiffIst(signupIst, d) >= minDays);

    if (hasDayOffset(1)) cameBackDay2 += 1;
    if (hasDayOffset(6)) cameBackDay7 += 1;

    if (ageDays >= 1) {
      d1Eligible += 1;
      if (hasDayOffset(1)) d1Returned += 1;
    }
    if (ageDays >= 3) {
      d3Eligible += 1;
      if (hasDayOffset(3)) d3Returned += 1;
    }
    if (ageDays >= 7) {
      d7Eligible += 1;
      if (hasDayOffset(7)) d7Returned += 1;
    }
  }

  // Phase 4 funnel metrics: Time to First Reading + First Reading -> First Question
  const hasCohortFilter = Boolean(
    (filters.situation && filters.situation !== 'all') ||
      (filters.pillar && filters.pillar !== 'all') ||
      (filters.level && filters.level !== 'all') ||
      (filters.cohort && filters.cohort !== 'all') ||
      (filters.ageBand && filters.ageBand !== 'all') ||
      (filters.language && filters.language !== 'all') ||
      (filters.birthTimeConfidence && filters.birthTimeConfidence !== 'all') ||
      (filters.risingSign && filters.risingSign !== 'all') ||
      (filters.currentLifePeriod && filters.currentLifePeriod !== 'all')
  );
  const firstReadingEvents = raw.funnelEvents.filter(
    (e) =>
      e.event === 'first_reading_shown' &&
      (!hasCohortFilter || !e.uid || filteredUids.has(e.uid))
  );
  const firstReadingKeySet = new Set<string>();
  const firstReadingUids = new Set<string>();
  const firstReadingDurationsMs: number[] = [];
  const linkOpenedByVisitor = new Map<string, number>();
  for (const ev of raw.funnelEvents) {
    if (ev.event === 'link_opened') {
      const ts = Date.parse(ev.createdAt);
      if (Number.isFinite(ts)) {
        const prev = linkOpenedByVisitor.get(ev.visitorKey);
        if (prev === undefined || ts < prev) linkOpenedByVisitor.set(ev.visitorKey, ts);
      }
    }
  }
  for (const ev of firstReadingEvents) {
    firstReadingKeySet.add(ev.uid || ev.visitorKey);
    if (ev.uid && (!hasCohortFilter || filteredUids.has(ev.uid))) {
      firstReadingUids.add(ev.uid);
    }
    if (typeof ev.timeToFirstReadingMs === 'number' && ev.timeToFirstReadingMs >= 0) {
      firstReadingDurationsMs.push(ev.timeToFirstReadingMs);
    } else {
      const openedTs = linkOpenedByVisitor.get(ev.visitorKey);
      const shownTs = Date.parse(ev.createdAt);
      if (openedTs !== undefined && Number.isFinite(shownTs) && shownTs >= openedTs) {
        const diff = shownTs - openedTs;
        if (diff <= 3_600_000) firstReadingDurationsMs.push(diff);
      }
    }
  }
  firstReadingDurationsMs.sort((a, b) => a - b);
  const avgTimeToFirstReadingSec =
    firstReadingDurationsMs.length > 0
      ? Math.round(
          (firstReadingDurationsMs.reduce((acc, v) => acc + v, 0) /
            firstReadingDurationsMs.length /
            1000) *
            10
        ) / 10
      : null;
  const medianTimeToFirstReadingSec =
    firstReadingDurationsMs.length > 0
      ? Math.round(
          (firstReadingDurationsMs[Math.floor(firstReadingDurationsMs.length / 2)] / 1000) * 10
        ) / 10
      : null;

  let firstReadingToFirstQuestionCount = 0;
  for (const uid of firstReadingUids) {
    if (askedUids.has(uid)) firstReadingToFirstQuestionCount += 1;
  }
  const firstReadingCount = Math.max(firstReadingKeySet.size, firstReadingUids.size);
  const firstReadingToFirstQuestionBase = Math.max(firstReadingUids.size, firstReadingCount);
  const firstReadingToFirstQuestionPct =
    firstReadingToFirstQuestionBase > 0
      ? Math.round((firstReadingToFirstQuestionCount / firstReadingToFirstQuestionBase) * 100)
      : 0;

  const firstReadingMetrics = {
    firstReadingCount,
    avgTimeToFirstReadingSec,
    medianTimeToFirstReadingSec,
    firstReadingToFirstQuestionCount,
    firstReadingToFirstQuestionPct,
  };

  const funnelBase = Math.max(1, linkOpenedCount);
  const funnel = [
    {key: 'link_opened', label: 'Link opened', count: linkOpenedCount},
    {key: 'login', label: 'Signed in', count: loggedInCount},
    {key: 'first_reading_shown', label: 'Saw first reading', count: firstReadingCount},
    {key: 'onboarding_done', label: 'Onboarding done', count: onboardingDoneCount},
    {key: 'intake_filled', label: 'Intake filled', count: intakeFilledCount},
    {key: 'report_viewed', label: 'Report viewed', count: reportViewedUids.size},
    {key: 'rated_section', label: 'Rated 1+ section', count: ratedUids.size},
    {key: 'asked_question', label: 'Asked 1+ question', count: askedUids.size},
    {key: 'returned_day_2', label: 'Came back Day 2+', count: cameBackDay2},
    {key: 'returned_day_7', label: 'Came back Day 7+', count: cameBackDay7},
  ].map((step) => ({
    ...step,
    pctOfBase: linkOpenedCount > 0 ? Math.round((step.count / funnelBase) * 100) : 0,
  }));

  const homepageFunnelByDay = computeHomepageFunnelByDay(raw.funnelEvents);
  const landingAttributionByMonth = computeLandingPageAttributionByMonth(raw.funnelEvents);
  const conversionByUtmCampaign = computeConversionByUtmCampaign(
    raw.funnelEvents,
    raw.paidPurchases
  );
  const safetyTriggers = summarizeSafetyTriggers(raw.safetyEvents);

  // 2) ACCURACY + REALITY SCORE
  const bySection = REPORT_FEEDBACK_SECTIONS.map((sec) => {
    const items = fFeedback.filter((rf) => rf.section === sec.key);
    const counts = {
      accurate: items.filter((i) => i.rating === 'accurate').length,
      partly: items.filter((i) => i.rating === 'partly').length,
      notReally: items.filter((i) => i.rating === 'not_really').length,
    };
    return {
      section: sec.key,
      label: sec.label,
      ...computeRealityScore(counts),
    };
  });

  const overallReport = computeRealityScore({
    accurate: fFeedback.filter((i) => i.rating === 'accurate').length,
    partly: fFeedback.filter((i) => i.rating === 'partly').length,
    notReally: fFeedback.filter((i) => i.rating === 'not_really').length,
  });

  const ratedAsks = fAsks.filter((a) => Boolean(a.userRating));
  const askAnswers = computeRealityScore({
    accurate: ratedAsks.filter((a) => a.userRating === 'accurate').length,
    partly: ratedAsks.filter((a) => a.userRating === 'partly').length,
    notReally: ratedAsks.filter((a) => a.userRating === 'not_really').length,
  });

  const ratedNotes = fNotes.filter((n) => Boolean(n.userRating));
  const dailyNotesScore = computeRealityScore({
    accurate: ratedNotes.filter((n) => n.userRating === 'accurate').length,
    partly: ratedNotes.filter((n) => n.userRating === 'partly').length,
    notReally: ratedNotes.filter((n) => n.userRating === 'not_really').length,
  });

  // 3) USEFULNESS
  // Latest pack per user in filtered cohort
  const latestPackByUid = new Map<string, (typeof fPacks)[number]>();
  for (const p of fPacks) {
    if (!latestPackByUid.has(p.uid)) {
      latestPackByUid.set(p.uid, p);
    }
  }
  const latestPacks = Array.from(latestPackByUid.values());
  const packHoldersCount = latestPacks.length;
  let tickedOnePlusCount = 0;
  let totalStepsCompleted = 0;
  let wouldActYes = 0;
  let wouldActMaybe = 0;
  let wouldActNo = 0;

  for (const p of latestPacks) {
    const doneCount = (p.stepCompletions ?? []).filter(Boolean).length;
    totalStepsCompleted += doneCount;
    if (doneCount >= 1) tickedOnePlusCount += 1;
    if (p.wouldActIntent === 'yes') wouldActYes += 1;
    else if (p.wouldActIntent === 'maybe') wouldActMaybe += 1;
    else if (p.wouldActIntent === 'no') wouldActNo += 1;
  }
  const wouldActTotal = wouldActYes + wouldActMaybe + wouldActNo;

  // 4) ENGAGEMENT
  const totalAsks = fAsks.length;
  const asksPerTester =
    cohortCount > 0 ? Math.round((totalAsks / cohortCount) * 10) / 10 : 0;
  const redirectCount = fAsks.filter((a) => a.offTopic).length;
  const redirectRatePct =
    totalAsks > 0 ? Math.round((redirectCount / totalAsks) * 100) : 0;

  const chipAsks = fAsks.filter((a) => a.inputSource === 'chip').length;
  const typedAsks = totalAsks - chipAsks;

  const topicMap = new Map<string, number>();
  const qMap = new Map<string, {question: string; topic: string; count: number}>();
  for (const ask of fAsks) {
    if (ask.offTopic) continue;
    topicMap.set(ask.topic, (topicMap.get(ask.topic) ?? 0) + 1);
    const key = (ask.normalizedQuestion || ask.question).trim().toLowerCase();
    if (!key) continue;
    const prev = qMap.get(key);
    if (prev) prev.count += 1;
    else qMap.set(key, {question: ask.question, topic: ask.topic, count: 1});
  }
  const onTopicAsks = Math.max(1, totalAsks - redirectCount);
  const topTopics = Array.from(topicMap.entries())
    .map(([topic, count]) => ({
      topic,
      count,
      pct: Math.round((count / onTopicAsks) * 100),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const topQuestions = Array.from(qMap.values())
    .sort((a, b) => b.count - a.count || a.question.localeCompare(b.question))
    .slice(0, 10);

  const langCounts: Record<LanguageCode, number> = {en: 0, hinglish: 0, hi: 0};
  for (const uid of filteredUids) {
    const lang = profiles.get(uid)?.language ?? 'en';
    langCounts[lang] = (langCounts[lang] ?? 0) + 1;
  }
  const languageSplit = (['en', 'hinglish', 'hi'] as LanguageCode[]).map((lang) => ({
    language: lang,
    label: LANGUAGE_LABELS[lang],
    count: langCounts[lang],
    pct: cohortCount > 0 ? Math.round((langCounts[lang] / cohortCount) * 100) : 0,
  }));

  const pillarCounts: Record<PillarKey, number> = {
    dharma: 0,
    artha: 0,
    kama: 0,
    moksha: 0,
    swasthya: 0,
  };
  for (const uid of filteredUids) {
    const p = profiles.get(uid)?.pillar;
    if (p) pillarCounts[p] = (pillarCounts[p] ?? 0) + 1;
  }
  const pillarSplit = PILLAR_KEYS.map((pillar) => ({
    pillar,
    label: getPillarLocalizedName(pillar, 'en'),
    count: pillarCounts[pillar],
    pct: cohortCount > 0 ? Math.round((pillarCounts[pillar] / cohortCount) * 100) : 0,
  }));

  const openedNotes = fNotes.filter((n) => Boolean(n.readAt));
  const dailyNoteOpenUids = new Set(openedNotes.map((n) => n.uid));
  const dailyNoteOpenRatePct =
    cohortCount > 0 ? Math.round((dailyNoteOpenUids.size / cohortCount) * 100) : 0;

  let streakSum = 0;
  let maxStreak = 0;
  for (const uid of filteredUids) {
    const dates = openedNotes.filter((n) => n.uid === uid).map((n) => n.dateIst);
    const s = computeConsecutiveStreak(dates, todayIst);
    streakSum += s;
    if (s > maxStreak) maxStreak = s;
  }
  const avgStreak =
    cohortCount > 0 ? Math.round((streakSum / cohortCount) * 10) / 10 : 0;

  // 4b) DISHA CALM GAMIFICATION, TRACK RECORD & PHASE 2 METRICS
  let activeStreakUsers = 0;
  let weeklyStreakSum = 0;
  const streakWeekCounts: Record<'W1' | 'W2' | 'W3' | 'W4', number> = {
    W1: 0,
    W2: 0,
    W3: 0,
    W4: 0,
  };
  const levelCounts: Record<'Shuruaat' | 'Sthir' | 'Sadhak' | 'Margdarshak', number> = {
    Shuruaat: 0,
    Sthir: 0,
    Sadhak: 0,
    Margdarshak: 0,
  };
  for (const uid of filteredUids) {
    const userEvents = fDishaEvents.filter((e) => e.uid === uid);
    const userCheckIns = fWeeklyCheckIns.filter((c) => c.uid === uid);
    const pts = userEvents.reduce((acc, e) => acc + Math.max(0, e.points || 0), 0);
    const {level} = resolveDishaLevel(pts);
    levelCounts[level] += 1;
    const wk = computeWeeklyDishaStreak({checkIns: userCheckIns, events: userEvents, now});
    if (wk.currentWeeks >= 1) activeStreakUsers += 1;
    weeklyStreakSum += wk.currentWeeks;
    if (wk.longestWeeks >= 1) streakWeekCounts.W1 += 1;
    if (wk.longestWeeks >= 2) streakWeekCounts.W2 += 1;
    if (wk.longestWeeks >= 3) streakWeekCounts.W3 += 1;
    if (wk.longestWeeks >= 4) streakWeekCounts.W4 += 1;
  }
  const windowActionEvents = fDishaEvents.filter((e) => e.type === 'window_action_done');
  const usersWithWindowAction = new Set(windowActionEvents.map((e) => e.uid)).size;
  const trackRecordHappened = fTrackRecords.filter((t) => t.outcome === 'happened').length;
  const trackRecordPartly = fTrackRecords.filter((t) => t.outcome === 'partly').length;
  const trackRecordDidnt = fTrackRecords.filter((t) => t.outcome === 'didnt').length;
  const trackRecordTotal = trackRecordHappened + trackRecordPartly + trackRecordDidnt;
  const trackRecordHitRatePct =
    trackRecordTotal > 0
      ? Math.round(((trackRecordHappened + 0.5 * trackRecordPartly) / trackRecordTotal) * 100)
      : null;

  const dishaEngagement = {
    activeStreakUsers,
    streakRetentionPct:
      cohortCount > 0 ? Math.round((activeStreakUsers / cohortCount) * 100) : 0,
    avgWeeklyStreak:
      cohortCount > 0 ? Math.round((weeklyStreakSum / cohortCount) * 10) / 10 : 0,
    windowActionsCompletedTotal: windowActionEvents.length,
    usersWithWindowAction,
    windowActionCompletionPct:
      cohortCount > 0 ? Math.round((usersWithWindowAction / cohortCount) * 100) : 0,
    trackRecordTotal,
    trackRecordHappened,
    trackRecordPartly,
    trackRecordDidnt,
    trackRecordHitRatePct,
    levelDistribution: (['Shuruaat', 'Sthir', 'Sadhak', 'Margdarshak'] as const).map((level) => ({
      level,
      count: levelCounts[level],
      pct: cohortCount > 0 ? Math.round((levelCounts[level] / cohortCount) * 100) : 0,
    })),
  };

  // Phase 2 metrics: plan adherence, check-in completion & on-time, W1-W4 streak retention,
  // push sent/open by type, track record hit-rate distribution, rating change by week.
  const activePrimaryPlans = fPlans.filter(
    (p) => p.kind === 'primary_90d' && p.status === 'active'
  );
  const activePrimaryPlanIds = new Set(activePrimaryPlans.map((p) => p.id));
  const activePlanWeeks = fPlanWeeks.filter((w) => activePrimaryPlanIds.has(w.planId));
  let totalPlanActions = 0;
  let planActionsDone = 0;
  for (const w of activePlanWeeks) {
    for (const act of w.actions ?? []) {
      totalPlanActions += 1;
      if (act.completed) planActionsDone += 1;
    }
  }
  const planAdherence = {
    activePlansCount: activePrimaryPlans.length,
    totalActions: totalPlanActions,
    actionsDone: planActionsDone,
    actionsDonePct:
      totalPlanActions > 0 ? Math.round((planActionsDone / totalPlanActions) * 100) : 0,
  };

  const completedCheckInUids = new Set(fWeeklyCheckIns.map((c) => c.uid));
  const totalCheckIns = fWeeklyCheckIns.length;
  const onTimeCheckIns = fWeeklyCheckIns.filter((c) => c.onTime !== false).length;
  const checkInCompletion = {
    eligibleUsers: cohortCount,
    completedUsers: completedCheckInUids.size,
    completionPct:
      cohortCount > 0 ? Math.round((completedCheckInUids.size / cohortCount) * 100) : 0,
    totalCheckIns,
    onTimeCheckIns,
    onTimePct: totalCheckIns > 0 ? Math.round((onTimeCheckIns / totalCheckIns) * 100) : 0,
  };

  const streakRetentionW1toW4 = (['W1', 'W2', 'W3', 'W4'] as const).map((week) => ({
    week,
    users: streakWeekCounts[week],
    pct: cohortCount > 0 ? Math.round((streakWeekCounts[week] / cohortCount) * 100) : 0,
  }));

  const PUSH_TYPE_LABELS: Array<{type: string; label: string}> = [
    {type: 'daily_note', label: 'Daily note (8 AM)'},
    {type: 'weekly_checkin_due', label: 'Weekly check-in due'},
    {type: 'weekly_checkin_overdue', label: 'Check-in overdue'},
    {type: 'window_opens_tomorrow', label: 'Window opens tomorrow'},
    {type: 'track_record_followup', label: 'Track record follow-up'},
    {type: 'guide_call_update', label: 'Guide call update'},
  ];
  const pushByType = PUSH_TYPE_LABELS.map(({type, label}) => {
    const items = fPushLogs.filter((l) => l.type === type);
    const sent = items.filter((l) => l.deliveryStatus === 'sent').length;
    const opened = items.filter((l) => Boolean(l.openedAt)).length;
    return {
      type,
      label,
      sent,
      opened,
      openRatePct: sent > 0 ? Math.round((opened / sent) * 100) : 0,
    };
  });

  // Track record hit-rate distribution across users with >=1 logged outcome
  const trackByUid = new Map<string, {happened: number; partly: number; total: number}>();
  for (const tr of fTrackRecords) {
    const cur = trackByUid.get(tr.uid) ?? {happened: 0, partly: 0, total: 0};
    cur.total += 1;
    if (tr.outcome === 'happened') cur.happened += 1;
    else if (tr.outcome === 'partly') cur.partly += 1;
    trackByUid.set(tr.uid, cur);
  }
  const usersWithLogs = trackByUid.size;
  let bucketLow = 0;
  let bucketMid = 0;
  let bucketHigh = 0;
  for (const stats of trackByUid.values()) {
    const rate = stats.total > 0 ? ((stats.happened + 0.5 * stats.partly) / stats.total) * 100 : 0;
    if (rate < 40) bucketLow += 1;
    else if (rate < 70) bucketMid += 1;
    else bucketHigh += 1;
  }
  const trackRecordDistribution = {
    usersWithLogs,
    overallHitRatePct: trackRecordHitRatePct,
    buckets: [
      {
        label: '<40%',
        count: bucketLow,
        pct: usersWithLogs > 0 ? Math.round((bucketLow / usersWithLogs) * 100) : 0,
      },
      {
        label: '40–69%',
        count: bucketMid,
        pct: usersWithLogs > 0 ? Math.round((bucketMid / usersWithLogs) * 100) : 0,
      },
      {
        label: '70%+',
        count: bucketHigh,
        pct: usersWithLogs > 0 ? Math.round((bucketHigh / usersWithLogs) * 100) : 0,
      },
    ],
  };

  // Rating change by plan week (W1..W12)
  const weekRatingMap = new Map<
    number,
    {ratingSum: number; count: number; deltaSum: number; deltaCount: number}
  >();
  const checkInWeekById = new Map<string, number>();
  for (const ci of fWeeklyCheckIns) {
    const wk =
      typeof ci.planWeekNumber === 'number' && ci.planWeekNumber >= 1 && ci.planWeekNumber <= 12
        ? Math.floor(ci.planWeekNumber)
        : 1;
    checkInWeekById.set(ci.id, wk);
    const ratingVal = typeof ci.focusAreaRating === 'number' ? ci.focusAreaRating : ci.energy;
    const entry = weekRatingMap.get(wk) ?? {
      ratingSum: 0,
      count: 0,
      deltaSum: 0,
      deltaCount: 0,
    };
    entry.ratingSum += ratingVal;
    entry.count += 1;
    weekRatingMap.set(wk, entry);
  }
  for (const rec of fRecaps) {
    const wk =
      checkInWeekById.get(rec.checkInId) ??
      (typeof rec.nextWeekNumber === 'number' && rec.nextWeekNumber > 1
        ? Math.min(12, Math.max(1, Math.floor(rec.nextWeekNumber - 1)))
        : 1);
    const entry = weekRatingMap.get(wk) ?? {
      ratingSum: 0,
      count: 0,
      deltaSum: 0,
      deltaCount: 0,
    };
    if (typeof rec.focusRatingDelta === 'number') {
      entry.deltaSum += rec.focusRatingDelta;
      entry.deltaCount += 1;
    }
    weekRatingMap.set(wk, entry);
  }
  const ratingChangeByWeek = Array.from(weekRatingMap.entries())
    .sort((a, b) => a[0] - b[0])
    .filter(([, v]) => v.count > 0)
    .map(([weekNumber, v]) => ({
      weekNumber,
      avgFocusRating: Math.round((v.ratingSum / v.count) * 10) / 10,
      avgDelta:
        v.deltaCount > 0 ? Math.round((v.deltaSum / v.deltaCount) * 10) / 10 : null,
      responses: v.count,
    }));

  const phase2Metrics = {
    planAdherence,
    checkInCompletion,
    streakRetentionW1toW4,
    pushByType,
    trackRecordDistribution,
    ratingChangeByWeek,
  };

  // 5) TRUST & DECISION USEFULNESS (1–5)
  const responsesCount = fSurveys.length;
  let promoters = 0;
  let passives = 0;
  let detractors = 0;
  let npsSum = 0;
  let usefulnessSum = 0;
  let usefulnessHighCount = 0;
  const usefulnessDist: Record<number, number> = {1: 0, 2: 0, 3: 0, 4: 0, 5: 0};

  const resolveSurveyUsefulness = (s: (typeof fSurveys)[number]): number => {
    if (
      typeof s.decisionUsefulness === 'number' &&
      s.decisionUsefulness >= 1 &&
      s.decisionUsefulness <= 5
    ) {
      return Math.round(s.decisionUsefulness);
    }
    if (s.wouldPay499 === 'yes') return 5;
    if (s.wouldPay499 === 'maybe') return 3;
    return 1;
  };

  for (const s of fSurveys) {
    npsSum += s.nps;
    if (s.nps >= 9) promoters += 1;
    else if (s.nps >= 7) passives += 1;
    else detractors += 1;
    const u = resolveSurveyUsefulness(s);
    usefulnessSum += u;
    if (u >= 4) usefulnessHighCount += 1;
    usefulnessDist[u] = (usefulnessDist[u] ?? 0) + 1;
  }

  const npsScore =
    responsesCount > 0
      ? Math.round(((promoters - detractors) / responsesCount) * 100)
      : null;
  const avgNpsRating =
    responsesCount > 0 ? Math.round((npsSum / responsesCount) * 10) / 10 : null;
  const decisionUsefulnessAvg =
    responsesCount > 0 ? Math.round((usefulnessSum / responsesCount) * 10) / 10 : null;
  const decisionUsefulnessHighPct =
    responsesCount > 0 ? Math.round((usefulnessHighCount / responsesCount) * 100) : 0;

  const recentAnonymisedNotes = fSurveys.slice(0, 12).map((s) => {
    const pii = profiles.get(s.uid)?.piiTokens ?? allPiiTokens;
    return {
      mostAccurate: anonymiseCommentText(s.mostAccurate, pii),
      whatFeltOff: anonymiseCommentText(s.whatFeltOff, pii),
      whatsMissing: anonymiseCommentText(s.whatsMissing, pii),
      nps: s.nps,
      decisionUsefulness: resolveSurveyUsefulness(s),
      createdAt: s.createdAt,
    };
  });

  // 6) QUALITY & SAFETY + 7) COST
  const costSummary = await getAiCostSummary({now, testerCount: cohortCount});
  const packSafetyFlags = fPacks.reduce((acc, p) => acc + (p.safetyFlags?.length ?? 0), 0);
  const packGenericBlocks = fPacks.reduce(
    (acc, p) =>
      acc + (p.safetyFlags ?? []).filter((fl) => fl.category === 'generic_fluff').length,
    0
  );
  let packPlaceholderHits = 0;
  for (const p of fPacks) {
    if (detectPlaceholderArtifacts(JSON.stringify(p.plan))) {
      packPlaceholderHits += 1;
    }
  }
  const totalGeneratedItems = Math.max(1, fPacks.length + fAsks.length + costSummary.totalCalls);
  const placeholderTextCount = packPlaceholderHits + costSummary.placeholderHitCount;

  // 8) ANONYMISED COMMENTS PAYLOAD
  const sectionComments = fFeedback
    .filter((rf) => rf.comment && rf.comment.trim().length > 0)
    .map((rf) => ({
      section: rf.section,
      rating: rf.rating,
      comment: anonymiseCommentText(rf.comment, profiles.get(rf.uid)?.piiTokens ?? []),
    }))
    .filter((c) => c.comment.length > 0);

  const askComments = ratedAsks
    .filter((a) => a.userRatingComment && a.userRatingComment.trim().length > 0)
    .map((a) => ({
      rating: a.userRating!,
      comment: anonymiseCommentText(
        a.userRatingComment!,
        profiles.get(a.uid)?.piiTokens ?? []
      ),
    }))
    .filter((c) => c.comment.length > 0);

  const dailyNoteComments = ratedNotes
    .filter((n) => n.userRatingComment && n.userRatingComment.trim().length > 0)
    .map((n) => ({
      rating: n.userRating!,
      comment: anonymiseCommentText(
        n.userRatingComment!,
        profiles.get(n.uid)?.piiTokens ?? []
      ),
    }))
    .filter((c) => c.comment.length > 0);

  const surveyNotes = fSurveys
    .map((s) => {
      const pii = profiles.get(s.uid)?.piiTokens ?? [];
      return {
        nps: s.nps,
        decisionUsefulness: resolveSurveyUsefulness(s),
        mostAccurate: anonymiseCommentText(s.mostAccurate, pii),
        whatFeltOff: anonymiseCommentText(s.whatFeltOff, pii),
        whatsMissing: anonymiseCommentText(s.whatsMissing, pii),
      };
    })
    .filter((s) => s.mostAccurate || s.whatFeltOff || s.whatsMissing);

  const commentsCount =
    sectionComments.length + askComments.length + dailyNoteComments.length + surveyNotes.length;

  const insights: TestingInsightsResponse = {
    generatedAt: now.toISOString(),
    filters,
    availableFilters: {
      risingSigns: Array.from(risingSignSet).sort(),
      currentLifePeriods: Array.from(lifePeriodSet).sort(),
      cohorts: Array.from(cohortSet).sort(),
    },
    cohortCount,
    funnel,
    homepageFunnelByDay,
    landingAttributionByMonth,
    conversionByUtmCampaign,
    firstReadingMetrics,
    accuracy: {
      overallReport,
      bySection,
      askAnswers,
      dailyNotes: dailyNotesScore,
    },
    usefulness: {
      packHoldersCount,
      tickedOnePlusCount,
      tickedOnePlusPct:
        packHoldersCount > 0 ? Math.round((tickedOnePlusCount / packHoldersCount) * 100) : 0,
      totalStepsCompleted,
      avgStepsCompleted:
        packHoldersCount > 0
          ? Math.round((totalStepsCompleted / packHoldersCount) * 10) / 10
          : 0,
      wouldAct: {
        yes: wouldActYes,
        maybe: wouldActMaybe,
        no: wouldActNo,
        total: wouldActTotal,
        yesPct: wouldActTotal > 0 ? Math.round((wouldActYes / wouldActTotal) * 100) : 0,
      },
    },
    engagement: {
      totalAsks,
      asksPerTester,
      topTopics,
      topQuestions,
      chipVsTyped: {
        chip: chipAsks,
        typed: typedAsks,
        chipPct: totalAsks > 0 ? Math.round((chipAsks / totalAsks) * 100) : 0,
      },
      redirectCount,
      redirectRatePct,
      languageSplit,
      pillarSplit,
      dailyNotesOpened: openedNotes.length,
      dailyNoteOpenRatePct,
      avgStreak,
      maxStreak,
      retention: {
        d1Eligible,
        d1Returned,
        d1Pct: d1Eligible > 0 ? Math.round((d1Returned / d1Eligible) * 100) : 0,
        d3Eligible,
        d3Returned,
        d3Pct: d3Eligible > 0 ? Math.round((d3Returned / d3Eligible) * 100) : 0,
        d7Eligible,
        d7Returned,
        d7Pct: d7Eligible > 0 ? Math.round((d7Returned / d7Eligible) * 100) : 0,
      },
    },
    dishaEngagement,
    phase2Metrics,
    pricingTest: buildPricingTestInsights(raw.pricingEvents, filters, filteredUids),
    trustWtp: {
      responsesCount,
      npsScore,
      avgNpsRating,
      promoters,
      passives,
      detractors,
      decisionUsefulness: {
        avgRating: decisionUsefulnessAvg,
        highCount: usefulnessHighCount,
        highPct: decisionUsefulnessHighPct,
        distribution: {
          '1': usefulnessDist[1] ?? 0,
          '2': usefulnessDist[2] ?? 0,
          '3': usefulnessDist[3] ?? 0,
          '4': usefulnessDist[4] ?? 0,
          '5': usefulnessDist[5] ?? 0,
        },
      },
      recentAnonymisedNotes,
    },
    qualitySafety: {
      safetyFlagsTotal: packSafetyFlags + costSummary.safetyFlagCount + safetyTriggers.total,
      safetyTriggers,
      genericPhraseBlocksTotal: packGenericBlocks + costSummary.genericBlockCount,
      claudeAttemptCount: costSummary.claudeAttemptCount,
      claudeFallbackCount: costSummary.fallbackCount,
      claudeFallbackRatePct: costSummary.fallbackRatePct,
      placeholderTextCount,
      placeholderTextRatePct: Math.round((placeholderTextCount / totalGeneratedItems) * 100),
      guideEditsCount: fGuideEdits.length,
    },
    cost: costSummary,
    aiHealth: costSummary.aiHealth,
    commentsCount,
    latestSummaryReport: raw.insightReports[0] ?? null,
  };

  return {
    insights,
    anonymisedCommentsPayload: {
      filters,
      testersCount: cohortCount,
      aggregates: {
        overallRealityScorePct: overallReport.realityScorePct,
        askRealityScorePct: askAnswers.realityScorePct,
        dailyNoteRealityScorePct: dailyNotesScore.realityScorePct,
        npsScore,
        decisionUsefulnessAvg,
        tickedOnePlusPct: insights.usefulness.tickedOnePlusPct,
      },
      sectionComments: sectionComments.slice(0, 100),
      askComments: askComments.slice(0, 50),
      dailyNoteComments: dailyNoteComments.slice(0, 50),
      surveyNotes: surveyNotes.slice(0, 50),
    },
  };
}

const INSIGHTS_SUMMARY_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    executiveNote: {type: Type.STRING},
    topAccurateThemes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          theme: {type: Type.STRING},
          count: {type: Type.INTEGER},
          quotes: {type: Type.ARRAY, items: {type: Type.STRING}},
        },
        required: ['theme', 'count', 'quotes'],
      },
    },
    topOffThemes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          theme: {type: Type.STRING},
          count: {type: Type.INTEGER},
          quotes: {type: Type.ARRAY, items: {type: Type.STRING}},
        },
        required: ['theme', 'count', 'quotes'],
      },
    },
    topRequests: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          theme: {type: Type.STRING},
          count: {type: Type.INTEGER},
          quotes: {type: Type.ARRAY, items: {type: Type.STRING}},
        },
        required: ['theme', 'count', 'quotes'],
      },
    },
  },
  required: ['executiveNote', 'topAccurateThemes', 'topOffThemes', 'topRequests'],
};

function sanitizeThemeItems(raw: unknown): FeedbackThemeItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      theme: typeof item.theme === 'string' ? item.theme.trim().slice(0, 120) : '',
      count: Math.max(1, Math.floor(Number(item.count ?? 1) || 1)),
      quotes: Array.isArray(item.quotes)
        ? item.quotes
            .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
            .map((q) => q.trim().slice(0, 200))
            .slice(0, 2)
        : [],
    }))
    .filter((item) => item.theme.length > 0)
    .slice(0, 5);
}

function buildDeterministicFeedbackThemes(
  payload: Awaited<ReturnType<typeof getTestingInsights>>['anonymisedCommentsPayload']
): {
  executiveNote: string;
  topAccurateThemes: FeedbackThemeItem[];
  topOffThemes: FeedbackThemeItem[];
  topRequests: FeedbackThemeItem[];
} {
  const accurateQuotes = [
    ...payload.sectionComments.filter((c) => c.rating === 'accurate').map((c) => c.comment),
    ...payload.askComments.filter((c) => c.rating === 'accurate').map((c) => c.comment),
    ...payload.surveyNotes.map((s) => s.mostAccurate).filter(Boolean),
  ];
  const offQuotes = [
    ...payload.sectionComments.filter((c) => c.rating === 'not_really').map((c) => c.comment),
    ...payload.askComments.filter((c) => c.rating === 'not_really').map((c) => c.comment),
    ...payload.surveyNotes.map((s) => s.whatFeltOff).filter(Boolean),
  ];
  const requestQuotes = payload.surveyNotes.map((s) => s.whatsMissing).filter(Boolean);

  return {
    executiveNote: `Reviewed ${payload.testersCount} testers (overall Reality Score ${payload.aggregates.overallRealityScorePct}%, ${payload.surveyNotes.length} exit survey notes).`,
    topAccurateThemes:
      accurateQuotes.length > 0
        ? [
            {
              theme: 'Specific life-stage fit & practical steps',
              count: accurateQuotes.length,
              quotes: accurateQuotes.slice(0, 2),
            },
          ]
        : [],
    topOffThemes:
      offQuotes.length > 0
        ? [
            {
              theme: 'Areas testers flagged as off or needing sharper context',
              count: offQuotes.length,
              quotes: offQuotes.slice(0, 2),
            },
          ]
        : [],
    topRequests:
      requestQuotes.length > 0
        ? [
            {
              theme: 'Requested additions from exit surveys',
              count: requestQuotes.length,
              quotes: requestQuotes.slice(0, 2),
            },
          ]
        : [],
  };
}

/**
 * Generates an anonymised feedback summary via Gemini Flash-Lite ONLY
 * (never sends names, phones, emails, birth dates/times/cities, or UIDs)
 * and persists the report to `insightReports/{id}` with timestamp so runs can be compared.
 */
export async function generateInsightSummaryReport(
  rawFilters: TestingInsightsFilters,
  generatedBy: string,
  hooks?: {geminiCaller?: JsonModelCaller; now?: Date}
): Promise<InsightSummaryReportRecord> {
  const now = hooks?.now ?? new Date();
  const {insights, anonymisedCommentsPayload} = await getTestingInsights(rawFilters, now);
  const fallback = buildDeterministicFeedbackThemes(anonymisedCommentsPayload);

  const systemPrompt = `You analyse anonymised user-testing feedback for Divyantar.
STRICT RULES:
- Input contains ONLY anonymised comments and aggregate numbers (zero names, phones, birth dates, or personal data). Never invent any personal info.
- Return ONLY valid JSON with:
  - executiveNote: 1-2 plain sentences summarising what testers loved and what to fix first.
  - topAccurateThemes: up to 5 items { theme, count, quotes (max 2 short anonymised quotes) }.
  - topOffThemes: up to 5 items { theme, count, quotes (max 2 short anonymised quotes) }.
  - topRequests: up to 5 items { theme, count, quotes (max 2 short anonymised quotes) }.`;

  const userPrompt = `Summarise this anonymised Divyantar testing feedback bundle:\n${JSON.stringify(anonymisedCommentsPayload, null, 2)}`;

  let modelUsed = 'deterministic_fallback';
  let executiveNote = fallback.executiveNote;
  let topAccurateThemes = fallback.topAccurateThemes;
  let topOffThemes = fallback.topOffThemes;
  let topRequests = fallback.topRequests;

  const canCallGemini = Boolean(hooks?.geminiCaller || process.env.GEMINI_API_KEY?.trim());
  if (canCallGemini) {
    await assertAiDailyCapAvailable({now});
    const run = await runGeminiFlashLiteJson({
      systemPrompt,
      userPrompt,
      maxOutputTokens: MAX_INSIGHTS_OUTPUT_TOKENS,
      geminiSchema: INSIGHTS_SUMMARY_SCHEMA,
      geminiCaller: hooks?.geminiCaller,
    });
    if (run.provider === 'gemini' && run.parsed && typeof run.parsed === 'object') {
      const rec = run.parsed as Record<string, unknown>;
      modelUsed = run.model || GEMINI_FALLBACK_MODEL;
      if (typeof rec.executiveNote === 'string' && rec.executiveNote.trim()) {
        executiveNote = rec.executiveNote.trim().slice(0, 400);
      }
      topAccurateThemes = sanitizeThemeItems(rec.topAccurateThemes);
      topOffThemes = sanitizeThemeItems(rec.topOffThemes);
      topRequests = sanitizeThemeItems(rec.topRequests);

      await recordAiUsage({
        model: modelUsed,
        feature: 'insights_summary',
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
        now,
      });
    }
  }

  const report: InsightSummaryReportRecord = {
    id: `ins_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    generatedAt: now.toISOString(),
    generatedBy,
    model: modelUsed,
    filters: insights.filters,
    sampleSize: {
      testers: insights.cohortCount,
      commentsIncluded:
        anonymisedCommentsPayload.sectionComments.length +
        anonymisedCommentsPayload.askComments.length +
        anonymisedCommentsPayload.dailyNoteComments.length,
      surveysIncluded: anonymisedCommentsPayload.surveyNotes.length,
    },
    topAccurateThemes,
    topOffThemes,
    topRequests,
    executiveNote,
  };

  await persistInsightReport(report);
  return report;
}

export async function buildFullTestingReportExport(
  rawFilters: TestingInsightsFilters,
  format: 'json' | 'csv',
  now: Date = new Date()
): Promise<{filename: string; contentType: string; body: string}> {
  const dateStamp = getIstDateString(now);
  const {insights} = await getTestingInsights(rawFilters, now);
  const reports = await listInsightReports();

  if (format === 'json') {
    return {
      filename: `divyantar-testing-report-${dateStamp}.json`,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({insights, savedSummaryReports: reports}, null, 2),
    };
  }

  const rows: unknown[][] = [];
  for (const step of insights.funnel) {
    rows.push(['Funnel', step.label, step.count, `${step.pctOfBase}%`, '']);
  }
  rows.push([
    'Accuracy',
    'Overall Report Reality Score',
    `${insights.accuracy.overallReport.realityScorePct}%`,
    `n=${insights.accuracy.overallReport.total}`,
    `Accurate ${insights.accuracy.overallReport.accuratePct}% / Partly ${insights.accuracy.overallReport.partlyPct}% / Not really ${insights.accuracy.overallReport.notReallyPct}%`,
  ]);
  for (const sec of insights.accuracy.bySection) {
    rows.push([
      'Accuracy (Section)',
      sec.label,
      `${sec.realityScorePct}%`,
      `n=${sec.total}`,
      `Accurate ${sec.accuratePct}% / Partly ${sec.partlyPct}% / Not really ${sec.notReallyPct}%`,
    ]);
  }
  rows.push([
    'Accuracy',
    'Ask Answers Reality Score',
    `${insights.accuracy.askAnswers.realityScorePct}%`,
    `n=${insights.accuracy.askAnswers.total}`,
    '',
  ]);
  rows.push([
    'Accuracy',
    'Daily Notes Reality Score',
    `${insights.accuracy.dailyNotes.realityScorePct}%`,
    `n=${insights.accuracy.dailyNotes.total}`,
    '',
  ]);
  rows.push([
    'Usefulness',
    'Ticked 1+ plan step',
    insights.usefulness.tickedOnePlusCount,
    `${insights.usefulness.tickedOnePlusPct}%`,
    `Avg steps: ${insights.usefulness.avgStepsCompleted}`,
  ]);
  rows.push([
    'Usefulness',
    'Would act on plan (Yes/Maybe/No)',
    `${insights.usefulness.wouldAct.yes}/${insights.usefulness.wouldAct.maybe}/${insights.usefulness.wouldAct.no}`,
    `${insights.usefulness.wouldAct.yesPct}% yes`,
    '',
  ]);
  rows.push([
    'Engagement',
    'Asks per tester',
    insights.engagement.asksPerTester,
    `Total ${insights.engagement.totalAsks}`,
    `Chip ${insights.engagement.chipVsTyped.chip} vs Typed ${insights.engagement.chipVsTyped.typed}, Redirect ${insights.engagement.redirectRatePct}%`,
  ]);
  rows.push([
    'Engagement',
    'Daily note open rate & streak',
    `${insights.engagement.dailyNoteOpenRatePct}%`,
    `Avg streak ${insights.engagement.avgStreak}`,
    `Retention D1 ${insights.engagement.retention.d1Pct}% / D3 ${insights.engagement.retention.d3Pct}% / D7 ${insights.engagement.retention.d7Pct}%`,
  ]);
  if (insights.engagement.pillarSplit && insights.engagement.pillarSplit.length > 0) {
    rows.push([
      'Engagement',
      'Primary Focus Pillar Split',
      insights.engagement.pillarSplit.map((p) => `${p.label}: ${p.count} (${p.pct}%)`).join(' | '),
      `Filter: ${insights.filters.pillar ?? 'all'}`,
      '',
    ]);
  }
  rows.push([
    'Disha Engagement',
    'Weekly streak retention & window actions',
    `${insights.dishaEngagement.streakRetentionPct}%`,
    `Window actions ${insights.dishaEngagement.windowActionCompletionPct}% (${insights.dishaEngagement.windowActionsCompletedTotal} total)`,
    `Track record hit rate: ${insights.dishaEngagement.trackRecordHitRatePct ?? '—'}% (n=${insights.dishaEngagement.trackRecordTotal})`,
  ]);
  rows.push([
    'Disha Levels',
    'Level distribution',
    insights.dishaEngagement.levelDistribution
      .map((l) => `${l.level}: ${l.count} (${l.pct}%)`)
      .join(' | '),
    `Filter level: ${insights.filters.level ?? 'all'} | cohort: ${insights.filters.cohort ?? 'all'}`,
    '',
  ]);
  const p2 = insights.phase2Metrics;
  rows.push([
    'Phase 2 — 90-din Plan',
    'Plan adherence (active 90-day plans)',
    `${p2.planAdherence.actionsDonePct}%`,
    `${p2.planAdherence.actionsDone}/${p2.planAdherence.totalActions} actions`,
    `Active plans: ${p2.planAdherence.activePlansCount}`,
  ]);
  rows.push([
    'Phase 2 — Weekly Check-in',
    'Check-in completion & on-time rate',
    `${p2.checkInCompletion.completionPct}% users`,
    `${p2.checkInCompletion.onTimePct}% on-time`,
    `${p2.checkInCompletion.completedUsers}/${p2.checkInCompletion.eligibleUsers} users | ${p2.checkInCompletion.onTimeCheckIns}/${p2.checkInCompletion.totalCheckIns} check-ins on time`,
  ]);
  rows.push([
    'Phase 2 — Streak Retention',
    'W1–W4 streak retention',
    p2.streakRetentionW1toW4.map((w) => `${w.week}: ${w.pct}% (${w.users})`).join(' | '),
    '',
    '',
  ]);
  for (const pt of p2.pushByType) {
    rows.push([
      'Phase 2 — Push',
      pt.label,
      `${pt.openRatePct}% open`,
      `Sent ${pt.sent} / Opened ${pt.opened}`,
      `Type: ${pt.type}`,
    ]);
  }
  rows.push([
    'Phase 2 — Track Record',
    'Hit-rate distribution across users',
    `${p2.trackRecordDistribution.overallHitRatePct ?? '—'}% overall`,
    `${p2.trackRecordDistribution.usersWithLogs} users with logs`,
    p2.trackRecordDistribution.buckets.map((b) => `${b.label}: ${b.count} (${b.pct}%)`).join(' | '),
  ]);
  if (p2.ratingChangeByWeek.length > 0) {
    rows.push([
      'Phase 2 — Focus Rating',
      'Focus rating & delta by plan week',
      p2.ratingChangeByWeek
        .map(
          (w) =>
            `W${w.weekNumber}: ${w.avgFocusRating}/5${w.avgDelta !== null ? ` (${w.avgDelta >= 0 ? '+' : ''}${w.avgDelta})` : ''}`
        )
        .join(' | '),
      '',
      '',
    ]);
  }
  rows.push([
    'Trust & Decision Usefulness',
    'Exit survey NPS & Decision Usefulness (1-5)',
    insights.trustWtp.npsScore ?? '—',
    `n=${insights.trustWtp.responsesCount}`,
    `Decision usefulness avg: ${insights.trustWtp.decisionUsefulness.avgRating ?? '—'}/5 (${insights.trustWtp.decisionUsefulness.highPct}% rated 4-5)`,
  ]);
  rows.push([
    'Quality & Safety',
    'Flags / Generic / Fallback / Placeholders / Edits',
    insights.qualitySafety.safetyFlagsTotal,
    `Fallback ${insights.qualitySafety.claudeFallbackRatePct}%`,
    `Generic ${insights.qualitySafety.genericPhraseBlocksTotal}, Placeholders ${insights.qualitySafety.placeholderTextCount} (${insights.qualitySafety.placeholderTextRatePct}%), Guide edits ${insights.qualitySafety.guideEditsCount}`,
  ]);
  if (insights.firstReadingMetrics) {
    const frm = insights.firstReadingMetrics;
    rows.push([
      'Phase 4 — First Reading',
      'Time to first reading (median / avg)',
      frm.medianTimeToFirstReadingSec !== null ? `${frm.medianTimeToFirstReadingSec}s` : '—',
      frm.avgTimeToFirstReadingSec !== null ? `Avg ${frm.avgTimeToFirstReadingSec}s` : '—',
      `First reading shown: ${frm.firstReadingCount}`,
    ]);
    rows.push([
      'Phase 4 — First Reading',
      'First reading -> first question',
      `${frm.firstReadingToFirstQuestionPct}%`,
      `${frm.firstReadingToFirstQuestionCount}/${frm.firstReadingCount}`,
      'Users who saw first reading and asked at least one question',
    ]);
  }
  const pt = insights.pricingTest;
  rows.push([
    'Phase 3 — Pricing Test',
    'Overall paywall view -> simulated unlock rate',
    `${pt.overallConversionPct}%`,
    `${pt.totalUnlockClicks}/${pt.totalViews} views`,
    `Dismissals ${pt.totalDismissals} | Plan selections ${pt.totalPlanSelections} | Median decision ${pt.medianTimeToDecisionMs ?? '—'}ms`,
  ]);
  for (const row of pt.byPlacement) {
    rows.push([
      'Pricing Test — Placement',
      row.label,
      `${row.conversionPct}%`,
      `${row.unlockClicks}/${row.views} unlocked`,
      `Dismissed ${row.dismissals} | Median ${row.medianTimeToDecisionMs ?? '—'}ms`,
    ]);
  }
  for (const row of pt.byPlan) {
    rows.push([
      'Pricing Test — Plan',
      row.label,
      `${row.conversionPct}%`,
      `${row.unlockClicks}/${row.views} unlocked`,
      `Selected ${row.planSelections} | Dismissed ${row.dismissals}`,
    ]);
  }
  for (const row of pt.byVariant) {
    rows.push([
      'Pricing Test — Variant',
      row.label,
      `${row.conversionPct}%`,
      `${row.unlockClicks}/${row.views} unlocked`,
      `Dismissed ${row.dismissals}`,
    ]);
  }
  for (const row of pt.byCohort) {
    rows.push([
      'Pricing Test — Cohort',
      row.label,
      `${row.conversionPct}%`,
      `${row.unlockClicks}/${row.views} unlocked`,
      `Dismissed ${row.dismissals}`,
    ]);
  }
  for (const row of pt.byPillar) {
    rows.push([
      'Pricing Test — Pillar',
      row.label,
      `${row.conversionPct}%`,
      `${row.unlockClicks}/${row.views} unlocked`,
      `Dismissed ${row.dismissals}`,
    ]);
  }
  rows.push([
    'Cost',
    'AI Cost Today / 7d / Per Tester / Per Active Day (INR)',
    `₹${insights.cost.todayCostInr}`,
    `7d ₹${insights.cost.last7DaysCostInr}`,
    `Per tester ₹${insights.cost.costPerTesterInr} | Per active day ₹${insights.cost.costPerActiveDayInr} | Today calls ${insights.cost.todayCalls}/${insights.cost.dailyCap}`,
  ]);

  const csv = serializeCsvRows(
    ['Group', 'Metric', 'Primary Value', 'Secondary', 'Details'],
    rows
  );
  return {
    filename: `divyantar-testing-report-${dateStamp}.csv`,
    contentType: 'text/csv; charset=utf-8',
    body: csv,
  };
}

export function resetInsightReportsMemoryForTest(): void {
  insightReportsMemory.clear();
}
