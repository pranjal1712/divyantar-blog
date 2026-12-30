import type {PillarKey, SeasonWindowStrength} from './compass.ts';
import type {LanguageCode, RangeKey, SituationKey} from './divtara.ts';
import type {WaTriggerKey} from './ops.ts';
import type {PricingBillingCycle, PricingPlacementKey, PricingPlanKey} from './pricing.ts';

export type ContentStatus = 'DRAFT' | 'ACTIVE' | 'INACTIVE';

export type ContentCollectionName =
  | 'situations'
  | 'pillars'
  | 'support_shelf'
  | 'context_questions'
  | 'intake_questions'
  | 'playbooks'
  | 'daily_notes'
  | 'ratings_rules'
  | 'tarot'
  | 'ask_chips'
  | 'ask_bank'
  | 'fit_lines'
  | 'waTemplates'
  | 'guide_voice'
  | 'guide_examples'
  | 'ai_pricing'
  | 'pricing';

export const CONTENT_COLLECTIONS: readonly ContentCollectionName[] = [
  'situations',
  'pillars',
  'support_shelf',
  'context_questions',
  'intake_questions',
  'playbooks',
  'daily_notes',
  'ratings_rules',
  'tarot',
  'ask_chips',
  'ask_bank',
  'fit_lines',
  'waTemplates',
  'guide_voice',
  'guide_examples',
  'ai_pricing',
  'pricing',
] as const;

export interface BaseContentRow {
  id: string;
  status: ContentStatus;
  updatedAt?: string;
}

export interface SituationRow extends BaseContentRow {
  key: SituationKey;
  label: string;
  icon: string;
  headline_default: string;
  win: string;
  decision_question: string;
  call_note: string;
  lean_left: string;
  lean_right: string;
  coach_type: string;
  practice: string;
  sort_order: number;
}

export interface ContextQuestionOption {
  label: string;
  chip: string;
}

export interface ContextQuestionRow extends BaseContentRow {
  situation: SituationKey;
  question_index: number; // 0, 1, 2
  label: string;
  options: ContextQuestionOption[];
  default_option: number;
  multiSelect?: boolean;
  exclusiveOptions?: string[];
  fieldKey?: 'income_sources' | 'dependents' | 'biggest_worries';
}

export interface PlaybookRow extends BaseContentRow {
  situation: SituationKey;
  stage: string;
  step_1: string;
  due_1: string;
  step_2: string;
  due_2: string;
  step_3: string;
  due_3: string;
  coach_type: string;
  practice: string;
}

export interface DailyNoteRow extends BaseContentRow {
  situation: SituationKey;
  line: string;
  insight: string;
  action: string;
  low_energy_action: string;
  good_hour_label: string;
  hour_window?: string;
}

export type RatingArea = 'career' | 'love' | 'money' | 'energy';

export interface RatingsRuleRow extends BaseContentRow {
  area: RatingArea;
  transit_condition: string;
  rating: number; // 1..5
  line: string;
  range?: RangeKey;
}

export type TarotArcana = 'major' | 'wands' | 'cups' | 'swords' | 'pentacles';

export interface TarotRow extends BaseContentRow {
  card: string;
  reflection: string;
  arcana?: TarotArcana;
  number?: number;
}

export interface AskChipRow extends BaseContentRow {
  situation: SituationKey;
  question: string;
  sort_order: number;
}

export type AskBankAgeBand = '18-24' | '25-34' | '35-44' | '45+' | 'all';

export type AskBankTopic =
  | 'career'
  | 'marriage_love'
  | 'blocks'
  | 'timing'
  | 'money'
  | 'study'
  | 'family_children'
  | 'move'
  | 'health_general';

export interface AskBankRow extends BaseContentRow {
  text_en: string;
  text_hinglish: string;
  text_hi: string;
  situation: SituationKey | 'all';
  topic: AskBankTopic;
  ageBand: AskBankAgeBand;
  weight: number; // 1..100
  user_stage?: string; // optional status/stage matcher (e.g. "Employed", "Married", "Single")
}

export interface FitLineRow extends BaseContentRow {
  situation: SituationKey;
  user_status: string; // matches the user's primary stage/status (e.g. "Employed", "Married")
  sub_status?: string; // optional qualifier (e.g. "Offer in hand")
  line: string;
}

export interface WaTemplateRow extends BaseContentRow {
  trigger: WaTriggerKey;
  label: string;
  body: string;
  body_hinglish?: string;
  body_hi?: string;
}

export interface IntakeQuestionRow extends BaseContentRow {
  situation: SituationKey | 'all';
  field_key: string;
  label: string;
  input_type: 'text' | 'chips';
  options?: string[];
  placeholder?: string;
  sort_order: number;
}

export interface GuideVoiceRow extends BaseContentRow {
  section_key: string;
  label: string;
  body: string;
  sort_order: number;
}

export type GuideExampleTopic =
  | 'career'
  | 'money'
  | 'relationship'
  | 'family'
  | 'study'
  | 'move';

export interface GuideExampleRow extends BaseContentRow {
  situation: SituationKey;
  topic: GuideExampleTopic;
  title: string;
  intake_summary: string;
  chart_timing_note: string;
  example_output: string;
  source?: 'seeded' | 'learning_loop';
}

export interface AiPricingRow extends BaseContentRow {
  model: string;
  label: string;
  input_inr_per_1m: number;
  output_inr_per_1m: number;
}

export interface PillarContentRow extends BaseContentRow {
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

export interface SupportShelfRow extends BaseContentRow {
  pillar: PillarKey;
  window_strength: SeasonWindowStrength | 'all';
  title_en: string;
  title_hinglish: string;
  title_hi: string;
  description_en: string;
  description_hinglish: string;
  description_hi: string;
  format: string;
  duration: string;
  url: string;
  cta_label: string;
  why_template: string;
  sort_order: number;
}

export interface PricingPlanRow extends BaseContentRow {
  planKey: PricingPlanKey;
  name: string;
  tagline: string;
  priceInr: number;
  billingCycle: PricingBillingCycle;
  priceLabel: string;
  features: string[];
  placements: PricingPlacementKey[];
  variant: string;
  cohorts: string[];
  sort_order: number;
}

export type AnyContentRow =
  | SituationRow
  | PillarContentRow
  | SupportShelfRow
  | ContextQuestionRow
  | IntakeQuestionRow
  | PlaybookRow
  | DailyNoteRow
  | RatingsRuleRow
  | TarotRow
  | AskChipRow
  | AskBankRow
  | FitLineRow
  | WaTemplateRow
  | GuideVoiceRow
  | GuideExampleRow
  | AiPricingRow
  | PricingPlanRow;

export interface ContentBundle {
  situations: SituationRow[];
  pillars: PillarContentRow[];
  support_shelf: SupportShelfRow[];
  context_questions: ContextQuestionRow[];
  intake_questions: IntakeQuestionRow[];
  playbooks: PlaybookRow[];
  daily_notes: DailyNoteRow[];
  ratings_rules: RatingsRuleRow[];
  tarot: TarotRow[];
  ask_chips: AskChipRow[];
  ask_bank: AskBankRow[];
  fit_lines: FitLineRow[];
  waTemplates: WaTemplateRow[];
  guide_voice: GuideVoiceRow[];
  guide_examples: GuideExampleRow[];
  ai_pricing: AiPricingRow[];
  pricing: PricingPlanRow[];
}

export interface SummaryWhyFact {
  text: string;
  factIds: string[];
}

export interface FreeSummaryRecord {
  uid: string;
  inputHash: string;
  language?: LanguageCode;
  situation: SituationKey;
  userStatus: string;
  contextChips: string[];
  headline: string;
  whyFacts: SummaryWhyFact[];
  chips: [string, string, string];
  fitLine: string;
  source: 'gemini' | 'fallback_default';
  regenerated: boolean;
  droppedWhyFactsCount: number;
  model: string;
  geminiWarning?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FeedbackSubmission {
  situation: SituationKey;
  userStatus: string;
  fit: 'yes' | 'no';
  comment: string;
  fitLine: string;
  summaryHeadline: string;
}

export interface FeedbackRecord extends FeedbackSubmission {
  id: string;
  uid: string;
  createdAt: string;
}
