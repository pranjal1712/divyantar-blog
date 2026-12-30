import type {PersistedDailyPayloadClient, PillarKey} from './compass.ts';
import type {LanguageCode, SafetyResponseUi} from './divtara.ts';

/**
 * Product v2 unified 3-level signal scale (never percentage scores, never green):
 * - good    -> Marigold (#F2A93B)
 * - steady  -> Ink outline (#151D45)
 * - careful -> Vermilion (#E8553A)
 */
export type SignalLevel = 'good' | 'steady' | 'careful';

export interface RingArcMinutes {
  startMinutes: number; // 0..1439 IST
  endMinutes: number;   // 1..1440 IST
  label: string;        // e.g. "10:00–11:30 AM"
}

export interface DayTimingCell {
  dateIst: string;       // YYYY-MM-DD
  dateShort: string;     // e.g. "7 Dec"
  weekdayShort: string;  // e.g. "Mon"
  weekdayFull: string;   // e.g. "Monday"
  dayIndex: number;      // 0..89
  weekNumber: number;    // 1..13
  level: SignalLevel;
  goodArc: RingArcMinutes;
  carefulArc: RingArcMinutes;
  nextWindowLabel: string; // Strictly future in IST for today; primary slot for future days
  calmMove: string;
  doItem: string;
  avoidItem: string;
  colour: string;
  luckyNumber: number;
  basisLine: string;
  isToday: boolean;
  isLocked?: boolean;
}

// =========================================================================
// 1. THE SPINE: Brain Dump -> 4 Piles -> Open Loops & Sunday 6 PM Review
// =========================================================================

export type OpenLoopPile = 'decide_week' | 'wait_date' | 'needs_person' | 'not_in_hands';
export type OpenLoopStatus = 'open' | 'settled';

export interface OpenLoopRecord {
  id: string;
  uid: string;
  text: string;
  area: PillarKey;
  pile: OpenLoopPile;
  dueDate: string | null; // YYYY-MM-DD or null
  status: OpenLoopStatus;
  alertEnabled: boolean;
  settledReason: string | null;
  halvedStep: string | null;
  /** Part B F1/F3: one-line chart timing reason grounded in engine facts */
  chartReason?: string | null;
  /** Part B F1: human date or chart window label for "Remind me on [date]" */
  chartWindowLabel?: string | null;
  /** Part B F1: suggested person / conversation lens for "Who to talk to" */
  whoToTalkTo?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BrainDumpTakeaway {
  headline: string;
  actionPrompt: string;
  actionLabel: string;
  chartReason: string;
}

export interface BrainDumpSortResponse {
  ok: boolean;
  safetyIntercepted?: boolean;
  safetyKind?: 'crisis_self_harm' | 'medical_symptom';
  safetyResponse?: SafetyResponseUi;
  takeaway: BrainDumpTakeaway;
  feelingNote?: string | null;
  loops: OpenLoopRecord[];
  piles: Record<OpenLoopPile, OpenLoopRecord[]>;
  topArea: PillarKey;
  model: string;
}

export interface SundayReviewSummary {
  totalCount: number;
  settledCount: number;
  openCount: number;
  progressLabel: string; // e.g. "3 of 7 settled"
  openLoops: OpenLoopRecord[];
  settledLoops: OpenLoopRecord[];
}

export interface DailyMoveRecord {
  id: string;
  uid: string;
  dateIst: string;
  area: PillarKey;
  text: string;
  loopId: string | null;
  acceptedAt: string;
  outcome: 'done' | 'partly' | 'not_yet' | null;
  outcomeAt: string | null;
}

// =========================================================================
// 2. MONEY PROBLEM ROOM (M1 - M7)
// =========================================================================

export type MoneyDecisionType =
  | 'lend'
  | 'sign_deal'
  | 'big_purchase'
  | 'switch_work'
  | 'invest_learn_only';

export type DecisionVerdictChip = 'Go' | 'Wait & prepare' | 'Prepare first';

export interface CashRunwayRecord {
  uid: string;
  savingsInr: number;
  monthlySpendInr: number;
  runwayMonths: number;
  isLowRunway: boolean; // true when < 3 months
  updatedAt: string;
}

export interface MoneyDecisionInput {
  decisionType: MoneyDecisionType;
  title?: string;
  amountInr: number;
  decideByDate: string; // YYYY-MM-DD
  canLoseFully: boolean;
  hasWrittenNote: boolean;
  note?: string;
  language?: LanguageCode;
}

export interface MoneyDecisionTimingDay {
  dateIst: string;
  dateShort: string;
  weekdayShort: string;
  level: SignalLevel;
  isBestWindow: boolean;
  isDecideBy: boolean;
  goodSlot: string;
}

export interface MoneyDecisionVerdict {
  verdictChip: DecisionVerdictChip;
  factCheckFlags: string[]; // Claude (non-astro)
  timingStrip: {
    level: SignalLevel;
    label: string;
    windowRange: string;
    suggestedFutureSlot: string;
    reason: string; // Engine + Gemini ONLY (never Claude) — 1 short line
    inWindow: boolean;
    bestWindowDateIst: string;
    bestWindowDateShort: string;
    days: MoneyDecisionTimingDay[];
  };
  saferVersion: string; // Claude (non-astro)
  disclaimer: string;   // "Not financial advice" (+ learn-only note for invest)
  astroModel: string;
  practicalModel: string;
}

export type DecisionCheckInOutcome = 'as_planned' | 'better' | 'worse' | 'not_yet';
export type DecisionFeelingOutcome = 'lighter' | 'heavier';

export interface SavedDecisionRecord {
  id: string;
  uid: string;
  area: 'artha' | 'dharma';
  kind: 'money_check' | 'career_offer';
  title: string;
  decisionType: string;
  amountInr: number | null;
  decideByDate: string; // YYYY-MM-DD
  verdictChip: DecisionVerdictChip;
  inWindow: boolean;
  timingLabel: string;
  saferVersion: string;
  factCheckFlags: string[];
  remindOnDate: string | null;
  checkInDueDate: string; // day-after for money_check; +30 days for career_offer
  checkInOutcome: DecisionCheckInOutcome | null;
  checkInFeeling: DecisionFeelingOutcome | null;
  checkInAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DecisionJournalResponse {
  decisions: SavedDecisionRecord[];
  tentativePattern: {
    eligible: boolean; // true ONLY after 5+ entries with check-ins or decisions
    entryCount: number;
    summary: string | null;
    label: string; // "From your own data, not proof"
  };
}

// =========================================================================
// 3. CAREER PROBLEM ROOM (K1, K4, K5, K6)
// =========================================================================

export type CareerRankBadge = 'Best' | 'Fine' | 'Avoid';

export interface RankedCareerDate {
  dateIst: string;
  dateShort: string;
  weekday: string;
  rank: CareerRankBadge;
  level: SignalLevel;
  bestSlot: string;
  reason: string; // Engine timing via Gemini (never Claude)
  locked?: boolean;
}

export interface CareerLockedDateRecord {
  id: string;
  uid: string;
  dateIst: string;
  label: string;
  bestSlot: string;
  reminderTwoNightsBefore: string; // YYYY-MM-DD
  reminderMorningOf: string;       // YYYY-MM-DD
  createdAt: string;
}

export type CareerPipelineStage = 'applied' | 'talking' | 'offer' | 'closed';

export interface CareerPipelineItem {
  id: string;
  uid: string;
  company: string;
  role: string;
  stage: CareerPipelineStage;
  appliedDateIst: string;
  followUpDateIst: string; // +6 days IST
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface OfferCompareRowInput {
  id: string;
  label: string; // e.g. "Offer A"
  pay: string;
  growth: string;
  commute: string;
  manager: string;
}

export interface OfferCompareResponse {
  offers: OfferCompareRowInput[];
  regretTestQuestion: string;
  hrCallTimingChip: {
    level: SignalLevel;
    label: string;
    slot: string;
    reason: string; // Engine + Gemini
  };
  astroModel: string;
}

// =========================================================================
// 4. ROOMS OVERVIEW, REPORT PREVIEW & MEASURES
// =========================================================================

export interface RoomsBundleResponse {
  dateIst: string;
  area: PillarKey;
  dailyPayload?: PersistedDailyPayloadClient;
  todayRing: DayTimingCell;
  weekStrip: DayTimingCell[];
  fourteenDayStrip: DayTimingCell[];
  ninetyDayGrid: DayTimingCell[];
  openLoops: OpenLoopRecord[];
  sundayReview: SundayReviewSummary;
  todayMove: DailyMoveRecord | null;
  yesterdayMovePending: DailyMoveRecord | null;
  cashRunway: CashRunwayRecord | null;
  decisions: SavedDecisionRecord[];
  tentativePattern: DecisionJournalResponse['tentativePattern'];
  careerPipeline: CareerPipelineItem[];
  careerLocks: CareerLockedDateRecord[];
  /** Part B F2/F4 & Part C: engine-grounded dasha, transit, and panchang metadata for Home cards */
  homeChartMeta?: {
    dashaPlainLabel: string;
    dashaChipLabel: string;
    dashaChipDetail: string;
    transitChipLabel: string;
    transitChipDetail: string;
    heroMainReason: string;
    nextSlotReason: string;
    stepAstroTimingLine: string;
    evidenceLine: {text: string; sourceName: string; sourceUrl: string} | null;
    panchangNow: {
      periodName: string;
      timeRange: string;
      advice: string;
      followUpQuestion: string;
      isRahuKaal: boolean;
    };
  };
}

export interface ReportSamplePreviewResponse {
  priceConfig: {
    monthlyLabel: string;
    reportLabel: string;
    guideCallLabel: string;
  };
  whatsInside: Array<{icon: string; title: string; subtitle: string}>;
  sampleSection: {
    title: string;
    areaLabel: string;
    level: SignalLevel;
    windowRange: string;
    moonSign: string;
    currentPeriod: string;
    summaryLine: string;
    practicalNote: string;
    basedOn: string;
  };
}

export type V2MeasureEventType =
  | 'loop_created'
  | 'loop_settled'
  | 'decision_logged'
  | 'decision_checkin'
  | 'tool_opened'
  | 'move_accepted'
  | 'move_checked_in'
  | 'brain_dump_sorted';

export interface V2MeasureEventRecord {
  id: string;
  uid: string;
  event: V2MeasureEventType;
  area: PillarKey;
  toolKey?: string;
  dateIst: string;
  createdAt: string;
}

export interface V2MeasuresAdminSummary {
  loopsCreated: number;
  loopsSettled: number;
  loopSettleRatePct: number;
  decisionsLogged: number;
  decisionCheckIns: number;
  movesAccepted: number;
  brainDumpsSorted: number;
  toolOpensByKey: Record<string, number>;
  firstRoomUsers: number;
  returnedWithin7DaysUsers: number;
  returnWithin7DaysPct: number;
  recentEventsCount: number;
}
