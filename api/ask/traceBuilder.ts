import type {ChartResult} from '../../src/types/chart.ts';
import type {
  AskAnswerTrace,
  AskTraceMatchedRule,
  AskTraceValidationStage,
} from '../../src/types/dailyAsk.ts';
import type {RulesEvaluationResult, RulesMode} from '../../src/types/astroRules.ts';

export const ASK_TRACE_VERSION = 'trace_v1';
export const ASK_PROMPT_VERSION = 'ask-v2.4-gemini-fast';
export const USD_TO_INR_RATE = Number(process.env.DIVYANTAR_USD_TO_INR || 85);
export const MAX_ANSWER_TRACE_BYTES = 4096;

function clip(str: string | null | undefined, max: number): string {
  const s = String(str ?? '').trim().replace(/\s+/g, ' ');
  if (s.length <= max) return s;
  return `${s.slice(0, Math.max(1, max - 1))}…`;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function mapEngineDirectionToVerdict(
  evaluation: RulesEvaluationResult | null | undefined
): string {
  if (!evaluation || evaluation.activeMatchCount === 0) return 'No rules';
  if (evaluation.direction === 'supportive') return 'Supportive';
  if (evaluation.direction === 'caution') return 'Caution';
  return 'Mixed';
}

/**
 * Compares the pure-TS rules engine verdict against the LLM verdict chip.
 * Returns `null` when no rules matched or verdict is non-directional (redirect/info-only).
 */
export function computeVerdictAgreement(
  engineVerdict: string,
  llmVerdict: string
): boolean | null {
  const eng = engineVerdict.trim().toLowerCase();
  const llm = llmVerdict.trim().toLowerCase();
  if (!eng || eng === 'no rules' || !llm || llm === '—' || llm === 'safety redirect' || llm === 'off-topic') {
    return null;
  }

  const positiveLlm = new Set(['go', 'supportive', 'stable']);
  const cautionLlm = new Set(['avoid', 'not supportive', 'change likely', 'wait']);
  const mixedLlm = new Set(['prepare', 'mixed', 'watchful', 'timing', 'info', 'wait']);

  if (eng === 'supportive') {
    return positiveLlm.has(llm) || llm === 'timing' || llm === 'info';
  }
  if (eng === 'caution') {
    return cautionLlm.has(llm) || llm === 'watchful';
  }
  if (eng === 'mixed') {
    return mixedLlm.has(llm);
  }
  return null;
}

function deriveRuleName(match: RulesEvaluationResult['matchedRules'][number]): string {
  const r = match.rule;
  if (r.classicalBasis && r.classicalBasis.trim().length > 0) {
    return clip(r.classicalBasis, 64);
  }
  if (r.effect?.en && r.effect.en.trim().length > 0) {
    return clip(r.effect.en, 64);
  }
  return clip(r.id.replace(/_/g, ' '), 64);
}

function deriveContribution(match: RulesEvaluationResult['matchedRules'][number]): string {
  const sign = match.signedScore > 0 ? '+' : match.signedScore < 0 ? '' : '±';
  const scoreStr = `${sign}${match.signedScore.toFixed(2)}`;
  const pol =
    match.rule.polarity === 'positive'
      ? 'Supportive'
      : match.rule.polarity === 'caution'
        ? 'Caution'
        : 'Mixed';
  return `${pol} (${scoreStr})`;
}

const AREA_HOUSES: Record<string, number[]> = {
  career: [1, 6, 10, 11],
  work: [1, 6, 10, 11],
  marriage: [2, 5, 7, 11],
  love: [5, 7, 11],
  money: [2, 6, 11],
  'health-general': [1, 6, 8, 12],
  family: [2, 4, 7],
  education: [4, 5, 9],
  travel: [3, 9, 12],
  property: [4, 11],
  timing: [1, 9, 10, 11],
};

function extractCompactChartFacts(params: {
  chart: ChartResult | null;
  timeUnknown: boolean;
  area: string;
  factIdsUsed?: string[];
}): AskAnswerTrace['chartFacts'] {
  const {chart, timeUnknown, area} = params;
  const chartUsed: 'Lagna' | 'Moon' = timeUnknown ? 'Moon' : 'Lagna';

  if (!chart) {
    return {
      chartUsed,
      birthTimeUnknown: timeUnknown,
      dasha: null,
      relevantHouses: [],
      planetsUsed: [],
      transitsUsed: [],
    };
  }

  const md = chart.dasha?.currentMahadasha;
  const ad = chart.dasha?.currentAntardasha;
  const dasha = md
    ? {
        mahadasha: md.lord,
        antardasha: ad?.lord ?? '',
        startDate: ad?.startDate ?? md.startDate ?? null,
        endDate: ad?.endDate ?? md.endDate ?? null,
        approx: timeUnknown,
      }
    : null;

  const targetHouses = AREA_HOUSES[area] ?? [1, 7, 10, 11];
  const relevantHouses: Array<{house: number; sign?: string; lord?: string}> = [];
  if (!timeUnknown) {
    for (const hNum of targetHouses) {
      const h = chart.houses.find((item) => item.house === hNum);
      if (h) {
        relevantHouses.push({house: h.house, sign: h.sign, lord: h.lord});
      }
    }
  }

  // Compact list of key planets used (strictly omitting house numbers when birth time is unknown)
  const keyPlanets = ['Sun', 'Moon', 'Mars', 'Mercury', 'Jupiter', 'Venus', 'Saturn', 'Rahu', 'Ketu'] as const;
  const planetsUsed: string[] = [];
  for (const p of keyPlanets) {
    const pos = chart.planets[p];
    if (!pos) continue;
    if (timeUnknown) {
      planetsUsed.push(`${p}: ${pos.sign}`);
    } else if (
      targetHouses.includes(pos.house) ||
      p === md?.lord ||
      p === ad?.lord ||
      p === 'Jupiter' ||
      p === 'Saturn' ||
      p === 'Moon'
    ) {
      planetsUsed.push(`${p}: ${pos.sign} H${pos.house}`);
    }
  }

  const transitsUsed: string[] = [];
  for (const t of chart.transits?.planets ?? []) {
    if (t.planet !== 'Jupiter' && t.planet !== 'Saturn' && t.planet !== 'Rahu') continue;
    transitsUsed.push(
      timeUnknown
        ? `${t.planet} transit: ${t.currentSign}`
        : `${t.planet} transit: ${t.currentSign} H${t.currentNatalHouse}`
    );
  }
  if (chart.transits?.sadeSati?.active && chart.transits.sadeSati.currentPhase !== 'none') {
    transitsUsed.push(`Sade Sati: ${chart.transits.sadeSati.currentPhase}`);
  }

  return {
    chartUsed,
    birthTimeUnknown: timeUnknown,
    dasha,
    relevantHouses,
    planetsUsed: planetsUsed.slice(0, 9),
    transitsUsed: transitsUsed.slice(0, 5),
  };
}

export interface BuildAnswerTraceInput {
  chart: ChartResult | null;
  timeUnknown: boolean;
  intent: string;
  area: string;
  pillar: string | null;
  readingMethod: string;
  questionBankId: string | null;
  forProfileId: string;
  relation: string;
  rulesEvaluation: RulesEvaluationResult | null;
  rulesMode: RulesMode;
  llmVerdict: string;
  validationStages: AskTraceValidationStage[];
  autoFixes: string[];
  model: string;
  fallbackUsed: boolean;
  promptVersion?: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  firstChunkMs: number | null;
  totalLatencyMs: number;
  offTopic: boolean;
  offTopicReason: string | null;
  safetyIntercepted: boolean;
  safetyRedirect: boolean;
  safetyKind: string | null;
  redirectReason: string | null;
  triggerRule?: string | null;
  recordedAt?: string;
}

/**
 * Enforces the hard < 4 KB Firestore trace budget by progressively trimming matched rule arrays
 * and verbose reason strings without ever breaking JSON structure.
 */
export function enforceTraceByteBudget(trace: AskAnswerTrace): AskAnswerTrace {
  const cloned: AskAnswerTrace = structuredClone(trace);
  const byteSize = () => Buffer.byteLength(JSON.stringify(cloned), 'utf8');

  if (byteSize() < MAX_ANSWER_TRACE_BYTES) {
    return cloned;
  }

  // Pass 1: cap matched rules to top 12 and shorten conditionsFired/name
  cloned.rules.matched = cloned.rules.matched.slice(0, 12).map((r) => ({
    ...r,
    name: clip(r.name, 48),
    conditionsFired: clip(r.conditionsFired, 72),
  }));
  if (byteSize() < MAX_ANSWER_TRACE_BYTES) {
    return cloned;
  }

  // Pass 2: shorten validation reasons & trim planets/transits
  cloned.validation.stages = cloned.validation.stages.map((s) => ({
    ...s,
    reason: clip(s.reason, 80),
  }));
  cloned.validation.autoFixes = cloned.validation.autoFixes.slice(0, 6).map((f) => clip(f, 48));
  cloned.chartFacts.planetsUsed = cloned.chartFacts.planetsUsed.slice(0, 6);
  cloned.chartFacts.transitsUsed = cloned.chartFacts.transitsUsed.slice(0, 3);
  if (byteSize() < MAX_ANSWER_TRACE_BYTES) {
    return cloned;
  }

  // Pass 3: pop matched rules until strictly below 3900 bytes
  while (cloned.rules.matched.length > 0 && byteSize() >= MAX_ANSWER_TRACE_BYTES - 128) {
    cloned.rules.matched.pop();
  }
  return cloned;
}

export function buildCompactAnswerTrace(input: BuildAnswerTraceInput): AskAnswerTrace {
  const evalRes = input.rulesEvaluation;
  const matched: AskTraceMatchedRule[] = (evalRes?.matchedRules ?? [])
    .slice(0, 18)
    .map((m) => ({
      id: m.rule.id,
      name: deriveRuleName(m),
      school: m.rule.system === 'kp' ? 'KP' : 'Vedic',
      weight: m.rule.weight,
      conditionsFired: clip(m.matchedEvidence || m.rule.timingHint || 'Structured condition matched', 96),
      contribution: deriveContribution(m),
      polarity: m.rule.polarity,
    }));

  const hasVedic = matched.some((m) => m.school === 'Vedic');
  const hasKp = matched.some((m) => m.school === 'KP');
  const methodSchool: 'Vedic' | 'KP' | 'Vedic+KP' =
    hasVedic && hasKp ? 'Vedic+KP' : hasKp ? 'KP' : 'Vedic';

  const engineVerdict = mapEngineDirectionToVerdict(evalRes);
  const llmVerdict = clip(input.llmVerdict || '—', 32);
  const agreement = computeVerdictAgreement(engineVerdict, llmVerdict);

  const stages = input.validationStages.slice(0, 4).map((s) => ({
    ...s,
    reason: clip(s.reason, 120),
  }));
  const allPassed = stages.every((s) => s.passed);

  const costUsd = round4(Math.max(0, Number(input.costUsd) || 0));
  const costInr = round4(costUsd * USD_TO_INR_RATE);

  const trace: AskAnswerTrace = {
    version: ASK_TRACE_VERSION,
    recordedAt: input.recordedAt ?? new Date().toISOString(),
    chartFacts: extractCompactChartFacts({
      chart: input.chart,
      timeUnknown: input.timeUnknown,
      area: input.area,
    }),
    route: {
      intent: clip(input.intent || 'general', 40),
      area: clip(input.area || 'general', 40),
      pillar: input.pillar ? clip(input.pillar, 24) : null,
      method: methodSchool,
      readingMethod: clip(input.readingMethod || 'general', 40),
      questionBankId: input.questionBankId ? clip(input.questionBankId, 64) : null,
      forProfileId: clip(input.forProfileId || 'self', 64),
      relation: clip(input.relation || 'self', 24),
    },
    rules: {
      mode: input.rulesMode,
      totalEvaluated: evalRes?.totalActiveEvaluated ?? 0,
      matchedCount: evalRes?.activeMatchCount ?? 0,
      engineVerdict,
      llmVerdict,
      agreement,
      matched,
    },
    validation: {
      allPassed,
      stages,
      autoFixes: Array.from(new Set(input.autoFixes.filter(Boolean))).slice(0, 10),
    },
    generation: {
      model: clip(input.model || '—', 64),
      fallbackUsed: Boolean(input.fallbackUsed),
      promptVersion: clip(input.promptVersion || ASK_PROMPT_VERSION, 40),
      tokensIn: Math.max(0, Math.round(Number(input.tokensIn) || 0)),
      tokensOut: Math.max(0, Math.round(Number(input.tokensOut) || 0)),
      costUsd,
      costInr,
      firstChunkMs:
        typeof input.firstChunkMs === 'number' && Number.isFinite(input.firstChunkMs)
          ? Math.max(0, Math.round(input.firstChunkMs))
          : null,
      totalLatencyMs: Math.max(0, Math.round(Number(input.totalLatencyMs) || 0)),
    },
    safety: {
      offTopic: Boolean(input.offTopic),
      offTopicReason: input.offTopicReason ? clip(input.offTopicReason, 48) : null,
      safetyIntercepted: Boolean(input.safetyIntercepted),
      safetyRedirect: Boolean(input.safetyRedirect),
      safetyKind: input.safetyKind ? clip(input.safetyKind, 40) : null,
      redirectReason: input.redirectReason ? clip(input.redirectReason, 120) : null,
      ...(input.triggerRule ? {triggerRule: clip(input.triggerRule, 96)} : {}),
    },
  };

  return enforceTraceByteBudget(trace);
}

/**
 * Helper to build a compact trace for early safety/off-topic redirects (zero LLM generation).
 */
export function buildRedirectAnswerTrace(params: {
  forProfileId: string;
  relation: string;
  area?: string;
  offTopic: boolean;
  offTopicReason: string | null;
  safetyIntercepted: boolean;
  safetyRedirect: boolean;
  safetyKind: string | null;
  redirectReason: string | null;
  triggerRule?: string | null;
  model: string;
  totalLatencyMs: number;
  recordedAt?: string;
}): AskAnswerTrace {
  return buildCompactAnswerTrace({
    chart: null,
    timeUnknown: false,
    intent: params.safetyRedirect ? 'crisis' : 'out_of_scope',
    area: params.area ?? 'off_topic',
    pillar: null,
    readingMethod: 'redirect',
    questionBankId: null,
    forProfileId: params.forProfileId,
    relation: params.relation,
    rulesEvaluation: null,
    rulesMode: 'shadow',
    llmVerdict: params.safetyRedirect ? 'Safety redirect' : 'Off-topic',
    validationStages: [
      {
        stage: 'safety_scope',
        label: 'Safety & scope',
        passed: !params.safetyRedirect && !params.offTopic,
        reason: params.redirectReason || (params.safetyRedirect ? 'Safety care redirect' : 'Out-of-scope redirect'),
      },
      {
        stage: 'chart_grounding',
        label: 'Chart grounding',
        passed: true,
        reason: 'Skipped (redirect before chart generation)',
      },
      {
        stage: 'relevance_verdict',
        label: 'Relevance & verdict',
        passed: true,
        reason: 'Calm redirect template returned',
      },
      {
        stage: 'format_practical',
        label: 'Format & practical',
        passed: true,
        reason: 'No astrology claim emitted',
      },
    ],
    autoFixes: [],
    model: params.model,
    fallbackUsed: false,
    tokensIn: 0,
    tokensOut: 0,
    costUsd: 0,
    firstChunkMs: null,
    totalLatencyMs: params.totalLatencyMs,
    offTopic: params.offTopic,
    offTopicReason: params.offTopicReason,
    safetyIntercepted: params.safetyIntercepted,
    safetyRedirect: params.safetyRedirect,
    safetyKind: params.safetyKind,
    redirectReason: params.redirectReason,
    triggerRule: params.triggerRule ?? params.redirectReason,
    recordedAt: params.recordedAt,
  });
}
