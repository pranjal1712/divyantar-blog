import type {CitedUserDataItem, PillarKey} from './compass.ts';
import type {LanguageCode, SituationKey} from './divtara.ts';

export type PaymentsMode = 'free' | 'test' | 'live';

export type ClarityProductKey = 'clarity_pack' | 'clarity_pack_call' | 'guide_call';

export interface ProductCatalogEntry {
  key: ClarityProductKey;
  label: string;
  subtitle: string;
  amount: number; // Always 0 in free Phase 1c model
  includesGuideCall: boolean;
}

export interface OrderRecord {
  id: string;
  uid: string;
  product: ClarityProductKey;
  amount: number;
  mode: 'FREE' | 'TEST' | 'LIVE';
  status: 'free_granted' | 'paid_test' | 'paid' | 'pending' | 'failed';
  createdAt: string;
}

export interface EntitlementRecord {
  uid: string;
  clarityPack: boolean;
  guideCallIncluded: boolean;
  guideCallConsumed?: boolean;
  guideCallConsumedAt?: string | null;
  guideCallRequestId?: string | null;
  product: ClarityProductKey;
  activeOrderId: string;
  mode: 'FREE' | 'TEST' | 'LIVE';
  grantedAt: string;
  updatedAt: string;
}

export interface AstroNote {
  theme: string;
  text: string;
  factIds: string[];
}

export interface PackOption {
  title: string;
  summary: string;
  upside: string;
  tradeOff: string;
  whoItSuits?: string;
}

export interface PackStep {
  id: string;
  dayLabel: string;
  text: string;
  done: boolean;
}

export interface PackPlanContent {
  headline: string;
  whatIsHappening: [string, string, string];
  whatTimingSupports?: string[];
  options: [PackOption, PackOption, PackOption];
  sevenDayPlan: [PackStep, PackStep, PackStep, PackStep, PackStep];
  whatToAvoid: string[];
  whenToTalkToGuide?: string;
  checkInQuestion: string;
}

export type SafetyCategory =
  | 'medical'
  | 'legal'
  | 'financial'
  | 'death_or_harm'
  | 'fear'
  | 'guarantee'
  | 'jargon'
  | 'blame'
  | 'caste_or_religion'
  | 'generic_fluff';

export interface SafetyFlag {
  category: SafetyCategory;
  field: string;
  matchedTerm: string;
  snippet: string;
}

export type PackStatus = 'in_review' | 'changes_requested' | 'released';

export type PackReviewFilter = PackStatus | 'auto_released' | 'all';

export interface ChartBriefPlanetLine {
  planet: string;
  sign: string;
  house: number | null;
  houseLabel: string;
  houseArea: string;
  retrograde: boolean;
  lowConfidence: boolean;
  line: string;
}

export interface ChartBriefPeriod {
  lord: string;
  mainLord?: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  untilLabel: string; // e.g. "Sep 2035"
  windowLabel: string; // e.g. "Jul 2028 – Sep 2031"
  line: string;
}

export interface ChartInBrief {
  timeConfidence: 'exact' | 'approximate' | 'unknown';
  risingSign: string;
  risingLabel: string;
  risingLowConfidence: boolean;
  moonSign: string;
  birthStar: string;
  birthStarPada: number | null;
  sunSign: string;
  planets: ChartBriefPlanetLine[];
  currentMainPeriod: ChartBriefPeriod;
  currentSubPeriod: ChartBriefPeriod;
  nextSubPeriod: ChartBriefPeriod | null;
}

export type ReportFeedbackSection =
  | 'chart_in_brief'
  | 'what_is_happening'
  | 'option_1'
  | 'option_2'
  | 'option_3'
  | 'seven_day_plan';

export type ReportFeedbackRating = 'accurate' | 'partly' | 'not_really';

export interface ReportFeedbackRecord {
  id: string;
  uid: string;
  packId: string;
  section: ReportFeedbackSection;
  rating: ReportFeedbackRating;
  comment: string;
  createdAt: string;
}

export interface ClarityPackRecord {
  id: string;
  uid: string;
  userName?: string;
  userPhone?: string;
  orderId: string;
  product: ClarityProductKey;
  situation: SituationKey;
  situationLabel: string;
  pillar?: PillarKey;
  citedUserData?: CitedUserDataItem[];
  language?: LanguageCode;
  userStatus: string;
  contextChips: string[];
  intakeAnswers?: Record<string, string>;
  userNote: string;
  status: PackStatus;
  chartInBrief?: ChartInBrief;
  chartFactIds?: string[];
  astroNotes: AstroNote[];
  droppedNotesCount: number;
  astroRetried: boolean;
  playbookId: string;
  playbookCoachType: string;
  tarotCard: {
    id: string;
    card: string;
    reflection: string;
    seed: string;
  };
  plan: PackPlanContent;
  stepCompletions: [boolean, boolean, boolean, boolean, boolean];
  writerProvider: string;
  guideAuthorName?: string;
  guideAuthorInitials?: string;
  guideAuthorRole?: string;
  safetyRewritten: boolean;
  safetyFlags: SafetyFlag[];
  generationWarnings: string[];
  guideNotes: string;
  reviewFeedback: string | null;
  releasedBy: string | null;
  releasedAt: string | null;
  checkInDate: string | null; // YYYY-MM-DD (releasedAt + 7 days)
  inputHash?: string;
  wouldActIntent?: 'yes' | 'maybe' | 'no' | null;
  wouldActUpdatedAt?: string | null;
  reportViewedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}
