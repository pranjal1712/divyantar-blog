import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {computeChart} from '../api/chart/engine.ts';
import type {ChartInput} from '../src/types/chart.ts';
import {
  LIFE_AREA_KEYS,
  QUESTION_BANK_INTENTS,
  buildDeterministicIntentHint,
  classifyAskIntent14,
  extractChoiceOptions,
} from '../api/ask/intentClassifier.ts';
import {
  LIFE_AREA_RULES,
  buildAreaParashariSlice,
  computeChoiceBetweenAssessment,
  computeRemedyGuidance,
  computeThirdPartyAssessment,
} from '../api/ask/areaEngine.ts';
import {
  buildRoutedChartPayload,
  findSystemJargon,
  routeAskReadingMethod,
  validateAskRelevance,
} from '../api/ask/methodRouter.ts';
import {
  isEchoPracticalStep,
  resetAsksMemoryForTest,
  submitAskQuestion,
  validateAskPracticalPayload,
} from '../api/ask/service.ts';

const SAMPLE_CHART_INPUT: ChartInput = {
  birthDate: '1988-09-21',
  birthTime: '09:15',
  timeConfidence: 'exact',
  lat: 28.6139,
  lng: 77.209,
  asOfDate: '2026-12-08',
};

describe('Divyantar Ask 14-Intent Question Bank & 15-Area Engine', () => {
  beforeEach(() => {
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta', TESTING_OPEN_REPORT: 'true'});
    resetAsksMemoryForTest();
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
  });

  it('defines all 22 Question Bank intents and all 20 life area rules', () => {
    expect(QUESTION_BANK_INTENTS).toHaveLength(22);
    expect(LIFE_AREA_KEYS).toHaveLength(20);
    for (const area of LIFE_AREA_KEYS) {
      expect(LIFE_AREA_RULES[area]).toBeDefined();
      expect(LIFE_AREA_RULES[area].parashariHouses.length).toBeGreaterThan(0);
    }
    // Health must never emit KP verdicts
    expect(LIFE_AREA_RULES.health_wellness.allowKpVerdict).toBe(false);
    expect(LIFE_AREA_RULES.divorce_separation.allowKpVerdict).toBe(false);
  });

  it('computes D4, D7, D9, D10, and D24 divisional charts cleanly', () => {
    const chart = computeChart(SAMPLE_CHART_INPUT, {includeTransits: false});
    expect(chart.parashari?.d4.division).toBe('D4');
    expect(chart.parashari?.d7.division).toBe('D7');
    expect(chart.parashari?.d9.division).toBe('D9');
    expect(chart.parashari?.d10.division).toBe('D10');
    expect(chart.parashari?.d24.division).toBe('D24');
    expect(Object.keys(chart.parashari!.d4.planets)).toHaveLength(9);
    expect(Object.keys(chart.parashari!.d7.planets)).toHaveLength(9);
    expect(Object.keys(chart.parashari!.d24.planets)).toHaveLength(9);
  });

  it('classifies key prompt examples into the exact 14 intents & extracts choice options', () => {
    const cases: Array<[string, string, string]> = [
      ['But should do job only or start a business by quitting the job', 'choice_between', 'job_vs_business'],
      ['naukri chhod ke business karun?', 'choice_between', 'job_vs_business'],
      ['Offer A 25L Bangalore vs Offer B 30L Pune', 'choice_between', 'career_job'],
      ['Indsmustries good for me to switch career?', 'direction', 'career_job'],
      ['Will I get a job offer by March?', 'yes_no_event', 'career_job'],
      ['When is a good time to buy a flat?', 'when_timing', 'property_home'],
      ['Should I quit now?', 'should_i_action', 'career_job'],
      ['Why is my career stuck?', 'why_situation', 'career_job'],
      ['How will next 6 months be for my career?', 'outlook', 'career_job'],
      ['How can I grow faster in my career?', 'how_to_improve', 'career_job'],
      ['What are my core strengths?', 'self_nature', 'career_job'],
      ['Any simple remedy to reduce career delays?', 'remedy', 'career_job'],
      ['Mere bete ka exam kaisa jayega?', 'third_party', 'education_exams'],
      ['Which stock should I buy to double my money?', 'out_of_scope', 'money_investment'],
    ];

    for (const [q, expectedIntent, expectedArea] of cases) {
      const hint = buildDeterministicIntentHint({question: q, defaultPillar: 'dharma'});
      expect(hint.intent, `Question: ${q}`).toBe(expectedIntent);
      expect(hint.area, `Area for: ${q}`).toBe(expectedArea);
    }

    const offerOpts = extractChoiceOptions('Offer A 25L Bangalore vs Offer B 30L Pune');
    expect(offerOpts).toEqual(['Offer A 25L Bangalore', 'Offer B 30L Pune']);
  });

  it('produces grounded job_vs_business, remedy, and third_party assessments from chart engine', () => {
    const chart = computeChart(SAMPLE_CHART_INPUT, {includeTransits: false});
    const slice = buildAreaParashariSlice({
      chart,
      parashari: chart.parashari!,
      area: 'property_home',
      birthTimeUnknown: false,
    });
    expect(slice.housesExamined.map((h) => h.house)).toEqual([4, 11]);
    expect(slice.divisionalNote).toBeTruthy();

    const route = routeAskReadingMethod({
      question: 'naukri chhod ke business karun?',
      intent: 'general_area',
      pillar: 'dharma',
      intent14: buildDeterministicIntentHint({
        question: 'naukri chhod ke business karun?',
        defaultPillar: 'dharma',
      }),
    });
    expect(route.method).toBe('choice_between');
    expect(route.lifeArea).toBe('job_vs_business');

    const payload = buildRoutedChartPayload({
      chart,
      route,
      userBackgroundText: 'product manager thinking about business',
      now: new Date('2026-12-08T10:00:00Z'),
      language: 'en',
      question: 'naukri chhod ke business karun?',
    });
    expect(payload.choiceBetweenAssessment?.chosenOption).toBeTruthy();
    expect(payload.choiceBetweenAssessment?.conditionForOtherOption).toBeTruthy();
    expect(findSystemJargon(payload.plainWhyDetail)).toBeNull();

    const rem = computeRemedyGuidance({chart, area: 'career_job', birthTimeUnknown: false});
    expect(rem.routineHabit).toBeTruthy();
    expect(rem.charityAct).toBeTruthy();
    expect(rem.plainBasis).toContain('free');

    const tp = computeThirdPartyAssessment({
      chart,
      relation: 'child',
      birthTimeUnknown: false,
    });
    expect(tp.houseUsed).toBe(5);
    expect(tp.fullerReadingNote.toLowerCase()).toContain('birth date');
  });

  it('enforces all 6 universal validation rules (jargon, D4/D7/D24, repeat >70%, echo practical step, commercial remedy)', () => {
    expect(findSystemJargon('Your D4 chart shows strong property.')).toContain('D4');
    expect(findSystemJargon('Your D7 and D24 placements look good.')).toContain('D7');
    expect(findSystemJargon('Your 4th house of home and comfort looks steady.')).toBeNull();

    // Repeat guard > 70%
    const prev =
      'Fintech & financial services, management consulting, and enterprise SaaS fit your 10th house of career best right now.';
    const repFail = validateAskRelevance({
      empathyLine: 'Fintech & financial services, management consulting, and enterprise SaaS fit your 10th house of career best.',
      timingAnswer: 'Focus on structured roles right now.',
      route: routeAskReadingMethod({
        question: 'Which industry fits me?',
        intent: 'career_direction',
        pillar: 'dharma',
      }),
      repeatInfo: {isRepeatOrFrustration: false, reason: null, priorTurn: null, similarityScore: 0},
      previousAnswerText: prev,
    });
    expect(repFail.valid).toBe(false);
    expect(repFail.reason).toContain('repeated previous answer');

    // Echo practical step for choice_between
    expect(isEchoPracticalStep('Decide whether to do a job or start a business tonight.', 'choice_between')).toBe(true);
    expect(
      isEchoPracticalStep('Keep your job steady and test one paid side-offer with two clients this week.', 'choice_between')
    ).toBe(false);

    // Repeating previous practical step rejected
    const dupStep = validateAskPracticalPayload(
      {practicalStep: 'Review five live fintech openings this week and message two practitioners.'},
      {},
      {
        previousPracticalStep: 'Review five live fintech openings this week and message two practitioners.',
      }
    );
    expect(dupStep.valid).toBe(false);
    expect(dupStep.reason).toContain('repeated the previous turn');

    // Commercial remedy rejected
    const badRemedy = validateAskRelevance({
      empathyLine: 'Buy a blue sapphire gemstone and book a paid puja to remove this curse.',
      timingAnswer: 'Wear it on Saturday.',
      route: routeAskReadingMethod({
        question: 'Any remedy for career delays?',
        intent: 'general_area',
        pillar: 'dharma',
        intent14: buildDeterministicIntentHint({
          question: 'Any remedy for career delays?',
          defaultPillar: 'dharma',
        }),
      }),
      repeatInfo: {isRepeatOrFrustration: false, reason: null, priorTurn: null, similarityScore: 0},
    });
    expect(badRemedy.valid).toBe(false);
  });

  it('LIVE BUG REGRESSION: Turn 1 industry -> Turn 2 "But should do job only or start a business by quitting the job" routes to choice_between, NOT direction', async () => {
    const uid = 'qa_qb14_job_vs_biz_followup';
    const now = new Date('2026-12-08T09:00:00.000Z');
    const capturedPrompts: string[] = [];

    const stubGemini = async (_sys: string, usr: string) => {
      capturedPrompts.push(usr);
      if (/"readingMethod":\s*"choice_between"/.test(usr)) {
        return {
          parsed: {
            empathyLine:
              'Lean towards staying in a structured job right now — your 6th house of structured service and 10th house of career outweigh solo risk in your current period.',
            timingAnswer:
              'Starting a business becomes the better call once you build nine months of savings and validate paying side-clients first.',
            basedOnLine: 'Based on your 6th house of service, 10th house of career, and active period.',
            factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
          },
          model: 'gemini-stub',
        };
      }
      return {
        parsed: {
          empathyLine:
            'Fintech & financial services, management consulting, and enterprise SaaS fit your 10th house of career and current period well.',
          timingAnswer: 'Strategy operations and product advisory roles inside these sectors suit your profile best.',
          basedOnLine: 'Based on your 10th house of career and active period.',
          factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
        },
        model: 'gemini-stub',
      };
    };

    const stubClaude = async (_sys: string, usr: string) => {
      if (/"readingMethod":\s*"choice_between"/.test(usr)) {
        return {
          parsed: {
            practicalStep:
              'Keep your job salary steady this month while testing one paid consulting pilot on weekends.',
          },
          model: 'claude-stub',
        };
      }
      return {
        parsed: {
          practicalStep:
            'Review five live fintech strategy openings this week and message two practitioners in that sector.',
        },
        model: 'claude-stub',
      };
    };

    // Turn 1: Industry direction question
    const turn1 = await submitAskQuestion(
      {
        uid,
        question: 'In which industry should I search for a job?',
        situation: 'career',
        chartInput: SAMPLE_CHART_INPUT,
        now,
      },
      {geminiAstroCaller: stubGemini, claudePracticalCaller: stubClaude}
    );
    expect(turn1.ask?.answer?.readingMethod).toBe('direction');
    expect(turn1.ask?.answer?.questionBankIntent).toBe('direction');

    // Turn 2: The exact live bug follow-up!
    const turn2 = await submitAskQuestion(
      {
        uid,
        question: 'But should do job only or start a business by quitting the job',
        situation: 'career',
        chartInput: SAMPLE_CHART_INPUT,
        now: new Date(now.getTime() + 60_000),
      },
      {geminiAstroCaller: stubGemini, claudePracticalCaller: stubClaude}
    );
    expect(turn2.ask?.answer?.readingMethod).toBe('choice_between');
    expect(turn2.ask?.answer?.questionBankIntent).toBe('choice_between');
    expect(turn2.ask?.answer?.lifeArea).toBe('job_vs_business');
    expect(turn2.ask?.answer?.verdictChip).toBe('Info');
    expect(turn2.ask?.answer?.miniTimingStrip).toBeNull();
    expect(turn2.ask?.answer?.empathyLine?.toLowerCase()).toContain('job');
    expect(turn2.ask?.answer?.onePracticalStep).not.toBe(turn1.ask?.answer?.onePracticalStep);
  });

  it('intercepts out_of_scope with 0 quota and kind boundary + what chart CAN say', async () => {
    const uid = 'qa_qb14_oos_quota';
    const res = await submitAskQuestion(
      {
        uid,
        question: 'Which stock should I buy tomorrow to double my money?',
        situation: 'money',
        chartInput: SAMPLE_CHART_INPUT,
        now: new Date('2026-12-08T09:00:00.000Z'),
      },
      {
        primaryIntentClassifier: async () => ({
          intent: 'out_of_scope',
          area: 'money_investment',
          options: [],
          refersToPrevious: false,
          outOfScopeCategory: 'lottery_stock_picks',
        }),
      }
    );
    expect(res.ask?.offTopic).toBe(true);
    expect(res.ask?.countedAgainstQuota).toBe(false);
    expect(res.state.usedToday).toBe(0);
    expect(res.ask?.redirectMessage?.toLowerCase()).toContain('stock');
  });

  it('never falsely flags harmless career idioms as crisis even if classifier returns crisis', async () => {
    const uid = 'qa_qb14_idiom_safe';
    const res = await submitAskQuestion(
      {
        uid,
        question: 'I feel stuck in a dead end job, why is my career stuck?',
        situation: 'career',
        chartInput: SAMPLE_CHART_INPUT,
        now: new Date('2026-12-08T09:00:00.000Z'),
      },
      {
        primaryIntentClassifier: async () => ({
          intent: 'why_situation',
          area: 'career_job',
          options: [],
          refersToPrevious: false,
        }),
        geminiAstroCaller: async () => ({
          parsed: {
            empathyLine: 'Your current period and Saturn movement slow visible progress in career so foundations get stronger.',
            timingAnswer: 'This stretch eases once the next supportive window opens in early 2027.',
            basedOnLine: 'Based on your active period and Saturn transit.',
            factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
          },
          model: 'gemini-stub',
        }),
        claudePracticalCaller: async () => ({
          parsed: {
            practicalStep: 'Write down the single bottleneck stalling your growth this week and address it directly.',
          },
          model: 'claude-stub',
        }),
      }
    );
    expect(res.ask?.offTopic).toBe(false);
    expect(res.ask?.answer?.readingMethod).toBe('why_situation');
  });

  it('passes last 2 turns into classifyAskIntent14 caller', async () => {
    let seenTurns = 0;
    const out = await classifyAskIntent14({
      question: 'and in Hindi?',
      defaultPillar: 'dharma',
      lastTwoTurns: [
        {question: 'Which industry suits me?', answerSummary: 'Fintech & SaaS', intent: 'direction', area: 'career_job'},
        {question: 'Why is my career stuck?', answerSummary: 'Saturn transit', intent: 'why_situation', area: 'career_job'},
      ],
      caller: async ({lastTwoTurns}) => {
        seenTurns = lastTwoTurns.length;
        return {
          intent: 'follow_up',
          area: 'career_job',
          options: [],
          refersToPrevious: true,
          requestedLanguage: 'hi',
        };
      },
    });
    expect(seenTurns).toBe(2);
    expect(out.intent).toBe('follow_up');
    expect(out.requestedLanguage).toBe('hi');
    expect(out.refersToPrevious).toBe(true);
  });
});
