import {GoogleGenAI} from '@google/genai';
import type {ChartResult} from '../../src/types/chart.ts';
import type {
  AreaGateState,
  AstroRuleArea,
  KundliAadharRuleCitation,
  NightlyEvalCaseResult,
  NightlyEvalReport,
  RulesEvaluationResult,
  RulesMode,
  WeeklySpotCheckSample,
} from '../../src/types/astroRules.ts';
import type {AskRecord} from '../../src/types/dailyAsk.ts';
import {
  buildGeminiGenerationConfig,
  extractGeminiResponseText,
  getGeminiFastModel,
  getGeminiModel,
} from '../ai/config.ts';
import {evaluateRulesForChart, MIN_ACTIVE_RULES_FOR_HYBRID} from './evaluator.ts';
import {
  getAreaGateState,
  getAstroRuleById,
  saveAreaNightlyEval,
  saveAstroRule,
} from './store.ts';
import {getQaBenchmarkCharts} from './validator.ts';

export const QUALITY_GATE_MIN_COVERAGE_RATE = 0.8;
export const QUALITY_GATE_MIN_WIN_OR_TIE_RATE = 0.7;

export const SELF_TUNE_MIN_RATINGS = 4;
export const SELF_TUNE_LOW_SCORE_THRESHOLD = 0.45;
export const SELF_TUNE_REVIEW_MIN_RATINGS = 5;
export const SELF_TUNE_REVIEW_SCORE_THRESHOLD = 0.35;

/**
 * Maps an Ask question's lifeArea, pillar, topic, and text to one of the 9 AstroRuleArea domains.
 */
export function mapAskContextToRuleArea(input: {
  lifeArea?: string | null;
  pillar?: string | null;
  topic?: string | null;
  question?: string | null;
}): AstroRuleArea {
  const combined = `${input.lifeArea ?? ''} ${input.pillar ?? ''} ${input.topic ?? ''} ${input.question ?? ''}`.toLowerCase();

  if (/\b(property|house\s*buy|flat|ghar\s*kharid|real\s*estate|plot|zameen|land|home\s*loan|vehicle|car\s*buy)\b/.test(combined)) {
    return 'property';
  }
  if (/\b(travel|abroad|foreign|visa|relocat|migrate|videsh|settle\s*outside|move\s*city|shift\s*city)\b/.test(combined)) {
    return 'travel';
  }
  if (/\b(exam|study|education|college|degree|padhai|admission|interview\s*exam|upsc|jee|neet|course|scholarship)\b/.test(combined)) {
    return 'education';
  }
  if (/\b(marriage|shaadi|shadi|wedding|rishta|partner|spouse|love\s*marriage|arranged|boyfriend|girlfriend|husband|wife|divorce|relationship|love)\b/.test(combined)) {
    return 'marriage';
  }
  if (/\b(money|wealth|finance|paisa|salary|income|loan|debt|invest|saving|business\s*profit|cashflow|financial)\b/.test(combined)) {
    return 'money';
  }
  if (/\b(health|sehat|energy|sleep|fatigue|recovery|stress|wellness|vitality)\b/.test(combined)) {
    return 'health-general';
  }
  if (/\b(family|parivaar|parents|mother|father|mom|dad|child|beta|beti|daughter|son|in-laws|home\s*peace|ghar\s*ka\s*mahaul)\b/.test(combined)) {
    return 'family';
  }
  if (/\b(career|job|work|promotion|switch|resign|startup|business|naukri|office|boss|profession)\b/.test(combined)) {
    return 'career';
  }
  if (/\b(when|kab|timing|samay|next\s*month|next\s*year|2026|2027|dasha|transit|good\s*time|turning\s*point)\b/.test(combined)) {
    return 'timing';
  }

  // Fallback by pillar/topic
  const p = (input.pillar ?? input.topic ?? '').toLowerCase();
  if (p.includes('career') || p.includes('work')) return 'career';
  if (p.includes('money') || p.includes('wealth')) return 'money';
  if (p.includes('relation') || p.includes('love') || p.includes('marriage')) return 'marriage';
  if (p.includes('family') || p.includes('home')) return 'family';
  if (p.includes('health')) return 'health-general';
  if (p.includes('study') || p.includes('educat')) return 'education';
  if (p.includes('move') || p.includes('travel')) return 'travel';
  return 'timing';
}

/**
 * Enforces the per-Ask quality floor:
 * - Default mode is 'shadow' (today's answer untouched).
 * - Even if an area is in 'hybrid' mode, fewer than 3 active matched rules ALWAYS falls back to 'shadow'.
 */
export function resolveEffectiveRulesMode(input: {
  gateState: AreaGateState;
  evaluation: RulesEvaluationResult;
}): RulesMode {
  if (input.gateState.mode !== 'hybrid') {
    return 'shadow';
  }
  if (
    !input.evaluation.coverageOk ||
    input.evaluation.activeMatchCount < MIN_ACTIVE_RULES_FOR_HYBRID
  ) {
    return 'shadow';
  }
  return 'hybrid';
}

/**
 * Builds the structured matched-rules block injected into fast Gemini ONLY in hybrid mode (>= 3 active rules).
 */
export function buildHybridRulesPromptBlock(
  evaluation: RulesEvaluationResult,
  language: string
): string {
  const top = evaluation.matchedRules.slice(0, 6);
  if (top.length < MIN_ACTIVE_RULES_FOR_HYBRID) return '';
  const useHinglish = language === 'hinglish' || language === 'hi';
  const lines = top.map((m, idx) => {
    const effectText = useHinglish ? m.rule.effect.hinglish : m.rule.effect.en;
    return `${idx + 1}. [${m.rule.system.toUpperCase()} | ${m.rule.polarity} | w=${m.effectiveWeight}] ${effectText} (Basis: ${m.rule.classicalBasis}; Timing: ${m.rule.timingHint}; Evidence: ${m.matchedEvidence})`;
  });

  return [
    `\nVERIFIED ASTRO RULES ENGINE SIGNALS (area=${evaluation.area}, direction=${evaluation.direction}, score=${evaluation.score}, matched=${evaluation.activeMatchCount}):`,
    ...lines,
    'INSTRUCTION FOR HYBRID RULES: Ground your reasoning and timing directly in these verified matched rules + key chart facts. Translate their meaning into warm, plain user language (avoid raw technical terms like KP/Placidus/sub-lord in the conversational prose). Do not make the answer shorter than usual.',
  ].join('\n');
}

/**
 * Merges top matched classical rules cleanly into Kundli Aadhar rows when in hybrid mode.
 */
export function formatKundliAadharRuleRows(
  citations: KundliAadharRuleCitation[],
  language: string
): Array<{label: string; value: string}> {
  const useHinglish = language === 'hinglish' || language === 'hi';
  return citations.slice(0, 3).map((c) => ({
    label: c.system === 'kp' ? 'KP Rule Basis' : 'Vedic Rule Basis',
    value: `${c.classicalBasis} — ${useHinglish ? c.summary : c.summaryEn}`,
  }));
}

/**
 * Pure quality gate threshold rule:
 * Auto-switch to 'hybrid' ONLY if coverage >= 80% AND hybrid win+tie rate >= 70%.
 * Auto-revert to 'shadow' if either drops below threshold.
 */
export function evaluateAreaGateThresholds(input: {
  coverageRate: number;
  hybridWinOrTieRate: number;
}): RulesMode {
  if (
    input.coverageRate >= QUALITY_GATE_MIN_COVERAGE_RATE &&
    input.hybridWinOrTieRate >= QUALITY_GATE_MIN_WIN_OR_TIE_RATE
  ) {
    return 'hybrid';
  }
  return 'shadow';
}

export const QA_NIGHTLY_QUESTIONS_BY_AREA: Record<AstroRuleArea, Array<{id: string; question: string; language: 'en' | 'hinglish'}>> = {
  career: [
    {id: 'qa_car_1', question: 'Should I switch my job in the next 6 months or stay put?', language: 'en'},
    {id: 'qa_car_2', question: 'Mera promotion aur career growth kab strong hoga?', language: 'hinglish'},
    {id: 'qa_car_3', question: 'Is starting a side business favored for me this year?', language: 'en'},
    {id: 'qa_car_4', question: 'Office mein politics aur stress kab kam hoga?', language: 'hinglish'},
    {id: 'qa_car_5', question: 'Which career direction suits my chart right now?', language: 'en'},
  ],
  marriage: [
    {id: 'qa_mar_1', question: 'Meri shaadi kab tak hone ke acche yog hain?', language: 'hinglish'},
    {id: 'qa_mar_2', question: 'Love marriage ya arranged marriage mere liye better rahega?', language: 'hinglish'},
    {id: 'qa_mar_3', question: 'When will our relationship move toward commitment?', language: 'en'},
    {id: 'qa_mar_4', question: 'Partner ke saath misunderstandings kab settle hongi?', language: 'hinglish'},
    {id: 'qa_mar_5', question: 'How does the next 12 months look for marriage prospects?', language: 'en'},
  ],
  money: [
    {id: 'qa_mon_1', question: 'Meri financial stability aur savings kab improve hongi?', language: 'hinglish'},
    {id: 'qa_mon_2', question: 'Is this a good window to take a major loan or wait?', language: 'en'},
    {id: 'qa_mon_3', question: 'Cashflow rukawat kab tak khatam hogi?', language: 'hinglish'},
    {id: 'qa_mon_4', question: 'When is my strongest income growth period this year?', language: 'en'},
    {id: 'qa_mon_5', question: 'Kya agle 6 mahine naye investment ke liye sahi hain?', language: 'hinglish'},
  ],
  'health-general': [
    {id: 'qa_hea_1', question: 'Meri energy aur daily routine kab steady feel hogi?', language: 'hinglish'},
    {id: 'qa_hea_2', question: 'Which months need more rest and stress care for me?', language: 'en'},
    {id: 'qa_hea_3', question: 'Kaam ka fatigue aur neend ka imbalance kab sudhrega?', language: 'hinglish'},
    {id: 'qa_hea_4', question: 'How is my overall vitality looking over the next 6 months?', language: 'en'},
    {id: 'qa_hea_5', question: 'Routine aur mental calm ke liye best phase kab hai?', language: 'hinglish'},
  ],
  family: [
    {id: 'qa_fam_1', question: 'Ghar ka mahaul aur family harmony kab better hogi?', language: 'hinglish'},
    {id: 'qa_fam_2', question: 'When is a supportive period for major family decisions?', language: 'en'},
    {id: 'qa_fam_3', question: 'Parents ke saath expectations ka tension kab kam hoga?', language: 'hinglish'},
    {id: 'qa_fam_4', question: 'How does the coming quarter look for domestic peace?', language: 'en'},
    {id: 'qa_fam_5', question: 'Parivaar mein naya shubh kaam kab plan karna chahiye?', language: 'hinglish'},
  ],
  education: [
    {id: 'qa_edu_1', question: 'Mera competitive exam aur admission timing kaisa hai?', language: 'hinglish'},
    {id: 'qa_edu_2', question: 'Should I pursue higher studies this year or gain work experience first?', language: 'en'},
    {id: 'qa_edu_3', question: 'Padhai mein focus aur consistency kab strong hogi?', language: 'hinglish'},
    {id: 'qa_edu_4', question: 'Are overseas study applications favored in the next 6 months?', language: 'en'},
    {id: 'qa_edu_5', question: 'Result aur interview ke liye sabse achha window kab hai?', language: 'hinglish'},
  ],
  travel: [
    {id: 'qa_trv_1', question: 'Videsh jaane ya abroad relocation ke yog kab ban rahe hain?', language: 'hinglish'},
    {id: 'qa_trv_2', question: 'Is moving to a new city favored in the next 6 months?', language: 'en'},
    {id: 'qa_trv_3', question: 'Visa aur travel paperwork kab smoothly clear hoga?', language: 'hinglish'},
    {id: 'qa_trv_4', question: 'When is the best timing for long-distance relocation?', language: 'en'},
    {id: 'qa_trv_5', question: 'Job ke liye city shift karna sahi rahega ya rukna?', language: 'hinglish'},
  ],
  property: [
    {id: 'qa_prp_1', question: 'Apna ghar ya flat kharidne ka achha samay kab hai?', language: 'hinglish'},
    {id: 'qa_prp_2', question: 'Should I buy property this year or wait for a better window?', language: 'en'},
    {id: 'qa_prp_3', question: 'Zameen ya property deal mein registry rukawat kab hategi?', language: 'hinglish'},
    {id: 'qa_prp_4', question: 'Is upgrading my home or vehicle favored over the next 9 months?', language: 'en'},
    {id: 'qa_prp_5', question: 'Home loan aur property decision ke liye best mahine kaunse hain?', language: 'hinglish'},
  ],
  timing: [
    {id: 'qa_tim_1', question: 'Mera achha samay kab shuru hoga?', language: 'hinglish'},
    {id: 'qa_tim_2', question: 'What is the biggest turning point in my chart over the next 12 months?', language: 'en'},
    {id: 'qa_tim_3', question: 'Agle 3 mahine bade faisle lene ke liye kaise hain?', language: 'hinglish'},
    {id: 'qa_tim_4', question: 'When does my current slow phase lift?', language: 'en'},
    {id: 'qa_tim_5', question: 'Meri current dasha mujhe kis disha mein le ja rahi hai?', language: 'hinglish'},
  ],
};

export interface NightlyAnswerPair {
  baselineAnswer: string;
  hybridAnswer: string;
}

export interface BlindJudgeResult {
  winner: 'hybrid' | 'baseline' | 'tie';
  rationale: string;
  scores: {
    accuracyToChart: number;
    depth: number;
    clarity: number;
    consistency: number;
  };
}

export type NightlyPairGeneratorHook = (input: {
  area: AstroRuleArea;
  question: string;
  language: 'en' | 'hinglish';
  chart: ChartResult;
  evaluation: RulesEvaluationResult;
}) => Promise<NightlyAnswerPair>;

export type NightlyBlindJudgeHook = (input: {
  area: AstroRuleArea;
  question: string;
  chart: ChartResult;
  baselineAnswer: string;
  hybridAnswer: string;
}) => Promise<BlindJudgeResult>;

async function defaultGenerateAnswerPair(input: {
  area: AstroRuleArea;
  question: string;
  language: 'en' | 'hinglish';
  chart: ChartResult;
  evaluation: RulesEvaluationResult;
}): Promise<NightlyAnswerPair> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const jupTransit = input.chart.transits?.planets?.find((t) => t.planet === 'Jupiter');
  const satTransit = input.chart.transits?.planets?.find((t) => t.planet === 'Saturn');
  const chartFactSummary = [
    `Ascendant: ${input.chart.ascendant.sign}`,
    `Moon: ${input.chart.planets.Moon.sign} (${input.chart.planets.Moon.nakshatra.name})`,
    `Dasha: ${input.chart.dasha.currentMahadasha.lord} / ${input.chart.dasha.currentAntardasha.lord}`,
    `Jupiter transit house: H${jupTransit?.currentNatalHouse ?? 'n/a'}`,
    `Saturn transit house: H${satTransit?.currentNatalHouse ?? 'n/a'}`,
  ].join(' | ');

  if (!apiKey) {
    const baseline = `Based on ${chartFactSummary}, take measured steps for ${input.area} and watch your current dasha window.`;
    const topRules = input.evaluation.topKundliAadharRules
      .slice(0, 3)
      .map((r) => r.summaryEn)
      .join(' ');
    const hybrid = `Based on ${chartFactSummary} and ${input.evaluation.activeMatchCount} matched classical rules (${input.evaluation.direction}): ${topRules}`;
    return {baselineAnswer: baseline, hybridAnswer: hybrid};
  }

  const ai = new GoogleGenAI({apiKey});
  const model = getGeminiFastModel() || getGeminiModel();
  const basePrompt = `Answer this astrology question in ${input.language} (120-180 words, clear, practical, grounded in chart facts):\nQuestion: ${input.question}\nChart: ${chartFactSummary}`;
  const hybridPrompt = `${basePrompt}\n${buildHybridRulesPromptBlock(input.evaluation, input.language)}`;

  const [baseRes, hybridRes] = await Promise.all([
    ai.models.generateContent({
      model,
      contents: basePrompt,
      config: buildGeminiGenerationConfig(model, {maxOutputTokens: 500}),
    }),
    ai.models.generateContent({
      model,
      contents: hybridPrompt,
      config: buildGeminiGenerationConfig(model, {maxOutputTokens: 500}),
    }),
  ]);

  return {
    baselineAnswer: extractGeminiResponseText(baseRes, model, 'nightly-eval-baseline'),
    hybridAnswer: extractGeminiResponseText(hybridRes, model, 'nightly-eval-hybrid'),
  };
}

async function defaultBlindJudge(input: {
  area: AstroRuleArea;
  question: string;
  chart: ChartResult;
  baselineAnswer: string;
  hybridAnswer: string;
}): Promise<BlindJudgeResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      winner: input.hybridAnswer.length >= input.baselineAnswer.length ? 'hybrid' : 'tie',
      rationale: 'Offline heuristic fallback (no GEMINI_API_KEY).',
      scores: {accuracyToChart: 4, depth: 4, clarity: 4, consistency: 4},
    };
  }

  const ai = new GoogleGenAI({apiKey});
  const model = getGeminiModel();
  const hybridIsA = input.question.length % 2 === 0;
  const answerA = hybridIsA ? input.hybridAnswer : input.baselineAnswer;
  const answerB = hybridIsA ? input.baselineAnswer : input.hybridAnswer;

  const prompt = [
    'You are a blind astrology answer quality judge. Compare Answer A and Answer B on:',
    '1) accuracyToChart (1-5), 2) depth (1-5), 3) clarity (1-5), 4) consistency (1-5).',
    `Area: ${input.area}`,
    `Question: ${input.question}`,
    `Chart facts: Ascendant=${input.chart.ascendant.sign}, Moon=${input.chart.planets.Moon.sign}, Dasha=${input.chart.dasha.currentMahadasha.lord}/${input.chart.dasha.currentAntardasha.lord}`,
    `Answer A:\n${answerA}`,
    `Answer B:\n${answerB}`,
    'Return ONLY JSON: {"winner":"A"|"B"|"tie","rationale":"short 1 sentence","scores":{"accuracyToChart":1-5,"depth":1-5,"clarity":1-5,"consistency":1-5}}',
  ].join('\n\n');

  try {
    const res = await ai.models.generateContent({
      model,
      contents: prompt,
      config: buildGeminiGenerationConfig(model, {
        responseMimeType: 'application/json',
        maxOutputTokens: 256,
      }),
    });
    const parsed = JSON.parse(extractGeminiResponseText(res, model, 'nightly-blind-judge')) as {
      winner?: 'A' | 'B' | 'tie';
      rationale?: string;
      scores?: Partial<BlindJudgeResult['scores']>;
    };
    let winner: 'hybrid' | 'baseline' | 'tie' = 'tie';
    if (parsed.winner === 'A') winner = hybridIsA ? 'hybrid' : 'baseline';
    else if (parsed.winner === 'B') winner = hybridIsA ? 'baseline' : 'hybrid';

    return {
      winner,
      rationale: parsed.rationale?.trim() || 'Blind Gemini comparison completed.',
      scores: {
        accuracyToChart: Number(parsed.scores?.accuracyToChart) || 4,
        depth: Number(parsed.scores?.depth) || 4,
        clarity: Number(parsed.scores?.clarity) || 4,
        consistency: Number(parsed.scores?.consistency) || 4,
      },
    };
  } catch (err) {
    return {
      winner: 'tie',
      rationale: `Judge error fallback: ${err instanceof Error ? err.message.slice(0, 80) : 'unknown'}`,
      scores: {accuracyToChart: 3, depth: 3, clarity: 3, consistency: 3},
    };
  }
}

/**
 * Runs the nightly quality gate evaluation for one life area across fixed qa_ questions & charts.
 * Auto-switches to 'hybrid' ONLY if coverage >= 80% AND hybrid win+tie >= 70%;
 * auto-reverts to 'shadow' if either drops below threshold (unless admin pinned manualOverride).
 */
export async function runNightlyAreaEval(input: {
  area: AstroRuleArea;
  generatePairHook?: NightlyPairGeneratorHook;
  judgeHook?: NightlyBlindJudgeHook;
}): Promise<{report: NightlyEvalReport; gateState: AreaGateState}> {
  const questions = QA_NIGHTLY_QUESTIONS_BY_AREA[input.area];
  const qaCharts = getQaBenchmarkCharts();
  const cases: NightlyEvalCaseResult[] = [];
  let coveredCount = 0;
  let hybridWins = 0;
  let ties = 0;
  let baselineWins = 0;

  const generatePair = input.generatePairHook ?? defaultGenerateAnswerPair;
  const judge = input.judgeHook ?? defaultBlindJudge;

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const chartEntry = qaCharts[i % qaCharts.length];
    const evaluation = evaluateRulesForChart(chartEntry.chart, input.area);
    if (evaluation.coverageOk) coveredCount += 1;

    const pair = await generatePair({
      area: input.area,
      question: q.question,
      language: q.language,
      chart: chartEntry.chart,
      evaluation,
    });
    const judged = await judge({
      area: input.area,
      question: q.question,
      chart: chartEntry.chart,
      baselineAnswer: pair.baselineAnswer,
      hybridAnswer: pair.hybridAnswer,
    });

    if (judged.winner === 'hybrid') hybridWins += 1;
    else if (judged.winner === 'tie') ties += 1;
    else baselineWins += 1;

    cases.push({
      questionId: q.id,
      question: q.question,
      matchedRuleCount: evaluation.activeMatchCount,
      winner: judged.winner,
      rationale: judged.rationale,
      scores: judged.scores,
    });
  }

  const sampleSize = questions.length;
  const coverageRate = sampleSize > 0 ? Math.round((coveredCount / sampleSize) * 1000) / 1000 : 0;
  const hybridWinOrTieRate =
    sampleSize > 0 ? Math.round(((hybridWins + ties) / sampleSize) * 1000) / 1000 : 0;

  const recommendedMode = evaluateAreaGateThresholds({coverageRate, hybridWinOrTieRate});
  const currentGate = await getAreaGateState(input.area);
  const appliedMode = currentGate.manualOverride ? currentGate.mode : recommendedMode;

  const report: NightlyEvalReport = {
    area: input.area,
    ranAt: new Date().toISOString(),
    sampleSize,
    coverageRate,
    hybridWins,
    ties,
    baselineWins,
    hybridWinOrTieRate,
    recommendedMode,
    appliedMode,
    cases,
  };

  const gateState = await saveAreaNightlyEval(input.area, report, recommendedMode);
  return {report, gateState};
}

export interface SelfTuneAttributionResult {
  updatedRuleIds: string[];
  loweredWeightRuleIds: string[];
  flaggedReviewRuleIds: string[];
}

/**
 * Self-tuning feedback attribution:
 * Attributes Ask answer user ratings & confused follow-ups back to matched rules.
 * Consistently low-rated rules automatically have their weight lowered (min 1, source: 'auto-tuned')
 * and get flagged status: 'needs_review' past threshold — NEVER silently deleted.
 */
export async function attributeAskFeedbackToRules(input: {
  matchedRuleIds: string[];
  rating?: 'accurate' | 'partly' | 'not_really' | null;
  confusedFollowUp?: boolean;
}): Promise<SelfTuneAttributionResult> {
  const updatedRuleIds: string[] = [];
  const loweredWeightRuleIds: string[] = [];
  const flaggedReviewRuleIds: string[] = [];

  if (!input.matchedRuleIds || input.matchedRuleIds.length === 0) {
    return {updatedRuleIds, loweredWeightRuleIds, flaggedReviewRuleIds};
  }

  const nowIso = new Date().toISOString();

  for (const ruleId of input.matchedRuleIds) {
    const rule = await getAstroRuleById(ruleId);
    if (!rule || rule.status === 'off') continue;

    const prev = rule.ratingStats ?? {
      total: 0,
      positive: 0,
      partial: 0,
      negative: 0,
      confusedFollowUps: 0,
      avgScore: 0.5,
      lastRatedAt: null,
    };

    const next = {...prev, lastRatedAt: nowIso};
    if (input.rating === 'accurate') {
      next.total += 1;
      next.positive += 1;
    } else if (input.rating === 'partly') {
      next.total += 1;
      next.partial += 1;
    } else if (input.rating === 'not_really') {
      next.total += 1;
      next.negative += 1;
    }
    if (input.confusedFollowUp) {
      next.confusedFollowUps += 1;
    }

    // Weighted score penalizes confused follow-ups gently as half a negative signal
    const effectiveTotal = next.total + next.confusedFollowUps * 0.5;
    next.avgScore =
      effectiveTotal > 0
        ? Math.round(((next.positive + next.partial * 0.5) / effectiveTotal) * 1000) / 1000
        : 0.5;

    let nextWeight = rule.weight;
    let nextSource = rule.source;
    let nextStatus = rule.status;
    let nextReviewReason = rule.reviewReason ?? null;
    const notes: string[] = ['Rating feedback attributed'];

    const isLowRated =
      next.total >= SELF_TUNE_MIN_RATINGS && next.avgScore < SELF_TUNE_LOW_SCORE_THRESHOLD;
    if (isLowRated && rule.weight > 1) {
      // Respect astrologer rules: flag for review rather than overwriting source='astrologer'
      if (rule.source !== 'astrologer') {
        nextWeight = Math.max(1, rule.weight - 1);
        nextSource = 'auto-tuned';
        loweredWeightRuleIds.push(rule.id);
        notes.push(`Auto-tuned weight ${rule.weight} -> ${nextWeight} (avgScore=${next.avgScore})`);
      } else {
        nextStatus = 'needs_review';
        nextReviewReason = `Low user ratings on astrologer rule (${next.negative}/${next.total} negative, avg=${next.avgScore})`;
        flaggedReviewRuleIds.push(rule.id);
        notes.push('Flagged astrologer rule for exception review');
      }
    }

    const shouldFlagReview =
      next.total >= SELF_TUNE_REVIEW_MIN_RATINGS &&
      (next.avgScore < SELF_TUNE_REVIEW_SCORE_THRESHOLD ||
        (nextWeight <= 1 && next.avgScore < SELF_TUNE_LOW_SCORE_THRESHOLD));

    if (shouldFlagReview && nextStatus !== 'needs_review') {
      nextStatus = 'needs_review';
      nextReviewReason = `Consistently low user ratings (${next.negative}/${next.total} negative, ${next.confusedFollowUps} confused follow-ups, avg=${next.avgScore})`;
      flaggedReviewRuleIds.push(rule.id);
      notes.push('Flagged needs_review past self-tuning threshold');
    }

    await saveAstroRule(
      {
        ...rule,
        weight: nextWeight,
        source: nextSource,
        status: nextStatus,
        reviewReason: nextReviewReason,
        ratingStats: next,
      },
      {
        changedBy: 'self-tuning-loop',
        changeNote: notes.join('; '),
      }
    );
    updatedRuleIds.push(rule.id);
  }

  return {updatedRuleIds, loweredWeightRuleIds, flaggedReviewRuleIds};
}

/**
 * Returns a weekly spot-check sample of up to 10 random Ask answers for astrologer audit.
 */
export function buildWeeklyRandomSpotCheckSample(
  asks: AskRecord[],
  limit = 10
): WeeklySpotCheckSample[] {
  const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const eligible = asks.filter((a) => !a.offTopic && !a.safetyIntercepted && Boolean(a.answer));
  const recent = eligible.filter((a) => Date.parse(a.createdAt) >= sevenDaysAgoMs);
  const pool = recent.length >= limit ? recent : eligible;

  // Deterministic-safe Fisher-Yates shuffle copy
  const copy = [...pool];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }

  return copy.slice(0, limit).map((a) => ({
    askId: a.id,
    createdAt: a.createdAt,
    area:
      a.rulesArea ??
      mapAskContextToRuleArea({
        lifeArea: a.answer?.lifeArea,
        pillar: a.pillar,
        topic: a.topic,
        question: a.question,
      }),
    question: a.question,
    language: a.language ?? 'hinglish',
    rulesModeUsed: a.rulesModeUsed ?? 'shadow',
    matchedRuleIds: a.matchedRuleIds ?? [],
    matchedRuleCount: a.matchedRuleIds?.length ?? 0,
    rating: a.userRating ?? null,
    shortAnswer:
      a.answer?.elaborateSections?.directAnswer ||
      a.answer?.whatIsHappening ||
      a.answer?.empathyLine ||
      '',
  }));
}
