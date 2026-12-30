import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {computeChart} from '../api/chart/engine.ts';
import {computeKpChart, computeKpRulingPlanets} from '../api/chart/kp.ts';
import {computeParashariExtended} from '../api/chart/parashari.ts';
import {computeManglikFact} from '../api/chart/factsLibrary.ts';
import {classifyAskIntent14} from '../api/ask/intentClassifier.ts';
import {computeChoiceBetweenAssessment, computeThirdPartyAssessment} from '../api/ask/areaEngine.ts';
import {computeDoshaCheckAssessment} from '../api/ask/vedicExtrasEngine.ts';
import {buildChartSupportBundle, validatePracticalStepAstroLayer} from '../api/ask/chartSupport.ts';
import {sortBrainDumpAndSaveLoops, detectBrainDumpFeelingNote, resetV2RoomsMemoryForTest} from '../api/rooms/service.ts';
import type {ChartResult, SignName} from '../src/types/chart.ts';

function makeSampleChart(overrides?: Partial<{
  birthDate: string;
  birthTime: string;
  lat: number;
  lng: number;
}>): ChartResult {
  return computeChart({
    birthDate: overrides?.birthDate ?? '1991-06-15',
    birthTime: overrides?.birthTime ?? '08:30',
    timeConfidence: 'exact',
    lat: overrides?.lat ?? 28.6139,
    lng: overrides?.lng ?? 77.209,
  });
}

function cloneChartWithMarsHouses(
  base: ChartResult,
  opts: {
    lagnaSignIndex: number;
    moonSignIndex: number;
    venusSignIndex: number;
    marsSignIndex: number;
    jupiterSignIndex?: number;
  }
): ChartResult {
  const signs: SignName[] = [
    'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo',
    'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces',
  ];
  const houseOf = (planetSign: number) => ((planetSign - opts.lagnaSignIndex + 12) % 12) + 1;
  const copy: ChartResult = JSON.parse(JSON.stringify(base));
  copy.ascendant.signIndex = opts.lagnaSignIndex;
  copy.ascendant.sign = signs[opts.lagnaSignIndex];
  copy.planets.Moon.signIndex = opts.moonSignIndex;
  copy.planets.Moon.sign = signs[opts.moonSignIndex];
  copy.planets.Moon.house = houseOf(opts.moonSignIndex);
  copy.planets.Venus.signIndex = opts.venusSignIndex;
  copy.planets.Venus.sign = signs[opts.venusSignIndex];
  copy.planets.Venus.house = houseOf(opts.venusSignIndex);
  copy.planets.Mars.signIndex = opts.marsSignIndex;
  copy.planets.Mars.sign = signs[opts.marsSignIndex];
  copy.planets.Mars.house = houseOf(opts.marsSignIndex);
  if (typeof opts.jupiterSignIndex === 'number') {
    copy.planets.Jupiter.signIndex = opts.jupiterSignIndex;
    copy.planets.Jupiter.sign = signs[opts.jupiterSignIndex];
    copy.planets.Jupiter.house = houseOf(opts.jupiterSignIndex);
  }
  return copy;
}

describe('Part A1 — Love marriage vs Arranged marriage routes to choice_between (5 tests EN/HI/Hinglish)', () => {
  const chart = makeSampleChart();

  const cases = [
    {
      label: 'Hinglish cb_07 exact',
      q: 'Love marriage karun ya arranged marriage mere liye better rahega?',
    },
    {
      label: 'English direct choice',
      q: 'Should I go for a love marriage or an arranged marriage?',
    },
    {
      label: 'Hindi Devanagari',
      q: 'मेरे लिए लव मैरिज बेहतर रहेगा या अरेंज्ड मैरिज?',
    },
    {
      label: 'Hinglish short phrasing',
      q: 'Love ya arranged marriage — mere chart ke hisab se kya sahi hai?',
    },
    {
      label: 'English phrasing variant',
      q: 'Which is better suited for me, love marriage or arranged marriage?',
    },
  ];

  const kp = computeKpChart({
    birthUtc: new Date('1991-06-15T03:00:00Z'),
    lat: 28.6139,
    lng: 77.209,
    asOfUtc: new Date('2026-12-09T06:00:00Z'),
  });
  const parashari = computeParashariExtended({
    ascendant: chart.ascendant,
    planets: chart.planets,
    planetList: chart.planetList,
    houses: chart.houses,
  });
  const rulingPlanets = computeKpRulingPlanets(new Date('2026-12-09T06:00:00Z'), 28.6139, 77.209);

  for (const tc of cases) {
    it(`routes "${tc.label}" to choice_between and picks one option with 5th–7th link + Venus`, async () => {
      const cls = await classifyAskIntent14({question: tc.q, defaultPillar: 'kama', skipLlm: true});
      expect(cls.intent).toBe('choice_between');
      expect(cls.intent).not.toBe('compatibility');

      const assessment = computeChoiceBetweenAssessment({
        chart,
        kp,
        parashari,
        rulingPlanets,
        area: 'marriage_love',
        options: cls.options,
        birthTimeUnknown: false,
      });
      expect(assessment.options[0].toLowerCase()).toContain('love');
      expect(assessment.options[1].toLowerCase()).toContain('arranged');
      expect(assessment.chosenOption).toMatch(/love marriage|arranged marriage/i);
      expect(assessment.classicReason).toMatch(/5th|7th|Venus/i);
      expect(assessment.conditionForOtherOption.toLowerCase()).toMatch(/work|if|condition|also|when/);
    });
  }
});

describe('Part A2 — Third-party family questions (son/daughter/husband/wife EN/HI) route to third_party (5 tests)', () => {
  const chart = makeSampleChart();

  const cases = [
    {
      label: 'Daughter marriage in Hindi (tp_04)',
      q: 'मेरी बेटी की शादी कब तक होने के योग हैं?',
      expectChildMarriage: true,
    },
    {
      label: 'Son marriage in English',
      q: 'When will my son get married?',
      expectChildMarriage: true,
    },
    {
      label: 'Daughter career in English',
      q: 'How is my daughter’s career shaping up this year?',
      expectChildMarriage: false,
    },
    {
      label: 'Husband job change in Hindi',
      q: 'मेरे पति की नौकरी में बदलाव कब होगा?',
      expectChildMarriage: false,
    },
    {
      label: 'Wife health / timing in English',
      q: 'When will my wife get a good break in her work?',
      expectChildMarriage: false,
    },
  ];

  for (const tc of cases) {
    it(`routes "${tc.label}" to third_party with parent/user chart framing`, async () => {
      const cls = await classifyAskIntent14({question: tc.q, defaultPillar: 'kama', skipLlm: true});
      expect(cls.intent).toBe('third_party');
      expect(cls.intent).not.toBe('when_timing');

      const assessment = computeThirdPartyAssessment({
        chart,
        relation: cls.thirdPartyRelation ?? 'child',
        question: tc.q,
        birthTimeUnknown: false,
      });
      expect(assessment.parentChartNote.toLowerCase()).toContain('chart');
      expect(assessment.fullerReadingNote.toLowerCase()).toContain('birth date');
      if (tc.expectChildMarriage) {
        expect(assessment.isChildMarriage).toBe(true);
        expect(assessment.houseUsed).toBe(5);
        expect(assessment.derivedHouseUsed).toBe(11);
        expect(assessment.jupiterSign).toBeTruthy();
        expect(assessment.parentChartNote).toMatch(/5th/i);
        expect(assessment.parentChartNote).toMatch(/11th|7th from the 5th/i);
        expect(assessment.parentChartNote).toMatch(/Jupiter/i);
        expect(assessment.parentChartNote.toLowerCase()).toContain('parent');
      }
    });
  }
});

describe('Part A3 — Manglik reference-point rules (4 tests: full / partial-from-Moon / none / cancelled)', () => {
  const base = makeSampleChart();

  it('1) Full Manglik (Mars in 7th from Lagna and 7th from Moon)', () => {
    // Lagna Aries (0), Moon Aries (0), Venus Gemini (2), Mars Libra (6 -> 7th from Lagna & Moon), Jupiter Pisces (11 -> no aspect on Libra)
    const chart = cloneChartWithMarsHouses(base, {
      lagnaSignIndex: 0,
      moonSignIndex: 0,
      venusSignIndex: 2,
      marsSignIndex: 6,
      jupiterSignIndex: 11,
    });
    const fact = computeManglikFact(chart);
    expect(fact.classification).toBe('full');
    expect(fact.status).toBe('yes');
    expect(fact.referencePointsHit).toContain('Lagna');
    expect(fact.referencePointsHit).toContain('Moon');
    expect(fact.summaryLine).toMatch(/Lagna/i);
    expect(fact.summaryLine).toMatch(/7th/);
  });

  it('2) Partial Manglik — counted from Moon only (Mars in 9th from Lagna, 8th from Moon): NEVER cites 9th as reason', () => {
    // Lagna Aries (0), Mars Sagittarius (8 -> 9th from Lagna = NOT Manglik!),
    // Moon Taurus (1 -> Sagittarius is 8th from Moon = Manglik from Moon!),
    // Venus Cancer (3 -> Sagittarius is 6th from Venus), Jupiter Scorpio (7 -> no aspect on Sag)
    const chart = cloneChartWithMarsHouses(base, {
      lagnaSignIndex: 0,
      moonSignIndex: 1,
      venusSignIndex: 3,
      marsSignIndex: 8,
      jupiterSignIndex: 7,
    });
    const fact = computeManglikFact(chart);
    expect(fact.marsHouseFromLagna).toBe(9);
    expect(fact.marsHouseFromMoon).toBe(8);
    expect(fact.fromLagnaManglik).toBe(false);
    expect(fact.fromMoonManglik).toBe(true);
    expect(fact.classification).toBe('partial');
    expect(fact.summaryLine.toLowerCase()).toContain('partial — counted from');
    expect(fact.summaryLine).toContain('8th from Moon');
    expect(fact.summaryLine).not.toMatch(/9th house[^.]*manglik/i);

    const dosha = computeDoshaCheckAssessment({chart, question: 'Am I Manglik?', birthTimeUnknown: false});
    expect(dosha.plainReason.toLowerCase()).toContain('partial');
    expect(dosha.plainReason).toContain('8th from Moon');
  });

  it('3) Non-Manglik (Mars in 3rd from Lagna, 5th from Moon, 6th from Venus)', () => {
    // Lagna Aries (0), Mars Gemini (2 -> 3rd from Lagna), Moon Aquarius (10 -> 5th from Moon), Venus Capricorn (9 -> 6th from Venus)
    const chart = cloneChartWithMarsHouses(base, {
      lagnaSignIndex: 0,
      moonSignIndex: 10,
      venusSignIndex: 9,
      marsSignIndex: 2,
      jupiterSignIndex: 5,
    });
    const fact = computeManglikFact(chart);
    expect(fact.classification).toBe('none');
    expect(fact.status).toBe('no');
    expect(fact.referencePointsHit).toHaveLength(0);
    expect(fact.summaryLine.toLowerCase()).toContain('not in a manglik house');
  });

  it('4) Cancelled Manglik (Mars in own sign Aries in 1st from Lagna + Jupiter conjunction)', () => {
    const chart = cloneChartWithMarsHouses(base, {
      lagnaSignIndex: 0,
      moonSignIndex: 0,
      venusSignIndex: 3,
      marsSignIndex: 0, // 1st house Aries (Mars own sign)
      jupiterSignIndex: 0, // Conjunct Jupiter
    });
    const fact = computeManglikFact(chart);
    expect(fact.cancelled).toBe(true);
    expect(fact.classification).toBe('cancelled');
    expect(fact.cancellations.length).toBeGreaterThan(0);
    expect(fact.summaryLine.toLowerCase()).toMatch(/cancel|balanced/);
  });
});

describe('Part B F1 — Brain Dump chart sorting, takeaway card, feeling acknowledgement (6 tests EN/Hinglish)', () => {
  const chart = makeSampleChart();
  const mockNoClaude = async () => ({parsed: null, model: 'deterministic_fallback'});

  it('1) Mixed job vs startup + fear sentence: takeaway card present, feeling acknowledged, feeling NOT in not_in_hands', async () => {
    resetV2RoomsMemoryForTest();
    const res = await sortBrainDumpAndSaveLoops({
      uid: 'qa_bd_1',
      rawText: 'Should I stay in my job or start a startup? I am really scared of failing. Also need to talk to my manager about my raise.',
      chart,
      language: 'en',
      claudeCallerOverride: mockNoClaude,
    });
    expect(res.ok).toBe(true);
    expect(res.takeaway).toBeTruthy();
    expect(res.takeaway.headline.length).toBeGreaterThan(10);
    expect(res.takeaway.chartReason.length).toBeGreaterThan(6);
    expect(res.feelingNote).toBeTruthy();
    expect(res.feelingNote!.toLowerCase()).toMatch(/scared|normal/);
    // Pure feeling sentence must NOT be filed under not_in_hands
    expect(res.piles.not_in_hands.some((l) => /scared/i.test(l.text))).toBe(false);
    // Every item carries a chartReason
    for (const loop of res.loops) {
      expect(loop.chartReason && loop.chartReason.length > 5).toBe(true);
    }
  });

  it('2) Hinglish mixed dump with anxious feeling + family talk + wait for offer letter', async () => {
    resetV2RoomsMemoryForTest();
    const res = await sortBrainDumpAndSaveLoops({
      uid: 'qa_bd_2',
      rawText: 'Bahut ghabrahat ho rahi hai. Papa se shaadi ke baare mein baat karni hai. Offer letter ka wait kar raha hun next week tak.',
      chart,
      language: 'hinglish',
      claudeCallerOverride: mockNoClaude,
    });
    expect(res.ok).toBe(true);
    expect(res.feelingNote).toBeTruthy();
    expect(res.piles.needs_person.length).toBeGreaterThanOrEqual(1);
    expect(res.piles.needs_person[0].whoToTalkTo).toBeTruthy();
    expect(res.piles.wait_date.length).toBeGreaterThanOrEqual(1);
    expect(res.piles.not_in_hands.some((l) => /ghabrahat/i.test(l.text))).toBe(false);
  });

  it('3) Single-pile dump keeps other piles empty arrays so UI hides empty piles', async () => {
    resetV2RoomsMemoryForTest();
    const res = await sortBrainDumpAndSaveLoops({
      uid: 'qa_bd_3',
      rawText: 'Talk to my boss about switching to the product team',
      chart,
      language: 'en',
      claudeCallerOverride: mockNoClaude,
    });
    expect(res.piles.needs_person.length).toBe(1);
    expect(res.piles.not_in_hands.length).toBe(0);
    expect(res.takeaway.actionPrompt).toBeTruthy();
  });

  it('4) Money + market worry assigns market to not_in_hands and decision to decide_week/wait_date with chart reasons', async () => {
    resetV2RoomsMemoryForTest();
    const res = await sortBrainDumpAndSaveLoops({
      uid: 'qa_bd_4',
      rawText: 'Should I pay the flat deposit by 15 Dec? Also worried about tech layoffs and the economy.',
      chart,
      language: 'en',
      claudeCallerOverride: mockNoClaude,
    });
    expect(res.piles.not_in_hands.length).toBeGreaterThanOrEqual(1);
    expect(res.loops.every((l) => Boolean(l.chartReason))).toBe(true);
  });

  it('5) Detect feeling notes across EN, Hinglish, and Hindi', () => {
    expect(detectBrainDumpFeelingNote('I feel overwhelmed with everything', 'en')).toBeTruthy();
    expect(detectBrainDumpFeelingNote('Mujhe dar lag raha hai', 'hinglish')).toBeTruthy();
    expect(detectBrainDumpFeelingNote('मैं बहुत परेशान हूँ', 'hi')).toBeTruthy();
    expect(detectBrainDumpFeelingNote('Review flat lease agreement on Thursday', 'en')).toBeNull();
  });

  it('6) BrainDumpOverlay source enforces F1 UI requirements (plain pile names, hide empty piles, specific CTAs, Back to Home)', () => {
    const src = fs.readFileSync(path.resolve('src/components/v2/BrainDumpOverlay.tsx'), 'utf8');
    expect(src).toContain('Sort my thoughts');
    expect(src).toContain('Act on this week');
    expect(src).toContain('Wait for the right date');
    expect(src).toContain('Talk to someone');
    expect(src).toContain('Let it go for now');
    expect(src).toContain('See full answer');
    expect(src).toContain('Get my answer');
    expect(src).toContain('Who to talk to');
    expect(src).toContain('Park it');
    expect(src).toContain('Back to Home');
    expect(src).toContain('saved to Home');
  });
});

describe('Part B F2 & F4 — Practical step astro timing + Chart support strip + Validator', () => {
  const chart = makeSampleChart();

  it('builds Chart support bundle with required Dasha chip, zero English antardasha jargon, and engine-grounded stepAstroTimingLine', () => {
    const bundle = buildChartSupportBundle({
      chart,
      pillar: 'dharma',
      language: 'en',
      futureSlotDisplay: 'Thu, 9:30–11:00 AM',
      futureSlotWeekday: 'Thursday',
    });
    expect(bundle.chartSupportChips.some((c) => c.kind === 'dasha')).toBe(true);
    expect(bundle.chartSupportChips.length).toBeGreaterThanOrEqual(2);
    expect(bundle.stepAstroTimingLine.length).toBeGreaterThan(15);
    for (const chip of bundle.chartSupportChips) {
      expect(chip.label.toLowerCase()).not.toContain('antardasha');
      expect(chip.detail.toLowerCase()).not.toContain('antardasha');
    }
    const validation = validatePracticalStepAstroLayer({
      practicalStep: 'Shortlist two teams tonight.',
      stepAstroTimingLine: bundle.stepAstroTimingLine,
      chartSupportChips: bundle.chartSupportChips,
      language: 'en',
    });
    expect(validation.valid).toBe(true);
  });

  it('validator fails steps missing engine-grounded astro timing, missing Dasha chip, or leaking English jargon', () => {
    const missingTiming = validatePracticalStepAstroLayer({
      practicalStep: 'Shortlist two teams tonight.',
      stepAstroTimingLine: '',
      chartSupportChips: [{kind: 'dasha', label: 'Sun–Venus period', detail: 'Active period until May 2027.'}],
      language: 'en',
    });
    expect(missingTiming.valid).toBe(false);

    const missingDasha = validatePracticalStepAstroLayer({
      practicalStep: 'Shortlist two teams tonight.',
      stepAstroTimingLine: 'Thursday morning aligns with your career window.',
      chartSupportChips: [{kind: 'transit', label: 'Jupiter in 10th', detail: 'Supports growth.'}],
      language: 'en',
    });
    expect(missingDasha.valid).toBe(false);

    const jargonLeak = validatePracticalStepAstroLayer({
      practicalStep: 'Shortlist two teams tonight.',
      stepAstroTimingLine: 'Your Jupiter antardasha supports Thursday.',
      chartSupportChips: [{kind: 'dasha', label: 'Sun antardasha', detail: 'Active antardasha.'}],
      language: 'en',
    });
    expect(jargonLeak.valid).toBe(false);
  });
});

describe('Part B F3 & Part C — Visible astro-reason field on every screen + Home redesign hygiene', () => {
  it('scans Home, Ask, Brain Dump, Money tools, and Career tools for explicit astro-reason markers', () => {
    const screens = [
      'src/components/tabs/HomeTab.tsx',
      'src/components/tabs/AskTab.tsx',
      'src/components/v2/BrainDumpOverlay.tsx',
      'src/components/v2/MoneyRoomOverlay.tsx',
      'src/components/v2/CareerRoomOverlay.tsx',
    ];
    for (const rel of screens) {
      const src = fs.readFileSync(path.resolve(rel), 'utf8');
      expect(src, `${rel} must expose visible astro-reason fields`).toMatch(/data-astro-reason|chartReason/);
    }
  });

  it('AskTab renders chart strip, 6-section elaborate answer with reasoning steps, and Kundli aadhar', () => {
    const src = fs.readFileSync(path.resolve('src/components/tabs/AskTab.tsx'), 'utf8');
    expect(src).toContain('elaborateSections');
    expect(src).toContain('ask-chart-strip');
    expect(src).toContain('ask-kundli-aadhar');
    expect(src).toContain('whatToDoSteps');
  });

  it('HomeTab follows approved Build B Night-Sky layout with Kundli strip, Ask box, Road, Aapke kadam, and Parivaar', () => {
    const src = fs.readFileSync(path.resolve('src/components/tabs/HomeTab.tsx'), 'utf8');
    expect(src).toContain('home-kundli-strip');
    expect(src).toContain('home-ask-bar');
    expect(src).toContain('home-road-ahead-card');
    expect(src).toContain('home-aapke-kadam-card');
    expect(src).toContain('home-parivaar-card');
    expect(src).toContain('home-credits-left');
    expect(src).not.toContain('₹');
  });
});
