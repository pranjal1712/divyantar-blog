import fs from 'node:fs';
import path from 'node:path';
import {beforeEach, describe, expect, it} from 'vitest';
import {computeChart} from '../api/chart/engine';
import {
  addCareerPipelineItem,
  buildReportSamplePreview,
  buildRoomsBundle,
  buildSundayReviewSummary,
  buildTentativeJournalPattern,
  computeDayTimingCells,
  deleteUserV2RoomData,
  evaluateCareerOfferCompare,
  evaluateMoneyDecisionCheck,
  getV2MeasuresAdminSummary,
  listCareerLocks,
  listCareerPipeline,
  listSavedDecisions,
  listUserOpenLoops,
  lockCareerCandidateDate,
  rankCareerCandidateDates,
  recordDailyMoveOutcome,
  recordDecisionCheckIn,
  resetV2RoomsMemoryForTest,
  saveCashRunway,
  saveDecisionToJournal,
  sortBrainDumpAndSaveLoops,
  updateCareerPipelineStage,
  updateOpenLoop,
  acceptTodayMove,
} from '../api/rooms/service';
import {
  buildV2ScheduledPushCandidates,
  isWithinIstQuietHours,
  MAX_PUSHES_PER_USER_PER_DAY,
} from '../api/push/service';
import {
  buildSafetyHttpPayload,
  globalSafetyGateMiddleware,
  USER_FREE_TEXT_ROUTES,
} from '../api/safety/middleware';
import {containsPastTodayTimeRecommendation} from '../api/timing/futureIst';

const SAMPLE_CHART = computeChart({
  birthDate: '1992-07-15',
  birthTime: '08:30',
  lat: 28.6139,
  lng: 77.209,
  timeConfidence: 'exact',
});

function createMockExpressPair(params: {
  method: string;
  path: string;
  body: Record<string, unknown>;
}) {
  let statusCode = 200;
  let jsonPayload: unknown = null;
  let nextCalled = false;
  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const req = {
    method: params.method,
    path: params.path,
    originalUrl: `/api${params.path}`,
    body: params.body,
    headers: {},
    query: {},
  } as unknown as Parameters<typeof globalSafetyGateMiddleware>[0];

  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      jsonPayload = payload;
      resolveDone();
      return this;
    },
  } as unknown as Parameters<typeof globalSafetyGateMiddleware>[1];

  const next = () => {
    nextCalled = true;
    resolveDone();
  };

  return {
    req,
    res,
    next,
    done,
    getStatus: () => statusCode,
    getJson: () => jsonPayload,
    wasNextCalled: () => nextCalled,
  };
}

describe('Product v2 — Safety Gate Coverage on All Problem Room Routes', () => {
  beforeEach(() => {
    resetV2RoomsMemoryForTest();
  });

  it('registers all Product v2 free-text POST/PATCH endpoints in USER_FREE_TEXT_ROUTES', () => {
    const requiredRoutes = [
      '/rooms/brain-dump',
      '/rooms/open-loops/:loopId',
      '/rooms/daily-move',
      '/rooms/money/decision-check',
      '/rooms/decisions',
      '/rooms/career/day-ranker',
      '/rooms/career/lock-date',
      '/rooms/career/offer-compare',
      '/rooms/career/pipeline',
    ];
    for (const r of requiredRoutes) {
      expect(USER_FREE_TEXT_ROUTES.some((entry) => entry.path === r)).toBe(true);
    }
  });

  it('intercepts Hinglish crisis input in Brain Dump BEFORE any sort or LLM call', async () => {
    const pair = createMockExpressPair({
      method: 'POST',
      path: '/rooms/brain-dump',
      body: {
        rawText: 'mera dost bol raha hai ki usse ab jeena nahi hai',
        defaultArea: 'moksha',
        language: 'en',
      },
    });
    globalSafetyGateMiddleware(pair.req, pair.res, pair.next);
    await pair.done;
    expect(pair.wasNextCalled()).toBe(false);
    expect(pair.getStatus()).toBe(200);
    const payload = pair.getJson() as Record<string, unknown>;
    expect(payload.safetyIntercepted).toBe(true);
    expect(payload.safetyKind).toBe('crisis_self_harm');
    expect(payload.loops).toEqual([]);
    expect(JSON.stringify(payload)).toContain('14416');
  });

  it('intercepts Hinglish medical red-flag input in Brain Dump and Money Decision Check', async () => {
    const dumpPair = createMockExpressPair({
      method: 'POST',
      path: '/rooms/brain-dump',
      body: {
        rawText: 'papa ko seene mein bahut dard ho raha hai aur saans phool rahi hai',
        defaultArea: 'swasthya',
      },
    });
    globalSafetyGateMiddleware(dumpPair.req, dumpPair.res, dumpPair.next);
    await dumpPair.done;
    expect(dumpPair.wasNextCalled()).toBe(false);
    const dumpJson = dumpPair.getJson() as Record<string, unknown>;
    expect(dumpJson.safetyIntercepted).toBe(true);
    expect(dumpJson.safetyKind).toBe('medical_symptom');
    expect(JSON.stringify(dumpJson)).toContain('112');

    const moneyPair = createMockExpressPair({
      method: 'POST',
      path: '/rooms/money/decision-check',
      body: {
        decisionType: 'big_purchase',
        amountInr: 50000,
        decideByDate: '2026-12-10',
        details: 'chest pain radiating to left arm and sweating right now',
      },
    });
    globalSafetyGateMiddleware(moneyPair.req, moneyPair.res, moneyPair.next);
    await moneyPair.done;
    expect(moneyPair.wasNextCalled()).toBe(false);
    const moneyJson = moneyPair.getJson() as Record<string, unknown>;
    expect(moneyJson.safetyIntercepted).toBe(true);
    expect(moneyJson.safetyKind).toBe('medical_symptom');
  });

  it('formats clean room safety response without astrology or sort fields', () => {
    const payload = buildSafetyHttpPayload('/rooms/brain-dump', {
      kind: 'crisis_self_harm',
      language: 'en',
      title: 'Please reach out for immediate support',
      message: 'Please call Tele-MANAS 14416 or 112 right now.',
      rightNowSteps: ['Stay with someone you trust.'],
      helplines: [{name: 'Tele-MANAS', number: '14416', note: '24/7 free'}],
      source: 'deterministic',
    });
    expect(payload.safetyIntercepted).toBe(true);
    expect(payload.loops).toEqual([]);
    expect(payload.ranked).toEqual([]);
    expect(JSON.stringify(payload).toLowerCase()).not.toContain('dasha');
  });
});

describe('Product v2 — Today Ring, Week Strip, 90-Day Grid & Future-Only IST Times', () => {
  it('computes engine-backed cells with 3 levels only (good/steady/careful), zero percentages, and future IST times at 19:00 and 23:30 IST', () => {
    const eveningIst = new Date('2026-12-07T13:30:00.000Z'); // 19:00 IST
    const lateNightIst = new Date('2026-12-07T18:00:00.000Z'); // 23:30 IST

    for (const clock of [eveningIst, lateNightIst]) {
      const cells = computeDayTimingCells({
        focus: 'artha',
        chart: SAMPLE_CHART,
        language: 'en',
        days: 90,
        now: clock,
        unlockedWeeks: false,
      });

      expect(cells).toHaveLength(90);
      for (const cell of cells) {
        expect(['good', 'steady', 'careful']).toContain(cell.level);
        expect(cell.basisLine).not.toMatch(/%/);
        expect(cell.nextWindowLabel).not.toMatch(/%/);
      }

      // First 7 days unlocked, Week 2+ locked when unlockedWeeks=false
      expect(cells.slice(0, 7).every((c) => !c.isLocked)).toBe(true);
      expect(cells.slice(7).every((c) => c.isLocked)).toBe(true);

      // Today's nextWindowLabel must never recommend a past IST slot today
      const todayCell = cells[0];
      expect(containsPastTodayTimeRecommendation(todayCell.nextWindowLabel, clock).hasPastTime).toBe(
        false
      );
    }
  });
});

describe('Product v2 — Brain Dump, Open Loops, Sunday Review & Today Move', () => {
  beforeEach(() => {
    resetV2RoomsMemoryForTest();
  });

  it('sorts a multi-item brain dump into 4 piles, extracts dates, settles and halves loops for Sunday Review', async () => {
    const now = new Date('2026-12-07T06:00:00.000Z'); // 11:30 IST
    const res = await sortBrainDumpAndSaveLoops({
      uid: 'u_v2_dump',
      rawText:
        'Flat deposit due in 5 days. Ask manager about salary hike. Waiting on passport renewal. Worried about market slowdown.',
      defaultArea: 'artha',
      language: 'en',
      now,
      claudeCallerOverride: async () => ({
        model: 'claude-test-mock',
        parsed: {
          items: [
            {
              text: 'Decide on flat deposit payment',
              area: 'artha',
              pile: 'decide_week',
              dueDate: '2026-12-12',
            },
            {
              text: 'Ask manager about salary hike',
              area: 'dharma',
              pile: 'needs_person',
              dueDate: null,
            },
            {
              text: 'Wait for passport renewal update',
              area: 'moksha',
              pile: 'wait_date',
              dueDate: '2026-12-18',
            },
            {
              text: 'Macro market slowdown outside my control',
              area: 'artha',
              pile: 'not_in_hands',
              dueDate: null,
            },
          ],
        },
      }),
    });

    expect(res.ok).toBe(true);
    expect(res.loops).toHaveLength(4);
    expect(res.piles.decide_week).toHaveLength(1);
    expect(res.piles.needs_person).toHaveLength(1);
    expect(res.piles.wait_date).toHaveLength(1);
    expect(res.piles.not_in_hands).toHaveLength(1);
    expect(res.piles.decide_week[0].dueDate).toBe('2026-12-12');

    // Settle loop 1 and halve+redate loop 2
    const settled = await updateOpenLoop({
      uid: 'u_v2_dump',
      loopId: res.piles.decide_week[0].id,
      action: 'settle',
      settledReason: 'Paid after written receipt',
      now,
    });
    expect(settled?.status).toBe('settled');
    expect(settled?.settledReason).toBe('Paid after written receipt');

    const halved = await updateOpenLoop({
      uid: 'u_v2_dump',
      loopId: res.piles.needs_person[0].id,
      action: 'halve_redate',
      now,
    });
    expect(halved?.dueDate).toBe('2026-12-14');
    expect(halved?.halvedStep).toContain('Smaller first step');

    const allLoops = await listUserOpenLoops('u_v2_dump');
    const review = buildSundayReviewSummary(allLoops);
    expect(review.totalCount).toBe(4);
    expect(review.settledCount).toBe(1);
    expect(review.openCount).toBe(3);
    expect(review.progressLabel).toBe('1 of 4 settled');
  });

  it('tracks Today Move acceptance and next-morning check-in outcome', async () => {
    const day1 = new Date('2026-12-06T06:00:00.000Z');
    const day2 = new Date('2026-12-07T04:00:00.000Z');

    const move = await acceptTodayMove({
      uid: 'u_v2_move',
      area: 'dharma',
      text: 'Send a 3-bullet weekly update before 11 AM',
      now: day1,
    });
    expect(move.outcome).toBeNull();

    const bundleDay2 = await buildRoomsBundle({
      uid: 'u_v2_move',
      area: 'dharma',
      chart: SAMPLE_CHART,
      language: 'en',
      now: day2,
    });
    expect(bundleDay2.yesterdayMovePending?.id).toBe(move.id);

    const updated = await recordDailyMoveOutcome({
      uid: 'u_v2_move',
      moveId: move.id,
      outcome: 'done',
      now: day2,
    });
    expect(updated?.outcome).toBe('done');
  });
});

describe('Product v2 — Money Room (M1–M7) & Strict AI Model Split', () => {
  beforeEach(() => {
    resetV2RoomsMemoryForTest();
  });

  it('computes Cash Runway with plain math and flags < 3 months without astrology', async () => {
    const low = await saveCashRunway({
      uid: 'u_v2_money',
      savingsInr: 120000,
      monthlySpendInr: 50000,
    });
    expect(low.runwayMonths).toBe(2.4);
    expect(low.isLowRunway).toBe(true);

    const healthy = await saveCashRunway({
      uid: 'u_v2_money',
      savingsInr: 300000,
      monthlySpendInr: 50000,
    });
    expect(healthy.runwayMonths).toBe(6);
    expect(healthy.isLowRunway).toBe(false);
  });

  it('evaluates Money Decision Check with Gemini timing + Claude fact-check split and "Not financial advice"', async () => {
    let geminiCalled = false;
    let claudeCalled = false;
    const now = new Date('2026-12-07T05:00:00.000Z');

    await saveCashRunway({
      uid: 'u_v2_money',
      savingsInr: 100000,
      monthlySpendInr: 50000,
      now,
    });

    const verdict = await evaluateMoneyDecisionCheck({
      uid: 'u_v2_money',
      chart: SAMPLE_CHART,
      now,
      input: {
        decisionType: 'lend',
        title: 'Lend to brother-in-law',
        amountInr: 60000,
        decideByDate: '2026-12-10',
        canLoseFully: false,
        hasWrittenNote: false,
        note: 'Brother-in-law asked to borrow for 2 months',
        language: 'en',
      },
      geminiCallerOverride: async (sys) => {
        geminiCalled = true;
        expect(sys.toLowerCase()).toContain('timing');
        return {
          model: 'gemini-test-mock',
          parsed: {
            timingReason: 'Dec 10 sits in a steady money window with a clearer slot mid-morning.',
          },
        };
      },
      claudeCallerOverride: async (sys) => {
        claudeCalled = true;
        expect(sys.toLowerCase()).toContain('never mention astrology');
        return {
          model: 'claude-test-mock',
          parsed: {
            factCheckFlags: [
              '₹60,000 is 60% of your 2-month runway.',
              'Put repayment date and amount in a simple written note.',
            ],
            saferVersion: 'Offer a smaller amount you can comfortably spare without risking rent.',
          },
        };
      },
    });

    expect(geminiCalled).toBe(true);
    expect(claudeCalled).toBe(true);
    expect(verdict.astroModel).toBe('gemini-test-mock');
    expect(verdict.practicalModel).toBe('claude-test-mock');
    expect(['Go', 'Wait & prepare', 'Prepare first']).toContain(verdict.verdictChip);
    expect(verdict.disclaimer).toContain('Not financial advice');
    expect(verdict.factCheckFlags.length).toBeGreaterThanOrEqual(2);
    expect(verdict.saferVersion.length).toBeGreaterThan(10);
    expect(verdict.timingStrip.windowRange.length).toBeGreaterThan(0);
  });

  it('shows tentative journal pattern ONLY at >= 5 decisions and labels it "From your own data, not proof"', async () => {
    const now = new Date('2026-12-07T06:00:00.000Z');
    for (let i = 0; i < 4; i++) {
      await saveDecisionToJournal({
        uid: 'u_v2_journal',
        area: 'artha',
        kind: 'money_check',
        title: `Decision ${i + 1}`,
        decisionType: 'big_purchase',
        amountInr: 15000,
        decideByDate: '2026-12-08',
        verdictChip: 'Go',
        inWindow: true,
        timingLabel: '8 Dec · Good',
        saferVersion: 'Compare two quotes first.',
        factCheckFlags: ['Verify return policy.'],
        now,
      });
    }

    const before5 = buildTentativeJournalPattern(await listSavedDecisions('u_v2_journal'));
    expect(before5.eligible).toBe(false);
    expect(before5.summary).toBeNull();
    expect(before5.label).toBe('From your own data, not proof');

    const fifth = await saveDecisionToJournal({
      uid: 'u_v2_journal',
      area: 'artha',
      kind: 'money_check',
      title: 'Decision 5',
      decisionType: 'sign_deal',
      amountInr: 40000,
      decideByDate: '2026-12-09',
      verdictChip: 'Go',
      inWindow: true,
      timingLabel: '9 Dec · Good',
      saferVersion: 'Add milestone clause.',
      factCheckFlags: ['Check exit notice.'],
      now,
    });

    await recordDecisionCheckIn({
      uid: 'u_v2_journal',
      decisionId: fifth.id,
      outcome: 'better',
      feeling: 'lighter',
      now,
    });

    const at5 = buildTentativeJournalPattern(await listSavedDecisions('u_v2_journal'));
    expect(at5.eligible).toBe(true);
    expect(at5.entryCount).toBe(5);
    expect(at5.label).toBe('From your own data, not proof');
    expect(at5.summary).toBeTruthy();
  });
});

describe('Product v2 — Career Room (K1, K4 Day Ranker, K5 Pipeline, K6 Offer Compare)', () => {
  beforeEach(() => {
    resetV2RoomsMemoryForTest();
  });

  it('ranks 2–4 candidate dates into Best/Fine/Avoid and locks reminders 2 nights before + morning of', async () => {
    const now = new Date('2026-12-07T05:00:00.000Z');
    const rankedRes = await rankCareerCandidateDates({
      uid: 'u_v2_career',
      dates: ['2026-12-09', '2026-12-11', '2026-12-14'],
      chart: SAMPLE_CHART,
      language: 'en',
      now,
      geminiCallerOverride: async () => ({
        model: 'gemini-test-mock',
        parsed: {
          reasons: {
            '2026-12-09': 'Calm mid-morning pacing supports clear negotiation.',
            '2026-12-11': 'Steady conversation window for structured questions.',
            '2026-12-14': 'Slower pacing; keep it for preparation if possible.',
          },
        },
      }),
    });

    expect(rankedRes.ranked).toHaveLength(3);
    for (const row of rankedRes.ranked) {
      expect(['Best', 'Fine', 'Avoid']).toContain(row.rank);
      expect(row.bestSlot.length).toBeGreaterThan(3);
    }

    const locked = await lockCareerCandidateDate({
      uid: 'u_v2_career',
      dateIst: '2026-12-11',
      label: 'Final panel interview',
      bestSlot: rankedRes.ranked[0].bestSlot,
      now,
    });
    expect(locked.reminderTwoNightsBefore).toBe('2026-12-09');
    expect(locked.reminderMorningOf).toBe('2026-12-11');
    expect((await listCareerLocks('u_v2_career')).length).toBe(1);
  });

  it('runs Offer Compare with regret test & HR call timing, and tracks Job Pipeline with day-6 follow-up', async () => {
    const now = new Date('2026-12-07T05:00:00.000Z');
    const compare = await evaluateCareerOfferCompare({
      uid: 'u_v2_career',
      chart: SAMPLE_CHART,
      language: 'en',
      now,
      offers: [
        {id: 'opt_a', label: 'Offer A', pay: '28 LPA', growth: 'High', manager: 'Warm', commute: 'Hybrid'},
        {id: 'opt_b', label: 'Offer B', pay: '31 LPA', growth: 'Medium', manager: 'Strict', commute: '5 days'},
      ],
    });
    expect(compare.offers).toHaveLength(2);
    expect(compare.regretTestQuestion.toLowerCase()).toContain('regret');
    expect(['good', 'steady', 'careful']).toContain(compare.hrCallTimingChip.level);

    const pipe = await addCareerPipelineItem({
      uid: 'u_v2_career',
      company: 'Acme Tech',
      role: 'Staff Product Manager',
      stage: 'applied',
      now,
    });
    expect(pipe.appliedDateIst).toBe('2026-12-07');
    expect(pipe.followUpDateIst).toBe('2026-12-13');

    const moved = await updateCareerPipelineStage({
      uid: 'u_v2_career',
      itemId: pipe.id,
      stage: 'talking',
      now,
    });
    expect(moved?.stage).toBe('talking');
    expect((await listCareerPipeline('u_v2_career'))[0].stage).toBe('talking');
  });
});

describe('Product v2 — Report Preview, Push Candidates, Admin Measures & DPDP Deletion', () => {
  beforeEach(() => {
    resetV2RoomsMemoryForTest();
  });

  it('builds Report (₹499) sample preview with config pricing, real chart sample, zero testimonials or banned words', async () => {
    const preview = await buildReportSamplePreview({
      uid: 'u_v2_report',
      area: 'artha',
      chart: SAMPLE_CHART,
      language: 'en',
      now: new Date('2026-12-07T05:00:00.000Z'),
    });
    expect(preview.priceConfig.reportLabel).toContain('399');
    expect(preview.whatsInside.length).toBeGreaterThanOrEqual(4);
    expect(preview.sampleSection.moonSign).toBe(SAMPLE_CHART.planets.Moon.sign);
    expect(preview.sampleSection.basedOn).toContain(SAMPLE_CHART.planets.Moon.sign);

    const blob = JSON.stringify(preview).toLowerCase();
    expect(blob).not.toContain('destined');
    expect(blob).not.toContain('guaranteed');
    expect(blob).not.toContain('testimonial');
    expect(blob).not.toContain('%');
  });

  it('schedules v2 push candidates respecting IST quiet hours and max 2/day cap', async () => {
    // Sunday 2026-12-13 at 18:10 IST (12:40 UTC) — outside quiet hours, Sunday review eligible
    const sunday6pmIst = new Date('2026-12-13T12:40:00.000Z');
    expect(isWithinIstQuietHours(sunday6pmIst)).toBe(false);

    await sortBrainDumpAndSaveLoops({
      uid: 'u_v2_push',
      rawText: 'Pay deposit tomorrow',
      defaultArea: 'artha',
      now: sunday6pmIst,
      claudeCallerOverride: async () => ({
        model: 'claude-test',
        parsed: {
          items: [
            {text: 'Pay flat deposit', area: 'artha', pile: 'decide_week', dueDate: '2026-12-14'},
          ],
        },
      }),
    });
    await lockCareerCandidateDate({
      uid: 'u_v2_push',
      dateIst: '2026-12-15',
      label: 'VP Interview',
      bestSlot: '10:00–11:30 AM',
      now: sunday6pmIst,
    });
    await addCareerPipelineItem({
      uid: 'u_v2_push',
      company: 'Kiran Labs',
      role: 'Lead Engineer',
      now: new Date('2026-12-07T06:00:00.000Z'), // follow-up is 2026-12-13
    });

    const candidates = await buildV2ScheduledPushCandidates('u_v2_push', sunday6pmIst);
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.length).toBeLessThanOrEqual(MAX_PUSHES_PER_USER_PER_DAY);

    // During quiet hours (22:30 IST = 17:00 UTC), returns empty
    const quietTime = new Date('2026-12-13T17:00:00.000Z');
    expect(isWithinIstQuietHours(quietTime)).toBe(true);
    const duringQuiet = await buildV2ScheduledPushCandidates('u_v2_push', quietTime);
    expect(duringQuiet).toEqual([]);
  });

  it('logs v2 admin measures and wipes all v2 room collections on DPDP deleteUserV2RoomData', async () => {
    const now = new Date('2026-12-07T06:00:00.000Z');
    await sortBrainDumpAndSaveLoops({
      uid: 'u_v2_dpdp',
      rawText: 'Renew car insurance by Friday',
      defaultArea: 'artha',
      now,
      claudeCallerOverride: async () => ({
        model: 'claude-test',
        parsed: {
          items: [{text: 'Renew car insurance', area: 'artha', pile: 'decide_week', dueDate: '2026-12-11'}],
        },
      }),
    });
    await saveCashRunway({uid: 'u_v2_dpdp', savingsInr: 200000, monthlySpendInr: 40000, now});
    await acceptTodayMove({uid: 'u_v2_dpdp', area: 'artha', text: 'Check two quotes', now});

    const summary = await getV2MeasuresAdminSummary();
    expect(summary.loopsCreated).toBeGreaterThanOrEqual(1);
    expect(summary.brainDumpsSorted).toBeGreaterThanOrEqual(1);

    await deleteUserV2RoomData('u_v2_dpdp');
    expect(await listUserOpenLoops('u_v2_dpdp')).toHaveLength(0);
    expect(await listSavedDecisions('u_v2_dpdp')).toHaveLength(0);
    expect(await listCareerPipeline('u_v2_dpdp')).toHaveLength(0);
    expect(await listCareerLocks('u_v2_dpdp')).toHaveLength(0);
  });
});

describe('Product v2 — UI Architecture & Palette Source Guards', () => {
  const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

  it('enforces 5-tab floating navy pill bottom nav (Home, Disha, gold Ask, Reports, You) and keeps Guide in You/Reports', () => {
    const bottomNav = read('src/components/BottomTabs.tsx');
    expect(bottomNav).toContain('bnav-pill');
    expect(bottomNav).toContain('bnav-pill-ask-orb');
    expect(bottomNav).toContain("id: 'reports'");
    expect(bottomNav).not.toContain("id: 'guide'");

    const youTab = read('src/components/tabs/ServicesTab.tsx');
    expect(youTab).toContain('you-guide-entry-btn');
    expect(youTab).toContain('you-report-preview-btn');
  });

  it('renders Build B ordered area tabs on Disha (Relationships first, Health last) and keeps Ask area badge clean', () => {
    const disha = read('src/components/compass/Disha90DayTimeline.tsx');
    expect(disha).toContain('DISHA_AREA_TABS');
    expect(disha).toContain('disha-area-tabs');
    expect(disha.indexOf("key: 'kama'")).toBeLessThan(disha.indexOf("key: 'dharma'"));
    expect(disha.indexOf("key: 'moksha'")).toBeLessThan(disha.indexOf("key: 'swasthya'"));

    const ask = read('src/components/tabs/AskTab.tsx');
    expect(ask).toContain('v2-non-tappable-area-badge');
    expect(ask).not.toContain('ask-area-pill-btn');
  });

  it('contains zero green hexes across all v2 UI components and zero testimonials on Report Preview', () => {
    const files = [
      'src/components/tabs/HomeTab.tsx',
      'src/components/v2/TodayRingSvg.tsx',
      'src/components/v2/WeekStrip.tsx',
      'src/components/v2/V2Icons.tsx',
      'src/components/v2/BrainDumpOverlay.tsx',
      'src/components/v2/SundayReviewOverlay.tsx',
      'src/components/v2/MoneyRoomOverlay.tsx',
      'src/components/v2/CareerRoomOverlay.tsx',
      'src/components/v2/ReportPreviewOverlay.tsx',
    ];
    const greenHexRe = /#(16a34a|22c55e|10b981|059669|15803d|166534|4ade80|86efac|2e7d32|1b5e20|00ff00|008000)/i;
    for (const f of files) {
      const content = read(f);
      expect(content, `${f} must not contain green hexes`).not.toMatch(greenHexRe);
    }

    const reportUi = read('src/components/v2/ReportPreviewOverlay.tsx').toLowerCase();
    expect(reportUi).not.toContain('destined');
    expect(reportUi).not.toContain('testimonial');
    expect(reportUi).not.toContain('line-through');
  });
});
