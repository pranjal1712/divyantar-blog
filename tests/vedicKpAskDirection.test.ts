import * as Astronomy from 'astronomy-engine';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {computeChart} from '../api/chart/engine.ts';
import {computeLahiriAyanamsa} from '../api/chart/ayanamsa.ts';
import {
  buildKp249SubTable,
  computeKpAyanamsa,
  computeKpChart,
  computeKpLords,
  computeKpRulingPlanets,
  computeKpSignificators,
  computePlacidusCusps,
} from '../api/chart/kp.ts';
import {computeD10SignIndex, computeD9SignIndex} from '../api/chart/parashari.ts';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildRoutedChartPayload,
  deduplicateAnswerParagraphs,
  detectRepeatOrFrustration,
  findSystemJargon,
  parseUserDeadlineFromQuestion,
  routeAskReadingMethod,
  validateAskRelevance,
  validateCanonicalDashaConsistency,
  validateNoHallucinatedPlacements,
  validateYesNoVerdictConsistency,
} from '../api/ask/methodRouter.ts';
import {resolveAskIntent} from '../api/ask/safetyAndIntent.ts';
import {
  AskGenerationError,
  buildWhyThisIsYou,
  getAskState,
  resetAsksMemoryForTest,
  submitAskQuestion,
  validateAskAstroPayload,
} from '../api/ask/service.ts';
import {normalizeQuestion} from '../api/ask/classifier.ts';
import type {TwelveMonthAreaTimingSummary} from '../api/compass/rulesEngine.ts';
import {getUiStrings} from '../src/lib/i18n.ts';
import type {ChartInput} from '../src/types/chart.ts';

const REFERENCE_CHARTS: Array<{name: string; input: ChartInput}> = [
  {
    name: 'Delhi 1990-08-15 10:30',
    input: {
      birthDate: '1990-08-15',
      birthTime: '10:30',
      timeConfidence: 'exact',
      lat: 28.6139,
      lng: 77.209,
      asOfDate: '2026-12-08',
    },
  },
  {
    name: 'Mumbai 1986-04-22 18:15',
    input: {
      birthDate: '1986-04-22',
      birthTime: '18:15',
      timeConfidence: 'exact',
      lat: 19.076,
      lng: 72.8777,
      asOfDate: '2026-12-08',
    },
  },
  {
    name: 'Bengaluru 1995-11-09 06:45',
    input: {
      birthDate: '1995-11-09',
      birthTime: '06:45',
      timeConfidence: 'exact',
      lat: 12.9716,
      lng: 77.5946,
      asOfDate: '2026-12-08',
    },
  },
];

describe('Deterministic KP Engine + Extended Parashari (Part B)', () => {
  it('computes exact KP ayanamsa offset (~6 arcmin less than Lahiri) across 3 reference charts', () => {
    for (const ref of REFERENCE_CHARTS) {
      const chart = computeChart(ref.input, {includeTransits: true});
      expect(chart.kp).toBeDefined();
      expect(chart.parashari).toBeDefined();

      const kp = chart.kp!;
      // KP ayanamsa is strictly ~0.10 deg (6 arcmin) below Lahiri ayanamsa
      const astroTime = Astronomy.MakeTime(new Date(`${ref.input.birthDate}T05:00:00Z`));
      const lahiri = computeLahiriAyanamsa(astroTime).trueDegrees;
      const kpAyan = computeKpAyanamsa(astroTime).trueDegrees;
      expect(Math.abs(lahiri - kpAyan - 0.1)).toBeLessThan(0.01);

      // Placidus cusps invariants: 12 cusps, Cusp 1 == ASC, Cusp 7 == Cusp 1 + 180, Cusp 4 == Cusp 10 + 180
      expect(kp.cusps).toHaveLength(12);
      const c1 = kp.cusps[0].kpSiderealLongitude;
      const c4 = kp.cusps[3].kpSiderealLongitude;
      const c7 = kp.cusps[6].kpSiderealLongitude;
      const c10 = kp.cusps[9].kpSiderealLongitude;
      const angularDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
      expect(angularDiff(c7, (c1 + 180) % 360)).toBeLessThan(0.05);
      expect(angularDiff(c4, (c10 + 180) % 360)).toBeLessThan(0.05);

      // Every cusp & planet has signLord, starLord, subLord, subSubLord
      for (const cusp of kp.cusps) {
        expect(cusp.signLord).toBeTruthy();
        expect(cusp.starLord).toBeTruthy();
        expect(cusp.subLord).toBeTruthy();
        expect(cusp.subSubLord).toBeTruthy();
        expect(cusp.subNumber249).toBeGreaterThanOrEqual(1);
        expect(cusp.subNumber249).toBeLessThanOrEqual(249);
      }

      // Parashari extended: D9, D10, Atmakaraka, Amatyakaraka, 10th house summary
      const p = chart.parashari!;
      expect(p.d9.division).toBe('D9');
      expect(p.d10.division).toBe('D10');
      expect(p.atmakaraka.planet).toBeTruthy();
      expect(p.amatyakaraka.planet).toBeTruthy();
      expect(p.atmakaraka.planet).not.toBe(p.amatyakaraka.planet);
      expect(p.tenthHouseSummary.tenthHouseSign).toBe(chart.houses[9].sign);
      expect(p.tenthHouseSummary.tenthFromMoonSign).toBeTruthy();
    }
  });

  it('builds the exact 249-row KP Vimshottari sub-lord table with exact sign-straddling splits', () => {
    const table = buildKp249SubTable();
    expect(table).toHaveLength(249);
    expect(table[0].number).toBe(1);
    expect(table[0].startLongitude).toBeCloseTo(0, 4);
    expect(table[248].number).toBe(249);
    expect(table[248].endLongitude).toBeCloseTo(360, 4);

    // Verify contiguity across all 249 rows
    for (let i = 1; i < table.length; i++) {
      expect(Math.abs(table[i].startLongitude - table[i - 1].endLongitude)).toBeLessThan(1e-3);
    }

    // Boundary check 1: 30° Aries/Taurus split inside Krittika (Sun star, Rahu sub straddles 30°)
    const before30 = computeKpLords(29.99);
    const after30 = computeKpLords(30.01);
    expect(before30.sign).toBe('Aries');
    expect(after30.sign).toBe('Taurus');
    expect(before30.starLord).toBe('Sun');
    expect(after30.starLord).toBe('Sun');
    expect(before30.subLord).toBe('Rahu');
    expect(after30.subLord).toBe('Rahu');
    expect(after30.subNumber249).toBe(before30.subNumber249 + 1);

    // Boundary check 2: 90° Gemini/Cancer split inside Punarvasu (Jupiter star, Moon sub straddles 90°)
    const before90 = computeKpLords(89.99);
    const after90 = computeKpLords(90.01);
    expect(before90.sign).toBe('Gemini');
    expect(after90.sign).toBe('Cancer');
    expect(before90.starLord).toBe('Jupiter');
    expect(after90.starLord).toBe('Jupiter');
    expect(before90.subLord).toBe('Moon');
    expect(after90.subLord).toBe('Moon');
    expect(after90.subNumber249).toBe(before90.subNumber249 + 1);
  });

  it('orders 4-level KP house significators strictly (L1 -> L2 -> L3 -> L4) and applies Rahu/Ketu agent rule', () => {
    const chart = computeChart(REFERENCE_CHARTS[0].input, {includeTransits: true});
    const kp = chart.kp!;
    expect(kp.houseSignificators).toHaveLength(12);

    for (const hs of kp.houseSignificators) {
      const expectedFirstL1 = hs.level1StarOfOccupants[0];
      if (expectedFirstL1) {
        expect(hs.allSignificators[0]).toBe(expectedFirstL1);
      }
      expect(hs.allSignificators).toContain(hs.level4Owner);
      for (const p of hs.level2Occupants) {
        expect(hs.allSignificators).toContain(p);
      }
      for (const p of hs.level3StarOfOwner) {
        expect(hs.allSignificators).toContain(p);
      }
    }

    // Rahu & Ketu must inherit significations from their star lord and sign lord (agent rule)
    const rahu = kp.planets.Rahu;
    const rahuHouses = kp.planetSignifiesHouses.Rahu;
    expect(rahuHouses).toContain(rahu.kpHouse);
    const rahuStarHouses = kp.planetSignifiesHouses[rahu.starLord];
    expect(rahuStarHouses.some((h) => rahuHouses.includes(h))).toBe(true);

    // Query-time Ruling Planets for a known IST timestamp (Tuesday, 8 Dec 2026 10:00 IST -> Mars day lord)
    const tuesdayIst = new Date('2026-12-08T04:30:00Z');
    const rp = computeKpRulingPlanets(tuesdayIst, 28.6139, 77.209);
    expect(rp.dayLord).toBe('Mars');
    expect(rp.rulingPlanets.length).toBeGreaterThanOrEqual(3);
    expect(rp.rulingPlanets).toContain('Mars');

    // Verify D9 and D10 formulas sanity (signIndex, degreeInSign)
    expect(computeD9SignIndex(0, 0.5)).toBe(0); // Aries 0.5° -> Aries D9 (0)
    expect(computeD10SignIndex(0, 0.5)).toBe(0); // Odd sign Aries 0.5° -> Aries D10 (0)
    expect(computeD10SignIndex(1, 0.5)).toBe(9); // Even sign Taurus 0.5° -> 9th from Taurus = Capricorn (9)
    expect(computePlacidusCusps(Astronomy.MakeTime(tuesdayIst), 28.6139, 77.209, 24.1)).toHaveLength(12);
    expect(computeKpSignificators(kp.planets, kp.cusps).houseSignificators).toHaveLength(12);
    expect(
      computeKpChart({
        birthUtc: new Date('1990-08-15T05:00:00Z'),
        lat: 28.6139,
        lng: 77.209,
        asOfUtc: tuesdayIst,
      }).cusps
    ).toHaveLength(12);
  });
});

describe('Method Router — 20 EN/HI/Hinglish Sample Questions (Part B)', () => {
  const CASES: Array<{
    q: string;
    expectedMethod:
      | 'choice_between'
      | 'direction'
      | 'yes_no'
      | 'when_timing'
      | 'direct_fact'
      | 'theme_general';
    expectedTiming: boolean;
  }> = [
    // Direction (5)
    {q: 'Which industry should I target?', expectedMethod: 'direction', expectedTiming: false},
    {q: 'In which industry/role should I search?', expectedMethod: 'direction', expectedTiming: false},
    {q: 'Mujhe kis field mein try karna chahiye?', expectedMethod: 'direction', expectedTiming: false},
    {q: 'मेरे लिए कौन सा सेक्टर या करियर लाइन सही है?', expectedMethod: 'direction', expectedTiming: false},
    {q: 'Which line of work suits my strengths best?', expectedMethod: 'direction', expectedTiming: false},
    // Yes/No (5)
    {q: 'Will I get a job offer by March?', expectedMethod: 'yes_no', expectedTiming: true},
    {q: 'Will my home loan get approved?', expectedMethod: 'yes_no', expectedTiming: false},
    {q: 'Kya meri shaadi ho payegi?', expectedMethod: 'yes_no', expectedTiming: false},
    {q: 'Should I switch to business or stay in my job?', expectedMethod: 'choice_between', expectedTiming: false},
    {q: 'Is moving abroad likely to work out for me?', expectedMethod: 'yes_no', expectedTiming: false},
    // When / Timing (5)
    {q: 'When is a good time to buy a flat?', expectedMethod: 'when_timing', expectedTiming: true},
    {q: 'When will I get a promotion or salary hike?', expectedMethod: 'when_timing', expectedTiming: true},
    {q: 'Which is the best day this week for an important work discussion?', expectedMethod: 'when_timing', expectedTiming: true},
    {q: 'Shaadi kab hogi?', expectedMethod: 'when_timing', expectedTiming: true},
    {q: 'नया बिजनेस शुरू करने का अच्छा समय कब है?', expectedMethod: 'when_timing', expectedTiming: true},
    // Direct facts (3)
    {q: 'What is my moon sign and nakshatra?', expectedMethod: 'direct_fact', expectedTiming: false},
    {q: 'Am I Manglik?', expectedMethod: 'direct_fact', expectedTiming: false},
    {q: 'Which gemstone suits my chart?', expectedMethod: 'direct_fact', expectedTiming: false},
    // General life themes (2)
    {q: 'Why do I feel drained in my relationship lately?', expectedMethod: 'theme_general', expectedTiming: false},
    {q: 'How can I stay calmer with family expectations?', expectedMethod: 'theme_general', expectedTiming: false},
  ];

  it('routes all 20 EN/HI/Hinglish questions to the exact intended method & timing flag', () => {
    expect(CASES).toHaveLength(20);
    for (const c of CASES) {
      const intentRes = resolveAskIntent({
        question: c.q,
        defaultPillar: 'dharma',
        hasRecentHistory: false,
      });
      const route = routeAskReadingMethod({
        question: c.q,
        intent: intentRes.intent,
        pillar: intentRes.pillar,
      });
      expect(route.method, `Failed routing for "${c.q}" (intent=${intentRes.intent})`).toBe(
        c.expectedMethod
      );
      expect(route.isTimingQuestion, `Failed isTimingQuestion for "${c.q}"`).toBe(c.expectedTiming);
    }
  });
});

describe('PART A — 10 career_direction phrasings, repeat detection, relevance validator, jargon & hallucination guard', () => {
  beforeEach(() => {
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta', TESTING_OPEN_REPORT: 'true'});
    resetAsksMemoryForTest();
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
  });

  const TEN_CAREER_DIRECTION_PHRASINGS = [
    'In which industry/role should I search?',
    'Which industry should I target?',
    'Which sector fits my chart best?',
    'What line of work suits me?',
    'Which field should I focus on for my next role?',
    'Kis field mein job try karu?',
    'Mere liye kaun sa industry ya role sahi rahega?',
    'Kis sector mein career banana chahiye?',
    'मुझे किस फील्ड या इंडस्ट्री में नौकरी खोजनी चाहिए?',
    'मेरे चार्ट के हिसाब से कौन सा करियर या रोल बेहतर रहेगा?',
  ];

  it('classifies all 10 EN/HI/Hinglish career_direction phrasings, names 2+ industries, and sets miniTimingStrip = null', async () => {
    expect(TEN_CAREER_DIRECTION_PHRASINGS).toHaveLength(10);
    const chartInput = REFERENCE_CHARTS[0].input;
    const chart = computeChart(chartInput, {includeTransits: true});
    const now = new Date('2026-12-08T06:00:00Z');

    for (let i = 0; i < TEN_CAREER_DIRECTION_PHRASINGS.length; i++) {
      const q = TEN_CAREER_DIRECTION_PHRASINGS[i];
      const intentRes = resolveAskIntent({
        question: q,
        defaultPillar: 'dharma',
        hasRecentHistory: false,
      });
      expect(intentRes.intent, `Intent failed for: "${q}"`).toBe('career_direction');

      const route = routeAskReadingMethod({
        question: q,
        intent: intentRes.intent,
        pillar: intentRes.pillar,
      });
      expect(route.method).toBe('direction');
      expect(route.isTimingQuestion).toBe(false);

      const routed = buildRoutedChartPayload({
        chart,
        route,
        userBackgroundText: 'Senior product operations lead in payments',
        now,
        language: 'en',
      });
      expect(routed.industrySignificationHints?.candidateIndustries.length).toBeGreaterThanOrEqual(3);
      // Plain whyTimingDetail must have zero system jargon
      expect(findSystemJargon(routed.plainWhyDetail)).toBeNull();
    }

    // End-to-end submitAskQuestion for career_direction with isolated qa_ UID
    let capturedAstroPrompt = '';
    const res = await submitAskQuestion(
      {
        uid: 'qa_direction_test_01',
        question: 'In which industry/role should I search?',
        situation: 'career',
        pillar: 'dharma',
        chartInput,
        language: 'en',
        now,
      },
      {
        geminiAstroCaller: async (_sys, usr) => {
          capturedAstroPrompt = usr;
          return {
            parsed: {
              empathyLine:
                'Fintech / banking (your 10th house Sun in Cancer supports structured leadership) and Management consulting (your current period supports client advisory) fit your chart best.',
              timingAnswer:
                'Target Strategy Lead or Operations Manager roles inside these two sectors.',
              basedOnLine:
                'Based on your 10th house placement, your career ruler, and your active period.',
              factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
            },
            model: 'gemini-test',
          };
        },
        claudePracticalCaller: async () => ({
          parsed: {
            practicalStep:
              'Message three strategy or operations leads in fintech this week for brief informational chats.',
          },
          model: 'claude-test',
        }),
      }
    );

    expect(capturedAstroPrompt).toContain('industrySignificationHints');
    expect(res.ask?.answer?.miniTimingStrip).toBeNull();
    expect(res.ask?.answer?.readingMethod).toBe('direction');
    expect(res.ask?.answer?.whyTimingDetail).toBeTruthy();
    expect(findSystemJargon(res.ask?.answer?.whyTimingDetail ?? '')).toBeNull();
    expect(res.ask?.answer?.empathyLine).toMatch(/Fintech|banking/i);
    expect(res.ask?.answer?.empathyLine).toMatch(/consulting/i);
  });

  it('detects repeat/frustration ("I am asking which industry I should try?"), bypasses cache, and refuses repeated text', async () => {
    const chartInput = REFERENCE_CHARTS[0].input;
    const now = new Date('2026-12-08T06:00:00Z');
    const uid = 'qa_repeat_test_02';

    const firstEmpathy =
      'Fintech / banking (structured Sun leadership) and Management consulting (advisory strength) suit your career profile.';
    const firstTiming =
      'Focus on Strategy Lead or Client Operations roles where ownership is clear.';

    // Turn 1
    await submitAskQuestion(
      {
        uid,
        question: 'In which industry/role should I search?',
        situation: 'career',
        pillar: 'dharma',
        chartInput,
        language: 'en',
        now,
      },
      {
        geminiAstroCaller: async () => ({
          parsed: {
            empathyLine: firstEmpathy,
            timingAnswer: firstTiming,
            basedOnLine: 'Based on your 10th house placement and current period.',
            factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
          },
          model: 'gemini-test',
        }),
        claudePracticalCaller: async () => ({
          parsed: {
            practicalStep: 'Shortlist five fintech roles and reach out to two hiring peers.',
          },
          model: 'claude-test',
        }),
      }
    );

    // Turn 2: Frustrated repeat — first attempt mimics Turn 1 (MUST be rejected), second gives fresh direct answer
    let astroCalls = 0;
    let sawRepeatAlert = false;
    const res2 = await submitAskQuestion(
      {
        uid,
        question: 'I am asking which industry I should try?',
        situation: 'career',
        pillar: 'dharma',
        chartInput,
        language: 'en',
        now: new Date('2026-12-08T06:01:00Z'),
      },
      {
        geminiAstroCaller: async (_sys, usr) => {
          astroCalls++;
          if (usr.includes('repeatFrustrationAlert')) sawRepeatAlert = true;
          if (astroCalls === 1) {
            return {
              parsed: {
                empathyLine: firstEmpathy,
                timingAnswer: firstTiming,
                basedOnLine: 'Based on your 10th house placement and current period.',
                factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
              },
              model: 'gemini-test',
            };
          }
          return {
            parsed: {
              empathyLine:
                'Enterprise SaaS / software (strong analytical ruler), Healthcare / life sciences (steady service focus), and Hospitality & travel (client warmth) are three direct sectors that fit your chart.',
              timingAnswer:
                'Look specifically at Product Operations or Practice Manager roles within these three sectors.',
              basedOnLine: 'Based on your career point and active life period.',
              factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
            },
            model: 'gemini-test',
          };
        },
        claudePracticalCaller: async () => ({
          parsed: {
            practicalStep: 'Compare five live Product Operations descriptions in SaaS and healthcare today.',
          },
          model: 'claude-test',
        }),
      }
    );

    expect(res2.cached).toBe(false);
    expect(sawRepeatAlert).toBe(true);
    expect(astroCalls).toBe(2); // Attempt 1 rejected for repeating Turn 1; Attempt 2 succeeded!
    expect(res2.ask?.answer?.empathyLine).toContain('Enterprise SaaS');
    expect(res2.ask?.answer?.empathyLine).not.toBe(firstEmpathy);

    // Also verify Hinglish frustration detection directly
    const hiRepeat = detectRepeatOrFrustration({
      question: 'Main pooch raha hoon kis field mein try karu?',
      normalizedQuestion: normalizeQuestion('Main pooch raha hoon kis field mein try karu?'),
      recentTurns: res2.state.history,
      currentIntent: 'career_direction',
    });
    expect(hiRepeat.isRepeatOrFrustration).toBe(true);
  });

  it('rejects all system jargon (KP, Krishnamurti, sub lord, cuspal, Placidus, D10, Amatyakaraka, etc.)', () => {
    const jargonSamples = [
      'Your KP chart shows strong support for career growth.',
      'Krishnamurti ayanamsa places your 10th point in Leo.',
      'Your 10th cusp sub lord signifies houses 2, 6, and 10.',
      'The cuspal position supports steady progress.',
      'Using Placidus houses, your work sector is active.',
      'Your Parashari Dashamsha (D10) points to consulting.',
      'Your Amatyakaraka Saturn favours infrastructure.',
      'During this bhukti and antara, money flows steadily.',
    ];
    for (const s of jargonSamples) {
      expect(findSystemJargon(s), `Should reject jargon in: "${s}"`).not.toBeNull();
    }
    expect(
      findSystemJargon(
        'Fintech / banking and Management consulting fit your career point and current period.'
      )
    ).toBeNull();
  });

  it('hallucination guard rejects invented placements while accepting real engine facts', () => {
    const chart = computeChart(REFERENCE_CHARTS[0].input, {includeTransits: true});
    const route = routeAskReadingMethod({
      question: 'Which industry should I target?',
      intent: 'career_direction',
      pillar: 'dharma',
    });
    const routed = buildRoutedChartPayload({
      chart,
      route,
      userBackgroundText: '',
      now: new Date('2026-12-08T06:00:00Z'),
      language: 'en',
    });

    // Real Sun sign & house for Delhi 1990-08-15 10:30
    const realSunSign = chart.planets.Sun.sign;
    const realSunHouse = chart.planets.Sun.house;
    const wrongSign = realSunSign === 'Capricorn' ? 'Aquarius' : 'Capricorn';
    const wrongHouseOrd = realSunHouse === 4 ? '6th' : '4th';

    // Real placement passes
    expect(
      validateNoHallucinatedPlacements(
        `Your Sun in ${realSunSign} supports clear leadership.`,
        chart.chartFacts,
        routed
      )
    ).toBeNull();

    // Invented planet-in-sign fails
    expect(
      validateNoHallucinatedPlacements(
        `Your Sun in ${wrongSign} supports structured finance.`,
        chart.chartFacts,
        routed
      )
    ).not.toBeNull();

    // Invented planet-in-house fails
    expect(
      validateNoHallucinatedPlacements(
        `Your Sun sits in your ${wrongHouseOrd} house of assets.`,
        chart.chartFacts,
        routed
      )
    ).not.toBeNull();

    // Wrong 10th lord fails
    const real10thLord = routed.houseLords[10];
    const wrong10thLord = real10thLord === 'Mars' ? 'Venus' : 'Mars';
    expect(
      validateNoHallucinatedPlacements(
        `Your 10th house lord is ${wrong10thLord} here.`,
        chart.chartFacts,
        routed
      )
    ).not.toBeNull();

    // Full validateAskAstroPayload also rejects hallucinated placement
    const astroCheck = validateAskAstroPayload(
      {
        empathyLine: `Fintech / banking and Consulting fit your chart because Sun sits in ${wrongSign}.`,
        timingAnswer: 'Focus on Strategy Lead roles.',
        basedOnLine: 'Based on your career point.',
        factIds: ['MOON_SIGN'],
      },
      chart.chartFacts,
      {route, routedPayload: routed}
    );
    expect(astroCheck.valid).toBe(false);
    expect(astroCheck.reason).toMatch(/hallucinated|ungrounded|contradicts/i);
  });

  it('logs and regenerates when relevance validator fails, and deduplicates repetitive bold paragraphs', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const chart = computeChart(REFERENCE_CHARTS[0].input, {includeTransits: true});
    const dirRoute = routeAskReadingMethod({
      question: 'Which industry should I target?',
      intent: 'career_direction',
      pillar: 'dharma',
    });

    // Generic answer naming 0 industries -> fails relevance validator & logs warning
    const genericCheck = validateAskAstroPayload(
      {
        empathyLine: 'Structured leadership and steady operations suit your chart well.',
        timingAnswer: 'Focus on client-facing work with clear accountability.',
        basedOnLine: 'Based on your career point and current period.',
        factIds: ['MOON_SIGN'],
      },
      chart.chartFacts,
      {route: dirRoute, attempt: 0}
    );
    expect(genericCheck.valid).toBe(false);
    expect(genericCheck.reason).toContain('relevance check failed');
    expect(
      warnSpy.mock.calls.some(
        (c) =>
          String(c[0]).includes('relevance_validator_failed') &&
          String(c[0]).includes('method=direction')
      )
    ).toBe(true);
    warnSpy.mockRestore();

    // Relevance check for yes_no and when
    const yesNoRoute = routeAskReadingMethod({
      question: 'Will I get a job offer by March?',
      intent: 'general_area',
      pillar: 'dharma',
    });
    expect(
      validateAskRelevance({
        empathyLine: 'Your chart has interesting movement around work.',
        timingAnswer: 'Stay calm and keep applying.',
        route: yesNoRoute,
        repeatInfo: {isRepeatOrFrustration: false, reason: null, priorTurn: null, similarityScore: 0},
      }).valid
    ).toBe(false);
    expect(
      validateAskRelevance({
        empathyLine: 'Mixed — your career point supports progress, though timing slows near January.',
        timingAnswer: 'Stronger movement picks up after mid-February.',
        route: yesNoRoute,
        repeatInfo: {isRepeatOrFrustration: false, reason: null, priorTurn: null, similarityScore: 0},
      }).valid
    ).toBe(true);

    // Deduplication removes duplicate bold restatement
    const dedup = deduplicateAnswerParagraphs(
      'Your career point leans supportive for fintech and consulting roles right now.',
      'Right now your career point leans supportive for fintech and consulting roles.'
    );
    expect(dedup.empathyLine.length).toBeGreaterThan(20);
    expect(dedup.timingAnswer).toBe('');
  });
});

// =========================================================================
// PREVIEW QA REGRESSION SUITE — 4 FIXES (data-safe qa_ UIDs only)
// =========================================================================

describe('Preview QA Fixes (1-4): Claude fallback, Yes/No deadline alignment, Direction label & Single Dasha', () => {
  beforeEach(() => {
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta', TESTING_OPEN_REPORT: 'true'});
    resetAsksMemoryForTest();
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
  });

  it('Fix 1: Claude empty_response still renders full Gemini answer with calm template step; total failure logs descriptive single-line message and burns zero quota', async () => {
    const uid = 'qa_fix1_claude_empty';
    const fixedNow = new Date('2026-12-08T10:00:00Z');
    const chart = computeChart(REFERENCE_CHARTS[0].input, {includeTransits: true});
    const canonicalPeriod = `${chart.dasha.currentMahadasha.lord}–${chart.dasha.currentAntardasha.lord}`;

    // (a) Claude returns empty_response on BOTH primary and fast -> answer STILL renders with calm template step
    const res = await submitAskQuestion(
      {
        uid,
        question: 'When is a good time to buy a flat?',
        situation: 'money',
        pillar: 'artha',
        language: 'en',
        chartInput: REFERENCE_CHARTS[0].input,
        now: fixedNow,
      },
      {
        testingOpenReport: true,
        geminiAstroCaller: async () => ({
          parsed: {
            empathyLine:
              'Your steadier upcoming windows for buying a flat open in Dec 2026–Jan 2027 and Apr–May 2027.',
            timingAnswer: `During your current ${canonicalPeriod} period, steady groundwork around your 4th house of property supports calm decisions.`,
            basedOnLine: `Based on your ${chart.planets.Moon.sign} Moon, property point, and current ${canonicalPeriod} period.`,
            factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
          },
          model: 'gemini-4-hydrogen',
        }),
        claudePracticalCaller: async () => {
          throw new Error('Claude (claude-sonnet-5-5) returned an empty response (stop_reason=max_tokens, blocks=none).');
        },
        claudeFastCaller: async () => {
          throw new Error('Claude (claude-haiku-5-5) returned an empty response (stop_reason=end_turn, blocks=none).');
        },
      }
    );

    expect(res.ask).not.toBeNull();
    expect(res.ask?.answer?.empathyLine).toContain('Dec 2026–Jan 2027');
    expect(res.ask?.answer?.onePracticalStep).toBeTruthy();
    expect(res.ask?.answer?.onePracticalStep).toContain('documents');
    expect(res.ask?.answer?.onePracticalStep?.toLowerCase()).not.toContain(' will ');
    expect(findSystemJargon(res.ask?.answer?.onePracticalStep ?? '')).toBeNull();
    expect(res.ask?.practicalModel).toBeNull();

    const stateAfterQ1 = await getAskState(uid, 'money', fixedNow, {testingOpenReport: true});
    expect(stateAfterQ1.usedToday).toBe(1);

    // (b) If EVERYTHING fails (Gemini primary + fast fail), throw AskGenerationError, do NOT burn quota, and log explicit single-line reason (NOT a bare object!)
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(
        submitAskQuestion(
          {
            uid,
            question: 'When is the next calm week for travel?',
            situation: 'money',
            pillar: 'artha',
            language: 'en',
            chartInput: REFERENCE_CHARTS[0].input,
            now: fixedNow,
          },
          {
            testingOpenReport: true,
            geminiAstroCaller: async () => {
              throw new Error('Gemini 503 service overloaded');
            },
            geminiFastCaller: async () => {
              throw new Error('Gemini fast 503 service overloaded');
            },
            claudePracticalCaller: async () => {
              throw new Error('Claude empty_response');
            },
            claudeFastCaller: async () => {
              throw new Error('Claude fast empty_response');
            },
          }
        )
      ).rejects.toThrow(AskGenerationError);

      // Quota must NOT have increased!
      const stateAfterFail = await getAskState(uid, 'money', fixedNow, {testingOpenReport: true});
      expect(stateAfterFail.usedToday).toBe(1);

      // Error log MUST be a descriptive single-line string containing uid, model, method, and exact error reason (no bare object!)
      const askFailCalls = errSpy.mock.calls.filter((c) =>
        String(c[0]).includes('[ask] Gemini astro generation failed')
      );
      expect(askFailCalls.length).toBeGreaterThanOrEqual(1);
      expect(askFailCalls[0].length).toBe(1); // single descriptive string, never bare 2nd object
      expect(String(askFailCalls[0][0])).toContain(uid);
      expect(String(askFailCalls[0][0])).toContain('503 service overloaded');
    } finally {
      errSpy.mockRestore();
    }

    // (c) Verify AskTab pins the friendly retry banner inside the sticky composer (never hidden in scroll thread)
    const askTabSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/tabs/AskTab.tsx'),
      'utf8'
    );
    const composerIdx = askTabSrc.indexOf('data-testid="ask-sticky-composer"');
    const errorBannerIdx = askTabSrc.indexOf('data-testid="ask-error-banner"');
    expect(composerIdx).toBeGreaterThan(-1);
    expect(errorBannerIdx).toBeGreaterThan(composerIdx);
    expect(askTabSrc).toContain('Your question was not counted.');
  });

  it('Fix 2: Yes/No parses user deadline ("by March"), uses Supportive/Mixed/Not supportive chip, picks window strictly inside deadline (never Careful/post-deadline), and flags weak deadlines as "after March"', async () => {
    const fixedNow = new Date('2026-12-08T10:00:00Z');
    const chart = computeChart(REFERENCE_CHARTS[0].input, {includeTransits: true});
    const canonicalPeriod = `${chart.dasha.currentMahadasha.lord}–${chart.dasha.currentAntardasha.lord}`;

    // (a) Deadline parser resolves "by March" on Dec 2026 -> Mar 2027
    const parsedDeadline = parseUserDeadlineFromQuestion('Will I get a job offer by March?', fixedNow);
    expect(parsedDeadline).not.toBeNull();
    expect(parsedDeadline?.shortLabel).toBe('March');
    expect(parsedDeadline?.monthYearLabel).toBe('Mar 2027');
    expect(parsedDeadline?.endDateIso).toBe('2027-03-31');

    // (b) Case 1: Dec 2026-Jan 2027 is Good, Feb 2027 is Steady, Mar 2027 is Careful, Apr-Jun 2027 is Good
    const mixedInsideTiming: TwelveMonthAreaTimingSummary = {
      pillar: 'dharma',
      areaName: 'Career & Work',
      moonSign: chart.planets.Moon.sign,
      confidence: 'Medium',
      currentLifePeriod: {lord: chart.dasha.currentMahadasha.lord, endDate: '2030-01-01', untilLabel: 'Jan 2030'},
      currentSubPeriod: {lord: chart.dasha.currentAntardasha.lord, endDate: '2027-06-01', untilLabel: 'Jun 2027'},
      nextSubPeriod: null,
      windows: [
        {
          dateRange: 'Dec 2026–Jan 2027',
          startMonth: 'Dec 2026',
          endMonth: 'Jan 2027',
          quality: 'good',
          qualityLabel: 'Good',
          confidence: 'Medium',
          activeSubPeriodLord: chart.dasha.currentAntardasha.lord,
          reason: 'constructive career timing',
        },
        {
          dateRange: 'Feb 2027',
          startMonth: 'Feb 2027',
          endMonth: 'Feb 2027',
          quality: 'steady',
          qualityLabel: 'Steady',
          confidence: 'Medium',
          activeSubPeriodLord: chart.dasha.currentAntardasha.lord,
          reason: 'steady consolidation',
        },
        {
          dateRange: 'Mar 2027',
          startMonth: 'Mar 2027',
          endMonth: 'Mar 2027',
          quality: 'careful',
          qualityLabel: 'Careful',
          confidence: 'Medium',
          activeSubPeriodLord: chart.dasha.currentAntardasha.lord,
          reason: 'deliberate stretch where rushing works against you',
        },
        {
          dateRange: 'Apr–Jun 2027',
          startMonth: 'Apr 2027',
          endMonth: 'Jun 2027',
          quality: 'good',
          qualityLabel: 'Good',
          confidence: 'Medium',
          activeSubPeriodLord: chart.dasha.currentAntardasha.lord,
          reason: 'next strong window',
        },
      ],
      goodWindows: [],
      carefulWindows: [],
    };
    const yesNoRoute = routeAskReadingMethod({
      question: 'Will I get a job offer by March?',
      intent: 'general_area',
      pillar: 'dharma',
    });
    const routedGoodInside = buildRoutedChartPayload({
      chart,
      route: yesNoRoute,
      userBackgroundText: '',
      now: fixedNow,
      language: 'en',
      question: 'Will I get a job offer by March?',
      twelveMonthTiming: mixedInsideTiming,
    });
    expect(routedGoodInside.yesNoAssessment?.bestWindowInsideDeadline).toBe('Dec 2026–Jan 2027');
    expect(routedGoodInside.yesNoAssessment?.bestWindowLevelInsideDeadline).toBe('good');
    expect(routedGoodInside.yesNoAssessment?.carefulInsideDeadline).toContain('Mar 2027');
    expect(routedGoodInside.yesNoAssessment?.bestWindowInsideDeadline).not.toContain('Apr');

    // (c) Case 2: ALL months inside March deadline are Careful -> verdict MUST be "Not supportive" and name next window "after March"
    const weakInsideTiming: TwelveMonthAreaTimingSummary = {
      ...mixedInsideTiming,
      windows: [
        {
          dateRange: 'Dec 2026–Mar 2027',
          startMonth: 'Dec 2026',
          endMonth: 'Mar 2027',
          quality: 'careful',
          qualityLabel: 'Careful',
          confidence: 'Medium',
          activeSubPeriodLord: chart.dasha.currentAntardasha.lord,
          reason: 'careful consolidation stretch',
        },
        {
          dateRange: 'Apr–Jun 2027',
          startMonth: 'Apr 2027',
          endMonth: 'Jun 2027',
          quality: 'good',
          qualityLabel: 'Good',
          confidence: 'Medium',
          activeSubPeriodLord: chart.dasha.currentAntardasha.lord,
          reason: 'stronger window after March',
        },
      ],
    };
    const routedWeakInside = buildRoutedChartPayload({
      chart,
      route: yesNoRoute,
      userBackgroundText: '',
      now: fixedNow,
      language: 'en',
      question: 'Will I get a job offer by March?',
      twelveMonthTiming: weakInsideTiming,
    });
    expect(routedWeakInside.yesNoAssessment?.verdict).toBe('Not supportive');
    expect(routedWeakInside.yesNoAssessment?.insideDeadlineWeak).toBe(true);
    expect(routedWeakInside.yesNoAssessment?.bestWindowInsideDeadline).toBeUndefined();
    expect(routedWeakInside.yesNoAssessment?.nextStrongWindowAfterDeadline).toBe('Apr–Jun 2027');
    expect(routedWeakInside.yesNoAssessment?.plainReason.toLowerCase()).toContain('after march');

    // Contradictory lead text must be rejected by validator
    expect(
      validateYesNoVerdictConsistency(
        'Leans supportive for a job offer before March.',
        routedWeakInside.yesNoAssessment
      )
    ).not.toBeNull();

    // (d) Full submitAskQuestion for "Will I get a job offer by March?" returns verdictChip in Supportive|Mixed|Not supportive (NEVER Go/Wait/Prepare)
    const liveRes = await submitAskQuestion(
      {
        uid: 'qa_fix2_yes_no_deadline',
        question: 'Will I get a job offer by March?',
        situation: 'career',
        pillar: 'dharma',
        language: 'en',
        chartInput: REFERENCE_CHARTS[0].input,
        now: fixedNow,
      },
      {
        testingOpenReport: true,
        geminiAstroCaller: async (_sys, usr) => {
          const parsedVerdictMatch = usr.match(/yesNoAssessment[\s\S]*?"verdict":\s*"([^"]+)"/);
          const v = parsedVerdictMatch?.[1] ?? 'Mixed';
          return {
            parsed: {
              empathyLine: `${v}: your career point and current ${canonicalPeriod} period point to your best pre-March opening in Dec 2026–Jan 2027.`,
              timingAnswer: 'Focus applications before February because March itself turns slower for fresh commitments.',
              basedOnLine: `Based on your career point and current ${canonicalPeriod} period.`,
              factIds: ['MOON_SIGN', 'DASHA_CURRENT_MD'],
            },
            model: 'gemini-4-hydrogen',
          };
        },
        claudePracticalCaller: async () => ({
          parsed: {
            practicalStep: 'Send three targeted applications before mid-January while momentum stays open.',
          },
          model: 'claude-sonnet-5-5',
        }),
      }
    );

    expect(['Supportive', 'Mixed', 'Not supportive']).toContain(liveRes.ask?.answer?.verdictChip);
    expect(['Go', 'Wait', 'Prepare']).not.toContain(liveRes.ask?.answer?.verdictChip);
    // Date chip must NOT extend past March (no Apr 2027 unless explicitly prefixed "After March:")
    const chipRange = liveRes.ask?.answer?.miniTimingStrip?.windowRange ?? '';
    if (chipRange && !chipRange.startsWith('After March:')) {
      expect(chipRange).not.toMatch(/\b(Apr|May|Jun|Jul|Aug|Sep|Oct|Nov)\s+2027\b/);
    }
  });

  it('Fix 3: Direction answers (and answers without a timing strip) render "Why this fits you" instead of "Why this timing?"', () => {
    const enCopy = getUiStrings('en');
    const hiCopy = getUiStrings('hi');
    const hinglishCopy = getUiStrings('hinglish');

    expect(enCopy.whyThisFitsYouQ).toBe('Why this fits you ↓');
    expect(hiCopy.whyThisFitsYouQ).toBeTruthy();
    expect(hinglishCopy.whyThisFitsYouQ).toBeTruthy();

    const askTabSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/tabs/AskTab.tsx'),
      'utf8'
    );
    expect(askTabSrc).toContain('elaborateSections');
    expect(askTabSrc).toContain('kundliAadhar');
    expect(askTabSrc).toContain('ask-kundli-aadhar');
  });

  it('Fix 4: Single source of truth for dasha period across Why this is you, lead, detail, Based on, and Why this timing/fits you', () => {
    const fixedNow = new Date('2026-12-08T10:00:00Z');
    for (const ref of REFERENCE_CHARTS) {
      const chart = computeChart(ref.input, {includeTransits: true});
      const expectedPeriod = `${chart.dasha.currentMahadasha.lord}–${chart.dasha.currentAntardasha.lord}`;

      for (const q of [
        {question: 'Which industry should I target?', intent: 'career_direction' as const, pillar: 'dharma' as const},
        {question: 'Will I get a job offer by March?', intent: 'general_area' as const, pillar: 'dharma' as const},
        {question: 'When is a good time to buy a flat?', intent: 'general_area' as const, pillar: 'artha' as const},
      ]) {
        const route = routeAskReadingMethod(q);
        const routed = buildRoutedChartPayload({
          chart,
          route,
          userBackgroundText: '',
          now: fixedNow,
          language: 'en',
          question: q.question,
        });

        const whyYou = buildWhyThisIsYou(chart, 'en', chart.input.timeConfidence === 'unknown') ?? '';
        const vedicPeriod = routed.vedicSummary.currentPeriod as {major: string; sub: string};
        const kpPeriod = routed.kpSummary.activePeriod as {major: string; sub: string; periodLabel: string};

        expect(routed.canonicalDasha.periodLabel, ref.name).toBe(expectedPeriod);
        expect(`${vedicPeriod.major}–${vedicPeriod.sub}`, ref.name).toBe(expectedPeriod);
        expect(kpPeriod.periodLabel, ref.name).toBe(expectedPeriod);
        expect(whyYou, ref.name).toContain(expectedPeriod);
        expect(routed.plainWhyDetail, ref.name).toContain(expectedPeriod);
        expect(validateCanonicalDashaConsistency(routed.plainWhyDetail, routed.canonicalDasha)).toBeNull();
        expect(validateCanonicalDashaConsistency(whyYou, routed.canonicalDasha)).toBeNull();
      }
    }

    // Validator MUST reject a mismatched dasha pair (e.g. Jupiter-Venus when canonical is Sun-Venus)
    const sampleCanonical = {
      major: 'Sun' as const,
      sub: 'Venus' as const,
      periodLabel: 'Sun–Venus',
      subEndDate: '2027-06-01',
    };
    expect(
      validateCanonicalDashaConsistency(
        'Your current Sun–Venus period supports client leadership.',
        sampleCanonical
      )
    ).toBeNull();
    expect(
      validateCanonicalDashaConsistency(
        'Your current Jupiter–Venus period supports client leadership.',
        sampleCanonical
      )
    ).not.toBeNull();
    // Explicitly framed upcoming/next period shift is still allowed
    expect(
      validateCanonicalDashaConsistency(
        'Momentum opens once your chart shifts to the next Sun–Mars period.',
        sampleCanonical
      )
    ).toBeNull();
  });
});

