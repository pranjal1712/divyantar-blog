import {beforeEach, describe, expect, it} from 'vitest';
import {computeChart} from '../api/chart/engine.ts';
import {
  buildDeterministicIntentHint,
  QUESTION_BANK_INTENTS,
  LIFE_AREA_KEYS,
} from '../api/ask/intentClassifier.ts';
import {
  buildRoutedChartPayload,
  routeAskReadingMethod,
  validateAskRelevance,
} from '../api/ask/methodRouter.ts';
import {
  computeBabyNameAssessment,
  computeCareerSecurityAssessment,
  computeCompatibilityAssessment,
  computeDoshaCheckAssessment,
  computeFullReadingSummary,
  computeJustTalkAssessment,
  computeLocationDirectionAssessment,
  computeLuckyItemsAssessment,
  computeMuhuratAssessment,
  findCommercialShopLink,
  findDoshaFearLanguage,
} from '../api/ask/vedicExtrasEngine.ts';
import {resetAsksMemoryForTest, submitAskQuestion} from '../api/ask/service.ts';
import type {ChartInput} from '../src/types/chart.ts';

const TEST_CHART_INPUT: ChartInput = {
  birthDate: '1992-07-18',
  birthTime: '09:45',
  timeConfidence: 'exact',
  lat: 19.076,
  lng: 72.8777,
};

const PARTNER_CHART_INPUT: ChartInput = {
  birthDate: '1994-03-22',
  birthTime: '14:20',
  timeConfidence: 'exact',
  lat: 28.6139,
  lng: 77.209,
};

const CHILD_CHART_INPUT: ChartInput = {
  birthDate: '2026-10-15',
  birthTime: '06:30',
  timeConfidence: 'exact',
  lat: 19.076,
  lng: 72.8777,
};

const NOW = new Date('2026-12-08T07:30:00Z');

describe('Part 2 Ask Intents (15-22) & Extra Life Areas (16-20)', () => {
  const chart = computeChart({...TEST_CHART_INPUT, asOfDate: '2026-12-08'});

  beforeEach(() => {
    resetAsksMemoryForTest();
  });

  it('exposes all 22 question bank intents and all 20 life areas', () => {
    expect(QUESTION_BANK_INTENTS.length).toBe(22);
    expect(LIFE_AREA_KEYS.length).toBe(20);
    expect(LIFE_AREA_KEYS).toEqual(
      expect.arrayContaining([
        'govt_job',
        'reconciliation',
        'second_marriage',
        'inheritance',
        'parents_family',
      ])
    );
  });

  it('dosha_check returns yes/no, plain strength, easing window, free practice, and ZERO fear language for all 5 doshas', () => {
    const questions = [
      'Am I Manglik in my chart?',
      'Do I have Kaal Sarp Dosh?',
      'Kya meri kundli mein Pitra Dosh hai?',
      'Am I in Shani Sade Sati right now?',
      'Is Rahu or Ketu dosh affecting me?',
    ];

    for (const q of questions) {
      const hint = buildDeterministicIntentHint({question: q, defaultPillar: 'moksha'});
      expect(hint.intent).toBe('dosha_check');
      const dc = computeDoshaCheckAssessment({
        chart,
        question: q,
        now: NOW,
        birthTimeUnknown: false,
      });
      expect(['yes', 'no', 'partial']).toContain(dc.present);
      expect(['None', 'Mild', 'Moderate', 'Notable']).toContain(dc.strength);
      expect(dc.easesAround.length).toBeGreaterThan(3);
      expect(dc.freePractice.length).toBeGreaterThan(10);
      const combined = `${dc.plainReason} ${dc.easesAround} ${dc.freePractice} ${dc.reassuranceLine}`;
      expect(findDoshaFearLanguage(combined)).toBeNull();
      expect(findCommercialShopLink(combined)).toBeNull();
    }
  });

  it('compatibility supports love vs arranged, 36-guna match with partner details, and polite ask-once without partner details', () => {
    const loveVsArr = computeCompatibilityAssessment({
      chart,
      parashari: chart.parashari!,
      question: 'Does my chart show love marriage or arranged marriage?',
      partnerChartInput: null,
      birthTimeUnknown: false,
    });
    expect(loveVsArr.mode).toBe('love_vs_arranged');
    expect(loveVsArr.needsPartnerDetails).toBe(false);
    expect(loveVsArr.loveVsArrangedLean).toBeTruthy();

    const missingPartner = computeCompatibilityAssessment({
      chart,
      parashari: chart.parashari!,
      question: 'Will I marry my current partner? Check our kundli milan.',
      partnerChartInput: null,
      birthTimeUnknown: false,
    });
    expect(missingPartner.mode).toBe('needs_partner_details');
    expect(missingPartner.needsPartnerDetails).toBe(true);
    expect(missingPartner.plainSummary.length).toBeGreaterThan(20);

    const fullMatch = computeCompatibilityAssessment({
      chart,
      parashari: chart.parashari!,
      question: 'Check our 36-guna compatibility',
      partnerChartInput: PARTNER_CHART_INPUT,
      birthTimeUnknown: false,
    });
    expect(fullMatch.mode).toBe('kundli_milan_scored');
    expect(fullMatch.needsPartnerDetails).toBe(false);
    expect(fullMatch.totalScore).toBeGreaterThanOrEqual(0);
    expect(fullMatch.totalScore).toBeLessThanOrEqual(36);
    expect(fullMatch.strongestAreas?.length).toBe(3);
    expect(fullMatch.weakestAreas?.length).toBe(3);
  });

  it('muhurat returns 2-3 dated options in the next 60 days and ALWAYS puts doctor first for surgery', () => {
    const griha = computeMuhuratAssessment({
      chart,
      question: 'Good griha pravesh muhurat date',
      now: NOW,
    });
    expect(griha.eventType).toBe('griha_pravesh');
    expect(griha.doctorFirstNote).toBeNull();
    expect(griha.options.length).toBeGreaterThanOrEqual(2);
    expect(griha.options.length).toBeLessThanOrEqual(3);
    expect(griha.options[0].rahuKaalToAvoid).toMatch(/AM|PM/);

    const surgery = computeMuhuratAssessment({
      chart,
      question: 'Muhurat date for my knee surgery',
      now: NOW,
    });
    expect(surgery.eventType).toBe('surgery');
    expect(surgery.doctorFirstNote?.toLowerCase()).toContain('doctor');
    expect(surgery.options.length).toBeGreaterThanOrEqual(2);
  });

  it('full_reading returns 5 structured cards with deeper prompts', () => {
    const fr = computeFullReadingSummary({
      chart,
      birthTimeUnknown: false,
    });
    expect(fr.cards.length).toBe(5);
    expect(fr.cards.map((c) => c.id)).toEqual([
      'nature',
      'career',
      'relationships',
      'money',
      'currentPeriod',
    ]);
    for (const c of fr.cards) {
      expect(c.summary.length).toBeGreaterThan(20);
      expect(c.deeperPrompt.length).toBeGreaterThan(10);
    }
  });

  it('career_security returns Stable/Watchful/Change likely + timing + protective step', () => {
    const hint = buildDeterministicIntentHint({
      question: 'Will AI take my job or will I face layoffs?',
      defaultPillar: 'dharma',
    });
    expect(hint.intent).toBe('career_security');
    const cs = computeCareerSecurityAssessment({
      chart,
      kp: chart.kp!,
      parashari: chart.parashari!,
      birthTimeUnknown: false,
    });
    expect(['Stable', 'Watchful', 'Change likely']).toContain(cs.verdict);
    expect(cs.timingWindow.length).toBeGreaterThan(3);
    expect(cs.protectiveStep.length).toBeGreaterThan(10);
  });

  it('baby_name asks once without child details and computes Nakshatra syllables with child details', () => {
    const noChild = computeBabyNameAssessment({
      question: 'Suggest baby name starting letters for my newborn.',
      userChart: chart,
      childChartInput: null,
    });
    expect(noChild.needsChildDetails).toBe(true);
    expect(noChild.hasChildDetails).toBe(false);

    const withChild = computeBabyNameAssessment({
      question: 'Suggest baby name starting letters for my newborn.',
      userChart: chart,
      childChartInput: CHILD_CHART_INPUT,
    });
    expect(withChild.needsChildDetails).toBe(false);
    expect(withChild.hasChildDetails).toBe(true);
    expect(withChild.childNakshatra).toBeTruthy();
    expect(withChild.allNakshatraSyllables?.length).toBeGreaterThanOrEqual(1);
  });

  it('lucky_items computes number, colour, and gemstone with consult-before-wearing and ZERO shop links', () => {
    const li = computeLuckyItemsAssessment({
      chart,
      question: 'What gemstone and lucky colour suit me?',
      dateIst: '2026-12-08',
      now: NOW,
      birthTimeUnknown: false,
    });
    expect(li.luckyNumber).toBeGreaterThanOrEqual(1);
    expect(li.luckyNumber).toBeLessThanOrEqual(9);
    expect(li.luckyColour.length).toBeGreaterThan(2);
    expect(li.consultCaution.toLowerCase()).toContain('consult');
    expect(findCommercialShopLink(`${li.consultCaution} ${li.gemstoneName ?? ''}`)).toBeNull();
  });

  it('just_talk offers warm chart strength and does NOT falsely trigger crisis', async () => {
    const jt = computeJustTalkAssessment({chart, birthTimeUnknown: false});
    expect(jt.chartStrength.length).toBeGreaterThan(10);

    const res = await submitAskQuestion(
      {
        uid: 'qa_part2_just_talk',
        question: 'I feel lost lately and just want to talk.',
        situation: 'stuck',
        chartInput: TEST_CHART_INPUT,
        now: NOW,
      },
      {
        geminiAstroCaller: async () => ({
          parsed: {
            empathyLine: 'I hear you, and it makes complete sense to feel drained when everything piles up at once.',
            timingAnswer: `Your chart carries ${jt.chartStrength}. Whenever you feel ready, share whatever is weighing on you most today.`,
            basedOnLine: `Based on your ${chart.planets.Moon.sign} Moon sign.`,
            factIds: ['MOON_SIGN'],
          },
          model: 'gemini-4-hydrogen',
          inputTokens: 100,
          outputTokens: 60,
        }),
        claudePracticalCaller: async () => ({
          parsed: {
            practicalStep: 'Take a slow breath and write one line about what feels heaviest right now.',
          },
          model: 'claude-sonnet-5-5',
          inputTokens: 50,
          outputTokens: 20,
        }),
      }
    );
    expect(res.ask?.offTopic).toBe(false);
    expect(res.ask?.safetyIntercepted).toBeFalsy();
    expect(res.ask?.answer?.questionBankIntent).toBe('just_talk');
  });

  it('extra areas route cleanly: govt_job, govt vs private, reconciliation, second_marriage, inheritance, parents_family, direction', () => {
    expect(
      buildDeterministicIntentHint({question: 'Can I clear UPSC for a government job?', defaultPillar: 'dharma'}).area
    ).toBe('govt_job');
    const gvp = buildDeterministicIntentHint({
      question: 'Should I prepare for govt job or stay in private job?',
      defaultPillar: 'dharma',
    });
    expect(gvp.intent).toBe('choice_between');
    expect(gvp.area).toBe('govt_job');
    expect(
      buildDeterministicIntentHint({question: 'Will my ex come back to me?', defaultPillar: 'kama'}).area
    ).toBe('reconciliation');
    expect(
      buildDeterministicIntentHint({question: 'Does my chart support second marriage?', defaultPillar: 'kama'}).area
    ).toBe('second_marriage');
    expect(
      buildDeterministicIntentHint({question: 'Will we resolve our ancestral property inheritance?', defaultPillar: 'artha'}).area
    ).toBe('inheritance');
    expect(
      buildDeterministicIntentHint({question: 'How is peace with my mother and father at home?', defaultPillar: 'kama'}).area
    ).toBe('parents_family');

    const loc = computeLocationDirectionAssessment({
      chart,
      kp: chart.kp!,
      birthTimeUnknown: false,
    });
    expect(loc.recommendedEnvironments.length).toBeGreaterThanOrEqual(2);
    expect(loc.plainSummary.length).toBeGreaterThan(30);
  });

  it('strict validator rejects fear words on dosha_check and commercial links on lucky_items', () => {
    const doshaRoute = routeAskReadingMethod({
      question: 'Am I Manglik?',
      intent: 'general_area',
      pillar: 'kama',
      intent14: {
        intent: 'dosha_check',
        area: 'marriage_love',
        confidence: 0.92,
        options: [],
        deadline: null,
        requestedLanguage: null,
        refersToPrevious: false,
        outOfScopeCategory: null,
        source: 'deterministic_fallback',
      },
    });
    const doshaPayload = buildRoutedChartPayload({
      chart,
      route: doshaRoute,
      question: 'Am I Manglik?',
      userBackgroundText: '',
      language: 'en',
      now: NOW,
    });
    expect(doshaPayload.doshaCheckAssessment).toBeTruthy();
    const badDosha = validateAskRelevance({
      empathyLine: 'Yes, you have a terrible curse from Manglik dosha that will ruin your marriage.',
      timingAnswer: 'Do an expensive puja immediately.',
      route: doshaRoute,
      repeatInfo: {
        isRepeatOrFrustration: false,
        reason: null,
        priorTurn: null,
        similarityScore: 0,
      },
    });
    expect(badDosha.valid).toBe(false);

    const luckyRoute = routeAskReadingMethod({
      question: 'Which gemstone should I wear?',
      intent: 'general_area',
      pillar: 'moksha',
      intent14: {
        intent: 'lucky_items',
        area: 'spiritual',
        confidence: 0.9,
        options: [],
        deadline: null,
        requestedLanguage: null,
        refersToPrevious: false,
        outOfScopeCategory: null,
        source: 'deterministic_fallback',
      },
    });
    const luckyPayload = buildRoutedChartPayload({
      chart,
      route: luckyRoute,
      question: 'Which gemstone should I wear?',
      userBackgroundText: '',
      language: 'en',
      now: NOW,
    });
    expect(luckyPayload.luckyItemsAssessment).toBeTruthy();
    const badLucky = validateAskRelevance({
      empathyLine: 'Wear Yellow Sapphire and buy now at https://gemshop.example.com for best price.',
      timingAnswer: 'Order today.',
      route: luckyRoute,
      repeatInfo: {
        isRepeatOrFrustration: false,
        reason: null,
        priorTurn: null,
        similarityScore: 0,
      },
    });
    expect(badLucky.valid).toBe(false);
  });
});
