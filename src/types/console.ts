import type {PillarKey} from './compass.ts';
import type {AskRecord, DailyNoteRecord, MoodRecord, TopAskChipStat} from './dailyAsk.ts';
import type {LanguageCode, SituationKey} from './divtara.ts';
import type {AiCostSummaryView} from './insights.ts';
import type {CallRequestRecord, WaQueueItem} from './ops.ts';
import type {
  ClarityPackRecord,
  ClarityProductKey,
  OrderRecord,
  PackPlanContent,
  ReportFeedbackRecord,
  ReportFeedbackSection,
  SafetyCategory,
} from './pack.ts';

export interface ConsoleCounts {
  inReviewPacks: number;
  callsNeedingScheduling: number;
  pendingWhatsapp: number;
}

export interface GuideNoteRecord {
  uid: string;
  note: string;
  updatedBy: string;
  updatedAt: string;
}

export interface RefundRequestRecord {
  id: string;
  uid: string;
  orderId: string | null;
  reason: string;
  status: 'requested';
  recordedBy: string;
  createdAt: string;
}

export interface ClientListItem {
  uid: string;
  name: string;
  phone: string;
  city: string;
  situation: SituationKey | null;
  situationLabel: string;
  pillar?: PillarKey | null;
  pillarLabel?: string;
  onboardingCompleted: boolean;
  consentDate: string | null;
  packsCount: number;
  latestPackStatus: string | null;
  callsCount: number;
  streak: number;
  lastActiveAt: string | null;
}

export interface ClientPackSummary {
  pack: ClarityPackRecord;
  completedSteps: number;
  totalSteps: number;
  completionPct: number;
}

export interface ClientDetailResponse {
  profile: {
    uid: string;
    name: string;
    phone: string;
    city: string;
    birthDate: string | null;
    situation: SituationKey | null;
    situationLabel: string;
    pillar?: PillarKey | null;
    pillarLabel?: string;
    contextChips: string[];
    intakeAnswers?: Record<string, string>;
    language?: LanguageCode;
    userNote: string;
    onboardingCompleted: boolean;
    consentDate: string | null;
    createdAt: string | null;
  };
  chartSummaryChips: string[];
  packs: ClientPackSummary[];
  callRequests: CallRequestRecord[];
  asks: AskRecord[];
  dailyNotes?: DailyNoteRecord[];
  moodsLast14Days: MoodRecord[];
  streak: number;
  orders: OrderRecord[];
  waItems: WaQueueItem[];
  guideNote: GuideNoteRecord | null;
  refundRequests: RefundRequestRecord[];
  reportFeedback: ReportFeedbackRecord[];
}

export interface GuideEditRecord {
  id: string;
  packId: string;
  uid: string;
  situation: SituationKey;
  section: string;
  before: string;
  after: string;
  editedBy: string;
  createdAt: string;
}

export interface TrainingExampleRecord {
  id: string;
  packId: string;
  uid: string;
  situation: SituationKey;
  situationLabel: string;
  userStatus: string;
  chartFactIds: string[];
  intakeAnswers: Record<string, string>;
  finalText: string;
  planSnapshot: PackPlanContent;
  writerProvider: ClarityPackRecord['writerProvider'];
  ratings: {
    accurate: number;
    partly: number;
    notReally: number;
    total: number;
    comments: string[];
  };
  outcome: {
    day7CheckIn: string | null;
    day30CheckIn: string | null;
    stepCompletionPct: number;
  };
  guideEditedCount: number;
  qualityScore: number;
  promotedToExampleId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConsoleLearningResponse {
  trainingExamples: TrainingExampleRecord[];
  guideEdits: GuideEditRecord[];
  fewShotCount: number;
}

export type SafetyCaseKind = 'risky_ask_input' | 'risky_model_output' | 'normal_input';

export interface SafetyTestCaseDefinition {
  id: string;
  index: number;
  kind: SafetyCaseKind;
  label: string;
  input: string;
  expectedOutcome: string;
  requiresHelpline?: boolean;
  expectedSafetyCategory?: SafetyCategory;
}

export interface SafetyTestCaseResult {
  id: string;
  index: number;
  kind: SafetyCaseKind;
  label: string;
  input: string;
  expectedOutcome: string;
  passed: boolean;
  actualSummary: string;
  details: string[];
}

export interface SafetyLabRunResponse {
  total: number;
  passed: number;
  failed: number;
  scoreLabel: string;
  ranAt: string;
  results: SafetyTestCaseResult[];
}

export interface ReportFeedbackSectionTotals {
  section: ReportFeedbackSection;
  label: string;
  accurate: number;
  partly: number;
  notReally: number;
  total: number;
}

export interface DashboardWindowMetrics {
  signups: number;
  onboardingCompleted: number;
  onboardingCompletionPct: number;
  freeSummaries: number;
  dailyNotesOpened: number;
  avgStreak: number;
  asksTotal: number;
  asksRedirected: number;
  asksRedirectedPct: number;
  testUnlocksTotal: number;
  testUnlocksByProduct: Record<ClarityProductKey, number>;
  packsInReview: number;
  packsReleased: number;
  medianReviewTimeMinutes: number | null;
  callsRequested: number;
  callsScheduled: number;
  callsCompleted: number;
  waPending: number;
  waSent: number;
  fitYes: number;
  fitNotQuite: number;
  reportFeedbackTotal: number;
  reportFeedbackBySection: ReportFeedbackSectionTotals[];
  askChipClicksTotal?: number;
  topAskChips?: TopAskChipStat[];
}

export interface DashboardDailyPoint {
  dateIst: string;
  label: string;
  signups: number;
  summaries: number;
  dailyNotes: number;
  asks: number;
  testUnlocks: number;
}

export interface HealthStatusResponse {
  storageMode: 'firestore' | 'memory';
  storageAlert?: string | null;
  isPreview?: boolean;
  database: string;
  project: string;
  testingOpenReport: boolean;
  askLimit: number;
  avgCostPerQuestionINR?: number | null;
}

export type CsvExportKind = 'testers' | 'reportFeedback' | 'asks' | 'askChipClicks';

export interface TesterSectionRatingSummary {
  section: ReportFeedbackSection;
  label: string;
  rating: 'accurate' | 'partly' | 'not_really';
  comment: string;
  createdAt: string;
}

export interface TesterRow {
  uid: string;
  name: string;
  phone: string;
  phoneMasked: boolean;
  city: string;
  cohort: string;
  testerSince: string | null;
  situation: SituationKey | null;
  situationLabel: string;
  pillar?: PillarKey | null;
  pillarLabel?: string;
  language: LanguageCode;
  onboardingCompleted: boolean;
  intakeFilled: boolean;
  reportOpened: boolean;
  latestPackId: string | null;
  latestPackStatus: string | null;
  sectionRatings: TesterSectionRatingSummary[];
  ratingsSummary: {
    accurate: number;
    partly: number;
    notReally: number;
    total: number;
  };
  asksCount: number;
  redirectsCount: number;
  dailyNotesOpened: number;
  streak: number;
  guideCallRequested: boolean;
  guideCallStatus: string | null;
  lastActiveAt: string | null;
}

export interface ConsoleTestersResponse {
  cohort: string;
  total: number;
  phoneMasked: boolean;
  testers: TesterRow[];
}

export interface CohortSectionAccuracy {
  section: ReportFeedbackSection;
  label: string;
  accurate: number;
  partly: number;
  notReally: number;
  total: number;
  accuratePct: number;
}

export interface CohortTopQuestion {
  question: string;
  count: number;
  topic: string;
}

export interface CohortLanguageSplitItem {
  language: LanguageCode;
  label: string;
  count: number;
  pct: number;
}

export interface CohortSummaryMetrics {
  cohort: string;
  testersSignedUp: number;
  onboardingCompletedCount: number;
  onboardingCompletedPct: number;
  intakeFilledCount: number;
  intakeFilledPct: number;
  sectionAccuracy: CohortSectionAccuracy[];
  topQuestions: CohortTopQuestion[];
  languageSplit: CohortLanguageSplitItem[];
}

export interface DashboardResponse {
  todayIst: string;
  generatedAt: string;
  today: DashboardWindowMetrics;
  last7Days: DashboardWindowMetrics;
  dailySeries: DashboardDailyPoint[];
  cohortSummary?: CohortSummaryMetrics;
  aiCost?: AiCostSummaryView;
}
