import type {
  AskAnswerParts,
  AskAnswerTrace,
  ConsoleAskAnswerFeedback,
  SafetyResponseUi,
} from './dailyAsk.ts';

export type ConsoleRole = 'owner' | 'astrologer' | 'analyst';

export type ConsoleSourceDb = 'prod' | 'beta1';

export interface ConsoleMeResponse {
  email: string;
  uid: string;
  role: ConsoleRole;
  databaseId: string;
  legacyDbAvailable: boolean;
  canDownloadCsv: boolean;
  canDownloadAllExcel: boolean;
  canViewSafetyLog: boolean;
  canManageAccess: boolean;
  canSubmitFeedback: boolean;
  canEraseUsers?: boolean;
}

export interface ConsoleAdminEntry {
  id: string;
  email: string;
  uid?: string | null;
  phone?: string | null;
  role: ConsoleRole;
  addedBy?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface ConsoleAuditEntry {
  id: string;
  actorEmail: string;
  actorUid: string;
  actorRole: ConsoleRole;
  action: string;
  target?: string | null;
  filters?: Record<string, string | number | boolean | null> | null;
  rowCount?: number | null;
  createdAt: string;
}

export interface ConsoleCountBreakdown {
  key: string;
  label: string;
  count: number;
}

export interface ConsoleLaunchHealth {
  dateIst: string;
  asksToday: number;
  failuresToday: number;
  geminiCostInrToday: number;
  otpsSentToday: number;
  globalSoftAlert: boolean;
  softAlertMessage: string | null;
}

export interface ConsoleOverviewResponse {
  generatedAt: string;
  includeTestData: boolean;
  includeBeta1: boolean;
  totalUsers: number;
  newUsersToday: number;
  newUsers7d: number;
  questionsToday: number;
  questions7d: number;
  questionsAll: number;
  questionsByArea: ConsoleCountBreakdown[];
  languageSplit: ConsoleCountBreakdown[];
  avgRatingScore: number | null;
  ratedQuestionsCount: number;
  ratingBreakdown: {
    accurate: number;
    partly: number;
    not_really: number;
  };
  avgCostPerQuestionUsd: number | null;
  costSampleSize: number;
  unknownBirthTimesCount: number;
  safetyRedirectsCount: number;
  launchHealth?: ConsoleLaunchHealth;
}

export type ConsoleUserSortField =
  | 'signedUpAt'
  | 'lastActiveAt'
  | 'source'
  | 'campaign'
  | 'questionsCount'
  | 'purchasesCount'
  | 'revenueInr';

export interface ConsoleUserRow {
  uid: string;
  sourceDb: ConsoleSourceDb;
  name: string;
  phone: string;
  dob: string;
  birthTime: string;
  birthPlace: string;
  gender: string;
  language: string;
  signedUpAt: string;
  lastActiveAt: string;
  questionsCount: number;
  familyMembersCount: number;
  source: string;
  campaign: string;
  adName?: string;
  landingPage: string;
  purchasesCount: number;
  revenueInr: number;
  isTestAccount: boolean;
}

export interface ConsoleUsersResponse {
  items: ConsoleUserRow[];
  nextCursor: string | null;
  pageSize: number;
  hasMore: boolean;
  role: ConsoleRole;
  availableSources?: string[];
}

export interface ConsoleFamilyMemberDetail {
  id: string;
  name: string;
  relation: string;
  dob: string;
  birthTime: string;
  birthPlace: string;
  gender: string;
  timeConfidence: string;
}

export interface ConsoleAskThreadItem {
  id: string;
  uid: string;
  sourceDb: ConsoleSourceDb;
  userName: string;
  userPhone: string;
  forProfileId: string;
  forProfileName: string;
  question: string;
  area: string;
  pillar: string | null;
  language: string;
  verdict: string | null;
  answer: AskAnswerParts | null;
  redirectMessage: string | null;
  model: string;
  latencyMs: number | null;
  costUsd: number | null;
  userRating: 'accurate' | 'partly' | 'not_really' | null;
  userRatingComment: string | null;
  offTopic: boolean;
  offTopicReason: string | null;
  safetyIntercepted: boolean;
  safetyRedirect: boolean;
  safetyKind: 'crisis_self_harm' | 'medical_symptom' | null;
  safetyResponse: SafetyResponseUi | null;
  answerTrace: AskAnswerTrace | null;
  consoleFeedback: ConsoleAskAnswerFeedback | null;
  rulesMatchedCount: number | null;
  engineVerdict: string | null;
  llmVerdict: string | null;
  verdictAgreement: boolean | null;
  validationPassed: boolean | null;
  costInr: number | null;
  createdAt: string;
}

export interface ConsoleAskFeedbackPayload {
  sourceDb?: ConsoleSourceDb;
  ruleId?: string;
  ruleName?: string;
  ruleSchool?: 'Vedic' | 'KP';
  verdict?: 'right' | 'wrong' | 'missing_rule';
  note?: string;
  answerNote?: string;
}

export interface ConsoleAskFeedbackResponse {
  askId: string;
  consoleFeedback: ConsoleAskAnswerFeedback;
  exceptionRuleId: string | null;
}

export interface ConsoleUserDetailResponse {
  role: ConsoleRole;
  profile: ConsoleUserRow;
  familyMembers: ConsoleFamilyMemberDetail[];
  asks: ConsoleAskThreadItem[];
}

export interface ConsoleQuestionsResponse {
  items: ConsoleAskThreadItem[];
  nextCursor: string | null;
  pageSize: number;
  hasMore: boolean;
  role: ConsoleRole;
}

export interface ConsoleSafetyLogItem {
  id: string;
  uid: string;
  sourceDb: ConsoleSourceDb;
  userName: string;
  userPhone: string;
  forProfileName: string;
  question: string;
  language: string;
  safetyKind: 'crisis_self_harm' | 'medical_symptom' | 'safety_redirect';
  redirectMessage: string | null;
  safetyResponse: SafetyResponseUi | null;
  createdAt: string;
}

export interface ConsoleSafetyLogResponse {
  items: ConsoleSafetyLogItem[];
  nextCursor: string | null;
  pageSize: number;
  hasMore: boolean;
}

export interface ConsoleAccessResponse {
  admins: ConsoleAdminEntry[];
  auditLogs: ConsoleAuditEntry[];
}

export interface ConsoleVerdictAuditFailure {
  id: string;
  sourceDb: ConsoleSourceDb;
  createdAt: string;
  language: string;
  question: string;
  storedVerdict: string;
  expectedBucket: 'go' | 'wait' | 'mixed';
  actualBucket: 'go' | 'wait' | 'mixed';
  matchedPhrase: string | null;
  openingSnippet: string;
  storedValidationPassed: boolean | null;
  reason: string;
}

export interface ConsoleVerdictAuditResponse {
  auditedAt: string;
  scannedCount: number;
  passedCount: number;
  failedCount: number;
  skippedCount: number;
  failures: ConsoleVerdictAuditFailure[];
}

export interface ConsolePrivacyAuthSummary {
  uid: string;
  phoneNumber: string | null;
  displayName: string | null;
  createdAt: string | null;
  lastSignInAt: string | null;
}

export interface ConsolePrivacyPreviewCounts {
  asks: number;
  reports: number;
  familyMembers: number;
  packs: number;
  questionCredits: number;
  subscriptionCredits: number;
  activeSubscription: string;
  freeFirstQuestionUsed: boolean;
  hasFreePhoneAllowance: boolean;
  orders: number;
  purchases: number;
  subscriptions: number;
  refundRequests: number;
  callRequests: number;
  dailyData: number;
}

export interface ConsolePrivacyLookupResponse {
  phone: string;
  found: boolean;
  primaryUid: string | null;
  matchedUids: string[];
  authUser: ConsolePrivacyAuthSummary | null;
  name: string | null;
  createdAt: string | null;
  counts: ConsolePrivacyPreviewCounts;
  authLookupWarning?: string | null;
}

export interface ConsolePrivacyEraseRequest {
  phone: string;
  confirmPhone: string;
  confirmText: string;
}

export interface ConsolePrivacyFailedStep {
  step: string;
  error: string;
}

export interface ConsolePrivacyEraseResponse {
  ok: boolean;
  status: 'completed' | 'partial_failure' | 'not_found';
  auditLogId: string;
  phoneHash: string;
  uidHash: string;
  erasedUid: string;
  timestamp: string;
  matchedUids: string[];
  authDeletedCount: number;
  phoneCountersCleared: boolean;
  collectionsAffected: string[];
  erasedCounts: Record<string, number>;
  anonymisedCounts: Record<string, number>;
  failedSteps: ConsolePrivacyFailedStep[];
}

export type ConsoleAnalyticsRangePreset = 'today' | '7d' | '30d' | '90d' | 'custom';

export type ConsoleAnalyticsSectionId =
  | 'overview'
  | 'funnel'
  | 'acquisition'
  | 'revenue'
  | 'engagement'
  | 'quality';

export interface ConsoleAnalyticsInsightItem {
  id: string;
  tone: 'good' | 'neutral' | 'bad';
  icon: 'trend_up' | 'trend_down' | 'alert' | 'funnel' | 'revenue' | 'users' | 'spark';
  text: string;
  targetSection: ConsoleAnalyticsSectionId;
}

export interface ConsoleKpiMetric {
  current: number;
  previous: number;
  deltaPct: number | null;
  sparkline?: number[];
}

export interface ConsoleDailyRollupFunnel {
  landingVisit: number;
  questionTyped: number;
  otpSent: number;
  loginSuccess: number;
  birthDetailsSaved: number;
  firstAnswerShown: number;
  paywallView: number;
  checkoutOpen: number;
  paymentSuccess: number;
}

export interface ConsoleDailyBookingFunnel {
  bookingView: number;
  detailsDone: number;
  checkoutOpen: number;
  paymentSuccess: number;
  paymentFailed: number;
  preBookingWhatsapp: number;
  postBookingWhatsapp: number;
}

export interface ConsoleDailySourceBucket {
  visits: number;
  signups: number;
  firstAnswers: number;
  purchases: number;
  revenueInr: number;
}

export interface ConsoleDailyAdBucket {
  source: string;
  campaign: string;
  adName: string;
  visits: number;
  signups: number;
  purchases: number;
  revenueInr: number;
}

export interface ConsoleDailyRollupDoc {
  dateIst: string;
  schemaVersion: number;
  updatedAt: string;
  isCompleteDay: boolean;
  newUsers: number;
  activeUsersCount: number;
  activeUserHashes: string[];
  signupUserHashes: string[];
  sessions: number;
  freeQuestions: number;
  paidQuestions: number;
  firstAnswersShown: number;
  purchasesCount: number;
  refundsCount: number;
  refundsInr: number;
  grossRevenueInr: number;
  netRevenueInr: number;
  revenueByKind: {
    packsInr: number;
    reportsInr: number;
    subscriptionsInr: number;
  };
  reportSales: {
    yearlyCount: number;
    yearlyInr: number;
    monthlyCount: number;
    monthlyInr: number;
    coupleCount: number;
    coupleInr: number;
  };
  funnel: ConsoleDailyRollupFunnel;
  bookingFunnel?: ConsoleDailyBookingFunnel;
  bySource: Record<string, ConsoleDailySourceBucket>;
  byAd?: Record<string, ConsoleDailyAdBucket>;
  byLandingPage: Record<string, ConsoleDailySourceBucket>;
  byTopic: Record<string, number>;
  byLanguage: {
    en: number;
    hi: number;
    hinglish: number;
  };
  byDevice: {
    mobile: number;
    tablet: number;
    desktop: number;
    unknown: number;
  };
  safetyTriggers: {
    crisis_self_harm: number;
    medical_symptom: number;
    safety_redirect: number;
    health_disclaimer: number;
    legal_financial_disclaimer: number;
  };
  aiCostInr: number;
}

export interface ConsoleAnalyticsDailyPoint {
  dateIst: string;
  label: string;
  newUsers: number;
  activeUsers?: number;
  sessions: number;
  questions: number;
  freeQuestions: number;
  paidQuestions: number;
  firstAnswersShown?: number;
  purchases?: number;
  packsInr: number;
  reportsInr: number;
  subscriptionsInr: number;
  netRevenueInr: number;
  refundsInr?: number;
  aiCostInr?: number;
}

export interface ConsoleAnalyticsFunnelStep {
  key: keyof ConsoleDailyRollupFunnel;
  label: string;
  count: number;
  pctOfTop: number;
  dropOffPct: number | null;
}

export interface ConsoleAnalyticsSourceRow {
  source: string;
  visits: number;
  signups: number;
  firstAnswers: number;
  purchases: number;
  revenueInr: number;
  conversionPct: number;
  topAdNames?: string[];
}

export interface ConsoleAnalyticsAdRow {
  source: string;
  campaign: string;
  adName: string;
  visits: number;
  signups: number;
  purchases: number;
  revenueInr: number;
  conversionPct: number;
}

export interface ConsoleAnalyticsBookingFunnel {
  steps: Array<{
    key: 'bookingView' | 'detailsDone' | 'checkoutOpen' | 'paymentSuccess';
    label: string;
    count: number;
    pctOfTop: number;
    dropOffPct: number | null;
  }>;
  paymentFailed: number;
  preBookingWhatsapp: number;
  postBookingWhatsapp: number;
}

export interface ConsoleAnalyticsLandingPageRow {
  landingPath: string;
  visits: number;
  signups: number;
  firstAnswers: number;
  purchases: number;
  revenueInr: number;
  conversionPct: number;
}

export interface ConsoleAnalyticsBreakdownItem {
  key: string;
  label: string;
  count: number;
  pct: number;
}

export interface ConsoleAnalyticsCohortRow {
  cohortWeekLabel: string;
  cohortStartIst: string;
  cohortSize: number;
  week1Count: number;
  week1Pct: number | null;
  week2Count: number;
  week2Pct: number | null;
  week4Count: number;
  week4Pct: number | null;
}

export interface ConsoleAnalyticsReportSaleRow {
  key: 'yearly' | 'monthly' | 'couple';
  label: string;
  count: number;
  revenueInr: number;
}

export interface ConsoleAnalyticsOtpDailyRow {
  dateIst: string;
  label: string;
  sends: number;
  resends: number;
  totalSends: number;
  verifiesSucceeded: number;
  verifiesFailed: number;
  verifySuccessRatePct: number | null;
  fallbacksToFirebase: number;
  rateLimitBlocks: number;
  capHits: number;
}

export interface ConsoleAnalyticsOtpHealth {
  dailyCap: number;
  todaySends: number;
  todayCapHits: number;
  capHitToday: boolean;
  nearCapToday: boolean;
  totals: {
    sends: number;
    resends: number;
    totalSends: number;
    verifiesSucceeded: number;
    verifiesFailed: number;
    verifySuccessRatePct: number | null;
    fallbacksToFirebase: number;
    rateLimitBlocks: number;
    capHits: number;
  };
  daily: ConsoleAnalyticsOtpDailyRow[];
}

export interface ConsoleAnalyticsDashboardResponse {
  generatedAt: string;
  timezone: 'IST';
  preset: ConsoleAnalyticsRangePreset;
  fromIst: string;
  toIst: string;
  previousFromIst: string;
  previousToIst: string;
  daysCount: number;
  excludeInternal: boolean;
  rollupsCacheHits: number;
  rollupsComputed: number;
  insights: string[];
  insightItems: ConsoleAnalyticsInsightItem[];
  kpis: {
    newUsers: ConsoleKpiMetric;
    dau: ConsoleKpiMetric;
    wau: ConsoleKpiMetric;
    mau: ConsoleKpiMetric;
    sessions: ConsoleKpiMetric;
    freeQuestions: ConsoleKpiMetric;
    paidQuestions: ConsoleKpiMetric;
    firstAnswersShown: ConsoleKpiMetric;
    freeToPaidConversionPct: ConsoleKpiMetric;
    purchases: ConsoleKpiMetric;
    netRevenueInr: ConsoleKpiMetric;
    arpuInr: ConsoleKpiMetric;
    activeSubscriptionsTotal: ConsoleKpiMetric;
    activeSubscriptionsPlus: number;
    activeSubscriptionsFamily: number;
    mrrInr: ConsoleKpiMetric;
    refundsCount: ConsoleKpiMetric;
    refundsInr: ConsoleKpiMetric;
    aiCostInr: ConsoleKpiMetric;
    grossMarginInr: ConsoleKpiMetric;
    grossMarginPct: ConsoleKpiMetric;
  };
  dailySeries: ConsoleAnalyticsDailyPoint[];
  funnel: ConsoleAnalyticsFunnelStep[];
  bookingFunnel?: ConsoleAnalyticsBookingFunnel;
  acquisitionBySource: ConsoleAnalyticsSourceRow[];
  acquisitionByAd?: ConsoleAnalyticsAdRow[];
  topLandingPages: ConsoleAnalyticsLandingPageRow[];
  questionTopics: ConsoleAnalyticsBreakdownItem[];
  languageSplit: ConsoleAnalyticsBreakdownItem[];
  deviceSplit: ConsoleAnalyticsBreakdownItem[];
  cohortRetention: ConsoleAnalyticsCohortRow[];
  safetyTriggers: Array<{key: string; label: string; count: number}>;
  otpHealth?: ConsoleAnalyticsOtpHealth;
  reportSales: ConsoleAnalyticsReportSaleRow[];
}




