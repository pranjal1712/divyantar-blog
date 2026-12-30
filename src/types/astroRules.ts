import type {PlanetKey, SignName} from './chart.ts';

export type AstroRuleSystem = 'vedic' | 'kp';

export type AstroRuleArea =
  | 'career'
  | 'marriage'
  | 'money'
  | 'health-general'
  | 'family'
  | 'education'
  | 'travel'
  | 'property'
  | 'timing';

export const ASTRO_RULE_SYSTEMS: readonly AstroRuleSystem[] = ['vedic', 'kp'] as const;

export const ASTRO_RULE_AREAS: readonly AstroRuleArea[] = [
  'career',
  'marriage',
  'money',
  'health-general',
  'family',
  'education',
  'travel',
  'property',
  'timing',
] as const;

export type AstroRulePolarity = 'positive' | 'mixed' | 'caution';
export type AstroRuleSource = 'gemini-seed' | 'astrologer' | 'auto-tuned';
export type AstroRuleStatus = 'candidate' | 'active' | 'needs_review' | 'off';
export type RulesMode = 'shadow' | 'hybrid';

export type AstroRuleDignity =
  | 'exalted'
  | 'moolatrikona'
  | 'own_sign'
  | 'friendly'
  | 'neutral'
  | 'enemy'
  | 'debilitated';

/**
 * Strictly structured JSON condition for pure-TypeScript evaluation against ChartResult.
 * Free-form prose conditions are rejected by the validator.
 */
export interface AstroRuleCondition {
  // Vedic natal placement
  planet?: PlanetKey | PlanetKey[];
  house?: number;
  houses?: number[];
  sign?: SignName;
  signs?: SignName[];
  dignity?: AstroRuleDignity | AstroRuleDignity[];
  retrograde?: boolean;

  // Vedic house lordship
  lordOf?: number;
  lordInHouse?: number;
  lordInHouses?: number[];
  lordInSign?: SignName;

  // Nakshatra
  nakshatra?: string | string[];
  nakshatraLord?: PlanetKey | PlanetKey[];

  // Vimshottari Dasha / Antardasha
  dashaLord?: PlanetKey | PlanetKey[];
  antardashaLord?: PlanetKey | PlanetKey[];
  dashaHousesOwned?: number[];

  // Vedic Gochar (Transits)
  transitPlanet?: 'Jupiter' | 'Saturn' | 'Rahu' | 'Ketu';
  transitHouse?: number;
  transitHouses?: number[];
  transitSign?: SignName;
  sadeSatiActive?: boolean;

  // Vedic Aspects & Conjunctions
  aspectFrom?: PlanetKey | PlanetKey[];
  aspectToHouse?: number;
  conjunction?: [PlanetKey, PlanetKey];

  // KP (Krishnamurti Paddhati)
  kpCusp?: number;
  kpStarLord?: PlanetKey | PlanetKey[];
  kpSubLord?: PlanetKey | PlanetKey[];
  kpSubLordSignifiesAny?: number[];
  kpSubLordSignifiesAll?: number[];
  kpPlanetSignifiesAny?: number[];
  kpDashaSignifiesAny?: number[];
  kpSignificatorCountMin?: {
    houses: number[];
    minCount: number;
  };
  rulingPlanet?: PlanetKey | PlanetKey[];
  rulingPlanetsOverlapHouse?: number;

  // Logical combinators (structured recursion)
  allOf?: AstroRuleCondition[];
  anyOf?: AstroRuleCondition[];
}

export interface AstroRuleEffect {
  hinglish: string;
  en: string;
}

export interface AstroRuleRatingStats {
  total: number;
  positive: number;
  partial: number;
  negative: number;
  confusedFollowUps: number;
  /** Weighted average rating in [0, 1] */
  avgScore: number;
  lastRatedAt: string | null;
}

export interface AstroRule {
  id: string;
  system: AstroRuleSystem;
  area: AstroRuleArea;
  condition: AstroRuleCondition;
  effect: AstroRuleEffect;
  polarity: AstroRulePolarity;
  /** 1..5 */
  weight: number;
  timingHint: string;
  classicalBasis: string;
  source: AstroRuleSource;
  /** 0..1 */
  confidence: number;
  status: AstroRuleStatus;
  version: number;
  updatedBy: string;
  updatedAt: string;
  reviewReason?: string | null;
  conflictWithIds?: string[];
  backtestFireRate?: number | null;
  affectedUsersCount?: number;
  ratingStats?: AstroRuleRatingStats;
}

export interface AstroRuleVersion {
  ruleId: string;
  version: number;
  snapshot: AstroRule;
  changedBy: string;
  changedAt: string;
  changeNote: string;
}

export interface RuleEvaluationMatch {
  rule: AstroRule;
  effectiveWeight: number;
  signedScore: number;
  matchedEvidence: string;
}

export interface RulesEvaluationTimingWindow {
  label: string;
  sourceRuleId: string;
  system: AstroRuleSystem;
  polarity: AstroRulePolarity;
  timingHint: string;
}

export interface KundliAadharRuleCitation {
  id: string;
  system: AstroRuleSystem;
  classicalBasis: string;
  summary: string;
  summaryEn: string;
  polarity: AstroRulePolarity;
  timingHint: string;
}

export interface RulesEvaluationResult {
  area: AstroRuleArea;
  evaluatedAt: string;
  totalActiveEvaluated: number;
  activeMatchCount: number;
  /** True only when >= 3 active rules matched */
  coverageOk: boolean;
  /** Normalized score in [-1, 1] */
  score: number;
  direction: 'supportive' | 'mixed' | 'caution';
  matchedRules: RuleEvaluationMatch[];
  matchedRuleIds: string[];
  timingWindows: RulesEvaluationTimingWindow[];
  topKundliAadharRules: KundliAadharRuleCitation[];
  durationMs: number;
}

export interface AreaShadowMetrics {
  area: AstroRuleArea;
  totalAsks: number;
  coveredAsks: number;
  /** coveredAsks / totalAsks in [0, 1] */
  coverageRate: number;
  avgMatchedRules: number;
  lastAskAt: string | null;
}

export interface NightlyEvalCaseResult {
  questionId: string;
  question: string;
  matchedRuleCount: number;
  winner: 'hybrid' | 'baseline' | 'tie';
  rationale: string;
  scores: {
    accuracyToChart: number;
    depth: number;
    clarity: number;
    consistency: number;
  };
}

export interface NightlyEvalReport {
  area: AstroRuleArea;
  ranAt: string;
  sampleSize: number;
  coverageRate: number;
  hybridWins: number;
  ties: number;
  baselineWins: number;
  hybridWinOrTieRate: number;
  recommendedMode: RulesMode;
  appliedMode: RulesMode;
  cases: NightlyEvalCaseResult[];
}

export interface AreaGateState {
  area: AstroRuleArea;
  /** Active mode for user-facing answers: 'shadow' (default) or 'hybrid' */
  mode: RulesMode;
  /** When true, admin manually pinned mode and nightly auto-switch will not overwrite it */
  manualOverride: boolean;
  updatedBy: string;
  updatedAt: string;
  lastNightlyEval: NightlyEvalReport | null;
  shadowMetrics: AreaShadowMetrics;
}

export interface WeeklySpotCheckSample {
  askId: string;
  createdAt: string;
  area: AstroRuleArea;
  question: string;
  language: string;
  rulesModeUsed: RulesMode;
  matchedRuleIds: string[];
  matchedRuleCount: number;
  rating: string | null;
  shortAnswer: string;
}
