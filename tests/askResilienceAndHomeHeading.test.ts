import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  buildUserAreaContextBundle,
  cleanAskQuestionToTopicLabel,
  generatePersonalizedDailyCopy,
  validateDailyCopyWithGenericGuard,
} from '../api/daily/personalization.ts';
import {
  callClaudeJson,
  isGeminiRateLimitError,
  runGeminiAstroJson,
} from '../api/guidance/guideVoice.ts';
import {
  AskGenerationError,
  resetAsksMemoryForTest,
  submitAskQuestion,
} from '../api/ask/service.ts';

const TEST_CHART_INPUT = {
  birthDate: '1992-07-18',
  birthTime: '09:45',
  timeConfidence: 'exact' as const,
  lat: 19.076,
  lng: 72.8777,
};
const FIXED_NOW = new Date('2026-12-08T07:30:00Z');

describe('Bug 2a: Home headings never leak raw Ask question text', () => {
  it('maps raw typo Ask questions to clean grammatical topic labels', () => {
    expect(cleanAskQuestionToTopicLabel('Indsmustries good for me to switch career?', 'dharma', 'en')).toBe(
      'your career switch'
    );
    expect(cleanAskQuestionToTopicLabel('In which industry/role should I search?', 'dharma', 'en')).toBe(
      'your career switch'
    );
    expect(
      cleanAskQuestionToTopicLabel('But should do job only or start a business by quitting the job', 'dharma', 'en')
    ).toBe('your job or business choice');
  });

  it('never puts raw Ask text into Home "Today for Career" headline and rejects raw-ask echoes', async () => {
    const rawTypoQuestion = 'Indsmustries good for me to switch career?';
    const ctx = buildUserAreaContextBundle({
      focus: 'dharma',
      language: 'en',
      openLoops: [],
      recentAsks: [{question: rawTypoQuestion, dateIst: '2026-12-08', pillar: 'dharma'}],
      recentMoments: [],
      recentMoves: [],
    });

    const out = await generatePersonalizedDailyCopy({
      userContext: ctx,
      engineFacts: {
        mahadashaLord: 'Saturn',
        mahadashaHousesRuled: [6, 7],
        antardashaLord: 'Mercury',
        antardashaHousesRuled: [2, 11],
        moonSign: 'Capricorn',
        moonNakshatra: 'Shravana',
        moonHouseFromNatalMoon: 12,
        moonHouseFromLagna: 10,
        lagnaSign: 'Leo',
        natalMoonSign: 'Aquarius',
        taraBalaQuality: 'supportive',
        chandrashtama: false,
        areaWindowRange: '12 Dec – 26 Dec',
        areaWindowStrength: 'supportive',
      },
      recent7DayLines: new Set(),
      dateSeedOffset: 5,
      geminiCallerOverride: async () => ({parsed: null, model: 'engine_deterministic'}),
    });

    expect(out.needsContext).toBe(false);
    expect(out.headline.toLowerCase()).not.toContain('indsmustries');
    expect(out.headline.toLowerCase()).not.toContain('good for me');
    expect(out.headline).not.toContain('?');
    expect(out.headline.toLowerCase()).toContain('career switch');

    // Generic guard also rejects a Claude candidate that leaks raw Ask text into headline
    const guardCheck = validateDailyCopyWithGenericGuard({
      candidate: {
        move: 'Draft three clear points for your career switch',
        doItem: 'Prep notes for career switch',
        avoidItem: 'Rushing your career switch unprepared',
        headline: 'Prepare well for indsmustries good for me',
        calmStep: 'Draft three clear points for your career switch',
      },
      focus: 'dharma',
      userTokens: ctx.userSpecificTokens,
      recent7DayLines: new Set(),
      language: 'en',
      rawAskQuestions: [rawTypoQuestion],
      recordMetric: false,
    });
    expect(guardCheck.valid).toBe(false);
    expect(guardCheck.reasons.some((r) => r.startsWith('raw_ask_heading'))).toBe(true);
  });
});

describe('Bug 2b: Claude Sonnet thinking/max_tokens resilience', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('sends thinking disabled with >=1600 max_tokens and retries with higher budget if thinking-only empty text occurs', async () => {
    const sentPayloads: Array<Record<string, unknown>> = [];
    let callCount = 0;

    globalThis.fetch = vi.fn(async (_url, init) => {
      callCount++;
      sentPayloads.push(JSON.parse(String(init?.body ?? '{}')));
      if (callCount === 1) {
        // Simulate stop_reason=max_tokens with thinking block only (empty text)
        return new Response(
          JSON.stringify({
            stop_reason: 'max_tokens',
            content: [{type: 'thinking', thinking: 'internal thoughts...'}],
            usage: {input_tokens: 100, output_tokens: 1600},
          }),
          {status: 200, headers: {'Content-Type': 'application/json'}}
        );
      }
      return new Response(
        JSON.stringify({
          stop_reason: 'end_turn',
          content: [{type: 'text', text: '{"practicalStep":"Shortlist two target fintech companies tonight."}'}],
          usage: {input_tokens: 100, output_tokens: 40},
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}}
      );
    }) as unknown as typeof fetch;

    const result = await callClaudeJson(
      'Return JSON only',
      'Give one practical step',
      'sk-ant-test-key',
      700,
      'claude-sonnet-5-5'
    );

    expect(callCount).toBe(2);
    expect(sentPayloads[0].max_tokens).toBeGreaterThanOrEqual(1600);
    expect(sentPayloads[0].thinking).toEqual({type: 'disabled'});
    expect(sentPayloads[1].max_tokens).toBeGreaterThanOrEqual(4096);
    expect((result.parsed as {practicalStep: string}).practicalStep).toContain('fintech');
  });

  it('falls back cleanly without thinking param if model returns HTTP 400 rejecting thinking', async () => {
    const sentPayloads: Array<Record<string, unknown>> = [];
    let callCount = 0;

    globalThis.fetch = vi.fn(async (_url, init) => {
      callCount++;
      sentPayloads.push(JSON.parse(String(init?.body ?? '{}')));
      if (callCount === 1) {
        return new Response('{"error":{"message":"thinking parameter is not supported for this model"}}', {
          status: 400,
        });
      }
      return new Response(
        JSON.stringify({
          stop_reason: 'end_turn',
          content: [{type: 'text', text: '{"practicalStep":"Write down your top two career criteria tonight."}'}],
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}}
      );
    }) as unknown as typeof fetch;

    const result = await callClaudeJson('Sys', 'Usr', 'sk-ant-test-key', 700, 'claude-haiku-5-5');
    expect(callCount).toBe(2);
    expect(sentPayloads[0].thinking).toEqual({type: 'disabled'});
    expect(sentPayloads[1].thinking).toBeUndefined();
    expect(sentPayloads[1].max_tokens).toBeGreaterThanOrEqual(3200);
    expect((result.parsed as {practicalStep: string}).practicalStep).toContain('career criteria');
  });
});

describe('Bug 3: Gemini 429 backoff -> retry once -> fast model -> friendly retry card', () => {
  beforeEach(() => {
    resetAsksMemoryForTest();
  });

  it('recognizes 429 / RESOURCE_EXHAUSTED errors cleanly', () => {
    expect(isGeminiRateLimitError(new Error('429 Too Many Requests'))).toBe(true);
    expect(isGeminiRateLimitError({status: 429, message: 'RESOURCE_EXHAUSTED'})).toBe(true);
    expect(isGeminiRateLimitError(new Error('Invalid JSON'))).toBe(false);
  });

  it('retries primary once on 429, then falls back to fast model (also retrying once on 429)', async () => {
    let primaryCalls = 0;
    let fastCalls = 0;

    const res = await runGeminiAstroJson({
      systemPrompt: 'sys',
      userPrompt: 'usr',
      rateLimitBackoffMs: 0,
      geminiCaller: async () => {
        primaryCalls++;
        throw new Error('429 RESOURCE_EXHAUSTED');
      },
      geminiFastCaller: async () => {
        fastCalls++;
        if (fastCalls === 1) {
          throw new Error('429 Too Many Requests');
        }
        return {
          parsed: {empathyLine: 'Steady progress ahead.', timingAnswer: 'Late Dec looks clearer.', basedOnLine: 'Based on your chart.'},
          model: 'gemini-fast-test',
        };
      },
    });

    expect(primaryCalls).toBe(2); // initial + 1 retry on 429
    expect(fastCalls).toBe(2); // fallback initial + 1 retry on 429
    expect(res.provider).toBe('gemini');
    expect(res.retriedWithFast).toBe(true);
    expect(res.model).toBe('gemini-fast-test');
  });

  it('returns friendly retryable AskGenerationError and charges 0 quota when both primary and fast 429', async () => {
    let primaryCalls = 0;
    let fastCalls = 0;
    let caught: unknown = null;

    try {
      await submitAskQuestion(
        {
          uid: 'qa_429_retry_card',
          question: 'When is a good time to buy a flat?',
          situation: 'money',
          language: 'en',
          chartInput: TEST_CHART_INPUT,
          now: FIXED_NOW,
        },
        {
          testingOpenReport: true,
          primaryIntentClassifier: async () => null,
          geminiAstroCaller: async () => {
            primaryCalls++;
            throw new Error('429 RESOURCE_EXHAUSTED');
          },
          geminiFastCaller: async () => {
            fastCalls++;
            throw new Error('429 RESOURCE_EXHAUSTED');
          },
          claudePracticalCaller: async () => ({
            parsed: {practicalStep: 'Compare two flat listings this weekend.'},
            model: 'claude-test',
          }),
        }
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AskGenerationError);
    expect((caught as AskGenerationError).statusCode).toBe(503);
    expect((caught as AskGenerationError).message).toContain("Couldn't prepare your answer");
    expect(primaryCalls).toBeGreaterThanOrEqual(2);
    expect(fastCalls).toBeGreaterThanOrEqual(2);
  });
});
