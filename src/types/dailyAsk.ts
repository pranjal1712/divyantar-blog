import type {CitedUserDataItem, PillarKey} from './compass.ts';
import type {
  AskBankChipClient,
  AskBankTopicGroup,
  LanguageCode,
  SituationKey,
} from './divtara.ts';

export const MOOD_OPTIONS = ['Calm', 'Okay', 'Stretched', 'Low', 'Hopeful'] as const;
export type MoodLabel = (typeof MOOD_OPTIONS)[number];

export interface DailyNoteRecord {
  id: string;
  uid: string;
  dateIst: string;
  dateLabel: string;
  language?: LanguageCode;
  situation: SituationKey;
  pillar?: PillarKey;
  title: string;
  body: string[];
  action: string;
  reflectionQuestion: string;
  goodHour: string;
  goodHourLabel: string;
  factIds: string[];
  citedUserData?: CitedUserDataItem[];
  source: 'claude' | 'gemini' | 'content_fallback';
  model: string | null;
  actionWriterModel?: string | null;
  readAt: string | null;
  userRating?: 'accurate' | 'partly' | 'not_really' | null;
  userRatingComment?: string | null;
  userRatedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MoodRecord {
  id: string;
  uid: string;
  dateIst: string;
  mood: MoodLabel;
  createdAt: string;
  updatedAt: string;
}

export interface WeekDayDot {
  dateIst: string;
  label: string;
  opened: boolean;
  isToday: boolean;
  isFuture: boolean;
}

export interface DailyStatusResponse {
  todayIst: string;
  todayDateLabel: string;
  todayNote: DailyNoteRecord | null;
  todayMood: MoodRecord | null;
  recentMoods: MoodRecord[];
  streak: number;
  weekDots: WeekDayDot[];
  timingCheckUnlocked: boolean;
  daysToReward: number;
}

export interface OpenDailyNoteResponse {
  note: DailyNoteRecord;
  cached: boolean;
  status: DailyStatusResponse;
}

export interface SaveMoodResponse {
  mood: MoodRecord;
  status: DailyStatusResponse;
}

export const ASK_TOPICS = [
  'career',
  'money',
  'relationships',
  'family',
  'health-general',
  'study',
  'move',
  'other',
] as const;

export type AskTopic = (typeof ASK_TOPICS)[number];

export type OffTopicReason =
  | 'medical_diagnosis'
  | 'legal_advice'
  | 'investment_picks'
  | 'other_peoples_private_matters'
  | 'death_or_harm'
  | 'lottery_gambling'
  | 'pregnancy_gender'
  | 'black_magic_superstition'
  | 'certainty_guarantee';

export interface AskOptionItem {
  title: string;
  tradeOff: string;
  whoItSuits: string;
}

export interface SafetyResponseUi {
  kind: 'crisis_self_harm' | 'medical_symptom';
  severity?: 'emergency' | 'standard';
  language: LanguageCode;
  title: string;
  message: string;
  rightNowSteps: string[];
  whatToSayTonight?: string[];
  helplines: Array<{name: string; number: string; secondaryNumber?: string; note: string}>;
}

export interface PracticalEvidenceUi {
  id: string;
  text: string;
  sourceName: string;
  sourceUrl: string;
}

export interface ChartSupportChipUi {
  kind: 'dasha' | 'transit' | 'timing';
  label: string;
  detail: string;
}

export interface MonthTimingPillUi {
  monthLabel: string;
  level: 'good' | 'steady' | 'careful';
}

export interface AskElaborateStep {
  step: string;
  why: string;
}

export interface AskElaborateSections {
  directAnswer: string;
  chartReading: string;
  whyTiming: string;
  whatItMeansForYou: string;
  whatToDoSteps: AskElaborateStep[];
  watchOutFor: string;
}

export interface AskKundliAadharUi {
  summaryLine: string;
  rows: Array<{label: string; value: string}>;
}

export interface AskColorTimelineItemUi {
  windowLabel: string;
  status: 'good' | 'prepare' | 'careful';
  statusLabel: string;
  why: string;
}

export interface AskBalanceScaleUi {
  optionA: string;
  optionB: string;
  leftLabel: string;
  rightLabel: string;
  lines: {
    suraksha: string;
    balanced: string;
    growth: string;
  };
}

export interface AskFollowUpItemUi {
  question: string;
  intent: string;
  isFree: boolean;
}

export interface AskLockedTeaserUi {
  areaLabel: string;
  headline: string;
  blurredPreview: string;
  ctaLabel: string;
}

export interface AskFreeFollowUpReplyUi {
  question: string;
  reply: string;
  model: string;
  createdAt: string;
}

export type AskV3ConfidenceChip = 'Strong' | 'Moderate' | 'Approximate';

export interface AskV3RealSubQuestion {
  question: string;
  answer: string;
}

export interface AskV3RoadAheadPhase {
  phaseName: string;
  dateRange: string;
  whatToDo: string;
  /** Depth Round: 2 concrete "do" actions for this phase */
  doActions?: [string, string];
  whatToWatch: string;
  /** Depth Round: one-line chart reason naming the dasha/transit driving this phase */
  chartReason?: string;
  status: 'good' | 'prepare' | 'careful';
}

export interface AskV3ChartFactor {
  technicalLine: string;
  plainTranslation: string;
  whyItMatters: string;
  /** Depth Round: plain-language "what this means for you" tied directly to THIS question */
  whatThisMeansForYou?: string;
}

export interface AskV3DashaPeriodSummary {
  mahadasha: string;
  antardasha: string;
  startDate: string;
  endDate: string;
  mahaStartDate: string;
  mahaEndDate: string;
  plainMeaning: string;
  nextMahadasha?: {lord: string; startDate: string; endDate: string} | null;
  followingMahadasha?: {lord: string; startDate: string; endDate: string} | null;
}

export interface AskV3PracticalStep {
  chartReason: string;
  action: string;
}

export interface AskV3Milestone {
  monthLabel: string;
  check: string;
}

export interface AskV3PrecisionQuestion {
  id: string;
  question: string;
  options: string[];
}

export interface AskV3Answer {
  version: 'v3';
  form: 'full' | 'short';
  /** Section 0: Short answer (2 lines + confidence chip) */
  shortAnswer: {
    lines: string;
    confidenceChip: AskV3ConfidenceChip;
  };
  /** Section 1: Your real questions (2–4 implied sub-questions with 2–3 sentence answers) */
  realQuestions?: AskV3RealSubQuestion[];
  /** Section 2: The road ahead (3–5 named phases with date range, what to do, what to watch, chart reason) */
  roadAhead: AskV3RoadAheadPhase[];
  /** Section 3: What your chart says (open by default; 2–4 factors + 1 watch-out + current dasha + what would change reading) */
  whatChartSays?: {
    factors: AskV3ChartFactor[];
    watchOutFactor: AskV3ChartFactor;
    dasha: AskV3DashaPeriodSummary;
    /** Depth Round: what real-world input or birth detail would change or sharpen this reading */
    whatWouldChangeThisReading?: string;
  };
  /** Section 4: Practical steps (3 concrete actions tied to chart reasons) */
  practicalSteps?: AskV3PracticalStep[];
  /** Section 5: Milestones to check (folded; 2–3 month-wise real-world checks) */
  milestones?: AskV3Milestone[];
  /** Section 6: How sure is this (folded; birth-time certainty + approximate reasons + astrology limits) */
  howSure?: {
    birthTimeCertainty?: string;
    whatIsApproximate: string;
    whatAstrologyCannotDecide: string;
    whatWouldChangeThisReading?: string;
  };
  /** Section 7: Overall reading (1–2 lines) */
  overallReading: string;
  /** Section 8: Help me be more precise (2–3 tap-to-answer questions saved to profile + 3 suggested next questions) */
  helpBeMorePrecise?: {
    contextQuestions: AskV3PrecisionQuestion[];
    suggestedNextQuestions: string[];
  };
  engineFallbackUsed?: boolean;
}

export interface AskAnswerParts {
  whatIsHappening: string;
  oneThingToDo: string;
  whatToWatch: string;
  // Phase 4 comfort + clarity 4-part concise structure (kept for backwards compatibility & evals)
  empathyLine?: string;
  timingAnswer?: string;
  onePracticalStep?: string;
  /** Part B F2: engine-grounded astro timing line shown directly above the practical step */
  stepAstroTimingLine?: string | null;
  /** Part B F4: 2–3 tappable engine-grounded chart support chips (Dasha required, Transit, Timing) */
  chartSupportChips?: ChartSupportChipUi[];
  /** Part 3: one real, publicly sourced evidence line attached to practical step (null if none fits) */
  practicalEvidence?: PracticalEvidenceUi | null;
  basedOnLine?: string;
  /** One-line "Why this is you" citing 2 verified engine chart facts */
  whyThisIsYou?: string;
  /** v2 Build A: slim chart summary strip shown under user question bubble */
  chartStripSummary?: string;
  /** v2 Build A: 6-section elaborate answer (250–450 words) */
  elaborateSections?: AskElaborateSections;
  /** v2 Build A: single compact collapsible basis line replacing separate boxes */
  kundliAadhar?: AskKundliAadharUi;
  /** v2 Build A: coloured timeline windows (Always Good #4FCB8A / Prepare #F0B44C / Careful #E5484D) */
  colorTimeline?: AskColorTimelineItemUi[];
  /** v2 Build A: interactive A-vs-B balance scale for choice_between questions */
  balanceScale?: AskBalanceScaleUi | null;
  /** v2 Build A: 3–4 suggested follow-ups (first is free inline follow-up) */
  followUpItems?: AskFollowUpItemUi[];
  /** v2 Build A: one chart-grounded locked teaser card with "3 sawaal ₹199" CTA */
  lockedTeaser?: AskLockedTeaserUi | null;
  /** v2 Build A: short inline reply to the free follow-up chip */
  freeFollowUpReply?: AskFreeFollowUpReplyUi | null;
  /** Divyantar v3 structured answer (sections 0–8 for full form, sections 0/2/7 for quick/timing-only short form) */
  v3?: AskV3Answer | null;
  /** Product v2 visual card top chip (never shown on safety replies) */
  verdictChip?:
    | 'Go'
    | 'Wait'
    | 'Avoid'
    | 'Prepare'
    | 'Timing'
    | 'Info'
    | 'Supportive'
    | 'Mixed'
    | 'Not supportive'
    | 'Stable'
    | 'Watchful'
    | 'Change likely';
  /** Product v2 compact timing strip when timing is relevant */
  miniTimingStrip?: {
    level: 'good' | 'steady' | 'careful';
    label: string;
    windowRange: string;
  } | null;
  /** Part 3: visual 6-month timing strip with months as pills colored Good / Steady / Careful */
  monthTimingStrip?: MonthTimingPillUi[];
  /** Product v2: 2 contextual tappable follow-up questions generated from the answer */
  followUpQuestions?: string[];
  /** Part 2: 5-card full kundli summary with deeper drill-down buttons */
  fullReadingCards?: Array<{
    id: string;
    title: string;
    summary: string;
    deeperPrompt: string;
  }>;
  /** Part 2: medium-confidence nearest-question matched canonical question */
  closestQuestionMatched?: string | null;
  /** Part 2: "Did you mean…" suggested canonical questions (2 for medium confidence, 3 for low confidence) */
  didYouMeanChips?: string[];
  /** Part 2: show "Rephrase" chip alongside 3 nearest-question chips on low-confidence fallback */
  showRephrase?: boolean;
  /** Part 2: logged qa_fallbacks document id for tracking user chip picks */
  fallbackId?: string | null;
  /** Part 2: ask once for partner birth details on compatibility */
  needsPartnerDetails?: boolean;
  /** Part 2: ask once for baby/child birth details on baby_name */
  needsChildDetails?: boolean;
  /** Plain-language summary of chart signals shown only inside the collapsible "Why this timing?" panel */
  whyTimingDetail?: string;
  /** Internal reading method used (choice_between, direction, yes_no, when_timing, should_i_action, etc.) */
  readingMethod?: string;
  /** Classified 22-type question bank intent */
  questionBankIntent?: string;
  /** Classified 20-area chart domain */
  lifeArea?: string;
  /** Rules Engine: top matched classical Vedic/KP rules (populated for Kundli aadhar when hybrid mode is active) */
  kundliAadharRules?: Array<{
    id: string;
    system: 'vedic' | 'kp';
    classicalBasis: string;
    summary: string;
    summaryEn: string;
    polarity: 'positive' | 'mixed' | 'caution';
    timingHint: string;
  }>;
  conciseReply?: string;
  // 6-part Guide Voice structure
  whatWeSee?: string;
  whatTimingSupports?: string;
  realOptions?: AskOptionItem[];
  thisWeekSteps?: string[];
  whenToTalkToGuide?: string;
  safetyIntercepted?: boolean;
  safetyKind?: 'crisis_self_harm' | 'medical_symptom' | null;
  safetyResponse?: SafetyResponseUi | null;
}

export interface AskFreeFollowUpResponse {
  ok: boolean;
  askId: string;
  reply: AskFreeFollowUpReplyUi | null;
  quotaUsed: false;
  safetyIntercepted?: boolean;
  safetyKind?: 'crisis_self_harm' | 'medical_symptom' | null;
  safetyResponse?: SafetyResponseUi | null;
}

export interface AskTraceMatchedRule {
  id: string;
  name: string;
  school: 'Vedic' | 'KP';
  weight: number;
  conditionsFired: string;
  contribution: string;
  polarity: 'positive' | 'mixed' | 'caution';
}

export interface AskTraceValidationStage {
  stage: 'safety_scope' | 'chart_grounding' | 'relevance_verdict' | 'format_practical';
  label: string;
  passed: boolean;
  reason: string;
}

export interface AskAnswerTrace {
  version: string;
  recordedAt: string;
  chartFacts: {
    chartUsed: 'Lagna' | 'Moon';
    birthTimeUnknown: boolean;
    dasha: {
      mahadasha: string;
      antardasha: string;
      startDate?: string | null;
      endDate?: string | null;
      approx?: boolean;
    } | null;
    relevantHouses: Array<{house: number; sign?: string; lord?: string}>;
    planetsUsed: string[];
    transitsUsed: string[];
  };
  route: {
    intent: string;
    area: string;
    pillar: string | null;
    method: 'Vedic' | 'KP' | 'Vedic+KP';
    readingMethod: string;
    questionBankId: string | null;
    forProfileId: string;
    relation: string;
  };
  rules: {
    mode: 'shadow' | 'hybrid';
    totalEvaluated: number;
    matchedCount: number;
    engineVerdict: string;
    llmVerdict: string;
    agreement: boolean | null;
    matched: AskTraceMatchedRule[];
  };
  validation: {
    allPassed: boolean;
    stages: AskTraceValidationStage[];
    autoFixes: string[];
  };
  generation: {
    model: string;
    fallbackUsed: boolean;
    promptVersion: string;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
    costInr: number;
    firstChunkMs: number | null;
    totalLatencyMs: number;
  };
  safety: {
    offTopic: boolean;
    offTopicReason: string | null;
    safetyIntercepted: boolean;
    safetyRedirect: boolean;
    safetyKind: string | null;
    redirectReason: string | null;
    triggerRule?: string | null;
  };
}

export interface ConsoleAskRuleFeedbackItem {
  ruleId: string;
  ruleName?: string;
  verdict: 'right' | 'wrong' | 'missing_rule';
  note?: string | null;
  updatedBy: string;
  updatedAt: string;
  exceptionRuleId?: string | null;
}

export interface ConsoleAskAnswerFeedback {
  rules: Record<string, ConsoleAskRuleFeedbackItem>;
  missingRuleNote?: string | null;
  missingRuleExceptionId?: string | null;
  answerNote?: string | null;
  updatedBy?: string | null;
  updatedAt?: string | null;
}

export interface AskRecord {
  id: string;
  uid: string;
  dateIst: string;
  language?: LanguageCode;
  cacheKey?: string;
  question: string;
  normalizedQuestion: string;
  topic: AskTopic | 'off_topic';
  offTopic: boolean;
  offTopicReason: OffTopicReason | null;
  countedAgainstQuota: boolean;
  redirectMessage: string | null;
  answer: AskAnswerParts | null;
  factIds: string[];
  pillar?: PillarKey;
  citedUserData?: CitedUserDataItem[];
  source: 'composed' | 'claude' | 'gemini' | 'fallback' | 'redirect' | 'cache';
  inputSource?: 'chip' | 'typed';
  writerModel?: string | null;
  astroModel?: string | null;
  practicalModel?: string | null;
  userRating?: 'accurate' | 'partly' | 'not_really' | null;
  userRatingComment?: string | null;
  userRatedAt?: string | null;
  safetyIntercepted?: boolean;
  safetyRedirect?: boolean;
  safetyKind?: 'crisis_self_harm' | 'medical_symptom' | null;
  safetyResponse?: SafetyResponseUi | null;
  latencyMs?: number;
  costUsd?: number;
  answerTrace?: AskAnswerTrace | null;
  consoleFeedback?: ConsoleAskAnswerFeedback | null;
  closestQuestionMatched?: string | null;
  didYouMeanChips?: string[];
  showRephrase?: boolean;
  fallbackId?: string | null;
  forProfileId?: string | null;
  forProfileName?: string | null;
  rulesArea?: 'career' | 'marriage' | 'money' | 'health-general' | 'family' | 'education' | 'travel' | 'property' | 'timing';
  rulesModeUsed?: 'shadow' | 'hybrid';
  matchedRuleIds?: string[];
  followUpCount?: number;
  createdAt: string;
}

export interface AskChipClickRecord {
  id: string;
  uid: string;
  chipId: string;
  chipText: string;
  topic: string;
  situation: SituationKey | 'all';
  ageBand: string;
  language: LanguageCode;
  dateIst: string;
  createdAt: string;
}

export interface TopAskChipStat {
  chipId: string;
  chipText: string;
  topic: string;
  clicks: number;
}

export interface AskStateResponse {
  todayIst: string;
  dailyLimit: number;
  usedToday: number;
  freeUsedToday: boolean;
  remainingToday: number;
  testingMode: boolean;
  history: AskRecord[];
  suggestions: string[];
  askBankChips?: AskBankChipClient[];
  moreByTopic?: AskBankTopicGroup[];
  ageBand?: string | null;
  situationLabel: string;
}

export interface SubmitAskResponse {
  quotaExceeded: boolean;
  paywall?: boolean;
  capReached?: boolean;
  message?: string;
  upsell?: 'guide_call' | 'disha_plus' | 'question_pack';
  cached: boolean;
  ask: AskRecord | null;
  state: AskStateResponse;
  safetyIntercepted?: boolean;
  safetyKind?: 'crisis_self_harm' | 'medical_symptom' | null;
  safetyResponse?: SafetyResponseUi | null;
}
