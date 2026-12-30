import {beforeEach, describe, expect, it} from 'vitest';
import {computeChart} from '../api/chart/engine.ts';
import {computeDailyGuidance} from '../api/chart/factsLibrary.ts';
import {
  getOrCreateDailyPayload,
  resetDailyPayloadMemoryForTest,
} from '../api/daily/payloadService.ts';
import {openOrGenerateDailyNote, resetDailyMemoryForTest} from '../api/daily/service.ts';
import {resolveAskIntent} from '../api/ask/safetyAndIntent.ts';
import {
  resetAsksMemoryForTest,
  submitAskQuestion,
  validateAskAstroPayload,
} from '../api/ask/service.ts';
import {createTodayMoment, resetMomentsMemoryForTest} from '../api/moments/service.ts';
import {
  resetOnboardingMemoryForTest,
  seedExistingUserForTest,
} from '../api/onboarding/service.ts';
import {
  buildInAppReminders,
  resetFcmTokensMemoryForTest,
  saveUserFcmToken,
  sendDailyNotePushJob,
} from '../api/push/service.ts';
import {
  containsPastTodayTimeRecommendation,
  getThisWeekIstRange,
  resolveBestDayThisWeekIst,
  resolveFutureSlotForFocus,
} from '../api/timing/futureIst.ts';
import {
  getIstClockParts,
  isWindowFutureInIst,
  parseWindowMinutesRange,
  resolveTimeAwareBestWindow,
} from '../src/lib/istTime.ts';
import type {ChartInput} from '../src/types/chart.ts';
import type {PillarKey} from '../src/types/compass.ts';

// Sunday 6 Dec 2026 in IST (UTC+05:30):
const SUN_0830_IST = new Date('2026-12-06T03:00:00.000Z'); // Sun 08:30 IST
const SUN_1900_IST = new Date('2026-12-06T13:30:00.000Z'); // Sun 19:00 IST (7:00 PM IST)
const SUN_2330_IST = new Date('2026-12-06T18:00:00.000Z'); // Sun 23:30 IST (11:30 PM IST)
const WED_1900_IST = new Date('2026-12-09T13:30:00.000Z'); // Wed 19:00 IST
const SAT_2330_IST = new Date('2026-12-12T18:00:00.000Z'); // Sat 23:30 IST

const SAMPLE_CHART_INPUT: ChartInput = {
  birthDate: '1991-06-15',
  birthTime: '08:15',
  timeConfidence: 'exact',
  lat: 28.6139,
  lng: 77.209,
};

const ALL_PILLARS: PillarKey[] = ['dharma', 'artha', 'kama', 'moksha', 'swasthya'];

describe('Future-Only IST Recommendations (Mocked Clocks: 19:00 IST & 23:30 IST)', () => {
  beforeEach(() => {
    resetDailyPayloadMemoryForTest();
    resetDailyMemoryForTest();
    resetAsksMemoryForTest();
    resetMomentsMemoryForTest();
    resetFcmTokensMemoryForTest();
    resetOnboardingMemoryForTest();
  });

  it('defines "this week" as from now until the end of the coming Sunday in IST', () => {
    expect(getIstClockParts(SUN_1900_IST).hour).toBe(19);
    expect(getIstClockParts(SUN_1900_IST).minute).toBe(0);
    expect(getIstClockParts(SUN_2330_IST).hour).toBe(23);
    expect(getIstClockParts(SUN_2330_IST).minute).toBe(30);

    // Sunday 6 Dec 19:00 IST -> end of coming Sunday is 13 Dec 2026
    const sun19Range = getThisWeekIstRange(SUN_1900_IST);
    expect(sun19Range.startDateIst).toBe('2026-12-06');
    expect(sun19Range.endDateIst).toBe('2026-12-13');

    // Sunday 6 Dec 23:30 IST -> end of coming Sunday is 13 Dec 2026
    const sun2330Range = getThisWeekIstRange(SUN_2330_IST);
    expect(sun2330Range.startDateIst).toBe('2026-12-06');
    expect(sun2330Range.endDateIst).toBe('2026-12-13');

    // Wednesday 9 Dec 19:00 IST -> end of coming Sunday is 13 Dec 2026
    const wed19Range = getThisWeekIstRange(WED_1900_IST);
    expect(wed19Range.startDateIst).toBe('2026-12-09');
    expect(wed19Range.endDateIst).toBe('2026-12-13');

    // Saturday 12 Dec 23:30 IST -> end of coming Sunday is tomorrow 13 Dec 2026
    const sat2330Range = getThisWeekIstRange(SAT_2330_IST);
    expect(sat2330Range.startDateIst).toBe('2026-12-12');
    expect(sat2330Range.endDateIst).toBe('2026-12-13');
  });

  it('parses IST time ranges accurately and flags past-today recommendations like "Sunday … between 03:00–04:30 PM" at 19:00 & 23:30 IST', () => {
    expect(parseWindowMinutesRange('03:00–04:30 PM')).toEqual({
      startMinutes: 15 * 60,
      endMinutes: 16 * 60 + 30,
    });
    expect(parseWindowMinutesRange('10:30 AM – 12:30 PM IST')).toEqual({
      startMinutes: 10 * 60 + 30,
      endMinutes: 12 * 60 + 30,
    });

    // Past at 19:00 IST Sunday
    expect(
      containsPastTodayTimeRecommendation(
        'Sunday is your strongest day, especially between 03:00–04:30 PM.',
        SUN_1900_IST
      ).hasPastTime
    ).toBe(true);
    expect(
      containsPastTodayTimeRecommendation('Today carries a clear window (10:30 AM – 12:30 PM IST).', SUN_1900_IST)
        .hasPastTime
    ).toBe(true);

    // Past at 23:30 IST Sunday (including evening slots)
    expect(
      containsPastTodayTimeRecommendation('Try 08:00–09:00 PM tonight.', SUN_2330_IST).hasPastTime
    ).toBe(true);

    // Future day recommendations MUST pass cleanly at both 19:00 IST and 23:30 IST
    expect(
      containsPastTodayTimeRecommendation(
        "Today's window has passed — Tuesday 10:00–11:30 AM is your clearest upcoming slot this week.",
        SUN_1900_IST
      ).hasPastTime
    ).toBe(false);
    expect(
      containsPastTodayTimeRecommendation(
        'Your next best slot this week is Tuesday, 8 Dec · 10:00–11:30 AM IST.',
        SUN_2330_IST
      ).hasPastTime
    ).toBe(false);
  });

  it('Ask: at 19:00 IST & 23:30 IST Sunday, "Which is the best day this week for an important work discussion?" NEVER returns Sunday 03:00–04:30 PM and always gives a future slot', async () => {
    const question = 'Which is the best day this week for an important work discussion?';
    const intent = resolveAskIntent({
      question,
      defaultPillar: 'kama',
      hasRecentHistory: false,
    });
    expect(intent.intent).toBe('best_day_week');
    expect(intent.pillar).toBe('dharma');

    for (const [label, mockedNow] of [
      ['19:00 IST', SUN_1900_IST],
      ['23:30 IST', SUN_2330_IST],
    ] as const) {
      const uid = `future_ask_${label.replace(/[^0-9]/g, '')}`;
      let astroCalls = 0;

      // First attempt intentionally hallucinates the exact reported bug ("Sunday ... between 03:00–04:30 PM");
      // validator MUST reject attempt #1 and retry!
      const res = await submitAskQuestion(
        {
          uid,
          question,
          situation: 'career',
          pillar: 'dharma',
          chartInput: SAMPLE_CHART_INPUT,
          now: mockedNow,
        },
        {
          geminiAstroCaller: async (_sys, userPrompt) => {
            astroCalls += 1;
            // Verify prompt explicitly tells Gemini the current IST clock and "this week" range
            expect(userPrompt).toContain('IST');
            expect(userPrompt).toContain('2026-12-13');

            if (astroCalls === 1) {
              return {
                model: 'mock-gemini',
                parsed: {
                  empathyLine: 'Sunday stands out for an important work discussion.',
                  timingAnswer: 'Aim for Sunday between 03:00–04:30 PM for clarity.',
                  basedOnLine: 'Based on your current timing cycle.',
                  factIds: ['MOON_SIGN'],
                },
              };
            }
            const expectedSlot = resolveBestDayThisWeekIst({
              focus: 'dharma',
              chart: computeChart(SAMPLE_CHART_INPUT),
              now: mockedNow,
            });
            return {
              model: 'mock-gemini',
              parsed: {
                empathyLine: `Today's work slot has passed, so ${expectedSlot.displaySlot} is your clearest upcoming pocket this week.`,
                timingAnswer: `Plan the discussion around ${expectedSlot.fullDisplaySlot}, which sits within your active career window.`,
                basedOnLine: 'Based on your current life period and lunar alignment.',
                factIds: ['MOON_SIGN'],
              },
            };
          },
          claudePracticalCaller: async () => ({
            model: 'mock-claude',
            parsed: {
              practicalStep: 'Write down your two main discussion points beforehand so the talk stays clear.',
            },
          }),
        }
      );

      expect(astroCalls).toBe(2); // Attempt 1 was rejected because Sunday 03:00–04:30 PM was in the past!
      const fullReply = [
        res.ask?.answer?.empathyLine,
        res.ask?.answer?.timingAnswer,
        res.ask?.answer?.onePracticalStep,
      ].join(' ');
      expect(fullReply).not.toMatch(/Sunday\b[^0-9]*03:00/i);
      expect(containsPastTodayTimeRecommendation(fullReply, mockedNow).hasPastTime).toBe(false);
    }
  }, 15_000);

  it('Ask cache: skips a morning cached answer containing a today slot once 19:00 IST has passed', async () => {
    const uid = 'future_ask_cache_rollover';
    const question = 'Which is the best day this week for an important work discussion?';

    // 1) Asked at 08:30 IST Sunday -> today's 03:00–04:30 PM IS valid in the future and cached
    const morningRes = await submitAskQuestion(
      {
        uid,
        question,
        situation: 'career',
        pillar: 'dharma',
        chartInput: SAMPLE_CHART_INPUT,
        now: SUN_0830_IST,
      },
      {
        geminiAstroCaller: async () => ({
          model: 'mock-gemini',
          parsed: {
            empathyLine: 'Today still offers an afternoon pocket for your work discussion.',
            timingAnswer: 'Sunday between 03:00–04:30 PM is your clearest upcoming slot today.',
            basedOnLine: 'Based on today’s Moon transit.',
            factIds: ['MOON_SIGN'],
          },
        }),
        claudePracticalCaller: async () => ({
          model: 'mock-claude',
          parsed: {practicalStep: 'Send a brief agenda ahead of the conversation.'},
        }),
      }
    );
    expect(morningRes.cached).toBe(false);

    // 2) Asked again at 19:00 IST Sunday -> stale morning cache has passed time -> MUST NOT serve cached past slot!
    const eveningSlot = resolveBestDayThisWeekIst({
      focus: 'dharma',
      chart: computeChart(SAMPLE_CHART_INPUT),
      now: SUN_1900_IST,
    });
    const eveningRes = await submitAskQuestion(
      {
        uid,
        question,
        situation: 'career',
        pillar: 'dharma',
        chartInput: SAMPLE_CHART_INPUT,
        now: SUN_1900_IST,
      },
      {
        geminiAstroCaller: async () => ({
          model: 'mock-gemini',
          parsed: {
            empathyLine: `Today's window has passed — ${eveningSlot.displaySlot} is your clearest upcoming slot this week.`,
            timingAnswer: `Aim for ${eveningSlot.fullDisplaySlot} for a calm, constructive discussion.`,
            basedOnLine: 'Based on your upcoming weekly lunar timing.',
            factIds: ['MOON_SIGN'],
          },
        }),
        claudePracticalCaller: async () => ({
          model: 'mock-claude',
          parsed: {practicalStep: 'Draft your key points tonight so you feel settled for the talk.'},
        }),
      }
    );

    expect(eveningRes.cached).toBe(false);
    const eveningReply = `${eveningRes.ask?.answer?.empathyLine ?? ''} ${eveningRes.ask?.answer?.timingAnswer ?? ''}`;
    expect(containsPastTodayTimeRecommendation(eveningReply, SUN_1900_IST).hasPastTime).toBe(false);
  });

  it('Home & Today at a glance: daily payloads, Daily Note, and resolveTimeAwareBestWindow stay strictly in the future at 19:00 IST and 23:30 IST (even after 08:30 IST cache)', async () => {
    const chart = computeChart(SAMPLE_CHART_INPUT);

    // Seed cache at 08:30 IST for all 5 pillars
    for (const focus of ALL_PILLARS) {
      await getOrCreateDailyPayload({
        uid: 'future_home_u1',
        focus,
        chart,
        language: 'en',
        now: SUN_0830_IST,
      });
    }
    await openOrGenerateDailyNote(
      {
        uid: 'future_home_u1',
        situation: 'career',
        pillar: 'dharma',
        chartInput: SAMPLE_CHART_INPUT,
        language: 'en',
        now: SUN_0830_IST,
      },
      {
        geminiCaller: async () => ({
          model: 'gemini-3.1-flash-lite',
          payload: {
            title: 'Steady morning for calm prep',
            body: ['Keep your focus on one verifiable milestone today.'],
            action: 'Review your top priority before your next clear window.',
            reflectionQuestion: 'Which task gives you the calmest win today?',
            factIds: ['MOON_SIGN'],
          },
        }),
      }
    );

    for (const mockedNow of [SUN_1900_IST, SUN_2330_IST]) {
      for (const focus of ALL_PILLARS) {
        const payload = await getOrCreateDailyPayload({
          uid: 'future_home_u1',
          focus,
          chart,
          language: 'en',
          now: mockedNow,
        });

        // 1) Mathematical ISO start time MUST be strictly > mockedNow
        expect(Date.parse(payload.bestHourStartIst)).toBeGreaterThan(mockedNow.getTime());
        expect(isWindowFutureInIst(payload.bestHour, mockedNow)).toBe(true);
        expect(containsPastTodayTimeRecommendation(payload.bestHour, mockedNow).hasPastTime).toBe(false);
        expect(isWindowFutureInIst(payload.note.goodHour, mockedNow)).toBe(true);

        // 2) Best day this week MUST be strictly > mockedNow and <= end of coming Sunday (2026-12-13)
        expect(Date.parse(payload.bestDayThisWeek.startIstIso)).toBeGreaterThan(mockedNow.getTime());
        expect(payload.bestDayThisWeek.dateIst <= '2026-12-13').toBe(true);
        expect(payload.bestDayThisWeek.dateIst > '2026-12-06' || payload.bestDayThisWeek.isToday).toBe(true);

        // 3) At 23:30 IST, NO pillar may claim today's slot
        if (mockedNow === SUN_2330_IST) {
          expect(payload.bestHourIsToday).toBe(false);
          expect(payload.bestHour).not.toMatch(/^Sunday\b/i);
        }

        // 4) Client Today-at-a-glance resolver never double-prefixes "Tomorrow, Monday..."
        const uiResolved = resolveTimeAwareBestWindow({
          todayBestHour: payload.bestHour,
          todayWeekday: payload.weekday,
          tomorrowBestHour: payload.bestDayThisWeek.displaySlot,
          tomorrowWeekday: payload.bestHourDayLabel,
          bestHourIsToday: payload.bestHourIsToday,
          bestHourDayLabel: payload.bestHourDayLabel,
          language: 'en',
          now: mockedNow,
        });
        expect(isWindowFutureInIst(uiResolved.windowText, mockedNow)).toBe(true);
        expect(uiResolved.windowText).not.toMatch(/Tomorrow,\s*(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/i);
      }

      // Cached Daily Note opened at 19:00 / 23:30 IST also refreshes goodHour to future
      const noteRes = await openOrGenerateDailyNote({
        uid: 'future_home_u1',
        situation: 'career',
        pillar: 'dharma',
        chartInput: SAMPLE_CHART_INPUT,
        language: 'en',
        now: mockedNow,
      });
      expect(isWindowFutureInIst(noteRes.note.goodHour, mockedNow)).toBe(true);
      expect(containsPastTodayTimeRecommendation(noteRes.note.goodHour, mockedNow).hasPastTime).toBe(false);

      // computeDailyGuidance also rolls bestHour forward
      const dailyFact = computeDailyGuidance(chart, '2026-12-06', mockedNow);
      expect(isWindowFutureInIst(dailyFact.bestHour, mockedNow)).toBe(true);
    }
  }, 20000);

  it('Moment box: rejects past Gemini slots and past eventTime at 19:00 IST and 23:30 IST', async () => {
    for (const [label, mockedNow] of [
      ['19:00 IST', SUN_1900_IST],
      ['23:30 IST', SUN_2330_IST],
    ] as const) {
      const uid = `future_moment_${label.replace(/[^0-9]/g, '')}`;

      // Case A: No eventTime, Gemini tries to return a passed morning window ("10:30 AM – 12:30 PM IST")
      const resNoTime = await createTodayMoment({
        uid,
        now: mockedNow,
        input: {
          eventType: 'important_meeting',
          area: 'dharma',
          language: 'en',
          chartInput: SAMPLE_CHART_INPUT,
        },
        geminiCaller: async () => ({
          model: 'mock-gemini',
          parsed: {
            timingSummary: 'Today carries a clear morning window (10:30 AM – 12:30 PM IST).',
            bestWindow: '10:30 AM – 12:30 PM IST',
            basedOn: 'Based on your current life period.',
          },
          inputTokens: 100,
          outputTokens: 50,
        }),
        claudeFastCaller: async () => ({
          model: 'mock-claude',
          parsed: {
            whatToThink: 'Focus on the single decision you want aligned.',
            whatToSay: '"Let us agree on the core priority first."',
            whatToAvoid: 'Rushing final commitments without clear ownership.',
          },
          inputTokens: 100,
          outputTokens: 50,
        }),
      });
      expect(resNoTime.ok).toBe(true);
      if (!resNoTime.ok) return;
      expect(isWindowFutureInIst(resNoTime.moment.bestWindow, mockedNow)).toBe(true);
      expect(
        containsPastTodayTimeRecommendation(
          `${resNoTime.moment.bestWindow} ${resNoTime.moment.timingSummary}`,
          mockedNow
        ).hasPastTime
      ).toBe(false);

      // Case B: User enters an already-passed eventTime ("15:00") at 19:00 / 23:30 IST
      const resPastTime = await createTodayMoment({
        uid,
        now: mockedNow,
        input: {
          eventType: 'important_meeting',
          eventTime: '15:00',
          area: 'dharma',
          language: 'en',
          chartInput: SAMPLE_CHART_INPUT,
        },
        geminiCaller: async () => ({
          model: 'mock-gemini',
          parsed: {
            timingSummary: 'Steady timing around 3:00 PM today.',
            bestWindow: '3:00 PM – 4:00 PM IST',
            basedOn: 'Based on your current life period.',
          },
          inputTokens: 100,
          outputTokens: 50,
        }),
        claudeFastCaller: async () => ({
          model: 'mock-claude',
          parsed: {
            whatToThink: 'Clarify your main goal before rescheduling.',
            whatToSay: '"Can we align on the next clear slot for this?"',
            whatToAvoid: 'Leaving next steps vague.',
          },
          inputTokens: 100,
          outputTokens: 50,
        }),
      });
      expect(resPastTime.ok).toBe(true);
      if (!resPastTime.ok) return;
      expect(isWindowFutureInIst(resPastTime.moment.bestWindow, mockedNow)).toBe(true);
      expect(
        containsPastTodayTimeRecommendation(
          `${resPastTime.moment.bestWindow} ${resPastTime.moment.timingSummary}`,
          mockedNow
        ).hasPastTime
      ).toBe(false);
    }
  });

  it('Pushes & in-app reminders: 19:00 IST push sends ONLY a future window; 23:30 IST respects quiet hours & filters passed reminders', async () => {
    const uid = 'future_push_u1';
    seedExistingUserForTest(uid, {
      uid,
      phone: '+919876543210',
      name: 'Aarav',
      birthDate: SAMPLE_CHART_INPUT.birthDate,
      birthTime: SAMPLE_CHART_INPUT.birthTime,
      timeConfidence: 'exact',
      birthPlace: {
        city: 'New Delhi',
        state: 'Delhi',
        country: 'India',
        lat: SAMPLE_CHART_INPUT.lat,
        lng: SAMPLE_CHART_INPUT.lng,
        timezone: 'Asia/Kolkata',
        source: 'cities',
      },
      language: 'en',
      situation: 'career',
      primaryFocus: 'dharma',
      activeHomeTab: 'dharma',
      onboardingCompleted: true,
      consent: {
        isOver18: true,
        acceptedDataUse: true,
        policyVersion: '2026-01',
        acceptedAt: SUN_0830_IST.toISOString(),
      },
      createdAt: SUN_0830_IST.toISOString(),
      updatedAt: SUN_0830_IST.toISOString(),
    });
    await saveUserFcmToken(uid, 'fcm_tok_future_ist_1234567890123456', 'test-agent', 'en');

    // 1) At 19:00 IST Sunday (outside quiet hours): sent push body MUST contain a future window, never a passed Sunday afternoon hour
    const sentBodies: string[] = [];
    const res1900 = await sendDailyNotePushJob(SUN_1900_IST, {
      sender: async (payload) => {
        sentBodies.push(payload.body);
        return {successCount: 1, failureCount: 0};
      },
    });
    expect(res1900.skippedQuietHours).toBe(false);
    expect(res1900.successCount).toBe(1);
    expect(sentBodies.length).toBe(1);
    expect(containsPastTodayTimeRecommendation(sentBodies[0], SUN_1900_IST).hasPastTime).toBe(false);
    expect(sentBodies[0]).toMatch(/Monday|Tuesday|Wednesday|Thursday|Friday|Saturday/i);

    // 2) At 23:30 IST Sunday: quiet hours block push completely
    const res2330 = await sendDailyNotePushJob(SUN_2330_IST, {
      sender: async () => ({successCount: 1, failureCount: 0}),
    });
    expect(res2330.skippedQuietHours).toBe(true);
    expect(res2330.successCount).toBe(0);

    // 3) In-app reminders filter out passed-time window labels at 19:00 & 23:30 IST
    const reminders1900 = buildInAppReminders({
      prefs: {
        uid,
        dailyNote: true,
        weeklyCheckIn: false,
        windowOpeningAlerts: true,
        guideCallUpdates: false,
        trackRecordFollowUp: false,
        checkInDayOfWeek: 0,
        quietHoursStartIst: '21:00',
        quietHoursEndIst: '08:00',
        updatedAt: SUN_1900_IST.toISOString(),
      },
      todayNoteRead: true,
      weeklyCheckInDue: false,
      weeklyCheckInOverdue: false,
      openingWindowLabel: 'Sunday 03:00–04:30 PM IST',
      now: SUN_1900_IST,
    });
    expect(reminders1900.some((r) => r.type === 'window_opening')).toBe(false);

    const reminders2330 = buildInAppReminders({
      prefs: {
        uid,
        dailyNote: true,
        weeklyCheckIn: false,
        windowOpeningAlerts: true,
        guideCallUpdates: false,
        trackRecordFollowUp: false,
        checkInDayOfWeek: 0,
        quietHoursStartIst: '21:00',
        quietHoursEndIst: '08:00',
        updatedAt: SUN_2330_IST.toISOString(),
      },
      todayNoteRead: true,
      weeklyCheckInDue: false,
      weeklyCheckInOverdue: false,
      openingWindowLabel: 'Today 08:00–09:00 PM IST',
      now: SUN_2330_IST,
    });
    expect(reminders2330.some((r) => r.type === 'window_opening')).toBe(false);
  });

  it('validateAskAstroPayload directly rejects past IST recommendations at 19:00 IST and 23:30 IST', () => {
    const bad1900 = validateAskAstroPayload(
      {
        empathyLine: 'Sunday is a good day for your work discussion.',
        timingAnswer: 'Schedule it between 03:00–04:30 PM on Sunday.',
        basedOnLine: 'Based on your current life period.',
        factIds: ['MOON_SIGN'],
      },
      {MOON_SIGN: {id: 'MOON_SIGN', category: 'moon', label: 'Moon', value: 'Cancer', confidence: 'high', houseBased: false}},
      {now: SUN_1900_IST}
    );
    expect(bad1900.valid).toBe(false);
    expect(bad1900.reason).toContain('past IST time');

    const bad2330 = validateAskAstroPayload(
      {
        empathyLine: 'Tonight still works for a calm talk.',
        timingAnswer: 'Use 08:00–09:00 PM today for clear pacing.',
        basedOnLine: 'Based on your current life period.',
        factIds: ['MOON_SIGN'],
      },
      {MOON_SIGN: {id: 'MOON_SIGN', category: 'moon', label: 'Moon', value: 'Cancer', confidence: 'high', houseBased: false}},
      {now: SUN_2330_IST}
    );
    expect(bad2330.valid).toBe(false);
    expect(bad2330.reason).toContain('past IST time');

    // resolveFutureSlotForFocus at 19:00 IST & 23:30 IST always has start > now
    const slot1900 = resolveFutureSlotForFocus({focus: 'dharma', now: SUN_1900_IST});
    const slot2330 = resolveFutureSlotForFocus({focus: 'kama', now: SUN_2330_IST});
    expect(Date.parse(slot1900.startIstIso)).toBeGreaterThan(SUN_1900_IST.getTime());
    expect(Date.parse(slot2330.startIstIso)).toBeGreaterThan(SUN_2330_IST.getTime());
  });
});
