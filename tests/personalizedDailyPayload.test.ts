import {beforeEach, describe, expect, it} from 'vitest';
import {computeChart} from '../api/chart/engine.ts';
import {
  getOrCreateDailyPayload,
  resetDailyPayloadMemoryForTest,
} from '../api/daily/payloadService.ts';
import {
  BANNED_GENERIC_PHRASES,
  COLD_START_CHIPS_BY_AREA,
  buildUserAreaContextBundle,
  detectVerbatimLoopInsertion,
  extractDailyEngineFacts,
  getGenericGuardStats,
  hasIncompleteEnding,
  normalizeLineForRepeatCheck,
  resetGenericGuardStatsForTest,
  validateDailyCopyWithGenericGuard,
} from '../api/daily/personalization.ts';
import {
  createOpenLoopFromContextChip,
  resetV2RoomsMemoryForTest,
  sortBrainDumpAndSaveLoops,
} from '../api/rooms/service.ts';
import type {ChartInput} from '../src/types/chart.ts';
import type {PersonalContextRecord, PillarKey} from '../src/types/compass.ts';
import type {OpenLoopRecord} from '../src/types/rooms.ts';

const CHART_USER_A: ChartInput = {
  birthDate: '1989-07-26',
  birthTime: '23:30',
  timeConfidence: 'exact',
  lat: 25.5941,
  lng: 85.1376,
  asOfDate: '2026-12-07',
};

const CHART_USER_B: ChartInput = {
  birthDate: '1993-03-14',
  birthTime: '08:15',
  timeConfidence: 'exact',
  lat: 19.076,
  lng: 72.8777,
  asOfDate: '2026-12-07',
};

const FIXED_NOW = new Date('2026-12-07T05:30:00Z'); // 11:00 IST on 7 Dec 2026

function makeEmptyContext(uid: string): PersonalContextRecord {
  return {
    uid,
    primaryFocus: 'dharma',
    secondaryFocus: null,
    pillarRatings: {dharma: 3, artha: 3, kama: 3, moksha: 3, swasthya: 3},
    unsettledNote: '',
    topConcerns: [],
    constraints: [],
    goalsInOwnWords: [],
    incomeSources: [],
    dependents: [],
    biggestWorries: [],
    activeHomeTab: 'dharma',
    recentQuestions: [],
    recentMoments: [],
    preferredLanguage: 'en',
    tonePreference: 'calm_direct',
    accurateSignals: [],
    offSignals: [],
    recentMoodTrend: {
      summary: '',
      averageEnergy: null,
      averageSleep: null,
      averageStress: null,
      averageMood: null,
      lastCheckInAt: null,
    },
    intakeByPillar: {},
    items: [],
    overrides: {},
    deletedKeys: [],
    contextHash: `empty_${uid}`,
    rebuiltAt: FIXED_NOW.toISOString(),
    updatedAt: FIXED_NOW.toISOString(),
  };
}

function makeRichContext(
  uid: string,
  overrides: Partial<PersonalContextRecord>
): PersonalContextRecord {
  return {
    ...makeEmptyContext(uid),
    contextHash: `rich_${uid}`,
    ...overrides,
  };
}

function makeLoop(overrides: Partial<OpenLoopRecord> & {uid: string; text: string; area: PillarKey}): OpenLoopRecord {
  return {
    id: `loop_${Math.random().toString(36).slice(2, 10)}`,
    pile: 'decide_week',
    dueDate: '2026-12-10',
    status: 'open',
    alertEnabled: true,
    settledReason: null,
    halvedStep: null,
    createdAt: FIXED_NOW.toISOString(),
    updatedAt: FIXED_NOW.toISOString(),
    ...overrides,
  };
}

function assertNoBannedPhrases(lines: string[], contextLabel: string): void {
  for (const line of lines) {
    const lower = line.toLowerCase();
    for (const phrase of BANNED_GENERIC_PHRASES) {
      expect(
        lower.includes(phrase),
        `${contextLabel}: found banned generic phrase "${phrase}" in "${line}"`
      ).toBe(false);
    }
    expect(line, `${contextLabel}: found ISO date in "${line}"`).not.toMatch(/\b20\d{2}-\d{2}-\d{2}\b/);
  }
}

describe('Personalized Daily Payloads — Root-Cause Fix & Generic Guard', () => {
  beforeEach(() => {
    resetDailyPayloadMemoryForTest();
    resetV2RoomsMemoryForTest();
    resetGenericGuardStatsForTest();
  });

  it('1. Two users with different contexts get completely different concrete Move, Do, Avoid, Headline, and Calm Step', async () => {
    const chartA = computeChart(CHART_USER_A);
    const chartB = computeChart(CHART_USER_B);

    const ctxA = makeRichContext('user_amit_money', {
      primaryFocus: 'artha',
      incomeSources: ['Consulting business'],
      dependents: ['Parents'],
      biggestWorries: ['Lending ₹4L to Amit before 10 Dec'],
      intakeByPillar: {
        artha: {
          workType: 'Independent consultant',
          mainConcern: 'Deciding whether to lend Amit 4 lakh before 10 Dec',
        },
        dharma: {
          role: 'Founder at Kora Advisory',
          mainConcern: 'Closing Q4 retainer proposal with Vikram',
        },
      },
    });

    const ctxB = makeRichContext('user_neha_career', {
      primaryFocus: 'dharma',
      incomeSources: ['Salaried at Infosys'],
      dependents: ['Self'],
      biggestWorries: ['Appraisal talk with manager Neha at Infosys'],
      intakeByPillar: {
        dharma: {
          role: 'Senior Engineer at Infosys',
          mainConcern: 'Appraisal and promotion discussion with manager Neha before 15 Dec',
        },
        artha: {
          workType: 'Salaried',
          mainConcern: 'Paying Bengaluru flat rent deposit of 1.5 lakh to landlord Ramesh',
        },
      },
    });

    const loopA = makeLoop({
      uid: 'user_amit_money',
      area: 'artha',
      text: 'Decide whether to lend friend Amit 4 lakh before 10 Dec',
      dueDate: '2026-12-10',
    });
    const loopB = makeLoop({
      uid: 'user_neha_career',
      area: 'artha',
      text: 'Negotiate Bengaluru flat deposit ₹1.5L with landlord Ramesh by 14 Dec',
      dueDate: '2026-12-14',
    });

    const payloadA = await getOrCreateDailyPayload({
      uid: 'user_amit_money',
      focus: 'artha',
      language: 'en',
      chart: chartA,
      personalContext: ctxA,
      openLoopsOverride: [loopA],
      now: FIXED_NOW,
    });

    const payloadB = await getOrCreateDailyPayload({
      uid: 'user_neha_career',
      focus: 'artha',
      language: 'en',
      chart: chartB,
      personalContext: ctxB,
      openLoopsOverride: [loopB],
      now: FIXED_NOW,
    });

    expect(payloadA.needsContext).toBe(false);
    expect(payloadB.needsContext).toBe(false);

    // Completely distinct Move, Do, Avoid, Headline, Calm Step
    expect(payloadA.move).not.toBe(payloadB.move);
    expect(payloadA.doItem).not.toBe(payloadB.doItem);
    expect(payloadA.avoidItem).not.toBe(payloadB.avoidItem);
    expect(payloadA.headline).not.toBe(payloadB.headline);
    expect(payloadA.calmStep).not.toBe(payloadB.calmStep);

    // User A references Amit / ₹4L / 10 Dec; User B references Ramesh / ₹1.5L / deposit / 14 Dec
    const blobA = `${payloadA.move} ${payloadA.doItem} ${payloadA.avoidItem} ${payloadA.headline}`.toLowerCase();
    const blobB = `${payloadB.move} ${payloadB.doItem} ${payloadB.avoidItem} ${payloadB.headline}`.toLowerCase();
    expect(blobA).toMatch(/amit|4l|4 lakh|10 dec/);
    expect(blobB).toMatch(/ramesh|deposit|1\.5l|bengaluru|14 dec/);

    // Every line <= 12 words and zero banned phrases
    for (const p of [payloadA, payloadB]) {
      assertNoBannedPhrases([p.move, p.doItem, p.avoidItem, p.headline, p.calmStep], p.uid);
      expect(p.move.split(/\s+/).length).toBeLessThanOrEqual(12);
      expect(p.doItem.split(/\s+/).length).toBeLessThanOrEqual(12);
      expect(p.avoidItem.split(/\s+/).length).toBeLessThanOrEqual(12);
      expect(p.headline.split(/\s+/).length).toBeLessThanOrEqual(12);
      expect(p.becauseTag.length).toBeGreaterThan(5);
    }
  });

  it('2. Produces ZERO banned generic phrases across 50 generated payloads (all 5 areas, multiple users & dates)', async () => {
    const chart = computeChart(CHART_USER_A);
    const focuses: PillarKey[] = ['dharma', 'artha', 'kama', 'moksha', 'swasthya'];

    const areaLoopSamples: Record<PillarKey, string[]> = {
      dharma: [
        'Prepare Razorpay product interview case study before 12 Dec',
        'Discuss Q1 appraisal numbers with manager Rohan at TCS',
      ],
      artha: [
        'Send Amit written ₹4L repayment terms before 10 Dec',
        'Review HDFC home loan EMI prepayment of ₹2L by 18 Dec',
      ],
      kama: [
        'Plan Diwali travel dates with parents and sister Priya',
        'Have calm weekend talk with spouse Meera about relocation',
      ],
      moksha: [
        'Unplug before 10 PM after client sprint deadlines at Zoho',
        'Clear backlog of Pune relocation paperwork before Friday',
      ],
      swasthya: [
        'Book Dr Sharma annual blood panel and thyroid checkup',
        'Keep 7 AM Indiranagar walk routine steady during travel week',
      ],
    };

    let generatedCount = 0;
    for (let u = 0; u < 2; u++) {
      for (const focus of focuses) {
        for (let d = 0; d < 5; d++) {
          const dayDate = new Date(Date.UTC(2026, 11, 7 + d, 5, 30, 0));
          const uid = `bulk50_u${u}_${focus}`;
          const loopText = areaLoopSamples[focus][u];
          const ctx = makeRichContext(uid, {
            primaryFocus: focus,
            intakeByPillar: {
              [focus]: {mainConcern: loopText},
            },
          });
          const loop = makeLoop({
            uid,
            area: focus,
            text: loopText,
            dueDate: `2026-12-${String(12 + d).padStart(2, '0')}`,
          });

          const payload = await getOrCreateDailyPayload({
            uid,
            focus,
            language: 'en',
            chart,
            personalContext: ctx,
            openLoopsOverride: [loop],
            now: dayDate,
          });

          expect(payload.needsContext, `Unexpected cold start for ${uid} day ${d}`).toBe(false);
          assertNoBannedPhrases(
            [payload.move, payload.doItem, payload.avoidItem, payload.headline, payload.calmStep],
            `${uid}_day${d}`
          );
          expect(payload.move.split(/\s+/).length).toBeLessThanOrEqual(12);
          expect(payload.doItem.split(/\s+/).length).toBeLessThanOrEqual(12);
          expect(payload.avoidItem.split(/\s+/).length).toBeLessThanOrEqual(12);
          expect(payload.headline.split(/\s+/).length).toBeLessThanOrEqual(12);
          expect(payload.concreteTokensUsed.length).toBeGreaterThan(0);
          generatedCount += 1;
        }
      }
    }

    expect(generatedCount).toBe(50);
  }, 60_000);

  it('3. Cold-start user sees the 1-tap Context Card (needsContext=true), NOT a generic move — and tapping a chip creates a loop and regenerates immediately', async () => {
    const chart = computeChart(CHART_USER_A);
    const uid = 'cold_start_user_1';
    const emptyCtx = makeEmptyContext(uid);

    // Step A: Brand new user with zero loops/intake in Career gets Cold Start Card
    const coldPayload = await getOrCreateDailyPayload({
      uid,
      focus: 'dharma',
      language: 'en',
      chart,
      personalContext: emptyCtx,
      now: FIXED_NOW,
    });

    expect(coldPayload.needsContext).toBe(true);
    expect(coldPayload.coldStartPrompt).toContain("What's on your plate");
    expect(coldPayload.coldStartChips.length).toBe(COLD_START_CHIPS_BY_AREA.dharma.length);
    expect(coldPayload.coldStartChips.map((c) => c.key)).toContain('appraisal_raise');
    expect(coldPayload.move).toBe('');
    expect(coldPayload.doItem).toBe('');
    expect(coldPayload.avoidItem).toBe('');
    // Verified engine "because" tag is still present even on cold start
    expect(coldPayload.becauseTag.length).toBeGreaterThan(5);

    // Step B: User taps "Appraisal / raise talk" chip -> creates open loop + regenerates
    const createdLoop = await createOpenLoopFromContextChip({
      uid,
      area: 'dharma',
      chipKey: 'appraisal_raise',
      language: 'en',
      now: FIXED_NOW,
    });
    expect(createdLoop.area).toBe('dharma');
    expect(createdLoop.status).toBe('open');
    expect(createdLoop.text.toLowerCase()).toContain('appraisal');

    const regenerated = await getOrCreateDailyPayload({
      uid,
      focus: 'dharma',
      language: 'en',
      chart,
      personalContext: emptyCtx,
      now: FIXED_NOW,
      forceRegenerate: true,
    });

    expect(regenerated.needsContext).toBe(false);
    expect(regenerated.move.length).toBeGreaterThan(10);
    expect(regenerated.doItem.length).toBeGreaterThan(8);
    expect(regenerated.avoidItem.length).toBeGreaterThan(8);
    expect(`${regenerated.move} ${regenerated.doItem} ${regenerated.headline}`.toLowerCase()).toMatch(
      /appraisal|raise|manager/
    );
    assertNoBannedPhrases(
      [regenerated.move, regenerated.doItem, regenerated.avoidItem, regenerated.headline, regenerated.calmStep],
      'post_chip_tap'
    );
  });

  it('4. Generic Guard rejects generic/banned Claude output, retries up to 2 times, logs reject rate, and falls back to Cold Start if all 3 fail', async () => {
    const chart = computeChart(CHART_USER_A);
    const ctx = makeRichContext('guard_retry_u1', {
      primaryFocus: 'artha',
      intakeByPillar: {artha: {mainConcern: 'Lend Amit ₹4L before 10 Dec'}},
    });
    const loop = makeLoop({
      uid: 'guard_retry_u1',
      area: 'artha',
      text: 'Decide whether to lend friend Amit 4 lakh before 10 Dec',
      dueDate: '2026-12-10',
    });

    // Case A: Attempt 1 returns banned generic Career output; Attempt 2 returns concrete Amit output
    let claudeCalls = 0;
    const recovered = await getOrCreateDailyPayload({
      uid: 'guard_retry_u1',
      focus: 'artha',
      language: 'en',
      chart,
      personalContext: ctx,
      openLoopsOverride: [loop],
      now: FIXED_NOW,
      claudeCallerOverride: async () => {
        claudeCalls += 1;
        if (claudeCalls === 1) {
          return {
            model: 'mock-claude-generic',
            parsed: {
              move: 'Block 45 quiet minutes to close one high-value work task cleanly.',
              doItem: 'Finish one visible work task',
              avoidItem: 'Juggling three unfinished tasks',
              headline: 'Focus on steady momentum today',
              calmStep: 'Take one small step cleanly today',
            },
          };
        }
        return {
          model: 'mock-claude-concrete',
          parsed: {
            move: 'Send Amit a written ₹4L repayment plan before 10 Dec',
            doItem: 'Draft Amit ₹4L terms before 10 Dec',
            avoidItem: 'Transferring Amit ₹4L without written repayment dates',
            headline: 'Settle Amit ₹4L lending terms before 10 Dec',
            calmStep: 'Write Amit ₹4L repayment dates in one message',
          },
        };
      },
    });

    expect(claudeCalls).toBe(2);
    expect(recovered.needsContext).toBe(false);
    expect(recovered.move).toBe('Send Amit a written ₹4L repayment plan before 10 Dec');
    expect(getGenericGuardStats().totalRejects).toBeGreaterThanOrEqual(1);
    expect(getGenericGuardStats().rejectRate).toBeGreaterThan(0);

    // Case B: Claude returns banned generic filler on all 3 attempts -> falls back to Cold Start (NEVER emits filler)
    let failCalls = 0;
    const exhausted = await getOrCreateDailyPayload({
      uid: 'guard_exhaust_u2',
      focus: 'artha',
      language: 'en',
      chart,
      personalContext: makeRichContext('guard_exhaust_u2', {
        primaryFocus: 'artha',
        intakeByPillar: {artha: {mainConcern: 'Lend Amit ₹4L before 10 Dec'}},
      }),
      openLoopsOverride: [
        makeLoop({
          uid: 'guard_exhaust_u2',
          area: 'artha',
          text: 'Decide whether to lend friend Amit 4 lakh before 10 Dec',
          dueDate: '2026-12-10',
        }),
      ],
      now: FIXED_NOW,
      claudeCallerOverride: async () => {
        failCalls += 1;
        return {
          model: 'mock-claude-always-generic',
          parsed: {
            move: 'Block 45 quiet minutes to close one high-value work task cleanly.',
            doItem: 'Finish one visible work task',
            avoidItem: 'Juggling three unfinished tasks',
            headline: 'Stay calm and focus on one task',
            calmStep: 'Be mindful on pending admin',
          },
        };
      },
    });

    expect(failCalls).toBe(3); // initial + 2 retries
    expect(exhausted.needsContext).toBe(true);
    expect(exhausted.move).toBe('');
    expect(exhausted.coldStartChips.length).toBeGreaterThan(0);
  });

  it('5. No repeat of Move, Do, or Avoid within 7 consecutive IST days for the same user + area', async () => {
    const chart = computeChart(CHART_USER_A);
    const uid = 'norepeat_7d_user';
    const ctx = makeRichContext(uid, {
      primaryFocus: 'artha',
      incomeSources: ['Salary + consulting'],
      dependents: ['Parents'],
      biggestWorries: ['Lending ₹4L to Amit before 10 Dec', 'HDFC car loan EMI review'],
      intakeByPillar: {
        artha: {
          workType: 'Product consultant',
          mainConcern: 'Lend Amit 4 lakh before 10 Dec and review HDFC EMI',
        },
      },
    });
    const loops: OpenLoopRecord[] = [
      makeLoop({
        uid,
        area: 'artha',
        text: 'Decide whether to lend friend Amit 4 lakh before 10 Dec',
        dueDate: '2026-12-10',
      }),
      makeLoop({
        uid,
        area: 'artha',
        text: 'Review HDFC car loan EMI ₹38K prepayment before 18 Dec',
        dueDate: '2026-12-18',
      }),
    ];

    const seenMoves = new Set<string>();
    const seenDos = new Set<string>();
    const seenAvoids = new Set<string>();

    for (let day = 0; day < 7; day++) {
      const now = new Date(Date.UTC(2026, 11, 7 + day, 5, 30, 0));
      const payload = await getOrCreateDailyPayload({
        uid,
        focus: 'artha',
        language: 'en',
        chart,
        personalContext: ctx,
        openLoopsOverride: loops,
        now,
      });

      expect(payload.needsContext, `Day ${day} unexpectedly cold-started`).toBe(false);
      const normMove = normalizeLineForRepeatCheck(payload.move);
      const normDo = normalizeLineForRepeatCheck(payload.doItem);
      const normAvoid = normalizeLineForRepeatCheck(payload.avoidItem);

      expect(seenMoves.has(normMove), `Move repeated on day ${day}: "${payload.move}"`).toBe(false);
      expect(seenDos.has(normDo), `Do repeated on day ${day}: "${payload.doItem}"`).toBe(false);
      expect(seenAvoids.has(normAvoid), `Avoid repeated on day ${day}: "${payload.avoidItem}"`).toBe(false);

      seenMoves.add(normMove);
      seenDos.add(normDo);
      seenAvoids.add(normAvoid);
    }

    expect(seenMoves.size).toBe(7);
    expect(seenDos.size).toBe(7);
    expect(seenAvoids.size).toBe(7);
  });

  it('6. Reload does NOT change today’s personalized payload when context is unchanged', async () => {
    const chart = computeChart(CHART_USER_A);
    const uid = 'reload_stable_user';
    const ctx = makeRichContext(uid, {
      primaryFocus: 'dharma',
      intakeByPillar: {
        dharma: {role: 'Lead Designer at Swiggy', mainConcern: 'Finalize Q1 roadmap with VP Arjun'},
      },
    });
    const loop = makeLoop({
      uid,
      area: 'dharma',
      text: 'Present Swiggy Q1 roadmap to VP Arjun before 11 Dec',
      dueDate: '2026-12-11',
    });

    const first = await getOrCreateDailyPayload({
      uid,
      focus: 'dharma',
      language: 'en',
      chart,
      personalContext: ctx,
      openLoopsOverride: [loop],
      now: FIXED_NOW,
    });

    const reload = await getOrCreateDailyPayload({
      uid,
      focus: 'dharma',
      language: 'en',
      chart,
      personalContext: ctx,
      openLoopsOverride: [loop],
      now: new Date(FIXED_NOW.getTime() + 120_000), // 2 minutes later same IST day
    });

    expect(reload.generatedAt).toBe(first.generatedAt);
    expect(reload.move).toBe(first.move);
    expect(reload.doItem).toBe(first.doItem);
    expect(reload.avoidItem).toBe(first.avoidItem);
    expect(reload.headline).toBe(first.headline);
    expect(reload.calmStep).toBe(first.calmStep);
    expect(reload.becauseTag).toBe(first.becauseTag);
    expect(reload.colour).toBe(first.colour);
    expect(reload.bestHour).toBe(first.bestHour);
  });

  it('7. Enforces strict AI split (Engine computes facts, Gemini = because tag only, Claude = practical lines only) and feeds brain-dump loops into daily payload', async () => {
    const chart = computeChart(CHART_USER_A);
    const uid = 'strict_split_user';

    // Save a real loop via Brain Dump
    await sortBrainDumpAndSaveLoops({
      uid,
      rawText: 'Decide whether to lend friend Amit 4 lakh before 10 Dec',
      defaultArea: 'artha',
      language: 'en',
      now: FIXED_NOW,
    });

    let geminiSysCaptured = '';
    let geminiUsrCaptured = '';
    let claudeSysCaptured = '';
    let claudeUsrCaptured = '';

    const payload = await getOrCreateDailyPayload({
      uid,
      focus: 'artha',
      language: 'en',
      chart,
      personalContext: makeEmptyContext(uid),
      now: FIXED_NOW,
      geminiCallerOverride: async (sys, usr) => {
        geminiSysCaptured = sys;
        geminiUsrCaptured = usr;
        return {
          model: 'mock-gemini-astro',
          parsed: {
            becauseTag: 'Moon in your 2nd house today',
            becauseDetail: 'Today’s Moon transits your 2nd house of resources during your active period.',
          },
        };
      },
      claudeCallerOverride: async (sys, usr) => {
        claudeSysCaptured = sys;
        claudeUsrCaptured = usr;
        return {
          model: 'mock-claude-practical',
          parsed: {
            move: 'Send Amit a written ₹4L repayment plan before 10 Dec',
            doItem: 'Write Amit ₹4L terms before 10 Dec',
            avoidItem: 'Sending Amit ₹4L without written repayment dates',
            headline: 'Clarify Amit ₹4L lending terms before 10 Dec',
            calmStep: 'Draft Amit ₹4L repayment schedule in one note',
          },
        };
      },
    });

    // Verify Gemini received real engine facts (dasha lords, houses ruled, moon nakshatra & house)
    expect(geminiUsrCaptured).toContain('mahadashaLord');
    expect(geminiUsrCaptured).toContain('moonNakshatra');
    expect(geminiUsrCaptured).toContain('moonHouseFromLagna');
    expect(geminiSysCaptured.toLowerCase()).toContain('because');

    // Verify Claude received user open loop context and is explicitly barred from astrology
    expect(claudeSysCaptured.toLowerCase()).toContain('do not mention astrology');
    expect(claudeUsrCaptured.toLowerCase()).toContain('amit');

    expect(payload.astroModel).toBe('mock-gemini-astro');
    expect(payload.practicalModel).toBe('mock-claude-practical');
    expect(payload.becauseTag).toBe('Moon in your 2nd house today');
    expect(payload.move).toContain('Amit');

    // Also verify engine facts extractor directly computes valid Vedic facts
    const facts = extractDailyEngineFacts({
      chart,
      dateIst: '2026-12-07',
      now: FIXED_NOW,
      areaWindowRange: '7–14 Dec',
      areaWindowStrength: 'supportive',
    });
    expect(facts.moonNakshatra.length).toBeGreaterThan(2);
    expect(facts.moonHouseFromLagna).toBeGreaterThanOrEqual(1);
    expect(facts.moonHouseFromLagna).toBeLessThanOrEqual(12);
    expect((facts.mahadashaLord ?? '').length).toBeGreaterThan(2);

    // Direct guard validation check: line with no user-specific token fails
    const ctxBundle = buildUserAreaContextBundle({
      focus: 'artha',
      language: 'en',
      personalContext: makeEmptyContext(uid),
      openLoops: [
        makeLoop({uid, area: 'artha', text: 'Send Amit 4 lakh repayment plan before 10 Dec'}),
      ],
      recentAsks: [],
      recentMoments: [],
      recentMoves: [],
    });
    const guardRes = validateDailyCopyWithGenericGuard({
      candidate: {
        move: 'Check your budget spreadsheet carefully this afternoon',
        doItem: 'Review bank statement before evening',
        avoidItem: 'Making impulsive purchases online today',
        headline: 'Take charge of your spending habits',
        calmStep: 'Write down monthly expenses in a notebook',
      },
      focus: 'artha',
      userTokens: ctxBundle.userSpecificTokens,
      recent7DayLines: new Set(),
      language: 'en',
      recordMetric: false,
    });
    expect(guardRes.valid).toBe(false);
    expect(guardRes.reasons.some((r) => r.startsWith('no_user_token:'))).toBe(true);
  });

  it('NATURAL WORDING + VALIDATOR: rejects verbatim loop-title paste and dangling endings, and produces grammatical loan copy', async () => {
    const rawLoopTitle = 'Decide terms on pending loan or lending request';
    const uid = 'qa_natural_wording_1';

    // 1) Validator directly rejects the exact broken strings reported in manual QA
    expect(hasIncompleteEnding('Paying on Decide terms on pending loan without')).toBe(true);
    expect(hasIncompleteEnding('Put the loan amount and repayment date in writing')).toBe(false);

    expect(
      detectVerbatimLoopInsertion(
        'Put written numbers and dates on Decide terms on pending loan',
        [rawLoopTitle]
      )
    ).not.toBeNull();
    expect(
      detectVerbatimLoopInsertion('Paying on Decide terms on pending loan without', [rawLoopTitle])
    ).not.toBeNull();
    expect(
      detectVerbatimLoopInsertion('Put the loan amount and repayment date in writing', [
        rawLoopTitle,
      ])
    ).toBeNull();

    const brokenCheck = validateDailyCopyWithGenericGuard({
      candidate: {
        move: 'Put written numbers and dates on Decide terms on pending loan',
        doItem: 'Write terms on Decide terms on pending',
        avoidItem: 'Paying on Decide terms on pending loan without',
        headline: 'Bring clarity to Decide terms on pending loan',
        calmStep: 'Put written numbers and dates on Decide terms on pending loan',
      },
      focus: 'artha',
      userTokens: ['loan', 'lending', 'terms'],
      recent7DayLines: new Set(),
      language: 'en',
      rawLoopTitles: [rawLoopTitle],
      recordMetric: false,
    });
    expect(brokenCheck.valid).toBe(false);
    expect(brokenCheck.reasons.some((r) => r.startsWith('incomplete_ending:'))).toBe(true);
    expect(brokenCheck.reasons.some((r) => r.startsWith('verbatim_loop_paste:'))).toBe(true);

    // 2) Live synthesizer on the exact legacy loop text produces clean, natural, complete copy
    const legacyLoanLoop = makeLoop({
      uid,
      area: 'artha',
      text: rawLoopTitle,
      dueDate: null,
    });
    const payload = await getOrCreateDailyPayload({
      uid,
      focus: 'artha',
      language: 'en',
      chart: computeChart(CHART_USER_A),
      now: FIXED_NOW,
      personalContext: makeEmptyContext(uid),
      openLoopsOverride: [legacyLoanLoop],
    });

    expect(payload.needsContext).toBe(false);
    for (const line of [payload.move, payload.doItem, payload.avoidItem, payload.headline]) {
      expect(hasIncompleteEnding(line)).toBe(false);
      expect(detectVerbatimLoopInsertion(line, [rawLoopTitle])).toBeNull();
      expect(line).not.toMatch(/\bon Decide\b/i);
      expect(line).not.toMatch(/\bwithout\s*$/i);
    }

    // 3) Named loan loop ("Friend Amit wants a 4 lakh loan; decide by 20 Dec") extracts entities naturally
    const amitUid = 'qa_natural_amit_1';
    const amitLoop = makeLoop({
      uid: amitUid,
      area: 'artha',
      text: 'Friend Amit wants a 4 lakh loan; decide by 20 Dec',
      dueDate: '2026-12-20',
    });
    const amitPayload = await getOrCreateDailyPayload({
      uid: amitUid,
      focus: 'artha',
      language: 'en',
      chart: computeChart(CHART_USER_A),
      now: FIXED_NOW,
      personalContext: makeEmptyContext(amitUid),
      openLoopsOverride: [amitLoop],
    });
    expect(amitPayload.needsContext).toBe(false);
    expect(amitPayload.move).toMatch(/Amit/);
    expect(amitPayload.move).toMatch(/₹4L/);
    expect(hasIncompleteEnding(amitPayload.move)).toBe(false);
    expect(hasIncompleteEnding(amitPayload.doItem)).toBe(false);
    expect(hasIncompleteEnding(amitPayload.avoidItem)).toBe(false);
  });

  it('NO INVENTED DEADLINES: every cold-start chip sets dueOffsetDays=null, creates loop with dueDate=null, and generates natural copy', async () => {
    const areas: PillarKey[] = ['dharma', 'artha', 'kama', 'moksha', 'swasthya'];
    for (const area of areas) {
      for (const chip of COLD_START_CHIPS_BY_AREA[area]) {
        expect(chip.dueOffsetDays).toBeNull();
      }
    }

    // Specifically verify tapping "Loan / lend" creates dueDate: null and natural copy
    const uid = 'qa_loan_chip_no_deadline';
    const loop = await createOpenLoopFromContextChip({
      uid,
      area: 'artha',
      chipKey: 'loan_lend',
      language: 'en',
      now: FIXED_NOW,
    });
    expect(loop.dueDate).toBeNull();
    expect(loop.alertEnabled).toBe(false);

    const payload = await getOrCreateDailyPayload({
      uid,
      focus: 'artha',
      language: 'en',
      chart: computeChart(CHART_USER_A),
      now: FIXED_NOW,
      personalContext: makeEmptyContext(uid),
      openLoopsOverride: [loop],
    });
    expect(payload.needsContext).toBe(false);
    expect(payload.move).not.toMatch(/\b(before|by)\s+\d{1,2}\s+Dec\b/i);
    expect(hasIncompleteEnding(payload.move)).toBe(false);
    expect(hasIncompleteEnding(payload.doItem)).toBe(false);
    expect(hasIncompleteEnding(payload.avoidItem)).toBe(false);
  });
});
