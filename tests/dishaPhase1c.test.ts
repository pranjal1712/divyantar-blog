import fs from 'node:fs';
import path from 'node:path';
import {beforeEach, describe, expect, it} from 'vitest';
import {InternalAstroProvider, getAstroProvider} from '../api/astro/provider.ts';
import {computeChart} from '../api/chart/engine.ts';
import {saveUserChartCache} from '../api/chart/cache.ts';
import {evaluatePillarWindows, selectSupportShelfCards} from '../api/compass/rulesEngine.ts';
import {getYourSeason, resetSeasonCacheForTest} from '../api/compass/seasonService.ts';
import {getTestingInsights, resetInsightReportsMemoryForTest} from '../api/console/insights.ts';
import {getContentBundle} from '../api/content/store.ts';
import {
  computeDishaProgressState,
  computePillarBalanceScore,
  getIstWeekKey,
  getPreviousIstWeekKey,
  listUserDishaEvents,
  listUserTrackRecords,
  recordDishaEvent,
  recordTimingTrackRecord,
  resetDishaMemoryForTest,
  resolveDishaLevel,
  summarizeTrackRecords,
} from '../api/disha/service.ts';
import {
  getOrRebuildPersonalContext,
  resetCompassPersonalContextForTest,
  savePillarRating,
  saveWeeklyCheckIn,
} from '../api/personalContext/service.ts';
import {
  buildInAppReminders,
  isWithinIstQuietHours,
  resetFcmTokensMemoryForTest,
  saveUserNotificationPreferences,
} from '../api/push/service.ts';
import {resetSurveysMemoryForTest, submitExitSurvey} from '../api/surveys/service.ts';
import {runWaQueueJob} from '../api/whatsapp/job.ts';
import {getUiStrings} from '../src/lib/i18n.ts';
import type {ChartInput} from '../src/types/chart.ts';

const ROOT = process.cwd();

const SAMPLE_CHART_INPUT: ChartInput = {
  birthDate: '1993-08-14',
  birthTime: '09:30',
  timeConfidence: 'exact',
  lat: 12.9716,
  lng: 77.5946,
  asOfDate: '2026-06-15',
};

describe('Phase 1c — Founder Decisions (final)', () => {
  beforeEach(() => {
    resetDishaMemoryForTest();
    resetCompassPersonalContextForTest();
    resetSeasonCacheForTest();
    resetFcmTokensMemoryForTest();
    resetSurveysMemoryForTest();
    resetInsightReportsMemoryForTest();
  });

  it('1) Renames Compass -> Disha everywhere in i18n, nav, routes, and copy while keeping compass-rose logo mark', () => {
    const en = getUiStrings('en');
    const hinglish = getUiStrings('hinglish');
    const hi = getUiStrings('hi');

    expect(en.tabPlan).toBe('Disha');
    expect(hinglish.tabPlan).toBe('Disha');
    expect(hi.tabPlan).toBe('दिशा');
    expect(en.productLine).toBe('Your Disha');
    expect(hinglish.productLine).toBe('Apni Disha');
    expect(en.disha90DayTitle).toBe('Your next 90 days');
    expect(en.dishaChartLabel).toBe('Life areas');

    const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    expect(appSrc).toContain('/disha');
    expect(appSrc).toContain('/compass');

    const sprites = fs.readFileSync(path.join(ROOT, 'src/components/SvgSprites.tsx'), 'utf8');
    expect(sprites).toContain('id="logo"');
  });

  it('2) Removes external astrology API completely (InternalAstroProvider only, no ASTRO_PROVIDER / LIFE_ASTRO_API_KEY)', () => {
    const provider = getAstroProvider();
    expect(provider).toBeInstanceOf(InternalAstroProvider);
    expect(provider.name).toBe('internal');

    const providerSrc = fs.readFileSync(path.join(ROOT, 'api/astro/provider.ts'), 'utf8');
    expect(providerSrc).not.toContain('LifeAstroApiProvider');
    expect(providerSrc).not.toContain('LIFE_ASTRO_API_KEY');
    expect(providerSrc).not.toContain('ASTRO_PROVIDER');

    const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
    expect(envExample).not.toContain('ASTRO_PROVIDER');
    expect(envExample).not.toContain('LIFE_ASTRO_API_KEY');
    expect(envExample).not.toContain('PAYMENTS_MODE');
  });

  it('3) Removes all payment UI/stubs/₹ pricing and replaces survey Q2 with decision usefulness (1–5)', async () => {
    expect(fs.existsSync(path.join(ROOT, 'src/components/overlays/PaymentSheet.tsx'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'api/orders/razorpayStub.ts'))).toBe(false);

    // Zero real payment gateway stubs; only Build A/B approved simulated-pay preview surfaces display ₹ labels
    const allowedBuildBSimulatedUi = new Set([
      'src/components/tabs/AskTab.tsx',
      'src/components/tabs/HomeTab.tsx',
      'src/components/tabs/ReportsTab.tsx',
      'src/components/tabs/ServicesTab.tsx',
      'src/components/overlays/FamilyOverlay.tsx',
      'src/components/overlays/PlansOverlay.tsx',
    ]);
    const memberDirs = ['src/components/tabs', 'src/components/overlays'];
    for (const dir of memberDirs) {
      for (const file of fs.readdirSync(path.join(ROOT, dir))) {
        if (!file.endsWith('.tsx')) continue;
        if (allowedBuildBSimulatedUi.has(`${dir}/${file}`)) continue;
        const src = fs.readFileSync(path.join(ROOT, dir, file), 'utf8');
        expect(src, `${dir}/${file} must not contain ₹ pricing`).not.toContain('₹');
      }
    }

    const survey = await submitExitSurvey({
      uid: 'u_phase1c_survey',
      nps: 9,
      decisionUsefulness: 4,
      mostAccurate: 'Timing window dates helped me delay an impulsive move.',
      whatFeltOff: '',
      whatsMissing: '',
      triggerReason: 'manual',
    });
    expect(survey.decisionUsefulness).toBe(4);

    await expect(
      submitExitSurvey({
        uid: 'u_phase1c_survey_bad',
        nps: 8,
        decisionUsefulness: 6,
      })
    ).rejects.toThrow(/1 and 5/);
  });

  it('4) Push-only: disables WhatsApp queue, hides WhatsApp from console nav, enforces 9pm–8am IST quiet hours & builds in-app reminders', async () => {
    const waRes = await runWaQueueJob();
    expect(waRes.disabled).toBe(true);

    const consoleLayout = fs.readFileSync(
      path.join(ROOT, 'src/components/console/ConsoleLayout.tsx'),
      'utf8'
    );
    expect(consoleLayout).not.toContain("href: '/console/whatsapp'");

    // Quiet hours: 21:00–08:00 IST
    expect(isWithinIstQuietHours(new Date('2026-06-15T16:00:00.000Z'))).toBe(true); // 21:30 IST
    expect(isWithinIstQuietHours(new Date('2026-06-15T01:30:00.000Z'))).toBe(true); // 07:00 IST
    expect(isWithinIstQuietHours(new Date('2026-06-15T04:30:00.000Z'))).toBe(false); // 10:00 IST

    // Per-type toggles filter in-app reminder banners cleanly
    const saved = await saveUserNotificationPreferences('u_push_1', {
      dailyNote: true,
      weeklyCheckIn: true,
      guideCallUpdates: false,
      windowOpeningAlerts: true,
    });
    const banners = buildInAppReminders({
      prefs: saved.preferences,
      todayNoteRead: false,
      weeklyCheckInDue: true,
      weeklyCheckInOverdue: true,
      scheduledCallSummary: 'Tomorrow 11:00 AM IST',
      openingWindowLabel: 'Dharma: Jun 15 – Jul 30',
    });
    expect(banners.length).toBeLessThanOrEqual(2);
    // Phase 4: check-in push/in-app nudges are disabled
    expect(
      banners.some((b) => b.type === 'weekly_checkin_due' || b.type === 'weekly_checkin_overdue')
    ).toBe(false);
    expect(banners.some((b) => b.type === 'guide_call_update')).toBe(false);
    expect(banners.some((b) => b.type === 'window_opening')).toBe(true);

    const dailyOnly = buildInAppReminders({
      prefs: saved.preferences,
      todayNoteRead: false,
      weeklyCheckInDue: false,
      weeklyCheckInOverdue: false,
      scheduledCallSummary: null,
      openingWindowLabel: null,
    });
    expect(dailyOnly.some((b) => b.type === 'daily_note')).toBe(true);
  });

  it('5) Keeps wellness subtle: <= 1 "Helpful for this phase" card and single energy-only weekly check-in', async () => {
    const uid = 'u_subtle_1';
    const chart = computeChart(SAMPLE_CHART_INPUT);
    await saveUserChartCache(uid, chart);

    // Check-in works with ONLY energy (no sleep/stress/mood required)
    const ci = await saveWeeklyCheckIn({
      uid,
      energy: 4,
      note: 'Good rhythm this week',
    });
    expect(ci.record.energy).toBe(4);

    const ctx = await getOrRebuildPersonalContext(uid);
    const {bundle} = await getContentBundle();
    const windows = evaluatePillarWindows({
      chart,
      personalContext: ctx,
      language: 'en',
      bundle,
    });
    const shelf = selectSupportShelfCards({
      personalContext: ctx,
      pillarWindows: windows,
      bundle,
      language: 'en',
      count: 5,
    });
    expect(shelf.length).toBeLessThanOrEqual(1);

    const homeSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/HomeTab.tsx'), 'utf8');
    expect(homeSrc).toContain('home-tab-simplified');
    expect(homeSrc).not.toMatch(/wellness program|wellness check-in|habit loop/i);
  });

  it('6) Produces logical basisLine, concrete dates, confidence, deterministic factors, if-then actions, and honest Track Record hit-rate', async () => {
    const uid = 'u_track_1';
    const chart = computeChart(SAMPLE_CHART_INPUT);
    await saveUserChartCache(uid, chart);
    await savePillarRating({
      uid,
      ratings: {dharma: 3, artha: 2, kama: 4, moksha: 3, swasthya: 4},
      unsettledNote: 'Deciding whether to launch a side advisory.',
      primaryFocus: 'artha',
      secondaryFocus: 'dharma',
      source: 'onboarding',
    });

    const season = await getYourSeason({
      uid,
      chartInput: SAMPLE_CHART_INPUT,
      birthPlaceLabel: 'Bengaluru, India',
      language: 'en',
      geminiCaller: async () => ({
        model: 'mock',
        parsed: {
          headline: 'Steady window for disciplined financial planning',
          shortExplanation: 'Your running period rewards concrete numbers and patient sequencing.',
          favours: ['Written projections'],
          asksOfYou: ['Keep fixed overheads light'],
        },
      }),
    });

    expect(season.basisLine).toContain('Based on:');
    expect(season.pillarWindows.length).toBe(5);
    for (const pw of season.pillarWindows) {
      expect(pw.basisLine).toContain('Based on:');
      expect(pw.windowDateRange.length).toBeGreaterThan(3);
      expect(['High', 'Medium', 'Low']).toContain(pw.confidence);
      expect(pw.deterministicFactors.length).toBeGreaterThanOrEqual(2);
      expect(pw.ifThenAction.length).toBeGreaterThan(10);
      expect(pw.windowActionTask.points).toBe(15);
    }

    // Track Record honest hit-rate: 1 happened + 1 partly + 1 didnt = (1 + 0.5)/3 = 50%
    await recordTimingTrackRecord({
      uid,
      windowId: 'win_1',
      pillar: 'artha',
      windowTitle: 'Artha audit window',
      windowDateRange: 'Jun 2026',
      confidence: 'High',
      outcome: 'happened',
      note: 'Closed budget review cleanly.',
    });
    await recordTimingTrackRecord({
      uid,
      windowId: 'win_2',
      pillar: 'dharma',
      windowTitle: 'Dharma outreach window',
      windowDateRange: 'Jun 2026',
      confidence: 'Medium',
      outcome: 'partly',
    });
    const third = await recordTimingTrackRecord({
      uid,
      windowId: 'win_3',
      pillar: 'kama',
      windowTitle: 'Kama family talk',
      windowDateRange: 'Jun 2026',
      confidence: 'Low',
      outcome: 'didnt',
    });

    expect(third.summary.total).toBe(3);
    expect(third.summary.happened).toBe(1);
    expect(third.summary.partly).toBe(1);
    expect(third.summary.didnt).toBe(1);
    expect(third.summary.hitRatePct).toBe(50);

    expect(summarizeTrackRecords([]).hitRatePct).toBeNull();
  });

  it('7) Calm Disha gamification: levels, streak with 1 free skip, Pillar Balance 0–100, 4 badges, zero-birth-data weekly recap, and console insights', async () => {
    // Levels progression
    expect(resolveDishaLevel(0).level).toBe('Shuruaat');
    expect(resolveDishaLevel(59).level).toBe('Shuruaat');
    expect(resolveDishaLevel(60).level).toBe('Sthir');
    expect(resolveDishaLevel(150).level).toBe('Sadhak');
    expect(resolveDishaLevel(300).level).toBe('Margdarshak');

    // Pillar balance score (0..100)
    expect(computePillarBalanceScore({dharma: 5, artha: 5, kama: 5, moksha: 5, swasthya: 5})).toBe(100);
    expect(computePillarBalanceScore({dharma: 1, artha: 1, kama: 1, moksha: 1, swasthya: 1})).toBe(30);
    const balanced = computePillarBalanceScore({dharma: 3, artha: 3, kama: 3, moksha: 3, swasthya: 3});
    const lopsided = computePillarBalanceScore({dharma: 5, artha: 1, kama: 5, moksha: 1, swasthya: 3});
    expect(balanced).toBeGreaterThan(lopsided);

    const uid = 'u_gamify_1';
    const now = new Date('2026-06-15T06:00:00.000Z');
    const wk0 = getIstWeekKey(now);
    const wk1 = getPreviousIstWeekKey(wk0);
    const wk2 = getPreviousIstWeekKey(wk1);
    const wk3 = getPreviousIstWeekKey(wk2);
    const wk4 = getPreviousIstWeekKey(wk3);

    // 4 active weeks bridged across 1 free skip week = 4-week calm streak!
    await recordDishaEvent({uid, type: 'weekly_checkin', weekKey: wk0, now});
    await recordDishaEvent({uid, type: 'streak_skip_used', weekKey: wk1, now});
    await recordDishaEvent({uid, type: 'weekly_checkin', weekKey: wk2, now});
    await recordDishaEvent({uid, type: 'weekly_checkin', weekKey: wk3, now});
    await recordDishaEvent({uid, type: 'weekly_checkin', weekKey: wk4, now});

    // Window actions (+15 pts each, deduplicated by windowId)
    const wa1 = await recordDishaEvent({
      uid,
      type: 'window_action_done',
      pillar: 'dharma',
      windowId: 'wa_1',
      now,
    });
    expect(wa1.event.points).toBe(15);
    const wa1Dup = await recordDishaEvent({
      uid,
      type: 'window_action_done',
      pillar: 'dharma',
      windowId: 'wa_1',
      now,
    });
    expect(wa1Dup.deduplicated).toBe(true);

    await recordDishaEvent({
      uid,
      type: 'focus_switched_mindfully',
      pillar: 'artha',
      now,
    });

    const events = await listUserDishaEvents(uid);
    const records = await listUserTrackRecords(uid);
    const progress = computeDishaProgressState({
      pillarRatings: {dharma: 4, artha: 3, kama: 4, moksha: 3, swasthya: 4},
      primaryFocus: 'dharma',
      checkIns: [],
      focusChanges: [],
      windowActions: [
        {
          id: 'wa_1',
          pillar: 'dharma',
          title: 'Send outreach note',
          windowDateRange: 'Jun 2026',
          points: 15,
          completed: true,
          completedAt: now.toISOString(),
        },
      ],
      trackRecord: summarizeTrackRecords(records),
      events,
      language: 'en',
      now,
    });

    expect(progress.weeklyStreak.currentWeeks).toBe(4);
    expect(progress.weeklyStreak.freeSkipAvailable).toBe(false);
    expect(progress.points).toBeGreaterThanOrEqual(60);
    expect(progress.level).toBe('Sthir');
    expect(progress.unlockedFeatures.secondFocus).toBe(true);
    expect(progress.badges.find((b) => b.key === 'first_window_used')?.earned).toBe(true);
    expect(progress.badges.find((b) => b.key === 'four_week_streak')?.earned).toBe(true);
    expect(progress.badges.find((b) => b.key === 'mindful_focus_switch')?.earned).toBe(true);

    // Shareable weekly recap card: STRICTLY ZERO birth data
    const recap = progress.weeklyRecap;
    const serializedRecap = JSON.stringify(recap);
    expect(serializedRecap).not.toMatch(
      /1993-08-14|09:30|Bengaluru|Aquarius|Pisces|Revati|rising|nakshatra|dasha/i
    );
    expect(recap.primaryFocus).toBe('dharma');
    expect(recap.pillarBalanceScore).toBeGreaterThan(0);

    // Console insights exposes dishaEngagement metrics
    const {insights} = await getTestingInsights({}, now);
    expect(insights.dishaEngagement).toBeDefined();
    expect(insights.dishaEngagement?.levelDistribution).toHaveLength(4);
  });

  it('8) Hardens Firestore rules for dishaEvents, trackRecords, notificationPrefs, and decisionUsefulness in exitSurveys', () => {
    const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    expect(rules).toContain('match /dishaEvents/{eventId}');
    expect(rules).toContain('match /trackRecords/{entryId}');
    expect(rules).toContain('match /notificationPrefs/{uid}');
    expect(rules).toContain(
      'data.decisionUsefulness is int && data.decisionUsefulness >= 1 && data.decisionUsefulness <= 5'
    );

    const bp = fs.readFileSync(path.join(ROOT, 'firebase-blueprint.json'), 'utf8');
    expect(bp).toContain('"/dishaEvents/{eventId}"');
    expect(bp).toContain('"/trackRecords/{entryId}"');
    expect(bp).toContain('"/notificationPrefs/{uid}"');
    expect(bp).toContain('"decisionUsefulness"');
  });
});
