import {GoogleGenAI} from '@google/genai';
import type {ChartInput, ChartResult, PlanetKey, SignName} from '../../src/types/chart.ts';
import {
  ASTRO_RULE_AREAS,
  ASTRO_RULE_SYSTEMS,
  type AstroRule,
  type AstroRuleArea,
  type AstroRuleCondition,
  type AstroRuleDignity,
  type AstroRulePolarity,
  type AstroRuleSystem,
} from '../../src/types/astroRules.ts';
import {
  buildGeminiGenerationConfig,
  extractGeminiResponseText,
  getGeminiFastModel,
  getGeminiModel,
  getGeminiReportModel,
} from '../ai/config.ts';
import {computeChart} from '../chart/engine.ts';
import {evaluateCondition} from './evaluator.ts';
import {listAstroRules, saveAstroRule} from './store.ts';

const VALID_PLANETS = new Set<PlanetKey>([
  'Sun',
  'Moon',
  'Mars',
  'Mercury',
  'Jupiter',
  'Venus',
  'Saturn',
  'Rahu',
  'Ketu',
]);

const VALID_SIGNS = new Set<SignName>([
  'Aries',
  'Taurus',
  'Gemini',
  'Cancer',
  'Leo',
  'Virgo',
  'Libra',
  'Scorpio',
  'Sagittarius',
  'Capricorn',
  'Aquarius',
  'Pisces',
]);

const VALID_DIGNITIES = new Set<AstroRuleDignity>([
  'exalted',
  'moolatrikona',
  'own_sign',
  'friendly',
  'neutral',
  'enemy',
  'debilitated',
]);

const VALID_TRANSIT_PLANETS = new Set(['Jupiter', 'Saturn', 'Rahu', 'Ketu']);
const VALID_POLARITIES = new Set<AstroRulePolarity>(['positive', 'mixed', 'caution']);

const ALLOWED_CONDITION_KEYS = new Set<string>([
  'planet',
  'house',
  'houses',
  'sign',
  'signs',
  'dignity',
  'retrograde',
  'lordOf',
  'lordInHouse',
  'lordInHouses',
  'lordInSign',
  'nakshatra',
  'nakshatraLord',
  'dashaLord',
  'antardashaLord',
  'dashaHousesOwned',
  'transitPlanet',
  'transitHouse',
  'transitHouses',
  'transitSign',
  'sadeSatiActive',
  'aspectFrom',
  'aspectToHouse',
  'conjunction',
  'kpCusp',
  'kpStarLord',
  'kpSubLord',
  'kpSubLordSignifiesAny',
  'kpSubLordSignifiesAll',
  'kpPlanetSignifiesAny',
  'kpDashaSignifiesAny',
  'kpSignificatorCountMin',
  'rulingPlanet',
  'rulingPlanetsOverlapHouse',
  'allOf',
  'anyOf',
]);

const UNSAFE_SUPERSTITION_RE =
  /\b(kaal\s*sarp|black\s*magic|tantra|totka|gemstone|neelam|pukhraj|curse|doomed|death\s*date|will\s*die)\b/i;

export interface QaBenchmarkChartEntry {
  id: string;
  label: string;
  placeName: string;
  input: ChartInput;
}

/**
 * Fixed set of 12 diverse qa_ birth charts spanning different years, times, ascendants, moons, and dashas.
 */
export const QA_BENCHMARK_CHART_SPECS: readonly QaBenchmarkChartEntry[] = [
  {
    id: 'qa_chart_01',
    label: 'QA Chart 01 · Delhi 1991 (Morning)',
    placeName: 'New Delhi',
    input: {birthDate: '1991-03-14', birthTime: '06:25', timeConfidence: 'exact', lat: 28.6139, lng: 77.209},
  },
  {
    id: 'qa_chart_02',
    label: 'QA Chart 02 · Mumbai 1994 (Midday)',
    placeName: 'Mumbai',
    input: {birthDate: '1994-07-22', birthTime: '11:40', timeConfidence: 'exact', lat: 19.076, lng: 72.8777},
  },
  {
    id: 'qa_chart_03',
    label: 'QA Chart 03 · Bengaluru 1988 (Evening)',
    placeName: 'Bengaluru',
    input: {birthDate: '1988-11-05', birthTime: '17:50', timeConfidence: 'exact', lat: 12.9716, lng: 77.5946},
  },
  {
    id: 'qa_chart_04',
    label: 'QA Chart 04 · Jaipur 1997 (Night)',
    placeName: 'Jaipur',
    input: {birthDate: '1997-01-19', birthTime: '22:15', timeConfidence: 'exact', lat: 26.9124, lng: 75.7873},
  },
  {
    id: 'qa_chart_05',
    label: 'QA Chart 05 · Kolkata 1985 (Dawn)',
    placeName: 'Kolkata',
    input: {birthDate: '1985-05-29', birthTime: '04:45', timeConfidence: 'exact', lat: 22.5726, lng: 88.3639},
  },
  {
    id: 'qa_chart_06',
    label: 'QA Chart 06 · Pune 1999 (Afternoon)',
    placeName: 'Pune',
    input: {birthDate: '1999-09-12', birthTime: '14:30', timeConfidence: 'exact', lat: 18.5204, lng: 73.8567},
  },
  {
    id: 'qa_chart_07',
    label: 'QA Chart 07 · Chennai 1992 (Late Night)',
    placeName: 'Chennai',
    input: {birthDate: '1992-12-03', birthTime: '01:20', timeConfidence: 'exact', lat: 13.0827, lng: 80.2707},
  },
  {
    id: 'qa_chart_08',
    label: 'QA Chart 08 · Ahmedabad 1989 (Mid-morning)',
    placeName: 'Ahmedabad',
    input: {birthDate: '1989-08-17', birthTime: '09:10', timeConfidence: 'exact', lat: 23.0225, lng: 72.5714},
  },
  {
    id: 'qa_chart_09',
    label: 'QA Chart 09 · Lucknow 1995 (Late Afternoon)',
    placeName: 'Lucknow',
    input: {birthDate: '1995-04-08', birthTime: '16:05', timeConfidence: 'exact', lat: 26.8467, lng: 80.9462},
  },
  {
    id: 'qa_chart_10',
    label: 'QA Chart 10 · Hyderabad 1993 (Evening)',
    placeName: 'Hyderabad',
    input: {birthDate: '1993-10-27', birthTime: '20:35', timeConfidence: 'exact', lat: 17.385, lng: 78.4867},
  },
  {
    id: 'qa_chart_11',
    label: 'QA Chart 11 · Chandigarh 1986 (Noon)',
    placeName: 'Chandigarh',
    input: {birthDate: '1986-02-11', birthTime: '12:55', timeConfidence: 'exact', lat: 30.7333, lng: 76.7794},
  },
  {
    id: 'qa_chart_12',
    label: 'QA Chart 12 · Indore 2001 (Early Morning)',
    placeName: 'Indore',
    input: {birthDate: '2001-06-18', birthTime: '03:10', timeConfidence: 'exact', lat: 22.7196, lng: 75.8577},
  },
];

let cachedQaCharts: Array<{id: string; label: string; chart: ChartResult}> | null = null;

export function getQaBenchmarkCharts(): Array<{id: string; label: string; chart: ChartResult}> {
  if (!cachedQaCharts) {
    cachedQaCharts = QA_BENCHMARK_CHART_SPECS.map((spec) => ({
      id: spec.id,
      label: spec.label,
      chart: computeChart(
        {...spec.input, asOfDate: '2026-06-15T06:00:00.000Z'},
        {includeTransits: true}
      ),
    }));
  }
  return cachedQaCharts;
}

function isValidHouse(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 12;
}

function isValidPlanetOrList(v: unknown): boolean {
  if (typeof v === 'string') return VALID_PLANETS.has(v as PlanetKey);
  if (Array.isArray(v) && v.length > 0) {
    return v.every((x) => typeof x === 'string' && VALID_PLANETS.has(x as PlanetKey));
  }
  return false;
}

function isValidHouseList(v: unknown): boolean {
  return Array.isArray(v) && v.length > 0 && v.every(isValidHouse);
}

export function validateConditionSchema(
  condition: unknown,
  depth = 0
): {valid: boolean; errors: string[]} {
  const errors: string[] = [];
  if (depth > 3) {
    return {valid: false, errors: ['Condition nesting depth exceeds max (3).']};
  }
  if (!condition || typeof condition !== 'object' || Array.isArray(condition)) {
    return {valid: false, errors: ['Condition must be a structured JSON object (no free-form text).']};
  }
  const obj = condition as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length === 0) {
    return {valid: false, errors: ['Condition object cannot be empty.']};
  }

  for (const key of keys) {
    if (!ALLOWED_CONDITION_KEYS.has(key)) {
      errors.push(`Unsupported or free-text condition key: "${key}"`);
      continue;
    }
    const val = obj[key];
    switch (key) {
      case 'planet':
      case 'nakshatraLord':
      case 'dashaLord':
      case 'antardashaLord':
      case 'aspectFrom':
      case 'kpStarLord':
      case 'kpSubLord':
      case 'rulingPlanet':
        if (!isValidPlanetOrList(val)) errors.push(`Invalid planet value for "${key}".`);
        break;
      case 'house':
      case 'lordOf':
      case 'lordInHouse':
      case 'transitHouse':
      case 'aspectToHouse':
      case 'kpCusp':
      case 'rulingPlanetsOverlapHouse':
        if (!isValidHouse(val)) errors.push(`Invalid house number (1..12) for "${key}".`);
        break;
      case 'houses':
      case 'lordInHouses':
      case 'dashaHousesOwned':
      case 'transitHouses':
      case 'kpSubLordSignifiesAny':
      case 'kpSubLordSignifiesAll':
      case 'kpPlanetSignifiesAny':
      case 'kpDashaSignifiesAny':
        if (!isValidHouseList(val)) errors.push(`Invalid house array for "${key}".`);
        break;
      case 'sign':
      case 'lordInSign':
      case 'transitSign':
        if (typeof val !== 'string' || !VALID_SIGNS.has(val as SignName)) {
          errors.push(`Invalid sign name for "${key}".`);
        }
        break;
      case 'signs':
        if (
          !Array.isArray(val) ||
          val.length === 0 ||
          !val.every((s) => typeof s === 'string' && VALID_SIGNS.has(s as SignName))
        ) {
          errors.push('Invalid signs array.');
        }
        break;
      case 'dignity': {
        const list = Array.isArray(val) ? val : [val];
        if (list.length === 0 || !list.every((d) => typeof d === 'string' && VALID_DIGNITIES.has(d as AstroRuleDignity))) {
          errors.push('Invalid dignity value.');
        }
        break;
      }
      case 'retrograde':
      case 'sadeSatiActive':
        if (typeof val !== 'boolean') errors.push(`"${key}" must be boolean.`);
        break;
      case 'transitPlanet':
        if (typeof val !== 'string' || !VALID_TRANSIT_PLANETS.has(val)) {
          errors.push('transitPlanet must be Jupiter, Saturn, Rahu, or Ketu.');
        }
        break;
      case 'nakshatra': {
        const list = Array.isArray(val) ? val : [val];
        if (list.length === 0 || !list.every((n) => typeof n === 'string' && n.trim().length >= 3 && n.length <= 32)) {
          errors.push('Invalid nakshatra name.');
        }
        break;
      }
      case 'conjunction':
        if (
          !Array.isArray(val) ||
          val.length !== 2 ||
          !VALID_PLANETS.has(val[0] as PlanetKey) ||
          !VALID_PLANETS.has(val[1] as PlanetKey) ||
          val[0] === val[1]
        ) {
          errors.push('conjunction must be a pair of two distinct valid planets.');
        }
        break;
      case 'kpSignificatorCountMin': {
        const sub = val as Record<string, unknown> | null;
        if (
          !sub ||
          typeof sub !== 'object' ||
          !isValidHouseList(sub.houses) ||
          typeof sub.minCount !== 'number' ||
          !Number.isInteger(sub.minCount) ||
          sub.minCount < 1 ||
          sub.minCount > 9
        ) {
          errors.push('Invalid kpSignificatorCountMin object.');
        }
        break;
      }
      case 'allOf':
      case 'anyOf':
        if (!Array.isArray(val) || val.length === 0) {
          errors.push(`"${key}" must be a non-empty array of conditions.`);
        } else {
          for (const sub of val) {
            const subRes = validateConditionSchema(sub, depth + 1);
            if (!subRes.valid) errors.push(...subRes.errors);
          }
        }
        break;
      default:
        break;
    }
  }

  return {valid: errors.length === 0, errors};
}

export function validateRuleSchema(rule: Partial<AstroRule>): {valid: boolean; errors: string[]} {
  const errors: string[] = [];
  if (!rule || typeof rule !== 'object') {
    return {valid: false, errors: ['Rule payload must be an object.']};
  }
  if (!rule.id || typeof rule.id !== 'string' || !/^[a-z0-9_-]{3,80}$/i.test(rule.id)) {
    errors.push('Rule id must be 3–80 alphanumeric/underscore/hyphen characters.');
  }
  if (!rule.system || !ASTRO_RULE_SYSTEMS.includes(rule.system)) {
    errors.push('system must be "vedic" or "kp".');
  }
  if (!rule.area || !ASTRO_RULE_AREAS.includes(rule.area)) {
    errors.push('area must be one of the 9 supported areas.');
  }
  if (!rule.polarity || !VALID_POLARITIES.has(rule.polarity)) {
    errors.push('polarity must be positive, mixed, or caution.');
  }
  if (typeof rule.weight !== 'number' || !Number.isFinite(rule.weight) || rule.weight < 1 || rule.weight > 5) {
    errors.push('weight must be a number between 1 and 5.');
  }
  if (
    typeof rule.confidence !== 'number' ||
    !Number.isFinite(rule.confidence) ||
    rule.confidence < 0 ||
    rule.confidence > 1
  ) {
    errors.push('confidence must be between 0 and 1.');
  }
  if (
    !rule.effect ||
    typeof rule.effect.hinglish !== 'string' ||
    rule.effect.hinglish.trim().length < 10 ||
    typeof rule.effect.en !== 'string' ||
    rule.effect.en.trim().length < 10
  ) {
    errors.push('effect.hinglish and effect.en must each be at least 10 characters.');
  } else if (
    UNSAFE_SUPERSTITION_RE.test(rule.effect.hinglish) ||
    UNSAFE_SUPERSTITION_RE.test(rule.effect.en)
  ) {
    errors.push('effect contains prohibited superstition or fear-mongering phrasing.');
  }
  if (!rule.classicalBasis || typeof rule.classicalBasis !== 'string' || rule.classicalBasis.trim().length < 4) {
    errors.push('classicalBasis must name a classical text or principle.');
  }
  if (!rule.timingHint || typeof rule.timingHint !== 'string' || rule.timingHint.trim().length < 5) {
    errors.push('timingHint must be a non-empty string.');
  }

  const condCheck = validateConditionSchema(rule.condition);
  if (!condCheck.valid) {
    errors.push(...condCheck.errors);
  }

  return {valid: errors.length === 0, errors};
}

function stableNormalize(val: unknown): unknown {
  if (Array.isArray(val)) {
    const mapped = val.map(stableNormalize);
    if (mapped.every((x) => typeof x === 'string' || typeof x === 'number')) {
      return [...mapped].sort((a, b) => String(a).localeCompare(String(b)));
    }
    return mapped;
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      const v = (val as Record<string, unknown>)[k];
      if (v !== undefined) out[k] = stableNormalize(v);
    }
    return out;
  }
  return val;
}

export function canonicalizeCondition(condition: AstroRuleCondition): string {
  return JSON.stringify(stableNormalize(condition));
}

export interface DedupeConflictResult {
  duplicateIds: string[];
  conflictIds: string[];
}

export function detectRuleDedupeAndConflicts(
  candidate: AstroRule,
  existingRules: AstroRule[]
): DedupeConflictResult {
  const sig = canonicalizeCondition(candidate.condition);
  const duplicateIds: string[] = [];
  const conflictIds: string[] = [];

  for (const existing of existingRules) {
    if (existing.id === candidate.id || existing.status === 'off') continue;
    if (existing.system !== candidate.system || existing.area !== candidate.area) continue;
    if (canonicalizeCondition(existing.condition) !== sig) continue;

    if (existing.polarity === candidate.polarity) {
      duplicateIds.push(existing.id);
    } else {
      conflictIds.push(existing.id);
    }
  }
  return {duplicateIds, conflictIds};
}

export interface BacktestResult {
  totalCharts: number;
  matchedCharts: number;
  fireRate: number;
  sensible: boolean;
  reason: string | null;
}

export const BACKTEST_MIN_FIRE_RATE = 0.05; // > 0 charts (at least 1 of 12)
export const BACKTEST_MAX_FIRE_RATE = 0.85; // never fires on almost every chart

export function backtestRuleOnQaCharts(
  condition: AstroRuleCondition,
  charts: Array<{id: string; chart: ChartResult}> = getQaBenchmarkCharts()
): BacktestResult {
  const totalCharts = charts.length;
  if (totalCharts === 0) {
    return {totalCharts: 0, matchedCharts: 0, fireRate: 0, sensible: false, reason: 'No QA charts available.'};
  }
  let matchedCharts = 0;
  for (const entry of charts) {
    if (evaluateCondition(condition, entry.chart).matched) {
      matchedCharts += 1;
    }
  }
  const fireRate = Math.round((matchedCharts / totalCharts) * 1000) / 1000;
  if (matchedCharts === 0 || fireRate < BACKTEST_MIN_FIRE_RATE) {
    return {
      totalCharts,
      matchedCharts,
      fireRate,
      sensible: false,
      reason: `Dead rule on QA benchmark (${matchedCharts}/${totalCharts} charts fired).`,
    };
  }
  if (fireRate > BACKTEST_MAX_FIRE_RATE) {
    return {
      totalCharts,
      matchedCharts,
      fireRate,
      sensible: false,
      reason: `Overly broad rule on QA benchmark (${matchedCharts}/${totalCharts} = ${Math.round(fireRate * 100)}% > 85%).`,
    };
  }
  return {totalCharts, matchedCharts, fireRate, sensible: true, reason: null};
}

export interface SecondGeminiVerificationResult {
  agreed: boolean;
  confidence: number;
  reason: string;
  modelUsed: string;
}

export type SecondGeminiVerifyHook = (rule: AstroRule) => Promise<SecondGeminiVerificationResult>;

/**
 * Independent classical validity check by a second fast Gemini model.
 */
export async function verifyClassicalRuleWithSecondGemini(
  rule: AstroRule,
  hook?: SecondGeminiVerifyHook
): Promise<SecondGeminiVerificationResult> {
  if (hook) return hook(rule);

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = getGeminiFastModel() || getGeminiModel();
  if (!apiKey) {
    return {
      agreed: false,
      confidence: 0.4,
      reason: 'GEMINI_API_KEY missing; queued for astrologer review.',
      modelUsed: model,
    };
  }

  const ai = new GoogleGenAI({apiKey});
  const prompt = [
    'You are a strict Vedic and KP (Krishnamurti Paddhati) astrology classical reviewer.',
    'Evaluate whether the following structured rule is a standard classical rule and whether its condition, effect, and polarity are astrologically accurate and free of superstition.',
    `Rule JSON: ${JSON.stringify({
      system: rule.system,
      area: rule.area,
      condition: rule.condition,
      effect: rule.effect,
      polarity: rule.polarity,
      classicalBasis: rule.classicalBasis,
    })}`,
    'Reply ONLY with JSON: {"isClassical": boolean, "accurate": boolean, "confidence": number_0_to_1, "reason": "short 1-sentence reason"}',
  ].join('\n');

  try {
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: buildGeminiGenerationConfig(model, {
        responseMimeType: 'application/json',
        maxOutputTokens: 256,
      }),
    });
    const raw = extractGeminiResponseText(response, model, 'rules-second-verifier');
    const parsed = JSON.parse(raw) as {
      isClassical?: boolean;
      accurate?: boolean;
      confidence?: number;
      reason?: string;
    };
    const agreed = Boolean(parsed.isClassical && parsed.accurate);
    const conf =
      typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
        ? Math.max(0, Math.min(1, parsed.confidence))
        : agreed
          ? 0.84
          : 0.35;
    return {
      agreed,
      confidence: Math.round(conf * 100) / 100,
      reason: typeof parsed.reason === 'string' && parsed.reason.trim() ? parsed.reason.trim() : 'Reviewed by second Gemini model.',
      modelUsed: model,
    };
  } catch (err) {
    return {
      agreed: false,
      confidence: 0.4,
      reason: `Second-model check error: ${err instanceof Error ? err.message.slice(0, 120) : 'unknown'}`,
      modelUsed: model,
    };
  }
}

export interface RuleValidationPipelineOutcome {
  rule: AstroRule;
  schemaValid: boolean;
  schemaErrors: string[];
  dedupe: DedupeConflictResult;
  backtest: BacktestResult;
  secondModel: SecondGeminiVerificationResult | null;
}

/**
 * Full 4-stage auto-validation pipeline:
 * (a) strict structured schema check
 * (b) dedupe & conflict check against existing rules
 * (c) back-test on fixed qa_ benchmark charts
 * (d) independent re-check by second fast Gemini model
 * Pass all -> status: "active" with confidence; fail/conflict/disagreement -> status: "needs_review".
 */
export async function validateAndClassifyRule(
  candidate: AstroRule,
  existingRules: AstroRule[],
  options?: {
    verifyHook?: SecondGeminiVerifyHook;
    qaCharts?: Array<{id: string; chart: ChartResult}>;
  }
): Promise<RuleValidationPipelineOutcome> {
  const schema = validateRuleSchema(candidate);
  if (!schema.valid) {
    return {
      rule: {
        ...candidate,
        status: 'needs_review',
        confidence: Math.min(candidate.confidence ?? 0.3, 0.35),
        reviewReason: `Schema check failed: ${schema.errors[0]}`,
      },
      schemaValid: false,
      schemaErrors: schema.errors,
      dedupe: {duplicateIds: [], conflictIds: []},
      backtest: {totalCharts: 0, matchedCharts: 0, fireRate: 0, sensible: false, reason: 'Skipped (invalid schema).'},
      secondModel: null,
    };
  }

  const dedupe = detectRuleDedupeAndConflicts(candidate, existingRules);
  const backtest = backtestRuleOnQaCharts(candidate.condition, options?.qaCharts);

  if (dedupe.duplicateIds.length > 0 || dedupe.conflictIds.length > 0) {
    const reason =
      dedupe.conflictIds.length > 0
        ? `Conflicts with existing rule(s): ${dedupe.conflictIds.join(', ')}`
        : `Duplicate of existing rule(s): ${dedupe.duplicateIds.join(', ')}`;
    return {
      rule: {
        ...candidate,
        status: 'needs_review',
        conflictWithIds: [...dedupe.conflictIds, ...dedupe.duplicateIds],
        backtestFireRate: backtest.fireRate,
        reviewReason: reason,
      },
      schemaValid: true,
      schemaErrors: [],
      dedupe,
      backtest,
      secondModel: null,
    };
  }

  if (!backtest.sensible) {
    return {
      rule: {
        ...candidate,
        status: 'needs_review',
        backtestFireRate: backtest.fireRate,
        reviewReason: backtest.reason || 'Back-test selectivity failed.',
      },
      schemaValid: true,
      schemaErrors: [],
      dedupe,
      backtest,
      secondModel: null,
    };
  }

  const secondModel = await verifyClassicalRuleWithSecondGemini(candidate, options?.verifyHook);
  if (!secondModel.agreed || secondModel.confidence < 0.65) {
    return {
      rule: {
        ...candidate,
        status: 'needs_review',
        confidence: Math.min(candidate.confidence, secondModel.confidence),
        backtestFireRate: backtest.fireRate,
        reviewReason: `Second-model disagreement: ${secondModel.reason}`,
      },
      schemaValid: true,
      schemaErrors: [],
      dedupe,
      backtest,
      secondModel,
    };
  }

  const blendedConfidence =
    Math.round(((candidate.confidence + secondModel.confidence) / 2) * 100) / 100;

  return {
    rule: {
      ...candidate,
      status: 'active',
      confidence: Math.max(0.7, Math.min(0.98, blendedConfidence)),
      backtestFireRate: backtest.fireRate,
      conflictWithIds: [],
      reviewReason: null,
    },
    schemaValid: true,
    schemaErrors: [],
    dedupe,
    backtest,
    secondModel,
  };
}

export interface SeedingJobSummary {
  system: AstroRuleSystem;
  area: AstroRuleArea;
  generatorModel: string;
  requested: number;
  generated: number;
  activated: number;
  needsReview: number;
  ruleIds: string[];
}

export type RuleSeedGeneratorHook = (input: {
  system: AstroRuleSystem;
  area: AstroRuleArea;
  count: number;
}) => Promise<AstroRule[]>;

/**
 * Admin background seeding job: generates candidate structured rules per system+area
 * using the deep report model (GEMINI_REPORT_MODEL) and validates every rule through
 * schema + dedupe/conflict + QA backtest + second-Gemini verification.
 */
export async function runAdminRuleSeedingJob(input: {
  system: AstroRuleSystem;
  area: AstroRuleArea;
  count?: number;
  triggeredBy: string;
  generatorHook?: RuleSeedGeneratorHook;
  verifyHook?: SecondGeminiVerifyHook;
}): Promise<SeedingJobSummary> {
  const count = Math.max(1, Math.min(20, input.count ?? 5));
  const generatorModel = getGeminiReportModel();
  const existing = await listAstroRules({system: input.system, area: input.area});
  let candidates: AstroRule[] = [];

  if (input.generatorHook) {
    candidates = await input.generatorHook({
      system: input.system,
      area: input.area,
      count,
    });
  } else {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured for rule seeding.');
    }
    const ai = new GoogleGenAI({apiKey});
    const prompt = [
      `Generate ${count} distinct, authentic classical ${input.system.toUpperCase()} astrology rules for life area "${input.area}".`,
      'CRITICAL: Each condition MUST be a structured JSON object using ONLY these keys: planet, house, houses, sign, signs, dignity, retrograde, lordOf, lordInHouse, lordInHouses, lordInSign, nakshatra, nakshatraLord, dashaLord, antardashaLord, dashaHousesOwned, transitPlanet, transitHouse, transitHouses, transitSign, sadeSatiActive, aspectFrom, aspectToHouse, conjunction, kpCusp, kpStarLord, kpSubLord, kpSubLordSignifiesAny, kpSubLordSignifiesAll, kpPlanetSignifiesAny, kpDashaSignifiesAny, kpSignificatorCountMin, rulingPlanet, rulingPlanetsOverlapHouse, allOf, anyOf.',
      'No free-form text in conditions. No superstition, gemstones, or fear-mongering.',
      `Return JSON array of objects: [{"id": "slug", "condition": {...}, "effect": {"hinglish": "...", "en": "..."}, "polarity": "positive"|"mixed"|"caution", "weight": 1-5, "timingHint": "...", "classicalBasis": "...", "confidence": 0.75-0.95}]`,
    ].join('\n');

    const response = await ai.models.generateContent({
      model: generatorModel,
      contents: prompt,
      config: buildGeminiGenerationConfig(generatorModel, {
        responseMimeType: 'application/json',
        maxOutputTokens: 3200,
      }),
    });
    const text = extractGeminiResponseText(response, generatorModel, 'rules-seeding-job');
    const parsed = JSON.parse(text) as Array<Partial<AstroRule>>;
    const nowIso = new Date().toISOString();
    candidates = (Array.isArray(parsed) ? parsed : []).map((raw, idx) => ({
      id:
        typeof raw.id === 'string' && /^[a-z0-9_-]{3,70}$/i.test(raw.id)
          ? `${input.system}_${input.area.replace('-', '_')}_${raw.id.toLowerCase()}`
          : `${input.system}_${input.area.replace('-', '_')}_gen_${Date.now()}_${idx}`,
      system: input.system,
      area: input.area,
      condition: (raw.condition ?? {}) as AstroRuleCondition,
      effect: {
        hinglish: String(raw.effect?.hinglish ?? ''),
        en: String(raw.effect?.en ?? ''),
      },
      polarity: (raw.polarity ?? 'mixed') as AstroRulePolarity,
      weight: typeof raw.weight === 'number' ? raw.weight : 3,
      timingHint: String(raw.timingHint ?? 'Activates during relevant Dasha/Antardasha.'),
      classicalBasis: String(raw.classicalBasis ?? 'Classical Jyotish Principle'),
      source: 'gemini-seed',
      confidence: typeof raw.confidence === 'number' ? raw.confidence : 0.8,
      status: 'candidate',
      version: 1,
      updatedBy: input.triggeredBy,
      updatedAt: nowIso,
    }));
  }

  let activated = 0;
  let needsReview = 0;
  const savedIds: string[] = [];
  const runningExisting = [...existing];

  for (const cand of candidates) {
    const outcome = await validateAndClassifyRule(cand, runningExisting, {
      verifyHook: input.verifyHook,
    });
    const saved = await saveAstroRule(outcome.rule, {
      changedBy: input.triggeredBy,
      changeNote: `Seeded via ${generatorModel} (${outcome.rule.status})`,
    });
    runningExisting.push(saved);
    savedIds.push(saved.id);
    if (saved.status === 'active') activated += 1;
    else needsReview += 1;
  }

  return {
    system: input.system,
    area: input.area,
    generatorModel,
    requested: count,
    generated: candidates.length,
    activated,
    needsReview,
    ruleIds: savedIds,
  };
}
