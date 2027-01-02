import type {PillarKey} from './compass.ts';
import type {LanguageCode, SituationKey} from './divtara.ts';
import type {PricingTestInsights} from './pricing.ts';

export interface AiModelUsageBucketView {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostInr: number;
}

export interface AiHealthAlertView {
  provider: 'gemini' | 'claude';
  model: string;
  status: string;
  alertLine: string;
  error: string;
  feature: string;
  timestamp: string;
}

export interface AiHealthProviderView {
  provider: 'gemini' | 'claude';
  role: string;
  model: string;
  fastModel: string;
  status: 'ok' | 'degraded' | 'unavailable';
  lastError: string | null;
  lastErrorStatus: string | null;
  lastErrorAt: string | null;
  lastAlertLine: string | null;
}

export interface AiHealthSummaryView {
  status: 'healthy' | 'degraded' | 'unavailable';
  lastErrorAt: string | null;
  recentAlerts: AiHealthAlertView[];
  providers: {
    gemini: AiHealthProviderView;
    claude: AiHealthProviderView;
  };
}

export interface AiCostSummaryView {
  dateIst: string;
  dailyCap: number;
  todayCalls: number;
  remainingToday: number;
  todayCostInr: number;
  last7DaysCalls: number;
  last7DaysCostInr: number;
  totalCalls: number;
  totalCostInr: number;
  costPerTesterInr: number;
  costPerActiveDayInr: number;
  activeDaysCount: number;
  byModel: Record<string, AiModelUsageBucketView>;
  byFeature: Record<string, AiModelUsageBucketView>;
  fallbackCount: number;
  claudeAttemptCount: number;
  fallbackRatePct: number;
  safetyFlagCount: number;
  genericBlockCount: number;
  placeholderHitCount: number;
  aiHealth?: AiHealthSummaryView;
}

export interface ExitSurveyRecord {
  id: string;
  uid: string;
  nps: number; // 0..10
  decisionUsefulness: number; // 1..5 ("How useful was this for a real decision? 1–5")
  /** @deprecated Legacy field kept optional only for reading historical survey documents */
  wouldPay499?: 'yes' | 'maybe' | 'no';
  mostAccurate: string;
  whatFeltOff: string;
  whatsMissing: string;
  triggerReason: 'day_3' | 'five_asks' | 'manual';
  createdAt: string;
}

export interface SurveyEligibilityResponse {
  eligible: boolean;
  alreadySubmitted: boolean;
  triggerReason: 'day_3' | 'five_asks' | null;
  daysSinceSignup: number;
  asksCount: number;
  snoozedUntil?: string | null;
}

export type AnalyticsEventName =
  | 'page_visit'
  | 'link_opened'
  | 'first_reading_shown'
  | 'report_viewed'
  | 'onboarding_save_failed'
  | 'client_error'
  | 'otp_sent'
  | 'otp_verified'
  | 'paywall_view'
  | 'checkout_started'
  | 'payment_succeeded'
  | 'payment_failed'
  | 'ask_submitted'
  | 'ask_failed'
  | 'hero_view'
  | 'hero_input_focus'
  | 'chip_tap'
  | 'hero_submit'
  | 'birth_details_done'
  | 'first_answer_shown'
  | 'call_whatsapp_handoff_click'
  | 'booking_view'
  | 'details_done'
  | 'checkout_open'
  | 'payment_success'
  | 'pre_booking_whatsapp'
  | 'post_booking_whatsapp';

export interface MonthlyLandingPageAttributionRow {
  month: string; // YYYY-MM
  landingPath: string;
  visits: number;
  questionsStarted: number;
  firstAnswersShown: number;
  topReferrer: string;
}

export interface DailyConversionFunnelRow {
  dateIst: string;
  hero_view: number;
  hero_input_focus: number;
  chip_tap: number;
  hero_submit: number;
  birth_details_done: number;
  otp_sent: number;
  otp_verified: number;
  first_answer_shown: number;
  heroToAnswerPct: number;
}

export interface UtmCampaignConversionRow {
  utmCampaign: string;
  freeStarts: number;
  firstAnswers: number;
  purchases: number;
  revenueInr: number;
  freeToPaidPct: number;
}

export interface SafetyTriggerSummary {
  total: number;
  medical_emergency: number;
  self_harm: number;
  health_disclaimer: number;
  legal_financial_disclaimer: number;
}

export interface FunnelEventRecord {
  id: string;
  event: AnalyticsEventName;
  visitorKey: string;
  uid: string | null;
  landingPath?: string | null;
  referrerDomain?: string | null;
  fbclid?: string | null;
  gclid?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  inAppBrowser?: 'instagram' | 'facebook' | 'whatsapp' | null;
  deviceType?: 'mobile' | 'tablet' | 'desktop' | 'unknown' | null;
  timeToFirstReadingMs?: number | null;
  errorCode?: string | null;
  screen?: string | null;
  httpStatus?: number | null;
  dateIst: string;
  createdAt: string;
}

export interface FirstReadingFunnelMetrics {
  firstReadingCount: number;
  avgTimeToFirstReadingSec: number | null;
  medianTimeToFirstReadingSec: number | null;
  firstReadingToFirstQuestionCount: number;
  firstReadingToFirstQuestionPct: number;
}

export interface TestingInsightsFilters {
  pillar?: PillarKey | 'all';
  level?: 'Shuruaat' | 'Sthir' | 'Sadhak' | 'Margdarshak' | 'all';
  cohort?: string | 'all';
  situation?: SituationKey | 'all';
  ageBand?: '18-24' | '25-34' | '35-44' | '45+' | 'all';
  language?: LanguageCode | 'all';
  birthTimeConfidence?: 'exact' | 'approximate' | 'unknown' | 'all';
  risingSign?: string | 'all';
  currentLifePeriod?: string | 'all';
}

export interface Phase2InsightsMetrics {
  planAdherence: {
    activePlansCount: number;
    totalActions: number;
    actionsDone: number;
    actionsDonePct: number;
  };
  checkInCompletion: {
    eligibleUsers: number;
    completedUsers: number;
    completionPct: number;
    totalCheckIns: number;
    onTimeCheckIns: number;
    onTimePct: number;
  };
  streakRetentionW1toW4: Array<{
    week: 'W1' | 'W2' | 'W3' | 'W4';
    users: number;
    pct: number;
  }>;
  pushByType: Array<{
    type: string;
    label: string;
    sent: number;
    opened: number;
    openRatePct: number;
  }>;
  trackRecordDistribution: {
    usersWithLogs: number;
    overallHitRatePct: number | null;
    buckets: Array<{
      label: string;
      count: number;
      pct: number;
    }>;
  };
  ratingChangeByWeek: Array<{
    weekNumber: number;
    avgFocusRating: number;
    avgDelta: number | null;
    responses: number;
  }>;
}

export interface RealityScoreBucket {
  accurate: number;
  partly: number;
  notReally: number;
  total: number;
  accuratePct: number;
  partlyPct: number;
  notReallyPct: number;
  realityScore: number; // 0..1 (Accurate=1, Partly=0.5, Not really=0)
  realityScorePct: number; // 0..100
}

export interface FunnelStepMetric {
  key: string;
  label: string;
  count: number;
  pctOfBase: number;
}

export interface FeedbackThemeItem {
  theme: string;
  count: number;
  quotes: string[];
}

export interface InsightSummaryReportRecord {
  id: string;
  generatedAt: string;
  generatedBy: string;
  model: string;
  filters: TestingInsightsFilters;
  sampleSize: {
    testers: number;
    commentsIncluded: number;
    surveysIncluded: number;
  };
  topAccurateThemes: FeedbackThemeItem[];
  topOffThemes: FeedbackThemeItem[];
  topRequests: FeedbackThemeItem[];
  executiveNote: string;
}

export interface DishaEngagementInsights {
  activeStreakUsers: number;
  streakRetentionPct: number; // % of cohort with >= 1 active weekly streak
  avgWeeklyStreak: number;
  windowActionsCompletedTotal: number;
  usersWithWindowAction: number;
  windowActionCompletionPct: number;
  trackRecordTotal: number;
  trackRecordHappened: number;
  trackRecordPartly: number;
  trackRecordDidnt: number;
  trackRecordHitRatePct: number | null;
  levelDistribution: Array<{
    level: 'Shuruaat' | 'Sthir' | 'Sadhak' | 'Margdarshak';
    count: number;
    pct: number;
  }>;
}

export interface TestingInsightsResponse {
  generatedAt: string;
  filters: TestingInsightsFilters;
  availableFilters: {
    risingSigns: string[];
    currentLifePeriods: string[];
    cohorts: string[];
  };
  cohortCount: number;
  funnel: FunnelStepMetric[];
  homepageFunnelByDay?: DailyConversionFunnelRow[];
  landingAttributionByMonth?: MonthlyLandingPageAttributionRow[];
  conversionByUtmCampaign?: UtmCampaignConversionRow[];
  firstReadingMetrics: FirstReadingFunnelMetrics;
  accuracy: {
    overallReport: RealityScoreBucket;
    bySection: Array<{section: string; label: string} & RealityScoreBucket>;
    askAnswers: RealityScoreBucket;
    dailyNotes: RealityScoreBucket;
  };
  usefulness: {
    packHoldersCount: number;
    tickedOnePlusCount: number;
    tickedOnePlusPct: number;
    totalStepsCompleted: number;
    avgStepsCompleted: number;
    wouldAct: {
      yes: number;
      maybe: number;
      no: number;
      total: number;
      yesPct: number;
    };
  };
  engagement: {
    totalAsks: number;
    asksPerTester: number;
    topTopics: Array<{topic: string; count: number; pct: number}>;
    topQuestions: Array<{question: string; topic: string; count: number}>;
    chipVsTyped: {
      chip: number;
      typed: number;
      chipPct: number;
    };
    redirectCount: number;
    redirectRatePct: number;
    languageSplit: Array<{language: LanguageCode; label: string; count: number; pct: number}>;
    pillarSplit?: Array<{pillar: PillarKey; label: string; count: number; pct: number}>;
    dailyNotesOpened: number;
    dailyNoteOpenRatePct: number;
    avgStreak: number;
    maxStreak: number;
    retention: {
      d1Eligible: number;
      d1Returned: number;
      d1Pct: number;
      d3Eligible: number;
      d3Returned: number;
      d3Pct: number;
      d7Eligible: number;
      d7Returned: number;
      d7Pct: number;
    };
  };
  dishaEngagement: DishaEngagementInsights;
  phase2Metrics: Phase2InsightsMetrics;
  pricingTest: PricingTestInsights;
  trustWtp: {
    responsesCount: number;
    npsScore: number | null; // -100..100
    avgNpsRating: number | null; // 0..10
    promoters: number;
    passives: number;
    detractors: number;
    decisionUsefulness: {
      avgRating: number | null; // 1..5
      highCount: number; // ratings 4 or 5
      highPct: number;
      distribution: Record<'1' | '2' | '3' | '4' | '5', number>;
    };
    recentAnonymisedNotes: Array<{
      mostAccurate: string;
      whatFeltOff: string;
      whatsMissing: string;
      nps: number;
      decisionUsefulness: number;
      createdAt: string;
    }>;
  };
  qualitySafety: {
    safetyFlagsTotal: number;
    safetyTriggers?: SafetyTriggerSummary;
    genericPhraseBlocksTotal: number;
    claudeAttemptCount: number;
    claudeFallbackCount: number;
    claudeFallbackRatePct: number;
    placeholderTextCount: number;
    placeholderTextRatePct: number;
    guideEditsCount: number;
  };
  cost: AiCostSummaryView;
  aiHealth?: AiHealthSummaryView;
  commentsCount: number;
  latestSummaryReport: InsightSummaryReportRecord | null;
}
