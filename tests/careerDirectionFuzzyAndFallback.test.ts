import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {computeChart} from '../api/chart/engine.ts';
import {
  buildRoutedChartPayload,
  countNamedIndustries,
  routeAskReadingMethod,
  validateAskRelevance,
} from '../api/ask/methodRouter.ts';
import {
  damerauLevenshtein,
  detectCareerDirectionFuzzy,
  resolveAskIntent,
  setFastIntentClassifierForTest,
} from '../api/ask/safetyAndIntent.ts';
import {
  buildAskCacheKey,
  getAskState,
  isDirectionEchoPracticalStep,
  resetAsksMemoryForTest,
  seedAskRecordInMemoryForTest,
  submitAskQuestion,
  validateAskAstroPayload,
  validateAskPracticalPayload,
} from '../api/ask/service.ts';
import {normalizeQuestion} from '../api/ask/classifier.ts';
import type {ChartInput} from '../src/types/chart.ts';

const TEST_CHART_INPUT: ChartInput = {
  birthDate: '1991-08-14',
  birthTime: '09:40',
  timeConfidence: 'exact',
  lat: 19.076,
  lng: 72.8777,
  asOfDate: '2026-12-08',
};

const FIXED_NOW = new Date('2026-12-08T09:00:00Z');

/**
 * 20 distinct career_direction phrasings covering typos (edit distance <= 2),
 * career switch/change wording, and Hindi/Hinglish variants.
 */
const TWENTY_CAREER_DIRECTION_CASES: Array<{
  label: string;
  question: string;
  language: 'en' | 'hi' | 'hinglish';
}> = [
  // Typos (edit distance <= 2)
  {label: 'live bug typo: indsmustries', question: 'Indsmustries good for me to switch career?', language: 'en'},
  {label: 'typo: indsutry', question: 'Which indsutry should I target next?', language: 'en'},
  {label: 'typo: industires', question: 'Best industires for my chart?', language: 'en'},
  {label: 'typo: sectr', question: 'Which sectr fits me best right now?', language: 'en'},
  {label: 'typo: feild', question: 'What feild is good for me?', language: 'en'},
  {label: 'typo: domian', question: 'Best domian for my career growth?', language: 'en'},
  {label: 'typo: carreer swtich', question: 'Carreer swtich options for me?', language: 'en'},
  // Career switch / change / where-to-move phrasing (EN)
  {label: 'clean live phrasing', question: 'Industries good for me to switch career?', language: 'en'},
  {label: 'career switch where', question: 'I want a career switch, where should I move?', language: 'en'},
  {label: 'career change what', question: 'Thinking of a career change, what suits me?', language: 'en'},
  {label: 'which job', question: 'Which job fits my birth chart best?', language: 'en'},
  {label: 'line of work', question: 'What line of work should I enter?', language: 'en'},
  {label: 'business line', question: 'Best business line for my career?', language: 'en'},
  {label: 'career pivot', question: 'What career path should I pivot into?', language: 'en'},
  // Hindi & Hinglish phrasings
  {label: 'hinglish kaunsa field', question: 'kaunsa field mere liye sahi hai', language: 'hinglish'},
  {label: 'hinglish career change kis line me', question: 'career change karun kis line me', language: 'hinglish'},
  {label: 'hinglish kya field', question: 'kya field mere liye best hai?', language: 'hinglish'},
  {label: 'hinglish kaunsa sector', question: 'kaunsa sector mere liye accha rahega?', language: 'hinglish'},
  {label: 'hindi industry switch', question: 'किस इंडस्ट्री में करियर बदलना सही रहेगा?', language: 'hi'},
  {label: 'hindi kaunsa field', question: 'मेरे लिए कौन सा फील्ड सबसे अच्छा है?', language: 'hi'},
];

describe('Career Direction Fuzzy Routing, Flash-Lite Fallback, Industries-First & Non-Echo Guard', () => {
  beforeEach(() => {
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta', TESTING_OPEN_REPORT: 'true'});
    resetAsksMemoryForTest();
    setFastIntentClassifierForTest(null);
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
  });

  it('computes Damerau-Levenshtein distances <= 2 for target typos', () => {
    expect(damerauLevenshtein('indsmustries', 'industries')).toBe(2);
    expect(damerauLevenshtein('indsutry', 'industry')).toBe(1);
    expect(damerauLevenshtein('industires', 'industries')).toBe(1);
    expect(damerauLevenshtein('sectr', 'sector')).toBe(1);
    expect(damerauLevenshtein('feild', 'field')).toBe(1);
    expect(damerauLevenshtein('domian', 'domain')).toBe(1);
    expect(damerauLevenshtein('carreer', 'career')).toBe(1);
    expect(damerauLevenshtein('swtich', 'switch')).toBe(1);
  });

  it('routes all 20 typo / switch / EN / HI / Hinglish phrasings to career_direction and names >= 2 industries with non-echo practical step', async () => {
    expect(TWENTY_CAREER_DIRECTION_CASES).toHaveLength(20);
    const chart = computeChart(TEST_CHART_INPUT, {includeTransits: true});
    const canonicalPeriod = `${chart.dasha.currentMahadasha.lord}–${chart.dasha.currentAntardasha.lord}`;

    for (let i = 0; i < TWENTY_CAREER_DIRECTION_CASES.length; i++) {
      const c = TWENTY_CAREER_DIRECTION_CASES[i];
      expect(detectCareerDirectionFuzzy(c.question), `Fuzzy detector failed: ${c.label}`).toBe(true);

      const intentRes = resolveAskIntent({
        question: c.question,
        defaultPillar: 'dharma',
        hasRecentHistory: false,
        language: c.language,
      });
      expect(intentRes.intent, `Intent failed for [${c.label}]: "${c.question}"`).toBe('career_direction');
      expect(intentRes.pillar, `Pillar failed for [${c.label}]`).toBe('dharma');
      expect(intentRes.confident, `Confidence flag missing for [${c.label}]`).toBe(true);

      const route = routeAskReadingMethod({
        question: c.question,
        intent: intentRes.intent,
        pillar: intentRes.pillar,
      });
      expect(route.method, `Method failed for [${c.label}]`).toBe('direction');
      expect(route.questionType, `QuestionType failed for [${c.label}]`).toBe('which_what');

      const uid = `qa_dir20_${String(i + 1).padStart(2, '0')}`;
      const res = await submitAskQuestion(
        {
          uid,
          question: c.question,
          situation: 'career',
          pillar: 'dharma',
          chartInput: TEST_CHART_INPUT,
          language: c.language,
          now: FIXED_NOW,
        },
        {
          testingOpenReport: true,
          geminiAstroCaller: async () => ({
            parsed:
              c.language === 'hi'
                ? {
                    empathyLine: `आपके 10वें भाव और ${canonicalPeriod} दौर के हिसाब से फिनटेक, मैनेजमेंट कंसल्टिंग और एंटरप्राइज सॉफ्टवेयर आपके लिए सबसे मजबूत इंडस्ट्री हैं।`,
                    timingAnswer:
                      'इन इंडस्ट्री के भीतर स्ट्रेटेजी लीड या ऑपरेशंस मैनेजर जैसे रोल आपके चार्ट से बेहतर मेल खाते हैं।',
                    basedOnLine: `आपके करियर भाव और वर्तमान ${canonicalPeriod} दौर पर आधारित।`,
                    factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
                  }
                : {
                    empathyLine: `Fintech & financial services, Management consulting, and Enterprise SaaS fit your 10th house and active ${canonicalPeriod} period best.`,
                    timingAnswer:
                      'Inside those sectors, target Product Strategy or Client Operations Lead roles.',
                    basedOnLine: `Based on your career point and active ${canonicalPeriod} period.`,
                    factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
                  },
            model: 'gemini-test',
          }),
          claudePracticalCaller: async () => ({
            parsed: {
              practicalStep:
                c.language === 'hi'
                  ? 'इस हफ्ते फिनटेक और कंसल्टिंग में 5 लाइव स्ट्रेटेजी रोल देखें और 2 लोगों से बातचीत करें।'
                  : 'Review five live Product Strategy openings in Fintech & financial services this week and message two practitioners.',
            },
            model: 'claude-test',
          }),
        }
      );

      expect(res.ask?.answer?.readingMethod, `readingMethod failed for [${c.label}]`).toBe('direction');
      const combined = `${res.ask?.answer?.empathyLine ?? ''} ${res.ask?.answer?.timingAnswer ?? ''}`;
      expect(
        countNamedIndustries(combined),
        `Expected >= 2 industries for [${c.label}]: "${combined}"`
      ).toBeGreaterThanOrEqual(2);
      expect(
        isDirectionEchoPracticalStep(res.ask?.answer?.onePracticalStep ?? ''),
        `Echo practical step leaked for [${c.label}]`
      ).toBe(false);
    }
  });

  it('preserves pure timing and yes/no career questions (never hijacks them into career_direction)', () => {
    const nonDirection = [
      {q: 'When is a good time to switch jobs?', expectedMethod: 'when_timing'},
      {q: 'Will I get a job offer by March?', expectedMethod: 'yes_no'},
      {q: 'Job switch kab karun?', expectedMethod: 'when_timing'},
      {q: 'Is this a good year for a job switch?', expectedMethod: 'when_timing'},
      {q: 'Should I switch jobs this quarter?', expectedMethod: 'yes_no'},
      {q: 'Should I switch to business or stay in my job?', expectedMethod: 'choice_between'},
      {q: 'Kya mere chart mein kuch rukawat hai? Main job switch mein stuck feel kar raha hoon.', expectedMethod: 'when_timing'},
    ];
    for (const c of nonDirection) {
      expect(detectCareerDirectionFuzzy(c.q), `Should NOT hijack "${c.q}"`).toBe(false);
      const intentRes = resolveAskIntent({
        question: c.q,
        defaultPillar: 'dharma',
        hasRecentHistory: false,
      });
      expect(intentRes.intent, `Should not be career_direction: "${c.q}"`).not.toBe('career_direction');
      const route = routeAskReadingMethod({
        question: c.q,
        intent: intentRes.intent,
        pillar: intentRes.pillar,
      });
      expect(route.method, `Method mismatch for "${c.q}"`).toBe(c.expectedMethod);
    }
  });

  it('invokes fast Gemini flash-lite fallback when keyword/fuzzy router is not confident and upgrades to career_direction', async () => {
    const ambiguousQuestion = 'Leaving my current track soon, where should I head next?';
    const preIntent = resolveAskIntent({
      question: ambiguousQuestion,
      defaultPillar: 'dharma',
      hasRecentHistory: false,
    });
    expect(preIntent.intent).toBe('general_area');
    expect(preIntent.confident).toBe(false);

    const chart = computeChart(TEST_CHART_INPUT, {includeTransits: true});
    const canonicalPeriod = `${chart.dasha.currentMahadasha.lord}–${chart.dasha.currentAntardasha.lord}`;
    let fastClassifierCalls = 0;

    const res = await submitAskQuestion(
      {
        uid: 'qa_flash_lite_fallback_01',
        question: ambiguousQuestion,
        situation: 'career',
        pillar: 'dharma',
        chartInput: TEST_CHART_INPUT,
        language: 'en',
        now: FIXED_NOW,
      },
      {
        testingOpenReport: true,
        intentFastClassifier: async () => {
          fastClassifierCalls++;
          return {
            intent: 'career_direction',
            pillar: 'dharma',
            model: 'gemini-3.1-flash-lite',
            inputTokens: 90,
            outputTokens: 12,
          };
        },
        geminiAstroCaller: async () => ({
          parsed: {
            empathyLine: `Fintech & financial services and Management consulting fit your 10th house and current ${canonicalPeriod} period best.`,
            timingAnswer: 'Focus on Strategy Lead or Revenue Operations roles inside those two sectors.',
            basedOnLine: `Based on your career point and current ${canonicalPeriod} period.`,
            factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
          },
          model: 'gemini-test',
        }),
        claudePracticalCaller: async () => ({
          parsed: {
            practicalStep:
              'Scan five live Strategy Lead openings in Fintech & financial services this week and reach out to two hiring peers.',
          },
          model: 'claude-test',
        }),
      }
    );

    expect(fastClassifierCalls).toBe(1);
    expect(res.ask?.answer?.readingMethod).toBe('direction');
    expect(res.ask?.answer?.miniTimingStrip).toBeNull();
    expect(
      countNamedIndustries(`${res.ask?.answer?.empathyLine ?? ''} ${res.ask?.answer?.timingAnswer ?? ''}`)
    ).toBeGreaterThanOrEqual(2);
  });

  it('rejects roles-only answers for career_direction and requires >= 2 concrete industries in the lead', () => {
    const chart = computeChart(TEST_CHART_INPUT, {includeTransits: true});
    const route = routeAskReadingMethod({
      question: 'Indsmustries good for me to switch career?',
      intent: 'career_direction',
      pillar: 'dharma',
    });
    const routed = buildRoutedChartPayload({
      chart,
      route,
      userBackgroundText: '',
      now: FIXED_NOW,
      language: 'en',
    });

    // Exact failure mode reported by owner: roles only ("structured leadership, consulting, client advisory, operations roles")
    const rolesOnlyCheck = validateAskRelevance({
      empathyLine:
        'Your chart suits structured leadership, consulting, client advisory, and operations roles.',
      timingAnswer: 'Focus on senior advisory roles with clear ownership.',
      route,
      repeatInfo: {isRepeatOrFrustration: false, reason: null, priorTurn: null, similarityScore: 0},
    });
    expect(rolesOnlyCheck.valid).toBe(false);
    expect(rolesOnlyCheck.reason).toContain('requires >= 2 specific industries');

    // Lead missing industries (putting industries only in timingAnswer) must also fail
    const leadMissingIndustry = validateAskRelevance({
      empathyLine: 'Your chart favours structured leadership and client operations roles.',
      timingAnswer: 'Look at Fintech & financial services and Enterprise SaaS.',
      route,
      repeatInfo: {isRepeatOrFrustration: false, reason: null, priorTurn: null, similarityScore: 0},
    });
    expect(leadMissingIndustry.valid).toBe(false);
    expect(leadMissingIndustry.reason).toContain('empathyLine');

    // Valid industries-first lead + roles in timingAnswer passes full astro validator
    const goodCheck = validateAskAstroPayload(
      {
        empathyLine:
          'Fintech & financial services, Management consulting, and Enterprise SaaS fit your career point best.',
        timingAnswer: 'Target Strategy Lead or Operations Manager roles inside these sectors.',
        basedOnLine: 'Based on your career point and active life period.',
        factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
      },
      chart.chartFacts,
      {route, routedPayload: routed}
    );
    expect(goodCheck.valid).toBe(true);
  });

  it('rejects echo practical steps ("shortlist two industries tonight") and falls back to an industry-grounded step', async () => {
    const chart = computeChart(TEST_CHART_INPUT, {includeTransits: true});
    const canonicalPeriod = `${chart.dasha.currentMahadasha.lord}–${chart.dasha.currentAntardasha.lord}`;
    const route = routeAskReadingMethod({
      question: 'Indsmustries good for me to switch career?',
      intent: 'career_direction',
      pillar: 'dharma',
    });

    const echoSteps = [
      'Shortlist two industries tonight before updating your resume.',
      'Pick two sectors you already have skills for this week.',
      'Choose which field fits you best and list three options.',
      'Do industries shortlist karein aaj shaam ko.',
    ];
    for (const s of echoSteps) {
      expect(isDirectionEchoPracticalStep(s), `Should reject echo step: "${s}"`).toBe(true);
      const v = validateAskPracticalPayload({practicalStep: s}, chart.chartFacts, {
        route,
        now: FIXED_NOW,
      });
      expect(v.valid, `Validator should fail echo step: "${s}"`).toBe(false);
    }

    const goodStep =
      'Review five live Product Strategy openings in Fintech & financial services this week and message two practitioners.';
    expect(isDirectionEchoPracticalStep(goodStep)).toBe(false);
    expect(
      validateAskPracticalPayload({practicalStep: goodStep}, chart.chartFacts, {
        route,
        now: FIXED_NOW,
      }).valid
    ).toBe(true);

    // End-to-end: if Claude insists on echoing "Shortlist two industries tonight.", service rejects it and substitutes an industry-grounded step
    const res = await submitAskQuestion(
      {
        uid: 'qa_non_echo_step_01',
        question: 'Indsmustries good for me to switch career?',
        situation: 'career',
        pillar: 'dharma',
        chartInput: TEST_CHART_INPUT,
        language: 'en',
        now: FIXED_NOW,
      },
      {
        testingOpenReport: true,
        geminiAstroCaller: async () => ({
          parsed: {
            empathyLine: `Fintech & financial services, Management consulting, and Enterprise SaaS fit your career point and active ${canonicalPeriod} period best.`,
            timingAnswer: 'Focus on Product Strategy or Operations Lead roles inside these sectors.',
            basedOnLine: `Based on your career point and active ${canonicalPeriod} period.`,
            factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
          },
          model: 'gemini-test',
        }),
        claudePracticalCaller: async () => ({
          parsed: {practicalStep: 'Shortlist two industries tonight before applying.'},
          model: 'claude-test',
        }),
        claudeFastCaller: async () => ({
          parsed: {practicalStep: 'Pick two industries you already know tonight.'},
          model: 'claude-fast-test',
        }),
      }
    );

    const finalStep = res.ask?.answer?.onePracticalStep ?? '';
    expect(finalStep.length).toBeGreaterThan(20);
    expect(isDirectionEchoPracticalStep(finalStep)).toBe(false);
    expect(finalStep.toLowerCase()).not.toContain('shortlist two industries');
  });

  it('bypasses stale misrouted same-day cache without deleting any existing user records', async () => {
    const uid = 'qa_stale_cache_bypass_01';
    const q = 'Indsmustries good for me to switch career?';
    const chart = computeChart(TEST_CHART_INPUT, {includeTransits: true});
    const canonicalPeriod = `${chart.dasha.currentMahadasha.lord}–${chart.dasha.currentAntardasha.lord}`;

    // Verify cache key helper builds cleanly and first valid direction answer caches normally
    expect(
      buildAskCacheKey({
        uid,
        dateIst: '2026-12-08',
        language: 'en',
        normalizedQuestion: normalizeQuestion(q),
      })
    ).toContain(uid);

    // First call succeeds with valid career_direction answer
    const first = await submitAskQuestion(
      {
        uid,
        question: q,
        situation: 'career',
        pillar: 'dharma',
        chartInput: TEST_CHART_INPUT,
        language: 'en',
        now: FIXED_NOW,
      },
      {
        testingOpenReport: true,
        geminiAstroCaller: async () => ({
          parsed: {
            empathyLine: `Fintech & financial services and Management consulting suit your 10th house and current ${canonicalPeriod} period.`,
            timingAnswer: 'Target Strategy Lead or Operations Manager roles in these sectors.',
            basedOnLine: `Based on your career point and active ${canonicalPeriod} period.`,
            factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
          },
          model: 'gemini-test',
        }),
        claudePracticalCaller: async () => ({
          parsed: {
            practicalStep:
              'Review five live Strategy Lead openings in Fintech & financial services this week and message two hiring managers.',
          },
          model: 'claude-test',
        }),
      }
    );
    expect(first.cached).toBe(false);
    expect(first.ask?.answer?.readingMethod).toBe('direction');

    // Simulate a legacy misrouted cached record already stored for this user earlier today
    // (mirroring what a live user already had in Firestore before this deploy)
    if (first.ask?.answer) {
      await seedAskRecordInMemoryForTest({
        ...first.ask,
        answer: {
          ...first.ask.answer,
          readingMethod: 'theme_general',
          empathyLine: 'Structured leadership and operations roles fit you well.',
          timingAnswer: 'Focus on client advisory roles.',
          onePracticalStep: 'Shortlist two industries tonight.',
        },
      });
    }

    // Re-asking MUST bypass the stale/misrouted cached record without deleting prior history
    const second = await submitAskQuestion(
      {
        uid,
        question: q,
        situation: 'career',
        pillar: 'dharma',
        chartInput: TEST_CHART_INPUT,
        language: 'en',
        now: new Date('2026-12-08T09:05:00Z'),
      },
      {
        testingOpenReport: true,
        geminiAstroCaller: async () => ({
          parsed: {
            empathyLine: `Fintech & financial services, Management consulting, and Enterprise SaaS fit your career point and active ${canonicalPeriod} period.`,
            timingAnswer: 'Focus on Product Strategy or Operations Lead roles inside these sectors.',
            basedOnLine: `Based on your career point and active ${canonicalPeriod} period.`,
            factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
          },
          model: 'gemini-test',
        }),
        claudePracticalCaller: async () => ({
          parsed: {
            practicalStep:
              'Compare five live Product Strategy roles in Fintech & financial services this week and message two leads.',
          },
          model: 'claude-test',
        }),
      }
    );

    expect(second.cached).toBe(false);
    expect(second.ask?.answer?.readingMethod).toBe('direction');
    expect(
      countNamedIndustries(
        `${second.ask?.answer?.empathyLine ?? ''} ${second.ask?.answer?.timingAnswer ?? ''}`
      )
    ).toBeGreaterThanOrEqual(2);
    expect(isDirectionEchoPracticalStep(second.ask?.answer?.onePracticalStep ?? '')).toBe(false);

    // Zero deletion: both records exist in history
    const state = await getAskState(uid, 'career', new Date('2026-12-08T09:06:00Z'), {
      testingOpenReport: true,
    });
    expect(state.history.length).toBe(2);
  });
});
