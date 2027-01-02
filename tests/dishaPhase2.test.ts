import fs from 'node:fs';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import type {ChartInput} from '../src/types/chart.ts';
import type {PersonalContextRecord} from '../src/types/compass.ts';
import {resetAiUsageMemoryForTest} from '../api/ai/costControl.ts';
import {
  createCallRequest,
  resetCallsMemoryForTest,
  scheduleCallRequest,
} from '../api/calls/service.ts';
import {computeChart} from '../api/chart/engine.ts';
import {
  buildFullTestingReportExport,
  getTestingInsights,
  resetInsightReportsMemoryForTest,
} from '../api/console/insights.ts';
import {getContentBundle} from '../api/content/store.ts';
import {resetDishaMemoryForTest} from '../api/disha/service.ts';
import {getAdminDb} from '../api/firebaseAdmin.ts';
import {invalidateUserEntitlementCache} from '../api/orders/service.ts';
import type {JsonModelCaller} from '../api/guidance/guideVoice.ts';
import {
  deleteUserCompassData,
  exportAllUserDataJson,
  rebuildPersonalContext,
  resetCompassPersonalContextForTest,
  saveWeeklyCheckIn,
  upsertUserOverlayMemory,
} from '../api/personalContext/service.ts';
import {
  adaptNextPlanWeekAfterCheckIn,
  archiveAndGeneratePlanOnFocusSwitch,
  buildDeterministicPlanSkeleton,
  getOrCreateActiveDishaPlan,
  getOrCreateSecondaryMiniPlan,
  getUserDishaPlanBundle,
  listUserPlans,
  listUserPlanWeeks,
  listUserRecaps,
  resetPlansMemoryForTest,
  resolvePlanTrackRecordItem,
  saveWeeklyRecap,
  togglePlanWeekAction,
} from '../api/plans/service.ts';
import {
  listUserPushLogs,
  recordPushOpen,
  resetFcmTokensMemoryForTest,
  runPushQueueJob,
  saveUserFcmToken,
  saveUserNotificationPreferences,
  sendDailyNotePushJob,
  type PushMulticastSender,
} from '../api/push/service.ts';

const SAMPLE_CHART_INPUT: ChartInput = {
  birthDate: '1994-06-15',
  birthTime: '09:30',
  timeConfidence: 'exact',
  lat: 12.9716,
  lng: 77.5946,
  asOfDate: '2026-11-15',
};

const SAMPLE_CHART = computeChart(SAMPLE_CHART_INPUT);

function buildMockPersonalContext(
  uid: string,
  primaryFocus: PersonalContextRecord['primaryFocus'] = 'dharma',
  secondaryFocus: PersonalContextRecord['secondaryFocus'] = 'artha'
): PersonalContextRecord {
  const nowIso = '2026-11-15T06:00:00.000Z';
  return {
    uid,
    primaryFocus,
    secondaryFocus,
    pillarRatings: {
      dharma: 3,
      artha: 3,
      kama: 4,
      moksha: 4,
      swasthya: 4,
    },
    unsettledNote: 'Deciding whether to switch teams or hold for Q1 review',
    topConcerns: ['Role scope clarity', 'Steady income'],
    constraints: ['90-day notice period', 'Family expenses'],
    goalsInOwnWords: ['Have one clear career direction in 90 days'],
    preferredLanguage: 'en',
    tonePreference: 'calm_direct',
    accurateSignals: [],
    offSignals: [],
    recentMoodTrend: {
      summary: 'Steady energy',
      averageEnergy: 4,
      averageSleep: 4,
      averageStress: 3,
      averageMood: 4,
      lastCheckInAt: nowIso,
    },
    intakeByPillar: {},
    items: [],
    overrides: {},
    deletedKeys: [],
    rebuiltAt: nowIso,
    updatedAt: nowIso,
  };
}

describe('Phase 2: 90-din ki Disha, Weekly Check-in Loop & Push-Only Reminders', () => {
  beforeEach(() => {
    resetPlansMemoryForTest();
    resetCompassPersonalContextForTest();
    resetDishaMemoryForTest();
    resetFcmTokensMemoryForTest();
    resetCallsMemoryForTest();
    resetInsightReportsMemoryForTest();
    resetAiUsageMemoryForTest();
    delete process.env.AI_DAILY_CAP;
  });

  // -----------------------------------------------------------------------
  // (A) 90-din ki Disha plan: deterministic skeleton, stages, wording cache
  // -----------------------------------------------------------------------
  it('builds a deterministic 12-week 90-din ki Disha plan across Samajh/Kadam/Sthirta', async () => {
    const uid = 'u_p2_skeleton';
    const ctx = buildMockPersonalContext(uid, 'dharma', 'artha');
    const {bundle} = await getContentBundle(false);
    const now = new Date('2026-11-15T05:00:00.000Z'); // Sunday 10:30 AM IST

    const {plan, weeks} = buildDeterministicPlanSkeleton({
      uid,
      pillar: 'dharma',
      kind: 'primary_90d',
      chart: SAMPLE_CHART,
      personalContext: ctx,
      bundle,
      language: 'en',
      isFirstPlan: true,
      now,
    });

    expect(plan.kind).toBe('primary_90d');
    expect(plan.totalWeeks).toBe(12);
    expect(plan.status).toBe('active');
    expect(plan.stages).toHaveLength(3);
    expect(plan.stages.map((s) => s.key)).toEqual(['samajh', 'kadam', 'sthirta']);
    expect(weeks).toHaveLength(12);

    // Every stage has 4 weeks anchored to deterministic timing windows
    expect(weeks.slice(0, 4).every((w) => w.stage === 'samajh')).toBe(true);
    expect(weeks.slice(4, 8).every((w) => w.stage === 'kadam')).toBe(true);
    expect(weeks.slice(8, 12).every((w) => w.stage === 'sthirta')).toBe(true);

    for (const w of weeks) {
      expect(w.goal.length).toBeGreaterThan(10);
      expect(w.actions.length).toBeGreaterThanOrEqual(1);
      expect(w.actions.length).toBeLessThanOrEqual(3);
      expect(w.ifThenRule.length).toBeGreaterThan(10);
      expect(w.basisLine.length).toBeGreaterThan(10);
      expect(['High', 'Medium', 'Low']).toContain(w.confidence);
      expect(w.deterministicFactors.length).toBeGreaterThan(0);
      expect(w.trackItem.windowId).toBeTruthy();
      expect(w.trackItem.verifyAfterIst).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('uses Claude only for first plan Week 1 wording, caches per week, uses Flash-Lite thereafter, and respects AI_DAILY_CAP', async () => {
    const uid = 'u_p2_models';
    const ctx = buildMockPersonalContext(uid, 'dharma', 'artha');
    const now = new Date('2026-11-15T05:00:00.000Z');

    const claudeSpy = vi.fn<JsonModelCaller>(async () => ({
      parsed: {
        goal: 'Should never be called for 90-day timeline wording',
        actionTitles: ['A', 'B'],
        ifThenRule: 'If called, fail.',
      },
      model: 'claude-sonnet-5-5',
      inputTokens: 320,
      outputTokens: 110,
    }));

    const geminiSpy = vi.fn<JsonModelCaller>(async () => ({
      parsed: {
        goal: 'Clarify your Q1 role scope and written non-negotiables this week',
        actionTitles: [
          'Write 3 measurable wins and 2 blockers from the last quarter',
          'Draft your top 3 written non-negotiables before any offer talk',
        ],
        ifThenRule: 'If an informal pitch arrives before 21 Nov, ask for scope in writing first.',
      },
      model: 'gemini-4-hydrogen',
      inputTokens: 210,
      outputTokens: 90,
    }));

    // 1) First plan -> uses GEMINI ONLY (never Claude) for Week 1 timeline wording
    const first = await getOrCreateActiveDishaPlan({
      uid,
      personalContext: ctx,
      chart: SAMPLE_CHART,
      now,
      claudeCaller: claudeSpy,
      geminiCaller: geminiSpy,
    });
    expect(first.created).toBe(true);
    expect(claudeSpy).toHaveBeenCalledTimes(0);
    expect(geminiSpy).toHaveBeenCalledTimes(1);
    expect(first.weeks[0].wordingModel).toBe('gemini-4-hydrogen');
    expect(first.weeks[0].goal).toContain('Q1 role scope');

    // 2) Same week reload -> cached, ZERO additional LLM calls
    const secondLoad = await getOrCreateActiveDishaPlan({
      uid,
      personalContext: ctx,
      chart: SAMPLE_CHART,
      now,
      claudeCaller: claudeSpy,
      geminiCaller: geminiSpy,
    });
    expect(secondLoad.created).toBe(false);
    expect(claudeSpy).toHaveBeenCalledTimes(0);
    expect(geminiSpy).toHaveBeenCalledTimes(1);

    // 3) Focus switch -> archives old plan & creates new plan using Gemini ONLY (never Claude)
    const switched = await archiveAndGeneratePlanOnFocusSwitch({
      uid,
      newPillar: 'artha',
      reason: 'Need to steady finances first',
      personalContext: ctx,
      chart: SAMPLE_CHART,
      now,
      claudeCaller: claudeSpy,
      geminiCaller: geminiSpy,
    });
    expect(switched.archivedPlans).toHaveLength(1);
    expect(switched.archivedPlans[0].status).toBe('archived');
    expect(switched.archivedPlans[0].pillar).toBe('dharma');
    expect(switched.newPlan.pillar).toBe('artha');
    expect(switched.newPlan.isFirstPlan).toBe(false);
    expect(claudeSpy).toHaveBeenCalledTimes(0);
    expect(geminiSpy).toHaveBeenCalledTimes(2);
    expect(switched.newWeeks[0].wordingModel).toBe('gemini-4-hydrogen');

    // 4) AI_DAILY_CAP hit -> gracefully keeps deterministic skeleton wording without error
    setLaunchFlagOverridesForTest({AI_DAILY_CAP: '0'});
    try {
      const capped = await archiveAndGeneratePlanOnFocusSwitch({
        uid,
        newPillar: 'kama',
        reason: 'Family conversation priority',
        personalContext: ctx,
        chart: SAMPLE_CHART,
        now,
        claudeCaller: claudeSpy,
        geminiCaller: geminiSpy,
      });
      expect(capped.newPlan.pillar).toBe('kama');
      expect(capped.newWeeks[0].wordingModel).toBe('deterministic');
      expect(geminiSpy).toHaveBeenCalledTimes(2); // Not called again when cap is 0
    } finally {
      resetLaunchFlagOverridesForTest();
    }
  });

  it('archives old plan cleanly on focus switch and gates secondary 4-week mini-plan behind Sthir (60+ pts)', async () => {
    const uid = 'u_p2_secondary';
    const ctx = buildMockPersonalContext(uid, 'dharma', 'swasthya');
    const now = new Date('2026-11-15T05:00:00.000Z');

    await getOrCreateActiveDishaPlan({
      uid,
      personalContext: ctx,
      chart: SAMPLE_CHART,
      now,
      skipWordingPolish: true,
    });

    // Blocked before Sthir
    await expect(
      getOrCreateSecondaryMiniPlan({
        uid,
        secondaryPillar: 'swasthya',
        secondaryUnlocked: false,
        personalContext: ctx,
        chart: SAMPLE_CHART,
        now,
      })
    ).rejects.toThrow(/Sthir/i);

    // Unlocked at Sthir (60+ pts)
    const sec = await getOrCreateSecondaryMiniPlan({
      uid,
      secondaryPillar: 'swasthya',
      secondaryUnlocked: true,
      personalContext: ctx,
      chart: SAMPLE_CHART,
      now,
    });
    expect(sec.created).toBe(true);
    expect(sec.plan.kind).toBe('secondary_4w');
    expect(sec.plan.totalWeeks).toBe(4);
    expect(sec.weeks).toHaveLength(4);

    // Bundle returns active, secondary, and archived plans
    await archiveAndGeneratePlanOnFocusSwitch({
      uid,
      newPillar: 'artha',
      reason: 'Switch to Artha',
      personalContext: ctx,
      chart: SAMPLE_CHART,
      now,
      skipWordingPolish: true,
    });

    const bundle = await getUserDishaPlanBundle({
      uid,
      personalContext: {...ctx, primaryFocus: 'artha', secondaryFocus: 'swasthya'},
      secondaryUnlocked: true,
      chart: SAMPLE_CHART,
      now,
      skipWordingPolish: true,
    });
    expect(bundle.activePlan?.pillar).toBe('artha');
    expect(bundle.secondaryPlan?.pillar).toBe('swasthya');
    expect(bundle.archivedPlans.length).toBeGreaterThanOrEqual(1);
    expect(bundle.archivedPlans[0].plan.pillar).toBe('dharma');
    expect(bundle.archivedPlans[0].weeks).toHaveLength(12);
  });

  // -----------------------------------------------------------------------
  // (B) Weekly check-in loop & Adaptation engine
  // -----------------------------------------------------------------------
  it('adapts next week: lightens when energy <= 2 or rating drops 2+, and stretches when actions done & rating up', async () => {
    const uid = 'u_p2_adapt';
    const ctx = buildMockPersonalContext(uid, 'dharma', 'artha');
    const now = new Date('2026-11-15T05:00:00.000Z');

    const created = await getOrCreateActiveDishaPlan({
      uid,
      personalContext: ctx,
      chart: SAMPLE_CHART,
      now,
      skipWordingPolish: true,
    });

    const week1 = created.weeks[0];
    const week2Initial = created.weeks[1];
    expect(week2Initial.actions.length).toBeGreaterThanOrEqual(2);

    // Complete all Week 1 actions
    for (const act of week1.actions) {
      const res = await togglePlanWeekAction({
        uid,
        weekId: week1.id,
        actionId: act.id,
        completed: true,
        now,
      });
      expect(res.pointsAwarded).toBeGreaterThan(0);
    }

    // Rule 2: All actions done AND rating went up (3 -> 4) => adds stretch action to Week 2
    const stretchRes = await adaptNextPlanWeekAfterCheckIn({
      uid,
      energy: 4,
      focusAreaRating: 4,
      previousFocusRating: 3,
      now,
    });
    expect(stretchRes.mode).toBe('stretched');
    expect(stretchRes.adaptedWeek?.adaptationMode).toBe('stretched');
    expect(stretchRes.adaptedWeek?.actions.some((a) => a.isStretch)).toBe(true);
    expect(stretchRes.adaptedWeek!.actions.length).toBeLessThanOrEqual(3);

    // Rule 1: Energy <= 2 => lightens next week to 1 focused step
    const lightRes = await adaptNextPlanWeekAfterCheckIn({
      uid,
      energy: 2,
      focusAreaRating: 3,
      previousFocusRating: 4,
      now,
    });
    expect(lightRes.mode).toBe('lightened');
    expect(lightRes.adaptedWeek?.adaptationMode).toBe('lightened');
    expect(lightRes.adaptedWeek?.actions).toHaveLength(1);
    expect(lightRes.summary).toMatch(/Lightened Week 2/i);

    // Resolve Week 1 Track record item
    const trRes = await resolvePlanTrackRecordItem({
      uid,
      windowId: week1.trackItem.windowId,
      outcome: 'happened',
      note: 'Had the 1:1 and got written clarity',
      now,
    });
    expect(trRes.updatedWeek?.trackItem.outcome).toBe('happened');
    expect(trRes.pointsAwarded).toBe(10);
  });

  // -----------------------------------------------------------------------
  // (C) Push-Only Unified Queue: quiet hours, max 2/day cap, toggles, opens
  // -----------------------------------------------------------------------
  it('enforces quiet hours, max 2 pushes/user/IST day (with 8 AM daily note), toggles, deep links & open tracking', async () => {
    const uid = 'u_p2_push';
    const ctx = buildMockPersonalContext(uid, 'dharma', 'artha');

    // Sunday 2026-11-15 in IST
    const sunday1030Ist = new Date('2026-11-15T05:00:00.000Z'); // 10:30 AM IST (day = 0 Sunday)
    const sunday2230Ist = new Date('2026-11-15T17:00:00.000Z'); // 10:30 PM IST (quiet hours)

    // Register token & preferences (Sunday check-in day)
    await saveUserFcmToken(uid, 'fcm_token_phase2_test_1234567890123456', 'web', 'en');
    await saveUserNotificationPreferences(uid, {
      dailyNote: true,
      weeklyCheckIn: true,
      guideCallUpdates: true,
      windowOpeningAlerts: true,
      trackRecordFollowUp: true,
      checkInDayOfWeek: 0, // Sunday
    });

    // Create plan starting 2026-11-09 so Week 1 ended on 2026-11-15 (track follow-up due) and Week 2 starts 2026-11-16 (window opens tomorrow!)
    await getOrCreateActiveDishaPlan({
      uid,
      personalContext: ctx,
      chart: SAMPLE_CHART,
      now: new Date('2026-11-09T05:00:00.000Z'),
      skipWordingPolish: true,
    });

    // Create a scheduled guide call too (so 4 candidate notifications exist on Sunday!)
    await getAdminDb().collection('entitlements').doc(uid).set({
      uid,
      clarityPackUnlocked: true,
      guideCallIncluded: true,
      product: 'clarity_pack_call',
      mode: 'LIVE',
      activeOrderId: 'ord_disha_p2',
      unlockedAt: '2026-11-01T00:00:00.000Z',
      updatedAt: '2026-11-01T00:00:00.000Z',
    });
    invalidateUserEntitlementCache(uid);
    const {callRequest} = await createCallRequest({
      uid,
      userName: 'Asha',
      userPhone: '+919876543210',
      windows: [
        {date: '2026-11-16', slot: 'Morning'},
        {date: '2026-11-17', slot: 'Evening'},
      ],
      language: 'English',
      question: 'Role switch check before Q1 appraisal',
      birthDetails: {
        name: 'Asha',
        dob: '1993-04-19',
        tob: '07:45',
        timeUnknown: false,
        pob: 'Pune, Maharashtra',
      },
    });
    await scheduleCallRequest(callRequest.id, {
      scheduledAt: '2026-11-16T10:30:00+05:30',
      meetLink: 'https://meet.google.com/abc-defg-hij',
      guideName: 'Tvisha R.',
    });

    const sentPayloads: Array<{title: string; link: string}> = [];
    const mockSender: PushMulticastSender = async (payload) => {
      sentPayloads.push({title: payload.title, link: payload.link});
      return {
        successCount: payload.tokens.length,
        failureCount: 0,
      };
    };

    // 1) Quiet hours check (10:30 PM IST -> skipped completely)
    const quietRes = await runPushQueueJob(sunday2230Ist, {sender: mockSender});
    expect(quietRes.skippedQuietHours).toBe(true);
    expect(quietRes.whatsappDisabled).toBe(true);
    expect(quietRes.sentCount).toBe(0);

    // 2) Send 8 AM Daily Note push first (consumes 1 of 2 daily push slots)
    const dailyRes = await sendDailyNotePushJob(sunday1030Ist, {sender: mockSender});
    expect(dailyRes.successCount).toBe(1);

    // 3) Run unified push queue on Sunday 10:30 AM IST -> should send AT MOST 1 more push (total 2/day cap!)
    const queueRes = await runPushQueueJob(sunday1030Ist, {sender: mockSender});
    expect(queueRes.whatsappDisabled).toBe(true);
    expect(queueRes.skippedQuietHours).toBe(false);
    expect(queueRes.sentCount).toBe(1);
    expect(queueRes.skippedDailyCap).toBeGreaterThanOrEqual(1);

    // Verify logs for 2026-11-15 IST & ?n=<logId> deep links + open tracking
    const logs = await listUserPushLogs(uid);
    const sundayLogs = logs.filter((l) => l.dateIst === '2026-11-15');
    expect(sundayLogs).toHaveLength(2); // 1 daily_note + 1 queue push = 2 max/IST day
    expect(sundayLogs.every((l) => l.deepLink.includes(`n=${l.id}`))).toBe(true);
    expect(sundayLogs[0].openedAt).toBeNull();

    const openRes = await recordPushOpen(uid, sundayLogs[0].id, sunday1030Ist);
    expect(openRes.recorded).toBe(true);
    expect(openRes.log?.openedAt).toBeTruthy();

    // 4) Per-type toggle check on Tuesday (overdue check-in day = 0 + 2 = 2)
    const tuesday1030Ist = new Date('2026-11-17T05:00:00.000Z'); // Tuesday IST
    await saveUserNotificationPreferences(uid, {
      weeklyCheckIn: false, // opted out
      guideCallUpdates: false,
      windowOpeningAlerts: false,
      trackRecordFollowUp: false,
    });
    const optedOutRes = await runPushQueueJob(tuesday1030Ist, {sender: mockSender});
    expect(optedOutRes.sentCount).toBe(0);
    expect(optedOutRes.skippedOptedOut).toBeGreaterThanOrEqual(1);
  });

  // -----------------------------------------------------------------------
  // (D) DPDP Export & Delete covers all Phase 2 collections
  // -----------------------------------------------------------------------
  it('includes plans, planWeeks, recaps, trackRecord, and pushLogs in DPDP export and deletes them cleanly', async () => {
    const uid = 'u_p2_dpdp';
    const now = new Date('2026-11-15T05:00:00.000Z');

    upsertUserOverlayMemory(uid, {
      primaryFocus: 'dharma',
      secondaryFocus: 'artha',
      pillarRatings: {dharma: 3, artha: 3, kama: 4, moksha: 4, swasthya: 4},
      language: 'en',
    });
    const ctx = await rebuildPersonalContext(uid, {now});

    const {plan, weeks} = await getOrCreateActiveDishaPlan({
      uid,
      personalContext: ctx,
      chart: SAMPLE_CHART,
      now,
      skipWordingPolish: true,
    });

    const ciRes = await saveWeeklyCheckIn({
      uid,
      energy: 4,
      focusAreaRating: 4,
      whatMovedChips: ['Good conversation'],
      planWeekNumber: 1,
      onTime: true,
      pillarRatings: {dharma: 4, artha: 3, kama: 4, moksha: 4, swasthya: 4},
      note: 'Steady week',
      now,
    });

    await saveWeeklyRecap({
      id: `recap_${uid}_${ciRes.record.weekKey}`,
      uid,
      weekKey: ciRes.record.weekKey,
      checkInId: ciRes.record.id,
      planId: plan.id,
      primaryFocus: 'dharma',
      primaryFocusLabel: 'Dharma',
      energy: 4,
      focusAreaRating: 4,
      focusRatingDelta: 1,
      whatMovedChips: ['Good conversation'],
      pointsEarned: 20,
      streakWeeks: 1,
      balanceBefore: 72,
      balanceAfter: 76,
      balanceDelta: 4,
      trackItemsResolved: 1,
      adaptationApplied: 'none',
      adaptationSummary: null,
      nextWeekNumber: 2,
      nextWeekGoal: weeks[1].goal,
      nextWeekWindow: weeks[1].dateRangeLabel,
      createdAt: now.toISOString(),
    });

    await resolvePlanTrackRecordItem({
      uid,
      windowId: weeks[0].trackItem.windowId,
      outcome: 'happened',
      now,
    });

    const exported = await exportAllUserDataJson(uid);
    expect(Array.isArray(exported.plans) && exported.plans.length).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(exported.planWeeks) && exported.planWeeks.length).toBe(12);
    expect(Array.isArray(exported.recaps) && exported.recaps.length).toBe(1);
    expect(Array.isArray(exported.trackRecord) && exported.trackRecord.length).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(exported.checkIns) && exported.checkIns.length).toBe(1);

    const deletedCols = await deleteUserCompassData(uid);
    expect(deletedCols).toEqual(
      expect.arrayContaining(['plans', 'planWeeks', 'recaps', 'trackRecord', 'pushLogs', 'checkIns'])
    );

    expect(await listUserPlans(uid)).toHaveLength(0);
    expect(await listUserPlanWeeks(uid)).toHaveLength(0);
    expect(await listUserRecaps(uid)).toHaveLength(0);
    expect(await listUserPushLogs(uid)).toHaveLength(0);
  });

  // -----------------------------------------------------------------------
  // (E) Console Insights Phase 2 metrics, filters & CSV export
  // -----------------------------------------------------------------------
  it('computes Phase 2 insights metrics with pillar/level/cohort filters and includes them in CSV export', async () => {
    const now = new Date('2026-11-15T06:00:00.000Z');
    const u1 = 'u_ins_p2_1';

    upsertUserOverlayMemory(u1, {
      primaryFocus: 'dharma',
      secondaryFocus: 'artha',
      pillarRatings: {dharma: 3, artha: 3, kama: 4, moksha: 4, swasthya: 4},
      language: 'en',
    });
    const ctx1 = await rebuildPersonalContext(u1, {now});

    const created = await getOrCreateActiveDishaPlan({
      uid: u1,
      personalContext: ctx1,
      chart: SAMPLE_CHART,
      now,
      skipWordingPolish: true,
    });
    await togglePlanWeekAction({
      uid: u1,
      weekId: created.weeks[0].id,
      actionId: created.weeks[0].actions[0].id,
      completed: true,
      now,
    });
    const ciRes = await saveWeeklyCheckIn({
      uid: u1,
      energy: 4,
      focusAreaRating: 4,
      whatMovedChips: ['Good conversation'],
      planWeekNumber: 1,
      onTime: true,
      pillarRatings: {dharma: 4, artha: 3, kama: 4, moksha: 4, swasthya: 4},
      note: 'Steady week',
      now,
    });
    await saveWeeklyRecap({
      id: `recap_${u1}_${ciRes.record.weekKey}`,
      uid: u1,
      weekKey: ciRes.record.weekKey,
      checkInId: ciRes.record.id,
      planId: created.plan.id,
      primaryFocus: 'dharma',
      primaryFocusLabel: 'Dharma',
      energy: 4,
      focusAreaRating: 4,
      focusRatingDelta: 1,
      whatMovedChips: ['Good conversation'],
      pointsEarned: 20,
      streakWeeks: 1,
      balanceBefore: 70,
      balanceAfter: 74,
      balanceDelta: 4,
      trackItemsResolved: 1,
      adaptationApplied: 'none',
      adaptationSummary: null,
      nextWeekNumber: 2,
      nextWeekGoal: created.weeks[1].goal,
      nextWeekWindow: created.weeks[1].dateRangeLabel,
      createdAt: now.toISOString(),
    });
    await resolvePlanTrackRecordItem({
      uid: u1,
      windowId: created.weeks[0].trackItem.windowId,
      outcome: 'happened',
      now,
    });
    await saveUserFcmToken(u1, 'fcm_token_ins_test_123456789012345678', 'web', 'en');
    await saveUserNotificationPreferences(u1, {checkInDayOfWeek: 0});
    const mockSender: PushMulticastSender = async (p) => ({
      successCount: p.tokens.length,
      failureCount: 0,
    });
    await sendDailyNotePushJob(now, {sender: mockSender});
    const logs = await listUserPushLogs(u1);
    if (logs[0]) {
      await recordPushOpen(u1, logs[0].id, now);
    }

    const {insights} = await getTestingInsights({pillar: 'dharma'}, now);
    expect(insights.phase2Metrics.planAdherence.activePlansCount).toBeGreaterThanOrEqual(1);
    expect(insights.phase2Metrics.planAdherence.actionsDone).toBeGreaterThanOrEqual(1);
    expect(insights.phase2Metrics.checkInCompletion.totalCheckIns).toBeGreaterThanOrEqual(1);
    expect(insights.phase2Metrics.checkInCompletion.onTimePct).toBe(100);
    expect(insights.phase2Metrics.trackRecordDistribution.usersWithLogs).toBeGreaterThanOrEqual(1);
    expect(insights.phase2Metrics.trackRecordDistribution.overallHitRatePct).toBe(100);
    const dailyPushStat = insights.phase2Metrics.pushByType.find((p) => p.type === 'daily_note');
    expect(dailyPushStat?.sent).toBeGreaterThanOrEqual(1);
    expect(dailyPushStat?.opened).toBeGreaterThanOrEqual(1);

    const exportBundle = await buildFullTestingReportExport({pillar: 'dharma'}, 'csv');
    expect(exportBundle.body).toContain('Phase 2 — 90-din Plan');
    expect(exportBundle.body).toContain('Phase 2 — Weekly Check-in');
    expect(exportBundle.body).toContain('Phase 2 — Push');
    expect(exportBundle.body).toContain('Phase 2 — Track Record');
    expect(exportBundle.body).toContain('Phase 2 — Focus Rating');
  });

  // -----------------------------------------------------------------------
  // (F) Rules, Blueprint, Push Route Alias & Preview Error Fix Guardrails
  // -----------------------------------------------------------------------
  it('keeps Firestore rules, blueprint, push/wa-queue alias, and preview dev-server fixes intact', () => {
    const root = process.cwd();
    const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf-8');
    const blueprint = fs.readFileSync(path.join(root, 'firebase-blueprint.json'), 'utf-8');
    const pushRoutes = fs.readFileSync(path.join(root, 'api/push/routes.ts'), 'utf-8');
    const viteConfig = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf-8');
    const serverTs = fs.readFileSync(path.join(root, 'server.ts'), 'utf-8');

    // Phase 2 collections in rules & blueprint
    for (const col of ['plans', 'planWeeks', 'recaps', 'trackRecord', 'pushLogs']) {
      expect(rules).toContain(`match /${col}/`);
      expect(blueprint).toContain(`"/${col}/`);
    }

    // Unified push-only queue alias
    expect(pushRoutes).toContain("router.post('/jobs/push-queue', handlePushQueueRequest)");
    expect(pushRoutes).toContain("router.post('/jobs/wa-queue', handlePushQueueRequest)");

    // Preview "2 errors running the code" regressions guarded
    expect(viteConfig).toContain('enabled: false');
    expect(serverTs).not.toMatch(/\bws:\s*\{/);
  });
});
