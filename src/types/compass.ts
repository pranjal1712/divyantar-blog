import type {LanguageCode, SituationKey, TimeConfidence} from './divtara.ts';
import type {ChartInBrief, PackStatus} from './pack.ts';

export const PILLAR_KEYS = ['dharma', 'artha', 'kama', 'moksha', 'swasthya'] as const;
export type PillarKey = (typeof PILLAR_KEYS)[number];

export type PillarRatingsMap = Record<PillarKey, number>;

export type SeasonWindowStrength = 'supportive' | 'steady' | 'lower-energy';

export type ConfidenceLevel = 'High' | 'Medium' | 'Low';

export type AstroProviderName = 'internal';

export type AyanamsaName = 'Lahiri' | 'Raman' | 'KP' | 'TrueChitra';

export type TrackRecordOutcome = 'happened' | 'partly' | 'didnt';

export type DishaLevel = 'Shuruaat' | 'Sthir' | 'Sadhak' | 'Margdarshak';

export type DishaBadgeKey =
  | 'first_window_used'
  | 'four_week_streak'
  | 'mindful_focus_switch'
  | 'ten_track_records';

export interface DishaBadge {
  key: DishaBadgeKey;
  title: string;
  description: string;
  earned: boolean;
  earnedAt: string | null;
}

export type DishaEventType =
  | 'weekly_checkin'
  | 'window_action_done'
  | 'track_record_logged'
  | 'focus_switched_mindfully'
  | 'streak_skip_used'
  | 'weekly_recap_shared';

export interface DishaGamificationEvent {
  id: string;
  uid: string;
  type: DishaEventType;
  points: number;
  weekKey: string;
  pillar?: PillarKey;
  windowId?: string;
  label?: string;
  createdAt: string;
}

export interface TimingTrackRecordEntry {
  id: string;
  uid: string;
  windowId: string;
  pillar: PillarKey;
  windowTitle: string;
  windowDateRange: string;
  confidence: ConfidenceLevel;
  outcome: TrackRecordOutcome;
  note: string;
  createdAt: string;
}

export interface TrackRecordSummary {
  total: number;
  happened: number;
  partly: number;
  didnt: number;
  hitRatePct: number | null; // honest: (happened + 0.5*partly)/total * 100, null when 0
  entries: TimingTrackRecordEntry[];
}

export interface DishaWindowActionTask {
  id: string;
  pillar: PillarKey;
  title: string;
  windowDateRange: string;
  points: number;
  completed: boolean;
  completedAt: string | null;
}

export interface DishaWeeklyRecap {
  weekKey: string;
  generatedAt: string;
  primaryFocus: PillarKey;
  primaryFocusLabel: string;
  level: DishaLevel;
  weeklyStreak: number;
  pillarBalanceScore: number; // 0..100
  windowActionsCompletedThisWeek: number;
  windowActionsTotal: number;
  trackRecordHitRatePct: number | null;
  trackRecordCount: number;
  calmNote: string;
  // Strictly zero birth data
}

export interface DishaProgressState {
  points: number;
  level: DishaLevel;
  nextLevel: DishaLevel | null;
  pointsToNextLevel: number;
  levelProgressPct: number; // 0..100
  unlockedFeatures: {
    secondFocus: boolean; // unlocked at Sthir (60+ pts)
    sixMonthView: boolean; // unlocked at Sadhak (150+ pts)
    deepCalibration: boolean; // unlocked at Margdarshak (300+ pts)
  };
  weeklyStreak: {
    currentWeeks: number;
    longestWeeks: number;
    checkedInThisWeek: boolean;
    freeSkipAvailable: boolean;
    freeSkipUsedWeek: string | null;
    weekKey: string;
  };
  pillarBalanceScore: number; // 0..100, moves with check-ins
  progressRingPct: number; // 0..100 shown on Disha tab
  badges: DishaBadge[];
  completedWindowActionIds: string[];
  weeklyRecap: DishaWeeklyRecap;
}

export interface NotificationPreferences {
  uid: string;
  dailyNote: boolean;
  weeklyCheckIn: boolean;
  guideCallUpdates: boolean;
  windowOpeningAlerts: boolean;
  trackRecordFollowUp?: boolean;
  /** 0 = Sun, 1 = Mon, ..., 6 = Sat (IST). Defaults to 0 (Sunday). */
  checkInDayOfWeek?: number;
  quietHoursStartIst: string; // '21:00'
  quietHoursEndIst: string; // '08:00'
  updatedAt: string;
}

export type PushNotificationCategory =
  | 'daily_note'
  | 'weekly_checkin_due'
  | 'weekly_checkin_overdue'
  | 'window_opens_tomorrow'
  | 'track_record_followup'
  | 'guide_call_update'
  | 'moment_followup';

export interface PushLogRecord {
  id: string;
  uid: string;
  type: PushNotificationCategory;
  dateIst: string;
  weekKey: string;
  title: string;
  body: string;
  deepLink: string;
  dedupeKey: string;
  deliveryStatus: 'sent' | 'logged_no_token' | 'fcm_error';
  sentAt: string;
  openedAt: string | null;
}

export type DishaStageKey = 'samajh' | 'kadam' | 'sthirta';
export type DishaPlanKind = 'primary_90d' | 'secondary_4w';
export type DishaPlanStatus = 'active' | 'archived';

export interface DishaPlanStageSummary {
  key: DishaStageKey;
  title: string;
  subtitle: string;
  weekStart: number;
  weekEnd: number;
  dateRange: string;
  strength: SeasonWindowStrength;
  confidence: ConfidenceLevel;
  basisLine: string;
  deterministicFactors: string[];
}

export interface DishaPlanWeekAction {
  id: string;
  title: string;
  windowDate: string;
  dueDateIst: string;
  completed: boolean;
  completedAt: string | null;
  isStretch?: boolean;
  points: number;
}

export interface DishaPlanWeekTrackItem {
  windowId: string;
  prompt: string;
  windowDateRange: string;
  verifyAfterIst: string;
  confidence: ConfidenceLevel;
  outcome: TrackRecordOutcome | null;
  resolvedAt: string | null;
}

export interface DishaPlanWeekRecord {
  id: string;
  uid: string;
  planId: string;
  weekNumber: number; // 1..12 (or 1..4 for secondary mini-plan)
  stage: DishaStageKey;
  pillar: PillarKey;
  startDateIst: string;
  endDateIst: string;
  dateRangeLabel: string;
  windowStrength: SeasonWindowStrength;
  windowLabel: string;
  confidence: ConfidenceLevel;
  basisLine: string;
  deterministicFactors: string[];
  goal: string;
  actions: DishaPlanWeekAction[];
  ifThenRule: string;
  trackItem: DishaPlanWeekTrackItem;
  adaptationNote: string | null;
  adaptationMode: 'normal' | 'lightened' | 'stretched';
  wordingModel: string;
  wordingWeekKey: string | null;
  wordingGeneratedAt: string | null;
  updatedAt: string;
}

export interface DishaPlanRecord {
  id: string;
  uid: string;
  kind: DishaPlanKind;
  pillar: PillarKey;
  pillarName: string;
  status: DishaPlanStatus;
  language: LanguageCode;
  totalWeeks: number;
  startDateIst: string;
  endDateIst: string;
  headline: string;
  basisLine: string;
  stages: DishaPlanStageSummary[];
  writerModel: string;
  isFirstPlan: boolean;
  archivedAt: string | null;
  archiveReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DueTrackRecordPrompt {
  planId: string;
  weekId: string;
  weekNumber: number;
  pillar: PillarKey;
  item: DishaPlanWeekTrackItem;
}

export interface DishaPlanBundleResponse {
  activePlan: DishaPlanRecord | null;
  activeWeeks: DishaPlanWeekRecord[];
  currentWeekNumber: number;
  secondaryPlan: DishaPlanRecord | null;
  secondaryWeeks: DishaPlanWeekRecord[];
  secondaryUnlocked: boolean;
  archivedPlans: Array<{plan: DishaPlanRecord; weeks: DishaPlanWeekRecord[]}>;
  dueTrackItems: DueTrackRecordPrompt[];
}

export interface WeeklyCheckInRecapRecord {
  id: string;
  uid: string;
  weekKey: string;
  checkInId: string;
  planId: string | null;
  primaryFocus: PillarKey;
  primaryFocusLabel: string;
  energy: number;
  focusAreaRating: number;
  focusRatingDelta: number | null;
  whatMovedChips: string[];
  pointsEarned: number;
  streakWeeks: number;
  balanceBefore: number;
  balanceAfter: number;
  balanceDelta: number;
  trackItemsResolved: number;
  adaptationApplied: 'none' | 'lightened' | 'stretched';
  adaptationSummary: string | null;
  nextWeekNumber: number | null;
  nextWeekGoal: string | null;
  nextWeekWindow: string | null;
  createdAt: string;
}

export interface InAppReminderBanner {
  id: string;
  type: 'daily_note' | 'weekly_checkin_due' | 'weekly_checkin_overdue' | 'guide_call_update' | 'window_opening';
  title: string;
  body: string;
  actionLabel: string;
  actionTarget: 'today' | 'checkin' | 'guide' | 'season' | 'disha';
  createdAt: string;
}

export interface PillarDefinition {
  key: PillarKey;
  name_en: string;
  name_hinglish: string;
  name_hi: string;
  subtitle_en: string;
  subtitle_hinglish: string;
  subtitle_hi: string;
  description_en: string;
  description_hinglish: string;
  description_hi: string;
  icon: string;
  color: string;
  accentBg: string;
  isFoundation?: boolean;
  sort_order: number;
}

export interface PillarRatingRecord {
  id: string;
  uid: string;
  ratings: PillarRatingsMap;
  unsettledNote: string;
  primaryFocus: PillarKey;
  secondaryFocus: PillarKey | null;
  source: 'onboarding' | 'rerate' | 'checkin' | 'focus_switch';
  createdAt: string;
}

export interface FocusChangeRecord {
  id: string;
  uid: string;
  fromPillar: PillarKey | null;
  toPillar: PillarKey;
  secondaryPillar: PillarKey | null;
  reason: string;
  contextAnswers?: number[];
  packId?: string | null;
  createdAt: string;
}

export interface WeeklyCheckInRecord {
  id: string;
  uid: string;
  weekKey: string; // e.g. 2026-W48
  dateIst: string;
  energy: number; // 1..5
  sleep: number; // 1..5 (backward compatible default)
  stress: number; // 1..5 (backward compatible default)
  mood: number; // 1..5 (backward compatible default)
  focusAreaRating?: number; // 1..5 for primary focus
  whatMovedChips?: string[];
  planWeekNumber?: number | null;
  onTime?: boolean;
  pillarRatings: PillarRatingsMap;
  note: string;
  createdAt: string;
}

export type PersonalContextItemKey =
  | 'primary_focus'
  | 'secondary_focus'
  | 'unsettled_note'
  | 'pillar_ratings'
  | 'top_concerns'
  | 'constraints'
  | 'goals_90d'
  | 'preferred_language'
  | 'wellness_trend'
  | 'feedback_calibration'
  | 'recent_questions'
  | 'income_sources'
  | 'dependents'
  | 'biggest_worries'
  | 'recent_moments';

export interface PersonalContextItem {
  key: PersonalContextItemKey;
  label: string;
  value: string;
  source: string;
  editable: boolean;
  userEdited?: boolean;
  deleted?: boolean;
  updatedAt: string;
}

export interface PersonalContextMomentSignal {
  id: string;
  eventLabel: string;
  area: PillarKey;
  dateIst: string;
  outcome: 'went_well' | 'okay' | 'not_great' | null;
}

export interface PersonalContextRecord {
  uid: string;
  primaryFocus: PillarKey;
  secondaryFocus: PillarKey | null;
  pillarRatings: PillarRatingsMap;
  unsettledNote: string;
  topConcerns: string[];
  constraints: string[];
  goalsInOwnWords: string[];
  incomeSources?: string[];
  dependents?: string[];
  biggestWorries?: string[];
  activeHomeTab?: PillarKey;
  tabVisits?: Partial<Record<PillarKey, number>>;
  recentQuestions?: string[];
  recentMoments?: PersonalContextMomentSignal[];
  userContextOneLiner?: string;
  preferredLanguage: LanguageCode;
  tonePreference: 'calm_direct' | 'gentle_paced';
  accurateSignals: string[];
  offSignals: string[];
  recentMoodTrend: {
    summary: string;
    averageEnergy: number | null;
    averageSleep: number | null;
    averageStress: number | null;
    averageMood: number | null;
    lastCheckInAt: string | null;
  };
  intakeByPillar: Partial<Record<PillarKey, Record<string, string>>>;
  items: PersonalContextItem[];
  overrides: Partial<Record<PersonalContextItemKey, string>>;
  deletedKeys: PersonalContextItemKey[];
  contextHash?: string;
  rebuiltAt: string;
  updatedAt: string;
}

export interface CitedUserDataItem {
  key: string;
  label: string;
  summary: string;
}

export interface SeasonPillarWindow {
  windowId: string;
  pillar: PillarKey;
  pillarName: string;
  subtitle: string;
  color: string;
  strength: SeasonWindowStrength;
  strengthLabel: string;
  userRating: number;
  headline: string;
  guidance: string;
  basisLine: string;
  windowDateRange: string;
  confidence: ConfidenceLevel;
  deterministicFactors: string[];
  ifThenAction: string;
  windowActionTask: DishaWindowActionTask;
  ruleId: string;
  reason: string;
  citedSignals: string[];
}

export interface SupportShelfCard {
  id: string;
  title: string;
  pillar: PillarKey;
  pillarName: string;
  format: string;
  duration: string;
  description: string;
  url: string;
  ctaLabel: string;
  whyShown: string;
  ruleId: string;
}

export interface TodayWindowSummary {
  windowId: string;
  dateIst: string;
  dateLabel: string;
  headline: string;
  oneAction: string;
  windowLabel: string;
  windowDateRange: string;
  basisLine: string;
  confidence: ConfidenceLevel;
  deterministicFactors: string[];
  ifThenAction: string;
  strength: SeasonWindowStrength;
  ruleId: string;
  reason: string;
}

export interface SixMonthHorizonWindow {
  monthLabel: string;
  strength: SeasonWindowStrength;
  pillar: PillarKey;
  note: string;
}

export interface YourSeasonResponse {
  uid: string;
  dateIst: string;
  language: LanguageCode;
  primaryFocus: PillarKey;
  headline: string;
  shortExplanation: string;
  basisLine: string;
  favours: string[];
  asksOfYou: string[];
  pillarWindows: SeasonPillarWindow[];
  sixMonthViewUnlocked?: boolean;
  sixMonthWindows?: SixMonthHorizonWindow[];
  citedUserData: CitedUserDataItem[];
  chartInBrief: ChartInBrief | null;
  howCalculated: {
    provider: AstroProviderName;
    ayanamsa: AyanamsaName;
    ayanamsaDegrees: number | null;
    timeConfidence: TimeConfidence;
    birthPlaceLabel: string;
    currentMainPeriod: string;
    currentSubPeriod: string;
    nextSubPeriod: string | null;
    activeTransits: string[];
    rulesTrace: {ruleId: string; pillar: PillarKey | 'today'; reason: string}[];
    trustLine: string;
  };
  writerModel: string;
  cached: boolean;
  generatedAt: string;
}

export interface PastFocusPlanSummary {
  id: string;
  pillar: PillarKey;
  pillarName: string;
  situation: SituationKey;
  situationLabel: string;
  headline: string;
  status: PackStatus;
  completedSteps: number;
  totalSteps: number;
  createdAt: string;
  isCurrent: boolean;
}

export interface DailyGuidanceCard {
  dateIst: string;
  dateDisplay?: string;
  weekday: string;
  colour: string;
  luckyNumber: number;
  bestHour: string;
  doItem: string;
  avoidItem: string;
  whyLine: string;
}

export type EveningCheckInFeeling = 'lighter' | 'steady' | 'heavy';

export interface PersistedDailyPayloadClient {
  id: string;
  uid: string;
  dateIst: string;
  dateDisplay: string;
  weekday: string;
  focus: PillarKey;
  focusLabel?: string;
  language: LanguageCode;
  contextHash: string;
  birthSignature: string;
  eveningCheckInId?: string | null;
  eveningCheckInDate?: string | null;
  windowId: string;
  windowStrength: SeasonWindowStrength;
  confidence: ConfidenceLevel;
  windowLabel: string;
  windowDateRange: string;
  headline?: string;
  move?: string;
  calmStep: string;
  focusAdvice: string;
  colour: string;
  luckyNumber?: number;
  bestHour: string;
  bestHourIsToday?: boolean;
  bestHourDayLabel?: string;
  bestHourStartIst?: string;
  bestHourEndIst?: string;
  bestDayThisWeek?: {
    displaySlot: string;
    fullDisplaySlot: string;
    weekday: string;
    dateShort: string;
    hourRange: string;
    startIstIso: string;
    endIstIso: string;
    weekRangeEndIst: string;
  };
  doItem: string;
  avoidItem: string;
  whyLine: string;
  becauseTag?: string;
  becauseDetail?: string;
  needsContext?: boolean;
  coldStartPrompt?: string | null;
  coldStartChips?: Array<{key: string; label: string}>;
  concreteTokensUsed?: string[];
  practicalModel?: string;
  astroModel?: string;
  noteTitle: string;
  noteBody: string[];
  moonSign?: string;
  moonNakshatra?: string | null;
  moonNakshatraAtRender: string | null;
  ascendantBoundarySensitive: boolean;
  ascendantBoundaryNote: string | null;
  eveningCheckInUsed: boolean;
  generatedAt: string;
}

export interface EveningCheckInRecordClient {
  id: string;
  uid: string;
  dateIst: string;
  feeling: EveningCheckInFeeling;
  note: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CompassStateResponse {
  pillars: PillarDefinition[];
  primaryFocus: PillarKey;
  secondaryFocus: PillarKey | null;
  pillarRatings: PillarRatingsMap;
  unsettledNote: string;
  lastUpdatedAt: string | null;
  todayWindow: TodayWindowSummary;
  dailyGuidance?: DailyGuidanceCard | null;
  dailyPayloadsByPillar?: Partial<Record<PillarKey, PersistedDailyPayloadClient>>;
  eveningCheckInToday?: EveningCheckInRecordClient | null;
  ascendantBoundarySensitive?: boolean;
  ascendantBoundaryNote?: string | null;
  pillarWindows?: SeasonPillarWindow[];
  todayByPillar?: Partial<Record<PillarKey, TodayWindowSummary>>;
  supportShelf: SupportShelfCard[];
  focusHistory: FocusChangeRecord[];
  pastPlans: PastFocusPlanSummary[];
  weeklyCheckIn: {
    due: boolean;
    overdue: boolean;
    lastCheckInAt: string | null;
    daysSinceLast: number | null;
    latest: WeeklyCheckInRecord | null;
  };
  personalContextSummary: {
    itemsCount: number;
    rebuiltAt: string;
    citedSignals: string[];
  };
  dishaProgress: DishaProgressState;
  trackRecord: TrackRecordSummary;
  windowActions: DishaWindowActionTask[];
  trustLine: string;
}
