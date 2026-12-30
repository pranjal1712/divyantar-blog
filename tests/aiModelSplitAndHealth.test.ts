import fs from 'fs';
import path from 'path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ThinkingLevel} from '@google/genai';
import {
  DEFAULT_CLAUDE_FAST_MODEL,
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_GEMINI_FAST_MODEL,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_REPORT_MODEL,
  buildGeminiGenerationConfig,
  extractGeminiResponseText,
  getAiModelConfig,
  getGeminiFallbackModel,
  logAiModelUnavailableAlert,
  supportsGeminiTemperature,
} from '../api/ai/config.ts';
import {
  SELF_TEST_PRIMARY_TIMEOUT_MS,
  getLastAiSelfTestSnapshot,
  resetAiSelfTestSnapshotForTest,
  runAiStartupSelfTest,
} from '../api/ai/selfTest.ts';
import {
  GEMINI_FIRST_CHUNK_TIMEOUT_MS,
  callClaudeJson,
  parseJsonDefensively,
} from '../api/guidance/guideVoice.ts';
import {generateLongReportBackgroundNarrative} from '../api/reports/service.ts';
import {
  DEFAULT_AI_PRICING_ROWS,
  MAX_PLAN_OUTPUT_TOKENS,
  computeEstimatedInrCost,
  getAiCostSummary,
  recordAiUsage,
  resetAiUsageMemoryForTest,
} from '../api/ai/costControl.ts';
import {
  ASK_LLM_ERROR_MESSAGE,
  AskGenerationError,
  extractPartialAskSectionsFromJsonStream,
  listUserAsks,
  resetAsksMemoryForTest,
  submitAskQuestion,
} from '../api/ask/service.ts';
import {getLatencySummary, recordLatency} from '../api/ai/latency.ts';
import {
  getCachedChartByInputHash,
  resetChartCacheMemoryForTest,
  setCachedChartByInputHash,
} from '../api/chart/cache.ts';
import {
  purchaseBillingItemSimulated,
  resetBillingMemoryForTest,
} from '../api/billing/service.ts';
import {computeChart} from '../api/chart/engine.ts';
import {getTestingInsights} from '../api/console/insights.ts';
import {buildSeedContentBundle} from '../api/content/seedData.ts';
import {openOrGenerateDailyNote, resetDailyMemoryForTest} from '../api/daily/service.ts';
import {buildFallbackPackPlan, writeClarityPackPlan} from '../api/packs/planWriter.ts';
import {
  getOrCreateActiveDishaPlan,
  resetPlansMemoryForTest,
} from '../api/plans/service.ts';
import {
  getOrRebuildPersonalContext,
  resetCompassPersonalContextForTest,
} from '../api/personalContext/service.ts';

const ROOT_DIR = path.resolve(process.cwd());
const LITERAL_MODEL_ID_RE = /\b(?:claude-(?:sonnet|haiku|opus)-[0-9][a-z0-9._-]*|gemini-[0-9][a-z0-9._-]*)\b/gi;

function walkSourceFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const CHART_INPUT = {
  birthDate: '1992-07-18',
  birthTime: '08:45',
  timeConfidence: 'exact' as const,
  lat: 19.076,
  lng: 72.8777,
};

const FIXED_NOW = new Date('2026-12-01T08:00:00.000Z');

describe('P0 Model Split (Gemini Astro vs Claude Practical), Single Config Guard & AI Health Banner', () => {
  const envSnapshot = {
    GEMINI_MODEL: process.env.GEMINI_MODEL,
    GEMINI_FAST_MODEL: process.env.GEMINI_FAST_MODEL,
    CLAUDE_MODEL: process.env.CLAUDE_MODEL,
    CLAUDE_FAST_MODEL: process.env.CLAUDE_FAST_MODEL,
    ANTHROPIC_PLAN_MODEL: process.env.ANTHROPIC_PLAN_MODEL,
  };

  beforeEach(() => {
    resetAsksMemoryForTest();
    resetAiUsageMemoryForTest();
    resetDailyMemoryForTest();
    resetPlansMemoryForTest();
    resetCompassPersonalContextForTest();
    resetAiSelfTestSnapshotForTest();
    resetChartCacheMemoryForTest();
    resetBillingMemoryForTest();
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(envSnapshot)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('STATIC GUARD: zero literal Claude or Gemini model IDs exist anywhere in api/, src/, or server.ts outside api/ai/config.ts', () => {
    const files = [
      ...walkSourceFiles(path.join(ROOT_DIR, 'api')),
      ...walkSourceFiles(path.join(ROOT_DIR, 'src')),
      path.join(ROOT_DIR, 'server.ts'),
    ].filter((f) => fs.existsSync(f));

    const configPath = path.resolve(ROOT_DIR, 'api/ai/config.ts');
    const offenders: Array<{file: string; matches: string[]}> = [];

    for (const file of files) {
      if (path.resolve(file) === configPath) continue;
      const content = fs.readFileSync(file, 'utf8');
      const matches = content.match(LITERAL_MODEL_ID_RE);
      if (matches && matches.length > 0) {
        offenders.push({
          file: path.relative(ROOT_DIR, file),
          matches: Array.from(new Set(matches)),
        });
      }
    }

    expect(offenders, `Hardcoded model IDs found outside api/ai/config.ts: ${JSON.stringify(offenders)}`).toEqual([]);
  });

  it('provides single AI config defaults (fast Flash primary, Flash-Lite fallback, hydrogen reports-only), env var overrides, Gemini-4 temperature guard, and INR pricing', () => {
    delete process.env.GEMINI_MODEL;
    delete process.env.GEMINI_FAST_MODEL;
    delete process.env.GEMINI_REPORT_MODEL;
    delete process.env.CLAUDE_MODEL;
    delete process.env.CLAUDE_FAST_MODEL;
    delete process.env.ANTHROPIC_PLAN_MODEL;

    expect(DEFAULT_GEMINI_MODEL).toBe('gemini-3.5-flash');
    expect(DEFAULT_GEMINI_FAST_MODEL).toBe('gemini-3.1-flash-lite');
    expect(DEFAULT_GEMINI_REPORT_MODEL).toBe('gemini-4-hydrogen');
    expect(DEFAULT_CLAUDE_MODEL).toBe('claude-sonnet-5-5');
    expect(DEFAULT_CLAUDE_FAST_MODEL).toBe('claude-haiku-5-5');
    expect(GEMINI_FIRST_CHUNK_TIMEOUT_MS).toBe(15_000);
    expect(SELF_TEST_PRIMARY_TIMEOUT_MS).toBe(10_000);

    expect(getAiModelConfig()).toEqual({
      geminiModel: 'gemini-3.5-flash',
      geminiFastModel: 'gemini-3.1-flash-lite',
      geminiReportModel: 'gemini-4-hydrogen',
      claudeModel: 'claude-sonnet-5-5',
      claudeFastModel: 'claude-haiku-5-5',
    });

    // Fallback automatically picks the other fast Gemini model even if primary is overridden to flash-lite
    expect(getGeminiFallbackModel(DEFAULT_GEMINI_MODEL)).toBe(DEFAULT_GEMINI_FAST_MODEL);
    expect(getGeminiFallbackModel(DEFAULT_GEMINI_FAST_MODEL)).toBe(DEFAULT_GEMINI_MODEL);

    expect(supportsGeminiTemperature(DEFAULT_GEMINI_REPORT_MODEL)).toBe(false);
    expect(supportsGeminiTemperature(DEFAULT_GEMINI_MODEL)).toBe(true);
    expect(supportsGeminiTemperature(DEFAULT_GEMINI_FAST_MODEL)).toBe(true);

    // Env overrides
    process.env.GEMINI_MODEL = 'gemini-custom-astro';
    process.env.GEMINI_FAST_MODEL = 'gemini-custom-fast';
    process.env.GEMINI_REPORT_MODEL = 'gemini-custom-report';
    process.env.CLAUDE_MODEL = 'claude-custom-practical';
    process.env.CLAUDE_FAST_MODEL = 'claude-custom-haiku';
    expect(getAiModelConfig()).toEqual({
      geminiModel: 'gemini-custom-astro',
      geminiFastModel: 'gemini-custom-fast',
      geminiReportModel: 'gemini-custom-report',
      claudeModel: 'claude-custom-practical',
      claudeFastModel: 'claude-custom-haiku',
    });
    delete process.env.GEMINI_REPORT_MODEL;

    // INR pricing covers all default models
    const pricedModels = DEFAULT_AI_PRICING_ROWS.map((r) => r.model);
    expect(pricedModels).toContain(DEFAULT_GEMINI_MODEL);
    expect(pricedModels).toContain(DEFAULT_GEMINI_FAST_MODEL);
    expect(pricedModels).toContain(DEFAULT_GEMINI_REPORT_MODEL);
    expect(pricedModels).toContain(DEFAULT_CLAUDE_MODEL);
    expect(pricedModels).toContain(DEFAULT_CLAUDE_FAST_MODEL);
    expect(computeEstimatedInrCost(DEFAULT_CLAUDE_MODEL, 1000, 500, DEFAULT_AI_PRICING_ROWS)).toBeGreaterThan(0);
    expect(computeEstimatedInrCost(DEFAULT_CLAUDE_FAST_MODEL, 1000, 500, DEFAULT_AI_PRICING_ROWS)).toBeGreaterThan(0);
    expect(computeEstimatedInrCost(DEFAULT_GEMINI_MODEL, 1000, 500, DEFAULT_AI_PRICING_ROWS)).toBeGreaterThan(0);
    expect(computeEstimatedInrCost(DEFAULT_GEMINI_FAST_MODEL, 1000, 500, DEFAULT_AI_PRICING_ROWS)).toBeGreaterThan(0);
    expect(computeEstimatedInrCost(DEFAULT_GEMINI_REPORT_MODEL, 1000, 500, DEFAULT_AI_PRICING_ROWS)).toBeGreaterThan(0);
  });

  it('Ask executes Gemini (astro) and Claude (practical) in parallel, merges cleanly <=100 words, and keeps strict separation of responsibilities', async () => {
    const uid = 'u_split_parallel';
    const order: string[] = [];
    let astroSystem = '';
    let practicalSystem = '';
    let practicalUser = '';

    const res = await submitAskQuestion(
      {
        uid,
        question: 'When I will be able to change job?',
        situation: 'career',
        chartInput: CHART_INPUT,
        now: FIXED_NOW,
      },
      {
        testingOpenReport: true,
        geminiAstroCaller: async (sys) => {
          astroSystem = sys;
          order.push('gemini_start');
          await new Promise((r) => setTimeout(r, 15));
          order.push('gemini_end');
          return {
            model: DEFAULT_GEMINI_MODEL,
            parsed: {
              empathyLine: 'Wanting a clear window before changing jobs is completely natural.',
              timingAnswer:
                'Your stronger Career & Work windows run Feb–Apr 2027 and Aug–Oct 2027 (high confidence).',
              basedOnLine:
                'Based on your Moon sign, current life period, and 12-month Career & Work timing.',
              factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
            },
          };
        },
        claudePracticalCaller: async (sys, usr) => {
          practicalSystem = sys;
          practicalUser = usr;
          order.push('claude_start');
          await new Promise((r) => setTimeout(r, 10));
          order.push('claude_end');
          return {
            model: DEFAULT_CLAUDE_MODEL,
            parsed: {
              practicalStep:
                'Shortlist three target role profiles this week so you are ready before February opens.',
            },
          };
        },
      }
    );

    // Parallel execution: both started before either finished
    expect(order.slice(0, 2).sort()).toEqual(['claude_start', 'gemini_start']);

    // System prompt separation
    expect(astroSystem).toContain('Do NOT write or include a practical step');
    expect(practicalSystem).toContain('NEVER write, alter, or invent astrological facts');
    expect(practicalUser).toContain('questionBankIntent');
    expect(practicalUser).toContain('readOnlyTimingSummary');

    // Merged Ask shape
    expect(res.ask?.source).toBe('composed');
    expect(res.ask?.astroModel).toBe(DEFAULT_GEMINI_MODEL);
    expect(res.ask?.practicalModel).toBe(DEFAULT_CLAUDE_MODEL);
    expect(res.ask?.writerModel).toBe(`${DEFAULT_GEMINI_MODEL}+${DEFAULT_CLAUDE_MODEL}`);
    expect(res.ask?.answer?.empathyLine).toContain('clear window');
    expect(res.ask?.answer?.timingAnswer).toContain('Feb–Apr 2027');
    expect(res.ask?.answer?.onePracticalStep).toContain('Shortlist three target role profiles');
    expect(res.ask?.answer?.basedOnLine).toMatch(/^Based on/i);
    const totalWords = (res.ask?.answer?.conciseReply ?? '').trim().split(/\s+/).length;
    expect(totalWords).toBeLessThanOrEqual(100);
  });

  it('retries Gemini fast once on astro failure and retries Claude fast once on practical failure (never crossing providers)', async () => {
    const uid = 'u_split_retries';
    let gemPrimary = 0;
    let gemFast = 0;
    let claudePrimary = 0;
    let claudeFast = 0;

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await submitAskQuestion(
        {
          uid,
          question: 'How stable is my current job over the next 12 months?',
          situation: 'career',
          chartInput: CHART_INPUT,
          now: FIXED_NOW,
        },
        {
          testingOpenReport: true,
          geminiAstroCaller: async () => {
            gemPrimary++;
            throw new Error('Gemini HTTP 402 Your prepayment credits are depleted');
          },
          geminiFastCaller: async () => {
            gemFast++;
            return {
              model: DEFAULT_GEMINI_FAST_MODEL,
              parsed: {
                empathyLine: 'Checking stability for the next year gives you calm footing.',
                timingAnswer:
                  'Most of the next 12 months looks steady, with May–Jun 2027 as the careful stretch (high confidence).',
                basedOnLine:
                  'Based on your Moon sign, current life period, and 12-month Career & Work timing.',
                factIds: ['MOON_SIGN'],
              },
            };
          },
          claudePracticalCaller: async () => {
            claudePrimary++;
            throw new Error('Claude API returned HTTP 404: model not found');
          },
          claudeFastCaller: async () => {
            claudeFast++;
            return {
              model: DEFAULT_CLAUDE_FAST_MODEL,
              parsed: {
                practicalStep:
                  'Keep your key project outcomes documented monthly so your role stays resilient.',
              },
            };
          },
        }
      );

      expect(gemPrimary).toBe(1);
      expect(gemFast).toBe(1);
      expect(claudePrimary).toBe(1);
      expect(claudeFast).toBe(1);
      expect(res.ask?.astroModel).toBe(DEFAULT_GEMINI_FAST_MODEL);
      expect(res.ask?.practicalModel).toBe(DEFAULT_CLAUDE_FAST_MODEL);
      expect(res.ask?.answer?.onePracticalStep).toContain('documented monthly');
    } finally {
      errSpy.mockRestore();
    }
  });

  it('if ONLY practical layer fails (primary + fast), returns Gemini astro answer with a calm template practical step (practicalModel=null) and alerts /console/insights AI health', async () => {
    const uid = 'qa_u_practical_only_fail';
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const res = await submitAskQuestion(
        {
          uid,
          question: 'Job switch timings',
          situation: 'career',
          chartInput: CHART_INPUT,
          now: FIXED_NOW,
        },
        {
          testingOpenReport: true,
          geminiAstroCaller: async () => ({
            model: DEFAULT_GEMINI_MODEL,
            parsed: {
              empathyLine: 'Mapping out a job switch ahead of time keeps you steady.',
              timingAnswer: 'Best switch windows run Feb–Apr 2027 (moderate confidence).',
              basedOnLine: 'Based on your Moon sign, current life period, and 12-month Career & Work timing.',
              factIds: ['MOON_SIGN'],
            },
          }),
          claudePracticalCaller: async () => {
            throw new Error('Gemini fast API returned HTTP 404: model retired');
          },
          claudeFastCaller: async () => {
            throw new Error('Gemini fast retry API returned HTTP 404: model retired');
          },
        }
      );

      expect(res.ask).not.toBeNull();
      expect(res.ask?.source).toBe('gemini');
      expect(res.ask?.astroModel).toBe(DEFAULT_GEMINI_MODEL);
      expect(res.ask?.practicalModel).toBeNull();
      expect(res.ask?.answer?.timingAnswer).toContain('Feb–Apr 2027');
      // Calm deterministic template practical step renders so user still gets a full answer
      expect(res.ask?.answer?.onePracticalStep).toBeTruthy();
      expect((res.ask?.answer?.onePracticalStep ?? '').length).toBeGreaterThan(15);
      expect(res.ask?.answer?.oneThingToDo).toBe(res.ask?.answer?.onePracticalStep);

      // Gemini-only policy: alerts are logged under provider 'gemini' (zero Claude calls)
      const loggedLines = errSpy.mock.calls.map((c) => String(c[0]));
      expect(loggedLines.some((line) => line.startsWith('AI model unavailable: gemini '))).toBe(true);

      const {insights} = await getTestingInsights({}, FIXED_NOW);
      expect(insights.aiHealth).toBeDefined();
      expect(insights.aiHealth?.status).toBe('unavailable');
      expect(insights.aiHealth?.lastErrorAt).toBeTruthy();
      expect(insights.aiHealth?.providers.gemini.status).toBe('unavailable');
    } finally {
      errSpy.mockRestore();
    }
  });

  it('if Gemini astro fails (primary + fast), throws clean error with no canned answer, zero quota used, and flags Gemini in AI health', async () => {
    const uid = 'u_astro_fail';
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      await expect(
        submitAskQuestion(
          {
            uid,
            question: 'When I will be able to change job',
            situation: 'career',
            chartInput: CHART_INPUT,
            now: FIXED_NOW,
          },
          {
            testingOpenReport: true,
            geminiAstroCaller: async () => {
              throw new Error('Gemini API returned HTTP 402 Your prepayment credits are depleted');
            },
            geminiFastCaller: async () => {
              throw new Error('Gemini fast returned HTTP 402 Your prepayment credits are depleted');
            },
            claudePracticalCaller: async () => ({
              model: DEFAULT_CLAUDE_MODEL,
              parsed: {practicalStep: 'Update your resume highlights this week.'},
            }),
          }
        )
      ).rejects.toThrow(new AskGenerationError(ASK_LLM_ERROR_MESSAGE));

      expect(await listUserAsks(uid)).toHaveLength(0);

      const costSummary = await getAiCostSummary({now: FIXED_NOW});
      expect(costSummary.aiHealth?.status).toBe('unavailable');
      expect(costSummary.aiHealth?.providers.gemini.status).toBe('unavailable');
      expect(
        costSummary.aiHealth?.recentAlerts.some(
          (a) => a.alertLine === `AI model unavailable: gemini ${DEFAULT_GEMINI_MODEL} 402`
        )
      ).toBe(true);
    } finally {
      errSpy.mockRestore();
    }
  });

  it('enforces Gemini-only execution across Clarity Pack, 90-day timeline wording, and Daily Note, and renders AI health banner in ConsoleInsightsPage', async () => {
    const chart = computeChart({...CHART_INPUT, asOfDate: '2026-12-01'});
    const bundle = buildSeedContentBundle();

    // 1) Clarity Pack plan: Gemini-only (never calls Claude)
    let packClaudeCalls = 0;
    let packGeminiCalls = 0;
    const packInput = {
      situation: 'career' as const,
      situationLabel: 'Career & Work',
      userStatus: 'offer',
      contextPairs: [{question: 'Stage?', answer: 'Comparing roles', chip: 'Comparing'}],
      userNote: 'Need clear comparison',
      astroNotes: [{theme: 'Timing', text: 'Steady month ahead.', factIds: ['MOON_SIGN']}],
      chartFacts: chart.chartFacts,
      playbook: bundle.playbooks[0],
      tarotCard: bundle.tarot[0],
      bundle,
    };
    const validPlan = buildFallbackPackPlan(packInput);
    const packRes = await writeClarityPackPlan(packInput, {
      claudeCaller: async () => {
        packClaudeCalls++;
        return {parsed: validPlan, model: DEFAULT_CLAUDE_MODEL};
      },
      geminiCaller: async () => {
        packGeminiCalls++;
        return {parsed: validPlan, model: DEFAULT_GEMINI_FAST_MODEL};
      },
    });
    expect(packClaudeCalls).toBe(0);
    expect(packGeminiCalls).toBe(1);
    expect(packRes.writerProvider).toBe(DEFAULT_GEMINI_FAST_MODEL);

    // 2) 90-day timeline wording: Gemini ONLY (never calls Claude)
    let timelineClaudeCalls = 0;
    let timelineGeminiCalls = 0;
    const ctx = await getOrRebuildPersonalContext('u_timeline_split');
    await getOrCreateActiveDishaPlan({
      uid: 'u_timeline_split',
      personalContext: ctx,
      chart,
      now: FIXED_NOW,
      claudeCaller: async () => {
        timelineClaudeCalls++;
        return {parsed: {}, model: DEFAULT_CLAUDE_MODEL};
      },
      geminiCaller: async () => {
        timelineGeminiCalls++;
        return {
          parsed: {
            goal: 'Keep your career focus clear this week',
            actionTitles: [
              'List two priority role deliverables for this month',
              'Schedule one 20-minute review with a trusted peer',
            ],
            ifThenRule: 'If scope shifts mid-week, confirm priorities in writing before expanding hours.',
          },
          model: DEFAULT_GEMINI_MODEL,
        };
      },
    });
    expect(timelineClaudeCalls).toBe(0);
    expect(timelineGeminiCalls).toBe(1);

    // 3) Daily Note: Gemini writes timing note, Claude writes practical action
    let dailyClaudeActionCalls = 0;
    const dailyRes = await openOrGenerateDailyNote(
      {
        uid: 'u_daily_split',
        situation: 'career',
        chartInput: CHART_INPUT,
        now: FIXED_NOW,
      },
      {
        geminiCaller: async () => ({
          model: DEFAULT_GEMINI_MODEL,
          payload: {
            title: 'Steady footing for careful work',
            body: [
              'Today supports calm review over rushed calls.',
              'Keep your attention on verifiable details.',
            ],
            action: 'Draft a quick note.',
            reflectionQuestion: 'Which single task deserves your calmest hour today?',
            factIds: ['MOON_SIGN'],
          },
        }),
        claudeActionCaller: async () => {
          dailyClaudeActionCalls++;
          return {
            model: DEFAULT_CLAUDE_FAST_MODEL,
            parsed: {
              action: 'Before 5 PM today, list your top 2 deliverables for the week on one page.',
            },
          };
        },
      }
    );
    expect(dailyClaudeActionCalls).toBe(1);
    expect(dailyRes.note.model).toBe(DEFAULT_GEMINI_MODEL);
    expect(dailyRes.note.actionWriterModel).toBe(DEFAULT_CLAUDE_FAST_MODEL);
    expect(dailyRes.note.action).toContain('top 2 deliverables');

    // 4) ConsoleInsightsPage contains the AI health banner UI
    const insightsUi = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/screens/ConsoleInsightsPage.tsx'),
      'utf8'
    );
    expect(insightsUi).toContain('data-testid="ai-health-banner"');
    expect(insightsUi).toContain('AI health');
    expect(insightsUi).toContain('Last error:');
  });

  it('omits deprecated temperature/top_p/top_k from all Claude requests while keeping max_tokens, and configures Gemini thinkingLevel + raised maxOutputTokens + empty-text retry', async () => {
    // 1) Claude request body inspection: zero temperature, top_p, or top_k; keeps max_tokens
    const capturedBodies: Record<string, unknown>[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      if (typeof init?.body === 'string') {
        capturedBodies.push(JSON.parse(init.body) as Record<string, unknown>);
      }
      return new Response(
        JSON.stringify({
          content: [{type: 'text', text: '{"practicalStep":"Confirm role scope in writing."}'}],
          usage: {input_tokens: 40, output_tokens: 18},
        }),
        {status: 200, headers: {'content-type': 'application/json'}}
      );
    });

    try {
      await callClaudeJson('System', 'User', 'test-key', 320, DEFAULT_CLAUDE_MODEL);
      await callClaudeJson('System', 'User', 'test-key', 200, DEFAULT_CLAUDE_FAST_MODEL);
    } finally {
      fetchSpy.mockRestore();
    }

    expect(capturedBodies).toHaveLength(2);
    for (const body of capturedBodies) {
      expect(body).not.toHaveProperty('temperature');
      expect(body).not.toHaveProperty('top_p');
      expect(body).not.toHaveProperty('top_k');
      expect(typeof body.max_tokens).toBe('number');
    }
    expect(capturedBodies[0].model).toBe(DEFAULT_CLAUDE_MODEL);
    expect(Number(capturedBodies[0].max_tokens)).toBeGreaterThanOrEqual(1600);
    expect(capturedBodies[0].thinking).toEqual({type: 'disabled'});
    expect(capturedBodies[1].model).toBe(DEFAULT_CLAUDE_FAST_MODEL);
    expect(Number(capturedBodies[1].max_tokens)).toBeGreaterThanOrEqual(1600);
    expect(capturedBodies[1].thinking).toEqual({type: 'disabled'});

    // 2) Gemini Flash primary & Gemini 4 report model thinking config: ThinkingLevel.LOW, raised elaborate cap
    const gPrimaryCfg = buildGeminiGenerationConfig(DEFAULT_GEMINI_MODEL, {
      systemInstruction: 'Astro only',
      responseMimeType: 'application/json',
      maxOutputTokens: 1600,
    });
    expect(gPrimaryCfg.thinkingConfig).toEqual({thinkingLevel: ThinkingLevel.LOW});
    expect(Number(gPrimaryCfg.maxOutputTokens)).toBeGreaterThanOrEqual(1800);
    expect(Number(gPrimaryCfg.maxOutputTokens)).toBeLessThanOrEqual(2600);

    const g4Cfg = buildGeminiGenerationConfig(DEFAULT_GEMINI_REPORT_MODEL, {
      systemInstruction: 'Long report only',
      responseMimeType: 'application/json',
      maxOutputTokens: 900,
    });
    expect(g4Cfg.thinkingConfig).toEqual({thinkingLevel: ThinkingLevel.LOW});
    expect(Number(g4Cfg.maxOutputTokens)).toBeGreaterThanOrEqual(1800);
    expect(Number(g4Cfg.maxOutputTokens)).toBeLessThanOrEqual(2600);
    expect(g4Cfg).not.toHaveProperty('temperature');
    expect(g4Cfg).not.toHaveProperty('topP');
    expect(g4Cfg).not.toHaveProperty('topK');

    // 3) Gemini Flash-Lite config: ThinkingLevel.MINIMAL + raised elaborate output ceiling
    const gFastCfg = buildGeminiGenerationConfig(DEFAULT_GEMINI_FAST_MODEL, {
      responseMimeType: 'application/json',
      maxOutputTokens: 1600,
    });
    expect(gFastCfg.thinkingConfig).toEqual({thinkingLevel: ThinkingLevel.MINIMAL});
    expect(Number(gFastCfg.maxOutputTokens)).toBeGreaterThanOrEqual(1800);
    expect(Number(gFastCfg.maxOutputTokens)).toBeLessThanOrEqual(2600);

    // 4) Empty text from Gemini throws a descriptive error so callers retry GEMINI_FAST_MODEL
    expect(() =>
      extractGeminiResponseText(
        {
          text: '',
          candidates: [{finishReason: 'MAX_TOKENS', content: {parts: [{thought: true, text: 'thinking...'}]}}],
          usageMetadata: {thoughtsTokenCount: 500},
        },
        DEFAULT_GEMINI_MODEL,
        'Gemini Ask'
      )
    ).toThrow(/returned empty text/i);
  });

  it('startup AI self-test probes fast primary + fallback with 10s timeout, reports hydrogen as reports-only (never marking allOk false), and background reports fall back to fast Flash', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const probed: Array<{model: string; timeoutMs?: number}> = [];

    try {
      // Case A: primary & fast succeed, hydrogen (reports-only) times out -> allOk stays TRUE!
      const snapOk = await runAiStartupSelfTest({
        probe: async (_provider, model, timeoutMs) => {
          probed.push({model, timeoutMs});
          if (model === DEFAULT_GEMINI_REPORT_MODEL) {
            throw new Error('Gemini self-test timed out after 10000ms');
          }
          return {text: '{"ok":true}'};
        },
      });

      expect(probed.map((p) => p.model)).toEqual([
        DEFAULT_GEMINI_MODEL,
        DEFAULT_GEMINI_FAST_MODEL,
        DEFAULT_GEMINI_REPORT_MODEL,
      ]);
      expect(probed.every((p) => p.timeoutMs === 10_000)).toBe(true);
      expect(snapOk.allOk).toBe(true);
      const reportRow = snapOk.results.find((r) => r.model === DEFAULT_GEMINI_REPORT_MODEL);
      expect(reportRow?.role).toBe('reports-only');
      expect(reportRow?.status).toBe('reports-only');
      expect(getLastAiSelfTestSnapshot().ranAt).toBe(snapOk.ranAt);

      // Case B: fast fallback fails -> allOk becomes false
      const snapFail = await runAiStartupSelfTest({
        probe: async (_provider, model) => {
          if (model === DEFAULT_GEMINI_FAST_MODEL) {
            throw new Error('HTTP 400 simulated failure');
          }
          return {text: '{"ok":true}'};
        },
      });
      expect(snapFail.allOk).toBe(false);
      expect(
        errSpy.mock.calls.some((c) =>
          String(c[0]).startsWith(`AI self-test failed: gemini ${DEFAULT_GEMINI_FAST_MODEL}`)
        )
      ).toBe(true);

      // Case C: Long report background narrative falls back cleanly from hydrogen to fast Flash
      const reportNarrative = await generateLongReportBackgroundNarrative(
        {
          kind: 'yearly',
          profileName: 'Ankit',
          periodLabel: '2027',
          language: 'en',
          summaryContext: 'Best window opens in May 2027.',
        },
        {
          geminiCaller: async () => {
            throw new Error('hydrogen timed out');
          },
          geminiFastCaller: async () => ({
            model: DEFAULT_GEMINI_MODEL,
            parsed: {
              reflection: 'May to July 2027 supports calm career momentum.',
              goals: ['Close key priorities in May 2027'],
            },
          }),
        }
      );
      expect(reportNarrative?.model).toBe(DEFAULT_GEMINI_MODEL);
      expect(reportNarrative?.reflection).toContain('May to July 2027');
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  it('retries Claude once with higher max_tokens on stop_reason=max_tokens, parses defensively, and excludes JSON truncation from AI health unavailable alerts', async () => {
    expect(MAX_PLAN_OUTPUT_TOKENS).toBeGreaterThanOrEqual(2400);

    // 1) Defensive JSON parsing (fenced, prose-wrapped, trailing comma)
    expect(
      parseJsonDefensively('Here is your compact JSON:\n```json\n{"headline":"Steady week",}\n```')
    ).toEqual({headline: 'Steady week'});

    // 2) stop_reason === 'max_tokens' retries once with a higher max_tokens limit
    const seenLimits: number[] = [];
    let callCount = 0;
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      callCount++;
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as {max_tokens?: number};
      seenLimits.push(Number(parsedBody.max_tokens));
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            stop_reason: 'max_tokens',
            content: [{type: 'text', text: '{"headline":"Cut off mid string'}],
            usage: {input_tokens: 120, output_tokens: 1200},
          }),
          {status: 200, headers: {'content-type': 'application/json'}}
        );
      }
      return new Response(
        JSON.stringify({
          stop_reason: 'end_turn',
          content: [{type: 'text', text: '{"headline":"Complete compact plan"}'}],
          usage: {input_tokens: 130, output_tokens: 420},
        }),
        {status: 200, headers: {'content-type': 'application/json'}}
      );
    });

    try {
      const res = await callClaudeJson('System', 'User', 'test-key', 2000, DEFAULT_CLAUDE_MODEL);
      expect(res.parsed).toEqual({headline: 'Complete compact plan'});
      expect(seenLimits).toHaveLength(2);
      expect(seenLimits[1]).toBeGreaterThan(seenLimits[0]);
    } finally {
      fetchSpy.mockRestore();
      warnSpy.mockRestore();
    }

    // 3) JSON truncation error is NOT treated as 'model unavailable' in logs or AI health banner
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy2 = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const alert = logAiModelUnavailableAlert(
        'claude',
        DEFAULT_CLAUDE_MODEL,
        new SyntaxError('Unterminated string in JSON at position 1555')
      );
      expect(alert.unavailable).toBe(false);
      expect(alert.isResponseSizeError).toBe(true);
      expect(errSpy).not.toHaveBeenCalled();

      await recordAiUsage({
        provider: 'claude',
        model: DEFAULT_CLAUDE_MODEL,
        feature: 'clarity_pack_plan',
        inputTokens: 0,
        outputTokens: 0,
        isError: true,
        errorMessage: alert.rawMessage,
        errorStatus: alert.status,
        alertLine: alert.alertLine,
        unavailable: alert.unavailable,
        now: FIXED_NOW,
      });

      const summary = await getAiCostSummary({now: FIXED_NOW});
      expect(summary.aiHealth.status).toBe('healthy');
      expect(summary.aiHealth.providers.claude.status).toBe('ok');
      expect(summary.aiHealth.recentAlerts).toHaveLength(0);
    } finally {
      errSpy.mockRestore();
      warnSpy2.mockRestore();
    }
  });

  it('extracts partial streaming JSON sections cleanly, caches charts by inputHash in memory, tracks signin/first-chunk latency, and makes Beta Pay idempotent with non-empty message', async () => {
    // 1) Partial JSON streaming extractor parses incomplete JSON strings into readable sections
    const partialJson =
      '{"empathyLine":"Career switch timing is clear.","timingAnswer":"Feb-Apr 2027 opens your best window.","chartReading":"Saturn supports your 10th house';
    const sections = extractPartialAskSectionsFromJsonStream(partialJson);
    expect(sections.empathyLine).toContain('Career switch timing is clear.');
    expect(sections.timingAnswer).toContain('Feb-Apr 2027');
    expect(sections.chartReading).toContain('Saturn supports your 10th house');

    // 2) Chart memory cache by inputHash returns instant hit
    const computed = computeChart({...CHART_INPUT, asOfDate: '2026-12-01'});
    expect(getCachedChartByInputHash(computed.inputHash)).toBeNull();
    setCachedChartByInputHash(computed.inputHash, computed);
    expect(getCachedChartByInputHash(computed.inputHash)?.inputHash).toBe(computed.inputHash);

    // 3) Latency tracker exposes signin and ask_first_chunk metrics
    recordLatency('signin', 42);
    recordLatency('ask_first_chunk', 1800);
    const lat = getLatencySummary();
    expect(lat.signin.count).toBeGreaterThanOrEqual(1);
    expect(lat.ask_first_chunk.count).toBeGreaterThanOrEqual(1);

    // 4) Beta Pay unlock is idempotent for subscriptions/reports and always returns a non-empty message
    const firstUnlock = await purchaseBillingItemSimulated({
      uid: 'qa_pay_idem',
      itemKey: 'report_yearly',
      now: FIXED_NOW,
    });
    expect(firstUnlock.alreadyUnlocked).toBe(false);
    expect(firstUnlock.message.trim().length).toBeGreaterThan(5);
    expect(firstUnlock.state.unlockedReports.yearly).toBe(true);

    const repeatUnlock = await purchaseBillingItemSimulated({
      uid: 'qa_pay_idem',
      itemKey: 'report_yearly',
      now: FIXED_NOW,
    });
    expect(repeatUnlock.alreadyUnlocked).toBe(true);
    expect(repeatUnlock.message.trim().length).toBeGreaterThan(5);
    expect(repeatUnlock.state.purchases).toHaveLength(1);
  });
});


