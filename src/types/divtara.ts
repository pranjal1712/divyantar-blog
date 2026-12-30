import type {PillarKey, PillarRatingsMap} from './compass.ts';

export type LanguageCode = 'en' | 'hinglish' | 'hi';

export const SUPPORTED_LANGUAGES: readonly LanguageCode[] = ['en', 'hinglish', 'hi'] as const;

export type ScreenId =
  | 'welcome'
  | 'phone'
  | 'language'
  | 'consent'
  | 'about'
  | 'first_reading'
  | 'situation'
  | 'context'
  | 'intake'
  | 'prep'
  | 'app';

export type HelpIntentKey =
  | 'ask_question'
  | 'decision_timing'
  | 'area_guidance'
  | 'just_clarity';

export interface FirstReadingResponse {
  name?: string;
  moonSign: string;
  moonSignLine: string;
  currentLifePeriod: {
    planet: string;
    untilLabel: string;
    headline: string;
    reassurance: string;
  };
  nextGoodWindow: {
    dateRange: string;
    confidence: 'High' | 'Medium' | 'Low';
    meaning: string;
    pillar: PillarKey;
  };
  basedOn: string;
  timeConfidence: TimeConfidence;
}

export type TimeConfidence = 'exact' | 'approximate' | 'unknown';

export interface BirthPlace {
  city: string;
  state: string;
  country: string;
  lat: number;
  lng: number;
  timezone?: string;
  source: 'cities' | 'google_places' | 'nominatim';
}

export interface ConsentRecord {
  isOver18: boolean;
  acceptedDataUse: boolean;
  policyVersion: string;
  acceptedAt: string | null;
}

export interface IntakeDateMeta {
  raw: string;
  parsedIso: string | null;
  precision: 'day' | 'month' | 'year' | 'free_text';
  isPast: boolean | null;
}

export interface FirestoreUserProfile {
  uid: string;
  phone: string;
  name?: string;
  birthDate?: string;
  birthTime?: string | null;
  timeConfidence?: TimeConfidence;
  birthPlace?: BirthPlace;
  situation?: SituationKey;
  primaryFocus?: PillarKey;
  secondaryFocus?: PillarKey | null;
  pillarRatings?: PillarRatingsMap;
  unsettledNote?: string;
  contextAnswers?: number[];
  contextMultiAnswers?: Partial<Record<SituationKey, number[][]>>;
  incomeSources?: string[];
  dependents?: string[];
  biggestWorries?: string[];
  intakeAnswers?: Record<string, string>;
  intakeByPillar?: Partial<Record<PillarKey, Record<string, string>>>;
  intakeDateMeta?: Record<string, IntakeDateMeta>;
  activeHomeTab?: PillarKey;
  coachMarkDismissed?: boolean;
  lastVisitAt?: string | null;
  previousVisitAt?: string | null;
  tabVisits?: Partial<Record<PillarKey, number>>;
  note?: string;
  gender?: 'female' | 'male' | 'non_binary' | 'prefer_not_to_say' | '';
  relationshipStatus?: 'single' | 'dating' | 'married' | 'divorced' | 'prefer_not_to_say' | '';
  occupation?: string;
  currentCity?: string;
  email?: string;
  dailyReportTime?: string;
  birthCorrectionsThisMonth?: number;
  birthCorrectionMonthKey?: string;
  profileCompletenessPct?: number;
  language?: LanguageCode;
  cohort?: string;
  testerSince?: string | null;
  consent: ConsentRecord;
  onboardingCompleted: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export type TodayMomentEventType =
  | 'important_meeting'
  | 'promotion_talk'
  | 'interview'
  | 'investment_decision'
  | 'family_conversation'
  | 'travel'
  | 'doctor_visit'
  | 'something_else';

export type MomentOutcome = 'went_well' | 'okay' | 'not_great';

export interface TodayMomentRecord {
  id: string;
  uid: string;
  dateIst: string;
  area: PillarKey;
  eventType: TodayMomentEventType;
  eventLabel: string;
  customText: string;
  eventTime: string | null; // optional HH:MM (24h IST)
  timingSummary: string;
  bestWindow: string;
  confidence: 'High' | 'Medium' | 'Low';
  basedOn: string;
  whatToThink: string;
  whatToSay: string;
  whatToAvoid: string;
  userContextCue?: string;
  astroModel: string;
  practicalModel: string;
  outcome: MomentOutcome | null;
  outcomeNote?: string | null;
  outcomeAt?: string | null;
  followUpPushSentAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SuggestedQuestionsResponse {
  area: PillarKey;
  areaLabel: string;
  dateIst: string;
  language: LanguageCode;
  contextLine: string | null;
  questions: string[];
  source: 'gemini_fast' | 'cache' | 'fallback';
  model: string;
}

export type TabId = 'home' | 'ask' | 'plan' | 'reports' | 'guide' | 'more';

export type SituationKey = 'career' | 'love' | 'money' | 'family' | 'decision' | 'stuck';

export type RangeKey = 'today' | 'week' | 'month';

export type ReportKey = 'year' | 'match' | 'timing';

export type PayItemKey =
  | 'plan'
  | 'guide'
  | 'year'
  | 'match'
  | 'timing'
  | 'circle'
  | 'session'
  | 'asks';

export type OverlayId =
  | null
  | 'chart'
  | 'today'
  | 'profile'
  | 'focus'
  | 'tell_us_more'
  | 'progress'
  | 'season'
  | 'personal_context'
  | 'checkin'
  | 'engine'
  | 'session'
  | 'retreat'
  | 'call'
  | 'brain_dump'
  | 'sunday_review'
  | 'money_room'
  | 'career_room'
  | 'family'
  | 'plans'
  | 'report_preview'
  | `report:${ReportKey}`;

export interface PaymentState {
  item: PayItemKey;
  stage: 'pick' | 'wait' | 'done';
  method: number;
}

export interface AskAnswer {
  q: string;
  short: string;
  why: string[];
  steps: string[];
  timing: string;
}

export interface AskState {
  cur: AskAnswer | null;
  thinking: boolean;
  used: boolean;
  extra: number;
  hist: string[];
}

export interface TodayNoteState {
  stage: 0 | 1 | 2 | 3;
  mood: number | null;
  done: boolean;
}

export interface SituationOption {
  key: SituationKey;
  label: string;
  icon: string;
}

export interface ContextQuestion {
  label: string;
  options: {label: string; chip: string}[];
  multiSelect?: boolean;
  exclusiveOptions?: string[];
  fieldKey?: 'income_sources' | 'dependents' | 'biggest_worries';
}

export interface IntakeQuestionClient {
  id: string;
  fieldKey: string;
  situation: SituationKey | 'all';
  label: string;
  inputType: 'text' | 'chips';
  options?: string[];
  placeholder?: string;
  sortOrder: number;
}

export interface UserProfileData {
  name: string;
  dob: string;
  dobDisplay: string;
  tob: string;
  tobDisplay: string;
  pob: string;
  pobCity: string;
  chartSummary: string;
}

export interface OnboardingApiResponse {
  brand: {
    name: string;
    tagline: string;
    headline: string;
    subtitle: string;
  };
  valueProps: {icon: string; title: string; subtitle: string}[];
  profile: UserProfileData;
  situations: SituationOption[];
  contextQuestions: Record<SituationKey, ContextQuestion[]>;
  intakeQuestions?: Record<SituationKey, IntakeQuestionClient[]>;
  defaultContext: Record<SituationKey, number[]>;
  preparingSteps: string[];
}

export interface DailyNotePayload {
  dateLabel: string;
  line: string;
  ins: string;
  act: string;
  hour: string;
  hl: string;
  moods: {emoji: string; label: string}[];
  rewardTitle: string;
  tomorrowLabel: string;
  tomorrowText: string;
}

export interface GlanceMetric {
  area: string;
  score: number;
  text: string;
}

export interface PersonItem {
  name: string;
  initial: string;
  kind: 'self' | 'match';
  gradient?: string;
  textColor?: string;
}

export interface HomeApiResponse {
  daily: DailyNotePayload;
  rangeMetrics: GlanceMetric[];
  people: PersonItem[];
  headline: string;
  badges: string[];
  checkLine: string;
  bestWindow: string;
  checkInDate: string;
  checkInText: string;
  circle: {
    badge: string;
    weekLabel: string;
    nextCallDate: string;
    nextCallSub: string;
    practiceLabel: string;
    roadAhead: {date: string; title: string; subtitle: string}[];
    tvishaMessage: string;
  };
}

export interface PlanApiResponse {
  situationLabel: string;
  headline: string;
  why: string[];
  contextChips: string[];
  checkLine: string;
  cards: {title: string; meaning: string}[];
  season: {
    headline: string;
    longPhaseLabel: string;
    longPhasePct: number;
    growthStretchLabel: string;
    growthStretchPct: number;
  };
  steps: {text: string; due: string}[];
  coachCredit: string;
  windowHeading: string;
  windowRange: string;
  months: {letter: string; phase: 'r' | 'b' | 'c' | 'm'}[];
  checkInDate: string;
  checkInText: string;
}

export interface AskBankChipClient {
  id: string;
  text: string;
  topic: string;
  topicLabel: string;
  situation: SituationKey | 'all';
  ageBand: '18-24' | '25-34' | '35-44' | '45+' | 'all';
  weight: number;
}

export interface AskBankTopicGroup {
  topic: string;
  label: string;
  chips: AskBankChipClient[];
}

export interface AskApiResponse {
  situationLabel: string;
  suggestions: string[];
  askBankChips?: AskBankChipClient[];
  moreByTopic?: AskBankTopicGroup[];
  ageBand?: string | null;
}

export interface GuideApiResponse {
  guide: {
    initials: string;
    name: string;
    role: string;
    languages: string[];
  };
  benefits: string[];
  slots: string[];
  callNote: string;
  memberIntroMessage: string;
  memberReplyMessage: string;
  nextCallLabel: string;
}

export interface ServicesApiResponse {
  freeItems: {id: string; icon: string; title: string; desc: string; tag: string}[];
  talkItems: {
    id: string;
    icon: string;
    title: string;
    desc: string;
    price: string;
    priceSub?: string;
  }[];
  reports: {key: ReportKey; title: string; desc: string; price: string; icon: string}[];
  retreat: {title: string; desc: string; price: string};
}

export interface BirthChartApiResponse {
  ascendant: number;
  signs: string[];
  risingIndex: number;
  planets: {code: string; longitude: number; radius: number; color: string}[];
  highlights: {title: string; subtitle: string}[];
  footnote: string;
}

export interface ProfileApiResponse {
  profile: UserProfileData;
  contextChips: string[];
  privacyNote: string;
}

export interface EngineApiResponse {
  intro: string;
  layers: {number: number; title: string; body: string}[];
  guardrails: {label: string; highlight?: boolean}[];
}

export interface ReportApiResponse {
  key: ReportKey;
  title: string;
  price: string;
  description: string;
  badges: string[];
  yearData?: {
    rangeLabel: string;
    months: {
      code: string;
      letter: string;
      height: number;
      color: string;
      note: string;
    }[];
  };
  matchData?: {
    headline: string;
    subtitle: string;
  };
  timingData?: {
    monthLabel: string;
    startOffset: number;
    daysInMonth: number;
    goodDays: number[];
    prepareDays: number[];
  };
}

export interface DecisionSessionApiResponse {
  question: string;
  lean: [string, string];
  experts: {initials: string; title: string; subtitle: string; gold?: boolean}[];
  agenda: {minutes: string; label: string}[];
  disclaimer: string;
  priceLabel: string;
}

export interface RetreatApiResponse {
  eyebrow: string;
  titlePrefix: string;
  retreatName: string;
  description: string;
  pricePerPerson: string;
  creditLabel: string;
  creditAmount: string;
  finalPrice: string;
  voiceNoteDuration: number;
  voiceBars: number[];
  voiceCaptions: {at: number; text: string}[];
}

export interface CallApiResponse {
  guideInitials: string;
  guideName: string;
  initialSeconds: number;
  totalSeconds: number;
  planNote: string;
}

export interface PaymentCatalogResponse {
  items: Record<PayItemKey, {label: string; amount: number}>;
}

export * from './chart.ts';
export * from './compass.ts';
export * from './content.ts';
export * from './pack.ts';
export * from './ops.ts';
export * from './dailyAsk.ts';
export * from './console.ts';
export * from './insights.ts';
export * from './rooms.ts';
export * from './v2BuildB.ts';
