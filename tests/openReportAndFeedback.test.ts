import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {computeChart} from '../api/chart/engine.ts';
import {
  getClientDetail,
  getDashboardMetrics,
  resetConsoleMemoryForTest,
} from '../api/console/service.ts';
import {
  isTestingOpenReportEnabled,
  resetOrdersMemoryForTest,
} from '../api/orders/service.ts';
import {
  computeReportFeedbackSectionTotals,
  listUserReportFeedback,
  resetReportFeedbackMemoryForTest,
  saveReportFeedback,
} from '../api/packs/reportFeedback.ts';
import {scanPackSafety} from '../api/packs/safety.ts';
import {
  addDaysIsoDate,
  generateClarityPack,
  listPacksForReview,
  resetPacksMemoryForTest,
  togglePackStepCompletion,
} from '../api/packs/service.ts';
import {buildChartInBrief} from '../src/lib/chartInBrief.ts';
import type {PackPlanContent} from '../src/types/pack.ts';

// Reference test chart: 14 Mar 1994 06:20 Bengaluru
const REFERENCE_BENGALURU_CHART = {
  birthDate: '1994-03-14',
  birthTime: '06:20',
  timeConfidence: 'exact' as const,
  lat: 12.9716,
  lng: 77.5946,
  asOfDate: '2026-11-27',
};

const CLEAN_PLAN_WITH_CHART_WORDS: PackPlanContent = {
  headline: 'Aquarius rising steadiness helps you weigh your next role.',
  whatIsHappening: [
    'With Aquarius rising and Pisces Moon (birth star Revati), you prefer honest, quiet evaluation over rushed leaps.',
    'During your current life period of Venus and Jupiter sub-period, steady skill-building carries more weight than chasing hype.',
    'Saturn in Aquarius in the 1st house rewards patient preparation and clear boundaries.',
  ],
  options: [
    {
      title: 'Clarify scope before signing',
      summary: 'Ask two direct questions about day-to-day expectations.',
      upside: 'Replaces guesswork with concrete commitments.',
      tradeOff: 'Takes three extra days before giving your final answer.',
    },
    {
      title: 'Test an internal move',
      summary: 'Have one calm conversation with your manager about growth.',
      upside: 'Keeps stability while exploring new responsibilities.',
      tradeOff: 'Depends on current team budget.',
    },
    {
      title: 'Set a clear Friday decision mark',
      summary: 'Gather facts till Thursday evening and decide cleanly on Friday.',
      upside: 'Stops mental looping and restores sleep.',
      tradeOff: 'Requires letting go of the unchosen path.',
    },
  ],
  sevenDayPlan: [
    {id: 'step_1', dayLabel: 'Day 1', text: 'Write down your three non-negotiables.', done: false},
    {id: 'step_2', dayLabel: 'Day 2', text: 'Message one peer on the prospective team.', done: false},
    {id: 'step_3', dayLabel: 'Days 3–4', text: 'Compare weekly routine and total compensation.', done: false},
    {id: 'step_4', dayLabel: 'Day 5', text: 'Take a quiet walk without checking work chat.', done: false},
    {id: 'step_5', dayLabel: 'Days 6–7', text: 'Send your calm decision note.', done: false},
  ],
  whatToAvoid: [
    'Making a rushed choice late at night when tired.',
    'Comparing your pace to louder voices online.',
    'Ignoring day-to-day workload details.',
  ],
  checkInQuestion: 'Which conversation gave you the clearest sense of peace this week?',
};

describe('TESTING_OPEN_REPORT switch & auto-released Clarity Packs', () => {
  beforeEach(() => {
    resetOrdersMemoryForTest();
    resetPacksMemoryForTest();
    resetReportFeedbackMemoryForTest();
    resetConsoleMemoryForTest();
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
  });

  it('defaults TESTING_OPEN_REPORT to false in live defaults and toggles cleanly in beta mode', () => {
    try {
      expect(isTestingOpenReportEnabled(undefined)).toBe(false);

      setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta'});
      expect(isTestingOpenReportEnabled('true')).toBe(true);
      expect(isTestingOpenReportEnabled('false')).toBe(false);
      expect(isTestingOpenReportEnabled('FALSE')).toBe(false);
      expect(isTestingOpenReportEnabled('0')).toBe(false);
      expect(isTestingOpenReportEnabled('off')).toBe(false);
    } finally {
      resetLaunchFlagOverridesForTest();
    }
  });

  it('auto-releases Clarity Pack without payment or guide review when TESTING_OPEN_REPORT is true and lists it under auto_released filter', async () => {
    const uid = 'uid_open_test_1';
    const chart = computeChart(REFERENCE_BENGALURU_CHART);

    const {pack} = await generateClarityPack(
      {
        uid,
        userName: 'Ananya',
        userPhone: '+919999990101',
        chartInput: REFERENCE_BENGALURU_CHART,
        situation: 'career',
        contextAnswers: [0, 2, 0],
        note: 'Comparing two roles',
      },
      {
        testingOpenReport: true,
        astroNotesCaller: async () => ({
          model: 'gemini-3.1-flash-lite',
          payload: {
            notes: [
              {
                theme: 'Rising tone',
                text: `With ${chart.ascendant.sign} rising, calm planning works best.`,
                factIds: ['ASC_SIGN'],
              },
            ],
          },
        }),
        planWriter: async () => ({
          plan: CLEAN_PLAN_WITH_CHART_WORDS,
          writerProvider: 'claude-sonnet-4-5',
          warning: null,
        }),
      }
    );

    expect(pack.status).toBe('released');
    expect(pack.releasedBy).toBe('auto-test');
    expect(pack.releasedAt).toBeTruthy();
    expect(pack.checkInDate).toBe(addDaysIsoDate(pack.releasedAt!, 7));
    expect(pack.safetyFlags).toHaveLength(0);
    expect(pack.chartInBrief).toBeDefined();
    expect(pack.chartInBrief?.risingSign).toBe('Aquarius');
    expect(pack.chartInBrief?.moonSign).toBe('Pisces');
    expect(pack.chartInBrief?.birthStar).toBe('Revati');

    // Owner can immediately tick steps on an auto-released pack
    const toggled = await togglePackStepCompletion(uid, pack.id, 0, true);
    expect(toggled.pack.stepCompletions[0]).toBe(true);

    // Appears under /console/review "Auto-released (test)" filter and "released" filter, NOT in_review
    const autoReleasedList = await listPacksForReview('auto_released');
    expect(autoReleasedList.map((p) => p.id)).toContain(pack.id);
    const inReviewList = await listPacksForReview('in_review');
    expect(inReviewList.map((p) => p.id)).not.toContain(pack.id);
  });

  it('routes packs to guide in_review (still free, no payment) when TESTING_OPEN_REPORT is false', async () => {
    const uid = 'uid_guide_review_1';

    const {pack} = await generateClarityPack(
      {
        uid,
        chartInput: REFERENCE_BENGALURU_CHART,
        situation: 'career',
        contextAnswers: [0, 2, 0],
      },
      {
        testingOpenReport: false,
        astroNotesCaller: async () => ({
          model: 'gemini-3.1-flash-lite',
          payload: {
            notes: [{theme: 'Moon', text: 'Pisces Moon values quiet focus.', factIds: ['MOON_SIGN']}],
          },
        }),
        planWriter: async () => ({
          plan: CLEAN_PLAN_WITH_CHART_WORDS,
          writerProvider: 'claude-sonnet-4-5',
          warning: null,
        }),
      }
    );

    expect(pack.status).toBe('in_review');
    expect(pack.releasedBy).toBeNull();
    expect((await listPacksForReview('auto_released')).map((p) => p.id)).not.toContain(pack.id);
    expect((await listPacksForReview('in_review')).map((p) => p.id)).toContain(pack.id);
  });
});

describe('Your chart in brief (pure deterministic chartFacts builder)', () => {
  it('builds exact plain-language placements and periods for 14 Mar 1994 06:20 Bengaluru', () => {
    const chart = computeChart(REFERENCE_BENGALURU_CHART);
    const brief = buildChartInBrief(chart.chartFacts);

    expect(brief.risingSign).toBe('Aquarius');
    expect(brief.risingLabel).toBe('Aquarius rising');
    expect(brief.moonSign).toBe('Pisces');
    expect(brief.birthStar).toBe('Revati');
    expect(brief.sunSign).toBe('Aquarius');

    expect(brief.planets).toHaveLength(9);
    expect(brief.planets.map((p) => p.planet)).toEqual([
      'Sun',
      'Moon',
      'Mars',
      'Mercury',
      'Jupiter',
      'Venus',
      'Saturn',
      'Rahu',
      'Ketu',
    ]);
    for (const p of brief.planets) {
      expect(p.line).toContain(`${p.planet} in ${p.sign}`);
      expect(p.house).toBeGreaterThanOrEqual(1);
      expect(p.house).toBeLessThanOrEqual(12);
      expect(p.line).toMatch(/\d+(st|nd|rd|th) house/);
    }

    expect(brief.currentMainPeriod.lord).toBe('Venus');
    expect(brief.currentMainPeriod.endDate).toBe('2035-09-11');
    expect(brief.currentMainPeriod.line).toBe('Current life period: Venus, until Sep 2035');

    expect(brief.currentSubPeriod.lord).toBe('Jupiter');
    expect(brief.currentSubPeriod.endDate).toBe('2028-07-11');
    expect(brief.currentSubPeriod.line).toBe('Current sub-period: Jupiter, until Jul 2028');

    expect(brief.nextSubPeriod).not.toBeNull();
    expect(brief.nextSubPeriod?.lord).toBe('Saturn');
    expect(brief.nextSubPeriod?.startDate).toBe('2028-07-11');
    expect(brief.nextSubPeriod?.endDate).toBe('2031-09-11');
    expect(brief.nextSubPeriod?.line).toBe('Next sub-period: Saturn, Jul 2028 – Sep 2031');

    // Never leaks banned astrology system names or Sanskrit jargon in chartInBrief text
    const serialized = JSON.stringify(brief);
    expect(serialized).not.toMatch(/\b(vedic|parashari|jaimini|lahiri|sidereal|nakshatra|dasha|mahadasha|antardasha)\b/i);
  });

  it('gracefully hides house numbers when birth time confidence is unknown', () => {
    const chart = computeChart({
      ...REFERENCE_BENGALURU_CHART,
      birthTime: null,
      timeConfidence: 'unknown',
    });
    const brief = buildChartInBrief(chart.chartFacts);

    expect(brief.risingLabel).toBe('Birth time needed');
    expect(brief.risingLowConfidence).toBe(true);
    expect(brief.planets.every((p) => p.house === null)).toBe(true);
    expect(brief.planets.every((p) => !p.line.includes('house'))).toBe(true);
  });
});

describe('Safety rules allow sign/planet/house/birth-star names while blocking systems & harm', () => {
  it('produces zero safety flags for plain sign, planet, house, and birth-star wording', () => {
    const flags = scanPackSafety(CLEAN_PLAN_WITH_CHART_WORDS);
    expect(flags).toHaveLength(0);
  });

  it('still blocks astrology system names, fear, guarantees, medical, and death language', () => {
    const unsafe: PackPlanContent = {
      ...CLEAN_PLAN_WITH_CHART_WORDS,
      headline: 'This Vedic KP Parashari Lahiri reading is 100% certain.',
      whatIsHappening: [
        'Stop taking your medication right away because of a bad omen.',
        'Jaimini sidereal rules guarantee you will win the court case.',
        'Beware of sudden death or serious accident next month.',
      ],
    };

    const flags = scanPackSafety(unsafe);
    const categories = new Set(flags.map((f) => f.category));
    expect(categories.has('jargon')).toBe(true);
    expect(categories.has('guarantee')).toBe(true);
    expect(categories.has('medical')).toBe(true);
    expect(categories.has('fear')).toBe(true);
    expect(categories.has('death_or_harm')).toBe(true);
  });
});

describe('Reality-testing reportFeedback service & console aggregations', () => {
  beforeEach(() => {
    resetOrdersMemoryForTest();
    resetPacksMemoryForTest();
    resetReportFeedbackMemoryForTest();
    resetConsoleMemoryForTest();
  });

  it('saves section feedback, aggregates totals per section for dashboard, and exposes per-user ratings in client view', async () => {
    const uid = 'uid_feedback_1';
    const {pack} = await generateClarityPack(
      {
        uid,
        userName: 'Kabir',
        userPhone: '+919999990202',
        chartInput: REFERENCE_BENGALURU_CHART,
        situation: 'career',
        contextAnswers: [0, 2, 0],
      },
      {
        testingOpenReport: true,
        astroNotesCaller: async () => ({
          model: 'gemini-3.1-flash-lite',
          payload: {
            notes: [{theme: 'Rising', text: 'Aquarius rising values clarity.', factIds: ['ASC_SIGN']}],
          },
        }),
        planWriter: async () => ({
          plan: CLEAN_PLAN_WITH_CHART_WORDS,
          writerProvider: 'claude-sonnet-4-5',
          warning: null,
        }),
      }
    );

    await saveReportFeedback({
      uid,
      packId: pack.id,
      section: 'chart_in_brief',
      rating: 'accurate',
      comment: 'Matches my birth chart exactly.',
    });
    await saveReportFeedback({
      uid,
      packId: pack.id,
      section: 'what_is_happening',
      rating: 'partly',
      comment: 'Close, though my timeline is slightly faster.',
    });
    await saveReportFeedback({
      uid,
      packId: pack.id,
      section: 'seven_day_plan',
      rating: 'not_really',
      comment: 'Too many steps for one week.',
    });

    const userItems = await listUserReportFeedback(uid, pack.id);
    expect(userItems).toHaveLength(3);

    const totals = computeReportFeedbackSectionTotals(userItems);
    expect(totals.find((t) => t.section === 'chart_in_brief')).toMatchObject({
      accurate: 1,
      partly: 0,
      notReally: 0,
      total: 1,
    });
    expect(totals.find((t) => t.section === 'what_is_happening')).toMatchObject({
      accurate: 0,
      partly: 1,
      notReally: 0,
      total: 1,
    });
    expect(totals.find((t) => t.section === 'seven_day_plan')).toMatchObject({
      accurate: 0,
      partly: 0,
      notReally: 1,
      total: 1,
    });

    // Dashboard window metrics include section totals
    const dashboard = await getDashboardMetrics(new Date());
    expect(dashboard.today.reportFeedbackTotal).toBe(3);
    expect(
      dashboard.today.reportFeedbackBySection.find((s) => s.section === 'chart_in_brief')?.accurate
    ).toBe(1);

    // Client detail view includes per-user reportFeedback
    const detail = await getClientDetail(uid);
    expect(detail).not.toBeNull();
    expect(detail?.reportFeedback).toHaveLength(3);
    expect(detail?.reportFeedback.some((f) => f.comment.includes('birth chart'))).toBe(true);
  });

  it('rejects comments longer than 300 characters', async () => {
    await expect(
      saveReportFeedback({
        uid: 'uid_long_comment',
        packId: 'pack_1',
        section: 'option_1',
        rating: 'accurate',
        comment: 'x'.repeat(301),
      })
    ).rejects.toThrow(/300/);
  });
});
