import type {PillarKey} from './compass.ts';
import type {BirthPlace, LanguageCode, TimeConfidence} from './divtara.ts';

export type WindowStatusKey = 'good' | 'prepare' | 'careful';

export type FamilyRelation =
  | 'partner'
  | 'mother'
  | 'father'
  | 'child'
  | 'sibling'
  | 'other';

export interface FamilyMemberChartSummary {
  ascendantSign: string | null;
  moonSign: string;
  moonNakshatra: string;
  dashaLabel: string;
}

export interface FamilyMemberRecord {
  id: string;
  uid: string;
  relation: FamilyRelation;
  name: string;
  birthDate: string; // YYYY-MM-DD
  birthTime: string | null; // HH:MM or null
  timeConfidence: TimeConfidence;
  birthPlace: BirthPlace;
  consent: boolean;
  createdAt: string;
  lockedAt: string; // 24h after createdAt
  removedAt?: string | null;
  slotCooldownUntil?: string | null; // 30 days after removedAt
  chartSummary?: FamilyMemberChartSummary;
}

export interface FamilyDayCell {
  dateIst: string;
  dateShort: string;
  weekdayShort: string;
  status: WindowStatusKey;
  statusLabel: string;
  bestSlot: string;
  action: string;
}

export interface FamilyMemberStrip {
  profileId: string; // 'self' or member.id
  name: string;
  relation: 'self' | FamilyRelation;
  isSelf: boolean;
  days: FamilyDayCell[];
}

export interface FamilyTogetherDay {
  dateIst: string;
  dateShort: string;
  weekdayShort: string;
  allGreen: boolean;
  status: WindowStatusKey;
  statusLabel: string;
}

export interface FamilyCooldownSlot {
  memberId: string;
  name: string;
  removedAt: string;
  reusableAfter: string;
}

export interface FamilyOverviewResponse {
  members: FamilyMemberRecord[];
  activeCount: number;
  usedSlotsIncludingCooldown: number;
  maxAllowedForPlan: number;
  freeLimit: 1;
  familyPlanIncluded: 3;
  extraSlotsPurchased: number;
  absoluteMax: 6;
  canAddMore: boolean;
  pendingCooldownSlots: FamilyCooldownSlot[];
  strips: FamilyMemberStrip[];
  togetherRow: FamilyTogetherDay[];
  bestDaysTogether: Array<{
    dateIst: string;
    dateShort: string;
    weekdayShort: string;
    note: string;
  }>;
}

export interface AshtakootKootaItem {
  key:
    | 'varna'
    | 'vashya'
    | 'tara'
    | 'yoni'
    | 'grahaMaitri'
    | 'gana'
    | 'bhakoot'
    | 'nadi';
  label: string;
  score: number;
  max: number;
  summary: string;
}

export interface CoupleCompatibilityView {
  memberId: string;
  memberName: string;
  userName: string;
  relation: FamilyRelation;
  userMoonSign: string;
  userNakshatra: string;
  partnerMoonSign: string;
  partnerNakshatra: string;
  totalScore: number;
  maxScore: 36;
  summaryLine: string;
  kootas: AshtakootKootaItem[];
  strengths: string[];
  watchPoints: string[];
  shared2027Windows: Array<{
    monthRange: string;
    status: WindowStatusKey;
    statusLabel: string;
    note: string;
  }>;
  fullReportUnlocked: boolean;
  coupleReportPriceInr: 499;
}

export type BillingItemKey =
  | 'pack_1'
  | 'pack_3'
  | 'pack_10'
  | 'sub_plus'
  | 'sub_family'
  | 'addon_extra_member'
  | 'report_yearly'
  | 'report_couple'
  | 'session_astrologer'
  | 'session_decision';

export interface BillingCatalogItem {
  key: BillingItemKey;
  category: 'pack' | 'subscription' | 'report' | 'session';
  title: string;
  subtitle: string;
  priceInr: number;
  billingCycle: 'one_time' | 'monthly';
  badge?: string;
  creditsGranted?: number;
  features: string[];
}

export interface BillingPurchaseRecord {
  id: string;
  itemKey: BillingItemKey;
  label: string;
  priceInr: number;
  purchasedAt: string;
}

export type RazorpaySubscriptionPlanKey = 'PLUS' | 'FAMILY';

export type RazorpaySubscriptionStatus =
  | 'created'
  | 'authenticated'
  | 'active'
  | 'pending'
  | 'halted'
  | 'cancelled'
  | 'completed';

export interface UserBillingState {
  uid: string;
  activeSubscription: 'free' | 'plus' | 'family';
  subscriptionRenewsAt: string | null;
  /** One-time purchased question pack credits (never expire early on subscription halt/cancel/refresh). */
  questionCredits: number;
  /** Monthly recurring subscription credits (refreshed on subscription.charged; unused credits do not roll over). */
  subscriptionCredits?: number;
  subscriptionStatus?: RazorpaySubscriptionStatus | null;
  subscriptionId?: string | null;
  razorpaySubscriptionId?: string | null;
  subscriptionChargeAt?: string | null;
  subscriptionCurrentEnd?: string | null;
  subscriptionCancelAtCycleEnd?: boolean;
  subscriptionGraceUntil?: string | null;
  subscriptionPaymentIssue?: boolean;
  subscriptionMonthlyAmountInr?: number;
  purchasedReports?: {
    yearly?: boolean;
    couple?: boolean;
  };
  freeFirstQuestionUsed: boolean;
  creditsValidUntil: string | null;
  extraMemberSlots: number;
  hasPaidAny: boolean;
  unlockedReports: {
    yearly: boolean;
    couple: boolean;
    nextMonth: boolean;
  };
  unlocked90DayMap: boolean;
  bookings: BillingPurchaseRecord[];
  purchases: BillingPurchaseRecord[];
  updatedAt: string;
}

export interface BillingCatalogResponse {
  state: UserBillingState;
  freeForever: string[];
  packs: BillingCatalogItem[];
  subscriptions: BillingCatalogItem[];
  reportsAndSessions: BillingCatalogItem[];
  items?: BillingCatalogItem[];
  paywallMode?: 'beta' | 'live';
  paymentProvider?: 'none' | 'razorpay';
  razorpayMode?: 'test' | 'live' | 'unconfigured';
  useRazorpayCheckout?: boolean;
  showTestModeBadge?: boolean;
  subscriptionsEnabled?: boolean;
}

export type RazorpayLaunchProductId =
  | 'pack_1'
  | 'pack_3'
  | 'pack_10'
  | 'report_yearly'
  | 'report_couple'
  | 'session_astrologer'
  | 'sub_plus'
  | 'sub_family'
  | 'addon_extra_member';

export interface RazorpayOrderCreateResponse {
  orderId: string;
  keyId: string;
  amount: number;
  currency: 'INR';
  name: string;
  description: string;
  prefill: {contact: string};
  purchaseId: string;
  mode: 'test' | 'live';
}

export interface RazorpaySubscriptionCreateResponse {
  subscriptionId: string;
  subscriptionDocId: string;
  keyId: string;
  planKey: RazorpaySubscriptionPlanKey;
  planId: string;
  name: string;
  description: string;
  amountInr: number;
  amountPaise: number;
  extraMembers: number;
  currency: 'INR';
  prefill: {contact: string};
  mode: 'test' | 'live';
}

export interface ClientSubscriptionSummary {
  id: string;
  razorpaySubscriptionId: string;
  planKey: RazorpaySubscriptionPlanKey;
  planTitle: string;
  planId: string;
  status: RazorpaySubscriptionStatus;
  extraMembers: number;
  baseAmountInr: number;
  addonAmountInr: number;
  amountInr: number;
  currency: 'INR';
  mode: 'test' | 'live';
  currentStart: string | null;
  currentEnd: string | null;
  chargeAt: string | null;
  renewsDayLabel: string | null;
  cancelAtCycleEnd: boolean;
  paymentIssue: boolean;
  graceUntil: string | null;
  paidCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ClientPurchaseSummary {
  purchaseId: string;
  productId: RazorpayLaunchProductId;
  productTitle: string;
  amountInr: number;
  amountPaise: number;
  currency: 'INR';
  status: 'created' | 'paid' | 'failed' | 'refunded';
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  razorpayRefundId: string | null;
  razorpaySubscriptionId?: string | null;
  callRequestId?: string | null;
  kind?: 'one_time' | 'subscription';
  mode: 'test' | 'live';
  createdAt: string;
  paidAt: string | null;
  refundedAt: string | null;
}

export type DailyCheckInValue = 'matched' | 'not_really';

export interface DailyReportAreaRow {
  area: PillarKey;
  label: string;
  status: WindowStatusKey;
  statusLabel: string;
  note: string;
}

export interface DailyReportPayload {
  profileId: string;
  profileName: string;
  dateIst: string;
  dateHuman: string;
  score: number;
  status: WindowStatusKey;
  statusLabel: string;
  headline: string;
  headlineSource: 'gemini_fast' | 'template';
  headlineModel: string;
  doItem: string;
  avoidItem: string;
  bestSlot: string;
  rahuKaal: string;
  byArea: DailyReportAreaRow[];
  checkIn: DailyCheckInValue | null;
  chartSummary?: FamilyMemberChartSummary | null;
  missingBirthDetails?: boolean;
  cachedAt: string;
  fromCache: boolean;
}

export interface MonthlyReportPayload {
  profileId: string;
  profileName: string;
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. May 2026
  isNextMonth: boolean;
  unlocked: boolean;
  scorecardByArea: Array<{
    area: PillarKey;
    label: string;
    score: number;
    status: WindowStatusKey;
    statusLabel: string;
    summary: string;
  }>;
  keyDates: Array<{
    dateIst: string;
    dateShort: string;
    status: WindowStatusKey;
    statusLabel: string;
    note: string;
  }>;
  goals: string[];
  lastMonthReview: {
    monthLabel: string;
    matchedCount: number;
    notReallyCount: number;
    totalCheckIns: number;
    reflection: string;
  };
  cachedAt: string;
  fromCache: boolean;
}

export interface YearlyRoadMonthPoint {
  monthIndex: number; // 0..11
  monthKey: string;
  monthLabel: string; // e.g. Jan, Feb, ...
  score: number; // 30..95
  status: WindowStatusKey;
  statusLabel: string;
  isBestWindow: boolean;
}

export interface YearlyKabKyaRow {
  monthRange: string;
  action: string;
  status: WindowStatusKey;
  statusLabel: string;
  isPreviewFree: boolean;
}

export type YearlyAreaKey =
  | 'career'
  | 'money'
  | 'relationships'
  | 'health'
  | 'family'
  | 'home_property'
  | 'learning'
  | 'spiritual';

export interface YearlyAreaBreakdown {
  areaKey: YearlyAreaKey;
  pillar: PillarKey;
  areaLabel: string;
  /** 2-sentence year theme grounded in the user's chart */
  theme: string;
  bestMonths: string;
  bestMonthsReason: string;
  carefulMonths: string;
  carefulMonthsReason: string;
  dos: string[];
  dont: string;
  keyDateRange: string;
  keyDateNote: string;
}

export interface YearlyMonthEntry {
  monthIndex: number; // 0..11
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. Jan 2027
  status: WindowStatusKey;
  statusLabel: string;
  focus: string;
  opportunity: string;
  caution: string;
}

export interface YearlyDashaTransitChange {
  title: string;
  timing: string;
  plainNote: string;
}

export interface YearlyDashaTransitSection {
  mainPeriod: {
    lord: string;
    dateRange: string;
    plainNote: string;
  };
  subPeriod: {
    lord: string;
    dateRange: string;
    plainNote: string;
  };
  changesDuringYear: YearlyDashaTransitChange[];
  summary: string;
}

export interface YearlyReportPayload {
  profileId: string;
  profileName: string;
  year: number;
  unlocked: boolean;
  priceInr: 399;
  bestWindowLine: string;
  roadMonths: YearlyRoadMonthPoint[];
  kabKyaKarein: YearlyKabKyaRow[];
  biggestShift: {
    monthRange: string;
    title: string;
    detail: string;
  };
  bestMonthsFor: Array<{
    area: PillarKey;
    areaLabel: string;
    months: string;
    note: string;
  }>;
  /** Depth Round: full 8-area breakdown consistent with the shared 12-month timeline */
  areaBreakdowns?: YearlyAreaBreakdown[];
  /** Depth Round: 12 month-by-month entries (focus, opportunity, caution) */
  monthByMonth?: YearlyMonthEntry[];
  /** Depth Round: plain-language Dasha & transit section */
  dashaTransitSection?: YearlyDashaTransitSection;
  /** Depth Round: closing "Your 3 priorities for the year" */
  yearPriorities?: [string, string, string];
  cachedAt: string;
  fromCache: boolean;
}

export interface ReportRemindersState {
  dailyMorning: boolean;
  monthlyReview: boolean;
  yearlyShift: boolean;
  eveningCheckIn: boolean;
  updatedAt: string | null;
}

export interface HomeStepItem {
  index: number;
  text: string;
  done: boolean;
}

export interface HomeStepProgressRecord {
  uid: string;
  askId: string | null;
  steps: HomeStepItem[];
  updatedAt: string;
}

export interface HomeRoadPoint {
  dateIst: string;
  dateShort: string;
  status: WindowStatusKey;
  statusLabel: string;
  heightPct: number; // 20 (red down), 52 (amber mid), 84 (green up)
  isBest: boolean;
}

export interface DishaProfileTimelineResponse {
  profileId: string;
  profileName: string;
  area: PillarKey;
  language: LanguageCode;
  free15Days: FamilyDayCell[];
  ninetyDays: FamilyDayCell[];
  unlocked90DayMap: boolean;
  dashaSummary: {
    mahadasha: string;
    antardasha: string;
    startDate?: string;
    endDate?: string;
    mahaStartDate?: string;
    mahaEndDate?: string;
    untilLabel: string;
    plainNote: string;
    upcomingMahadashas?: Array<{
      lord: string;
      startDate: string;
      endDate: string;
    }>;
  };
  chartSummary?: FamilyMemberChartSummary | null;
  missingBirthDetails?: boolean;
}

export interface AddFamilyMemberInput {
  relation: FamilyRelation;
  name: string;
  birthDate: string;
  birthTime: string | null;
  timeConfidence: TimeConfidence;
  birthPlace: BirthPlace;
  consent: boolean;
}

export interface BillingPurchaseResponse {
  ok: true;
  simulated?: boolean;
  alreadyUnlocked?: boolean;
  item: BillingCatalogItem;
  state: UserBillingState;
  purchase: BillingPurchaseRecord;
  message: string;
}

export type CoupleViewResponse = CoupleCompatibilityView;
export type ReportReminderPrefs = ReportRemindersState;

