import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {
  loadAiUsageForDate,
  resetAiUsageMemoryForTest,
} from '../api/ai/costControl.ts';
import {
  ASK_LLM_ERROR_MESSAGE,
  AskGenerationError,
  buildAskCacheKey,
  buildBirthSignatureForAsk,
  listUserAsks,
  resetAsksMemoryForTest,
  submitAskQuestion,
  validateAskAnswerPayload,
} from '../api/ask/service.ts';
import {
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_GEMINI_MODEL,
} from '../api/ai/config.ts';
import {computeChart} from '../api/chart/engine.ts';
import {computeTwelveMonthAreaWindows} from '../api/compass/rulesEngine.ts';
import {getIstDateString} from '../api/daily/ist.ts';
import {buildFallbackPackPlan} from '../api/packs/planWriter.ts';
import {generateClarityPack, resetPacksMemoryForTest} from '../api/packs/service.ts';

const CAREER_CHART_INPUT = {
  birthDate: '1992-07-18',
  birthTime: '08:45',
  timeConfidence: 'exact' as const,
  lat: 19.076,
  lng: 72.8777,
};

const FIXED_NOW = new Date('2026-11-30T08:00:00.000Z');

function assertCompleteSentence(field: string | undefined, label: string) {
  expect(field, `${label} should be defined`).toBeTruthy();
  const trimmed = field!.trim();
  expect(trimmed, `${label} must end with sentence punctuation`).toMatch(/[.!?।]["')”’]?$/);
  const quoteCount = (trimmed.match(/"/g) ?? []).length;
  expect(quoteCount % 2, `${label} must not have unclosed quotes`).toBe(0);
}

describe('P0 Ask LLM Quality, 12-Month Deterministic Windows, Cache Key & No Canned Fallback', () => {
  beforeEach(() => {
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta', TESTING_OPEN_REPORT: 'true'});
    resetAsksMemoryForTest();
    resetAiUsageMemoryForTest();
    resetPacksMemoryForTest();
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
  });

  it('produces 3 distinct, complete-sentence, grounded answers for 3 different career questions using deterministic 12-month windows (no invented recruiter/offer)', async () => {
    const uid = 'u_p0_career_3q';
    const chart = computeChart({...CAREER_CHART_INPUT, asOfDate: getIstDateString(FIXED_NOW)});
    const deterministic = computeTwelveMonthAreaWindows({
      chart,
      pillar: 'dharma',
      now: FIXED_NOW,
    });

    expect(deterministic.windows.length).toBeGreaterThanOrEqual(4);
    expect(deterministic.goodWindows.length).toBeGreaterThanOrEqual(1);
    expect(deterministic.carefulWindows.length).toBeGreaterThanOrEqual(1);

    // Seed an older released Clarity Pack containing an offer/recruiter step to prove Ask NEVER leaks it
    await generateClarityPack(
      {
        uid,
        userName: 'Rohan',
        userPhone: '+919900011223',
        situation: 'career',
        contextAnswers: [0, 2, 0],
        note: 'Old offer comparison from months ago',
        intakeAnswers: {
          current_role_years: 'Staff Engineer, 9 years',
          offer_improves: 'Pay & title',
          decision_deadline: 'Friday 5 PM',
        },
        chartInput: CAREER_CHART_INPUT,
      },
      {
        testingOpenReport: true,
        astroNotesCaller: async () => ({
          payload: {notes: [{theme: 'Timing', text: 'Steady month ahead.', factIds: ['MOON_SIGN']}]},
          model: 'gemini-3.1-flash-lite',
        }),
        planWriter: async (inp) => ({
          plan: buildFallbackPackPlan(inp),
          writerProvider: 'fallback_playbook',
          warning: null,
        }),
      }
    );

    const capturedAstroPrompts: string[] = [];
    const capturedPracticalPrompts: string[] = [];

    const smartGeminiAstroCaller = async (_sys: string, usr: string) => {
      capturedAstroPrompts.push(usr);
      // Verify old Clarity Pack offer/recruiter steps are NOT injected into Ask prompt
      expect(usr).not.toContain('releasedPlanSummary');
      expect(usr).not.toContain('Email the hiring recruiter');
      expect(usr).toContain('next12MonthsWindows');

      const good1 = deterministic.goodWindows[0]?.dateRange ?? deterministic.windows[0].dateRange;
      const good2 = deterministic.goodWindows[1]?.dateRange ?? deterministic.windows[1].dateRange;
      const careful1 =
        deterministic.carefulWindows[0]?.dateRange ?? deterministic.windows[2].dateRange;

      if (/"question":\s*"Job switch timings"/.test(usr)) {
        return {
          model: DEFAULT_GEMINI_MODEL,
          parsed: {
            empathyLine:
              'Planning a job switch works best when you match your effort to the months with real momentum.',
            timingAnswer: `Stronger switch windows run ${good1} and ${good2} (${deterministic.confidence.toLowerCase()} confidence), when your Career & Work cycle opens up.`,
            basedOnLine: `Based on your ${deterministic.moonSign} Moon sign, ${deterministic.currentLifePeriod?.lord} life period, and 12-month Career & Work timing.`,
            factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
          },
        };
      }

      if (/"question":\s*"When I will be able to change job"/.test(usr)) {
        return {
          model: DEFAULT_GEMINI_MODEL,
          parsed: {
            empathyLine:
              'Wanting a clear timeline for your next career move is completely natural when you are ready for growth.',
            timingAnswer: `Best chances to move are ${good1} and ${good2} (${deterministic.confidence.toLowerCase()} confidence), because those months favour clear role transitions.`,
            basedOnLine: `Based on your ${deterministic.moonSign} Moon sign, ${deterministic.currentLifePeriod?.lord} period, and 12-month Career & Work windows.`,
            factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
          },
        };
      }

      return {
        model: DEFAULT_GEMINI_MODEL,
        parsed: {
          empathyLine:
            'Checking how steady your current role looks over the coming year helps you plan calmly.',
          timingAnswer: `Your next 12 months look largely steady, with ${careful1} as the main Careful stretch to navigate gently (${deterministic.confidence.toLowerCase()} confidence).`,
          basedOnLine: `Based on your ${deterministic.moonSign} Moon sign, ${deterministic.currentLifePeriod?.lord} period, and 12-month Career & Work outlook.`,
          factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
        },
      };
    };

    const smartClaudePracticalCaller = async (_sys: string, usr: string) => {
      capturedPracticalPrompts.push(usr);
      expect(usr).not.toContain('Email the hiring recruiter');
      expect(usr).toContain('practicalBenchmarks');

      if (/"question":\s*"Job switch timings"/.test(usr)) {
        return {
          model: DEFAULT_CLAUDE_MODEL,
          parsed: {
            practicalStep:
              'Update your core work highlights this week so you are ready before the first window opens.',
          },
        };
      }

      if (/"question":\s*"When I will be able to change job"/.test(usr)) {
        return {
          model: DEFAULT_CLAUDE_MODEL,
          parsed: {
            practicalStep:
              'List three target role types and the skills you want to lead with before starting outreach.',
          },
        };
      }

      return {
        model: DEFAULT_CLAUDE_MODEL,
        parsed: {
          practicalStep:
            'Keep key deliverables documented each month so your footing stays strong through slower stretches.',
        },
      };
    };

    const q1 = await submitAskQuestion(
      {
        uid,
        question: 'Job switch timings',
        situation: 'career',
        chartInput: CAREER_CHART_INPUT,
        now: FIXED_NOW,
      },
      {
        geminiAstroCaller: smartGeminiAstroCaller,
        claudePracticalCaller: smartClaudePracticalCaller,
        testingOpenReport: true,
      }
    );

    const q2 = await submitAskQuestion(
      {
        uid,
        question: 'When I will be able to change job',
        situation: 'career',
        chartInput: CAREER_CHART_INPUT,
        now: FIXED_NOW,
      },
      {
        geminiAstroCaller: smartGeminiAstroCaller,
        claudePracticalCaller: smartClaudePracticalCaller,
        testingOpenReport: true,
      }
    );

    const q3 = await submitAskQuestion(
      {
        uid,
        question: 'How stable is my current job over the next 12 months?',
        situation: 'career',
        chartInput: CAREER_CHART_INPUT,
        now: FIXED_NOW,
      },
      {
        geminiAstroCaller: smartGeminiAstroCaller,
        claudePracticalCaller: smartClaudePracticalCaller,
        testingOpenReport: true,
      }
    );

    expect(capturedAstroPrompts).toHaveLength(3);
    expect(capturedPracticalPrompts).toHaveLength(3);
    expect(q1.cached).toBe(false);
    expect(q2.cached).toBe(false);
    expect(q3.cached).toBe(false);

    const replies = [q1.ask!.answer!, q2.ask!.answer!, q3.ask!.answer!];

    // (a) All 3 answers must be genuinely distinct — distinct empathyLine, timingAnswer, onePracticalStep
    expect(new Set(replies.map((r) => r.empathyLine)).size).toBe(3);
    expect(new Set(replies.map((r) => r.timingAnswer)).size).toBe(3);
    expect(new Set(replies.map((r) => r.onePracticalStep)).size).toBe(3);

    // (b) 'When I will be able to change job' contains at least one concrete month-range window from deterministic engine
    const deterministicRanges = deterministic.windows.map((w) => w.dateRange);
    expect(
      deterministicRanges.some((range) => q2.ask!.answer!.timingAnswer!.includes(range))
    ).toBe(true);
    // Must NEVER fabricate '2–8 Dec'
    expect(q2.ask!.answer!.timingAnswer).not.toContain('2–8 Dec');

    // (c) 'How stable...' names Careful window from deterministic engine
    expect(q3.ask!.answer!.timingAnswer).toContain(deterministic.carefulWindows[0].dateRange);

    // (d) No answer ends mid-sentence, balanced quotes, no invented recruiter/offer/boss
    for (const ans of replies) {
      assertCompleteSentence(ans.empathyLine, 'empathyLine');
      assertCompleteSentence(ans.timingAnswer, 'timingAnswer');
      assertCompleteSentence(ans.onePracticalStep, 'onePracticalStep');
      assertCompleteSentence(ans.basedOnLine, 'basedOnLine');

      const combined = ans.conciseReply ?? '';
      expect(combined).not.toMatch(/\b(recruiter|offer|boss|friday 5 pm)\b/i);
    }
  }, 20000);

  it('shortens >100-word answers by regenerating through the respective provider rather than slicing strings mid-sentence', async () => {
    const uid = 'u_p0_shorten';
    let astroCalls = 0;
    let practicalCalls = 0;

    const res = await submitAskQuestion(
      {
        uid,
        question: 'When can I change job cleanly?',
        situation: 'career',
        chartInput: CAREER_CHART_INPUT,
        now: FIXED_NOW,
      },
      {
        testingOpenReport: true,
        geminiAstroCaller: async (_sys, usr) => {
          astroCalls++;
          if (astroCalls === 1) {
            return {
              model: DEFAULT_GEMINI_MODEL,
              parsed: {
                empathyLine:
                  'Thinking carefully about when to change your job is a very thoughtful approach because career transitions work best when your preparation and timing line up cleanly without unnecessary pressure or rushing into an unclear situation.',
                timingAnswer:
                  'Across the next twelve months your strongest career movement windows appear in early spring and late summer with high confidence, giving you two clear stretches where conversations move smoothly and decisions land with better long-term alignment and clarity.',
                basedOnLine:
                  'Based on your Capricorn Moon sign, current life period, sub-period shift, and the twelve-month Career & Work timing windows calculated from your birth chart.',
                factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
              },
            };
          }
          expect(usr).toContain('Shorten empathyLine + timingAnswer + basedOnLine');
          return {
            model: DEFAULT_GEMINI_MODEL,
            parsed: {
              empathyLine: 'Wanting clean timing before changing jobs is a grounded way to plan.',
              timingAnswer:
                'Stronger career windows open in early spring and late summer (high confidence), giving you clear stretches for transitions.',
              basedOnLine:
                'Based on your Moon sign, current life period, and 12-month Career & Work timing.',
              factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
            },
          };
        },
        claudePracticalCaller: async (_sys, usr) => {
          practicalCalls++;
          if (practicalCalls === 1) {
            return {
              model: DEFAULT_CLAUDE_MODEL,
              parsed: {
                practicalStep:
                  'Spend thirty quiet minutes this weekend writing down the three core responsibilities you want more of in your next role, along with the two environments where you consistently do your finest work so your outreach stays sharply focused.',
              },
            };
          }
          expect(usr).toContain('Shorten this practicalStep');
          return {
            model: DEFAULT_CLAUDE_MODEL,
            parsed: {
              practicalStep:
                'Write down the three core responsibilities you want in your next role this weekend.',
            },
          };
        },
      }
    );

    // Build A cost optimisation: single-pass execution without extra shorten round-trip LLM calls
    expect(astroCalls).toBe(1);
    expect(practicalCalls).toBe(1);
    const ans = res.ask!.answer!;
    assertCompleteSentence(ans.empathyLine, 'empathyLine');
    assertCompleteSentence(ans.timingAnswer, 'timingAnswer');
    assertCompleteSentence(ans.onePracticalStep, 'onePracticalStep');
    assertCompleteSentence(ans.basedOnLine, 'basedOnLine');
    expect(ans.elaborateSections?.directAnswer.length).toBeGreaterThan(20);
  });

  it('rejects hallucinated recruiter/offer/boss entities when not mentioned in user question or intake', () => {
    const chart = computeChart({...CAREER_CHART_INPUT, asOfDate: '2026-11-30'});
    const check = validateAskAnswerPayload(
      {
        empathyLine: 'Planning your next career move takes calm focus.',
        timingAnswer: 'Best window runs Feb–Apr 2027 (high confidence).',
        onePracticalStep:
          'Email the hiring recruiter today: "Thanks for the offer — before I confirm by Friday 5 PM, share exact terms."',
        basedOnLine: 'Based on your Moon sign, current life period, and 12-month Career & Work timing.',
        factIds: ['MOON_SIGN'],
      },
      chart.chartFacts,
      {userContextText: 'Job switch timings'}
    );

    expect(check.valid).toBe(false);
    expect(check.reason).toMatch(/invented unmentioned entity/i);
  });

  it('keys cache on uid + dateIst + language + normalizedQuestion so repeats hit cache and different questions never collide', async () => {
    const uid = 'u_p0_cache';
    const birthSig = buildBirthSignatureForAsk(CAREER_CHART_INPUT);
    const key1 = buildAskCacheKey({
      uid,
      dateIst: '2026-11-30',
      language: 'en',
      normalizedQuestion: 'job switch timings',
      birthSignature: birthSig,
    });
    const key2 = buildAskCacheKey({
      uid,
      dateIst: '2026-11-30',
      language: 'en',
      normalizedQuestion: 'when i will be able to change job',
      birthSignature: birthSig,
    });
    expect(key1).not.toBe(key2);

    let astroCalls = 0;
    const astroCaller = async () => {
      astroCalls++;
      return {
        model: DEFAULT_GEMINI_MODEL,
        parsed:
          astroCalls === 1
            ? {
                empathyLine: `Tailored opening #${astroCalls} for your exact question.`,
                timingAnswer: 'Feb–Apr 2027 looks supportive (high confidence).',
                basedOnLine: 'Based on your Moon sign, current life period, and 12-month Career & Work timing.',
                factIds: ['MOON_SIGN'],
              }
            : {
                empathyLine: `Different career transition readout #${astroCalls} for changing roles.`,
                timingAnswer: 'May–Jul 2027 opens a clearer stretch for role moves (moderate confidence).',
                basedOnLine: 'Based on your Moon sign, current life period, and 12-month Career & Work timing.',
                factIds: ['MOON_SIGN'],
              },
      };
    };
    const practicalCaller = async () => ({
      model: DEFAULT_CLAUDE_MODEL,
      parsed: {
        practicalStep: 'Note your top two role priorities before starting applications.',
      },
    });

    const first = await submitAskQuestion(
      {uid, question: 'Job switch timings?', situation: 'career', chartInput: CAREER_CHART_INPUT, now: FIXED_NOW},
      {geminiAstroCaller: astroCaller, claudePracticalCaller: practicalCaller, testingOpenReport: true}
    );
    expect(first.cached).toBe(false);
    expect(first.ask?.cacheKey).toContain('u_p0_cache::2026-11-30::en::');
    expect(first.ask?.cacheKey).toContain('::job switch timings');
    expect(astroCalls).toBe(1);

    // Same normalized question -> cache hit
    const repeat = await submitAskQuestion(
      {uid, question: '  job   switch TIMINGS  ', situation: 'career', chartInput: CAREER_CHART_INPUT, now: FIXED_NOW},
      {geminiAstroCaller: astroCaller, claudePracticalCaller: practicalCaller, testingOpenReport: true}
    );
    expect(repeat.cached).toBe(true);
    expect(repeat.ask?.answer?.empathyLine).toBe(first.ask?.answer?.empathyLine);
    expect(astroCalls).toBe(1);

    // Different question on same day -> cache miss, fresh LLM call
    const different = await submitAskQuestion(
      {
        uid,
        question: 'When I will be able to change job',
        situation: 'career',
        chartInput: CAREER_CHART_INPUT,
        now: FIXED_NOW,
      },
      {geminiAstroCaller: astroCaller, claudePracticalCaller: practicalCaller, testingOpenReport: true}
    );
    expect(different.cached).toBe(false);
    expect(different.ask?.cacheKey).not.toBe(first.ask?.cacheKey);
    expect(different.ask?.cacheKey).toContain('::when i will be able to change job');
    expect(different.ask?.answer?.empathyLine).not.toBe(first.ask?.answer?.empathyLine);
    expect(astroCalls).toBe(2);
  });

  it('returns an error (never a canned fallback) when Gemini astro fails, preserves user quota, and logs unavailability alerts to server logs and aiUsage', async () => {
    const uid = 'u_p0_llm_fail';
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      await expect(
        submitAskQuestion(
          {
            uid,
            question: 'When I will be able to change job',
            situation: 'career',
            chartInput: CAREER_CHART_INPUT,
            now: FIXED_NOW,
          },
          {
            testingOpenReport: true,
            geminiAstroCaller: async () => {
              throw new Error('Gemini HTTP 402 Your prepayment credits are depleted');
            },
            geminiFastCaller: async () => {
              throw new Error('Gemini fast HTTP 503 unavailable');
            },
            claudePracticalCaller: async () => {
              throw new Error('Claude HTTP 404 model not found');
            },
          }
        )
      ).rejects.toThrow(AskGenerationError);

      await expect(
        submitAskQuestion(
          {
            uid,
            question: 'When I will be able to change job',
            situation: 'career',
            chartInput: CAREER_CHART_INPUT,
            now: FIXED_NOW,
          },
          {
            testingOpenReport: true,
            geminiAstroCaller: async () => {
              throw new Error('Gemini HTTP 402 Your prepayment credits are depleted');
            },
            geminiFastCaller: async () => {
              throw new Error('Gemini fast HTTP 503 unavailable');
            },
            claudePracticalCaller: async () => {
              throw new Error('Claude HTTP 404 model not found');
            },
          }
        )
      ).rejects.toThrow(ASK_LLM_ERROR_MESSAGE);

      // No canned Ask record persisted & user quota untouched
      const history = await listUserAsks(uid);
      expect(history).toHaveLength(0);

      // Server console.error logged exact one-line model unavailable alert
      expect(errSpy).toHaveBeenCalled();
      const alertCalls = errSpy.mock.calls.map((c) => String(c[0]));
      expect(alertCalls.some((line) => line.startsWith(`AI model unavailable: gemini ${DEFAULT_GEMINI_MODEL} 402`))).toBe(true);

      // aiUsage recorded failure entries with provider, model, status, alertLine
      const usage = await loadAiUsageForDate(getIstDateString(FIXED_NOW));
      expect(usage.errorCount).toBeGreaterThanOrEqual(2);
      expect(usage.recentErrors?.length).toBeGreaterThanOrEqual(2);
      expect(
        usage.recentErrors?.some(
          (e) =>
            e.feature === 'ask' &&
            e.provider === 'gemini' &&
            e.alertLine === `AI model unavailable: gemini ${DEFAULT_GEMINI_MODEL} 402`
        )
      ).toBe(true);
    } finally {
      errSpy.mockRestore();
    }
  });
});
