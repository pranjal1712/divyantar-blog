import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import {renderToString} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {
  buildFullTestingReportExport,
  buildPricingTestInsights,
  getTestingInsights,
} from '../api/console/insights';
import {
  getContentBundle,
  resetContentCacheForTest,
  upsertContentRow,
} from '../api/content/store';
import {computeDishaProgressState} from '../api/disha/service';
import {
  getPricingConfigForUser,
  listAllPricingEvents,
  recordPricingEvent,
  resetPricingMemoryForTest,
  resolveEffectivePricingPlans,
  unlockPlanSimulated,
} from '../api/pricing/service';
import App from '../src/App';
import {PricingTestSheet} from '../src/components/overlays/PricingTestSheet';
import {WelcomeScreen} from '../src/components/screens/WelcomeScreen';
import {AskTab} from '../src/components/tabs/AskTab';
import {GuideTab} from '../src/components/tabs/GuideTab';
import {HomeTab} from '../src/components/tabs/HomeTab';
import {PlanTab} from '../src/components/tabs/PlanTab';
import {ServicesTab} from '../src/components/tabs/ServicesTab';
import {
  buildAskChatMessages,
  clampToWordBudget,
  countWords,
  isNearThreadBottom,
  toPlainAstroLanguage,
} from '../src/lib/plainLanguage';
import {AppStoreProvider} from '../src/store/useAppStore';
import type {AskRecord} from '../src/types/dailyAsk';
import type {PricingPlacementKey} from '../src/types/pricing';

const ROOT = process.cwd();

function makeAskRecord(overrides: Partial<AskRecord> & {id: string; question: string; createdAt: string}): AskRecord {
  return {
    uid: 'u_ask_thread',
    dateIst: '2026-06-15',
    normalizedQuestion: overrides.question.toLowerCase(),
    topic: 'career',
    offTopic: false,
    offTopicReason: null,
    countedAgainstQuota: true,
    redirectMessage: null,
    answer: {
      whatIsHappening: 'Steady progress window for focused work.',
      oneThingToDo: 'Send one clear proposal before Friday.',
      whatToWatch: 'Avoid rushing into a final yes before checking dates.',
      whatWeSee: 'Steady progress window for focused work.',
      whatTimingSupports: 'Supportive work window: Jun 15 – Jun 30.',
    },
    factIds: ['fact_1'],
    source: 'gemini',
    ...overrides,
  };
}

describe('Phase 3 – Simplify UX + Config-Driven Pricing Placement Test', () => {
  beforeEach(() => {
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta', TESTING_OPEN_REPORT: 'true'});
    resetPricingMemoryForTest();
    resetContentCacheForTest();
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
    resetPricingMemoryForTest();
    resetContentCacheForTest();
  });

  it('1) Ask chat thread: chronological newest-at-bottom order, immediate user bubble + thinking state, and scroll-away detection', () => {
    const history: AskRecord[] = [
      makeAskRecord({
        id: 'ask_2',
        question: 'Second question',
        createdAt: '2026-06-15T10:00:00.000Z',
      }),
      makeAskRecord({
        id: 'ask_1',
        question: 'First question',
        createdAt: '2026-06-15T09:00:00.000Z',
      }),
    ];

    const thread = buildAskChatMessages({
      history,
      activeRecord: null,
      pendingQuestion: 'Should I change teams in July?',
      asking: true,
    });
    expect(thread).toHaveLength(6); // 2 Q/A pairs + pending user + thinking
    expect(thread[0].role).toBe('user');
    expect(thread[0].text).toBe('First question');
    expect(thread[1].role).toBe('assistant');
    expect(thread[2].text).toBe('Second question');
    expect(thread[4].role).toBe('user');
    expect(thread[4].text).toBe('Should I change teams in July?');
    expect(thread[5].role).toBe('thinking');
    expect(thread[5].text).toContain('Divyantar is thinking');

    // Scroll-away pill helper
    expect(isNearThreadBottom(500, 400, 920)).toBe(true);
    expect(isNearThreadBottom(120, 400, 920)).toBe(false);

    // AskTab source includes sticky bottom input + floating "New answer ↓" pill + staged thinking indicator
    const askSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/AskTab.tsx'), 'utf8');
    const i18nSrc = fs.readFileSync(path.join(ROOT, 'src/lib/i18n.ts'), 'utf8');
    expect(askSrc).toContain('ui.newAnswer');
    expect(askSrc).toContain('ns-ask-loader-orbit');
    expect(i18nSrc).toContain('New answer ↓');
    expect(i18nSrc).toContain('Reading your chart');
    expect(askSrc).toContain('ask-chat-thread');
  });

  it('2) Plain language + <=40-word surface budget: removes astro jargon and keeps cards concise', () => {
    const raw =
      'Your Jupiter Mahadasha and Venus Antardasha with Saturn gochar over your lagna suggests steady planning.';
    const plain = toPlainAstroLanguage(raw);
    expect(plain).not.toMatch(/mahadasha|antardasha|gochar|lagna/i);
    expect(plain.toLowerCase()).toContain('life period');
    expect(plain.toLowerCase()).toContain('rising sign');

    const longAdvice =
      'One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twenty-one twenty-two twenty-three twenty-four twenty-five twenty-six twenty-seven twenty-eight twenty-nine thirty thirty-one thirty-two thirty-three thirty-four thirty-five thirty-six thirty-seven thirty-eight thirty-nine forty forty-one forty-two forty-three.';
    const clamped = clampToWordBudget(longAdvice, 40);
    expect(countWords(clamped)).toBeLessThanOrEqual(40);
  });

  it('3) Clean mobile-first Home, zero gamification walls, and calm give-before-you-ask onboarding', () => {
    const homeSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/HomeTab.tsx'), 'utf8');
    expect(homeSrc).toContain('home-tab-simplified');
    expect(homeSrc).toContain('home-ask-bar');
    expect(homeSrc).toContain('home-road-ahead-card');
    expect(homeSrc).not.toContain('SupportShelf');

    // Zero level unlock walls in Disha progression (even at 0 points)
    const progressAtZero = computeDishaProgressState({
      pillarRatings: {dharma: 3, artha: 3, kama: 3, moksha: 3, swasthya: 3},
      primaryFocus: 'dharma',
      checkIns: [],
      focusChanges: [],
      windowActions: [],
      trackRecord: {entries: [], total: 0, happened: 0, partly: 0, didnt: 0, hitRatePct: null},
      events: [],
      language: 'en',
    });
    expect(progressAtZero.points).toBe(0);
    expect(progressAtZero.unlockedFeatures.secondFocus).toBe(true);
    expect(progressAtZero.unlockedFeatures.sixMonthView).toBe(true);
    expect(progressAtZero.unlockedFeatures.deepCalibration).toBe(true);

    // Phase 4: gamification removed from You; optional 'Tell us more' added
    const youSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/ServicesTab.tsx'), 'utf8');
    expect(youSrc).toContain('you-tell-us-more-btn');
    expect(youSrc).toContain("openOverlay('tell_us_more')");
    expect(youSrc).not.toContain('you-my-progress-btn');

    const planSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/PlanTab.tsx'), 'utf8');
    expect(planSrc).toContain("openPaywallPlacement('detailed_report'");
    expect(planSrc).not.toContain('unlocks at Sthir');

    // Phase 4 onboarding: light consent + single birth details + immediate First Reading
    for (const [file, marker] of [
      ['src/components/screens/AboutScreen.tsx', 'onboarding-birth-details'],
      ['src/components/screens/FirstReadingScreen.tsx', 'first-reading-screen'],
    ] as const) {
      const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
      expect(src).toContain(marker);
    }
  });

  it('4) Config-driven pricing: seeded in Firestore content pricing collection, editable in /admin/content, cohort A/B variants, zero hardcoded ₹ in UI', async () => {
    const {bundle} = await getContentBundle(false);
    expect(bundle.pricing.length).toBeGreaterThanOrEqual(6);

    // Default cohort -> Variant A (canonical ₹299/month, ₹399 one-time, ₹1,000)
    const cfgA = await getPricingConfigForUser({uid: 'u_price_a', cohort: 'alpha_1'});
    expect(cfgA.testMode).toBe(true);
    expect(cfgA.priceVariant).toBe('A');
    expect(cfgA.askSoftPaywallAfter).toBe(25);
    expect(cfgA.askDailyTestingLimit).toBe(25);
    expect(cfgA.plans.find((p) => p.planKey === 'disha_plus')?.priceInr).toBe(299);
    expect(cfgA.plans.find((p) => p.planKey === 'guide_plan')?.priceInr).toBe(399);
    expect(cfgA.plans.find((p) => p.planKey === 'guide_call')?.priceInr).toBe(1000);

    // Cohort B -> Variant B (canonical ₹299/month, ₹399 one-time, ₹1,000)
    const cfgB = await getPricingConfigForUser({uid: 'u_price_b', cohort: 'cohort_b'});
    expect(cfgB.priceVariant).toBe('B');
    expect(cfgB.plans.find((p) => p.planKey === 'disha_plus')?.priceInr).toBe(299);
    expect(cfgB.plans.find((p) => p.planKey === 'guide_plan')?.priceInr).toBe(399);
    expect(cfgB.plans.find((p) => p.planKey === 'guide_call')?.priceInr).toBe(1000);

    // Editable in /admin/content (upsertContentRow updates live config)
    const updatedRow = await upsertContentRow('pricing', {
      id: 'pricing_disha_plus_a',
      planKey: 'disha_plus',
      variant: 'A',
      name: 'Disha Plus',
      tagline: 'Updated live from content admin.',
      priceInr: 249,
      billingCycle: 'month',
      priceLabel: '₹249/month',
      features: ['Unlimited daily Ask questions', 'Full 90-din ki Disha'],
      placements: ['ask_quota_3', 'disha_week_2'],
      cohorts: [],
      sort_order: 1,
      status: 'ACTIVE',
    });
    expect(updatedRow.row.id).toBe('pricing_disha_plus_a');
    const cfgAfterEdit = await getPricingConfigForUser({uid: 'u_price_a', cohort: 'alpha_1'});
    expect(cfgAfterEdit.plans.find((p) => p.planKey === 'disha_plus')?.priceInr).toBe(249);
    expect(cfgAfterEdit.plans.find((p) => p.planKey === 'disha_plus')?.priceLabel).toBe('₹249/month');

    // Restore default ₹199 seed value cleanly
    await upsertContentRow('pricing', {
      id: 'pricing_disha_plus_a',
      planKey: 'disha_plus',
      variant: 'A',
      name: 'Disha Plus',
      tagline: 'Unlimited questions and your full 90-day timing roadmap.',
      priceInr: 199,
      billingCycle: 'month',
      priceLabel: '₹199/month',
      features: [
        'Unlimited Ask questions every day',
        'Full 12-week 90-din ki Disha timeline (Weeks 1–12)',
        'Window-opening reminders tailored to your primary focus',
      ],
      placements: ['ask_quota_3', 'disha_week_2'],
      cohorts: [],
      sort_order: 1,
      status: 'ACTIVE',
    });

    // PricingTestSheet has ZERO hardcoded ₹ symbols and hides internal "Test mode" labels from normal users (QA Round 2 P0 #5)
    const sheetSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/overlays/PricingTestSheet.tsx'),
      'utf8'
    );
    expect(sheetSrc).not.toContain('₹');
    expect(sheetSrc).not.toContain('Test mode – no charge');
    expect(sheetSrc).toContain('copy.notNow');
    expect(sheetSrc).toContain('plan.priceLabel');
  });

  it('5) Simulated unlocks, pricing event telemetry (with timeToDecisionMs), Console Insights panel & CSV export', async () => {
    // Log paywall views, selections, unlocks, and dismissals across placements/cohorts
    await recordPricingEvent({
      uid: 'u_p1',
      event: 'paywall_view',
      placement: 'ask_quota_3',
      planKey: 'disha_plus',
      priceVariant: 'A',
      priceInr: 199,
      cohort: 'alpha_1',
      pillar: 'artha',
    });
    await recordPricingEvent({
      uid: 'u_p1',
      event: 'plan_selected',
      placement: 'ask_quota_3',
      planKey: 'disha_plus',
      priceVariant: 'A',
      priceInr: 199,
      cohort: 'alpha_1',
      pillar: 'artha',
      timeToDecisionMs: 2400,
    });
    const unlocked = await unlockPlanSimulated({
      uid: 'u_p1',
      placement: 'ask_quota_3',
      planKey: 'disha_plus',
      priceVariant: 'A',
      priceInr: 199,
      cohort: 'alpha_1',
      pillar: 'artha',
      timeToDecisionMs: 4200,
    });
    expect(unlocked.unlock.simulated).toBe(true);
    expect(unlocked.unlock.planKey).toBe('disha_plus');

    // Second user views detailed_report and dismisses
    await recordPricingEvent({
      uid: 'u_p2',
      event: 'paywall_view',
      placement: 'detailed_report',
      planKey: 'guide_plan',
      priceVariant: 'B',
      priceInr: 399,
      cohort: 'cohort_b',
      pillar: 'dharma',
    });
    await recordPricingEvent({
      uid: 'u_p2',
      event: 'dismiss',
      placement: 'detailed_report',
      planKey: 'guide_plan',
      priceVariant: 'B',
      priceInr: 399,
      cohort: 'cohort_b',
      pillar: 'dharma',
      timeToDecisionMs: 1800,
    });

    // Config reflects simulated unlock for u_p1
    const cfgP1 = await getPricingConfigForUser({uid: 'u_p1', cohort: 'alpha_1'});
    expect(cfgP1.unlockedPlans.disha_plus?.simulated).toBe(true);

    // Insights aggregation computes conversion & median decision time
    const events = await listAllPricingEvents();
    const pricingSummary = buildPricingTestInsights(events);
    expect(pricingSummary.totalViews).toBe(2);
    expect(pricingSummary.totalUnlockClicks).toBe(1);
    expect(pricingSummary.totalDismissals).toBe(1);
    expect(pricingSummary.overallConversionPct).toBe(50);
    expect(pricingSummary.medianTimeToDecisionMs).toBe(3000);
    expect(pricingSummary.byPlacement.find((r) => r.key === 'ask_quota_3')?.conversionPct).toBe(100);
    expect(pricingSummary.byPlacement.find((r) => r.key === 'detailed_report')?.conversionPct).toBe(0);
    expect(pricingSummary.byVariant.find((r) => r.key === 'A')?.unlockClicks).toBe(1);
    expect(pricingSummary.byCohort.find((r) => r.key === 'cohort_b')?.dismissals).toBe(1);

    // Console insights endpoint + CSV export include pricingTest
    const {insights} = await getTestingInsights();
    expect(insights.pricingTest?.totalViews).toBe(2);
    const exported = await buildFullTestingReportExport({}, 'csv');
    expect(exported.body).toContain('Pricing Test');
    expect(exported.body).toContain('Ask > 3/day');

    // Firestore rules & blueprint include pricing, pricingEvents, and pricingUnlocks
    const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    expect(rules).toContain('match /pricing/{docId}');
    expect(rules).toContain('match /pricingEvents/{eventId}');
    expect(rules).toContain('match /pricingUnlocks/{unlockId}');

    const bp = fs.readFileSync(path.join(ROOT, 'firebase-blueprint.json'), 'utf8');
    expect(bp).toContain('"/pricing/{docId}"');
    expect(bp).toContain('"/pricingEvents/{eventId}"');
    expect(bp).toContain('"/pricingUnlocks/{unlockId}"');
  });

  it('6) Normal tester sees the price sheet at all 4 placements with zero admin action (even when seeded pricing rows are DRAFT, empty, or INACTIVE)', async () => {
    const expectedByPlacement: Array<{
      placement: PricingPlacementKey;
      expectedPlanKey: 'disha_plus' | 'guide_plan' | 'guide_call';
      expectedName: string;
      expectedPriceLabel: string;
    }> = [
      {
        placement: 'ask_quota_3',
        expectedPlanKey: 'disha_plus',
        expectedName: 'Divyantar Plus',
        expectedPriceLabel: '₹299/month',
      },
      {
        placement: 'disha_week_2',
        expectedPlanKey: 'disha_plus',
        expectedName: 'Divyantar Plus',
        expectedPriceLabel: '₹299/month',
      },
      {
        placement: 'detailed_report',
        expectedPlanKey: 'guide_plan',
        expectedName: 'Yearly Timing Report',
        expectedPriceLabel: '₹399 one-time',
      },
      {
        placement: 'guide_call',
        expectedPlanKey: 'guide_call',
        expectedName: 'Astrologer Call (30 min)',
        expectedPriceLabel: '₹1,000',
      },
    ];

    // (a) Fresh tester with ZERO admin publishing (seeded pricing rows stay DRAFT by default)
    const {bundle} = await getContentBundle(false);
    expect(bundle.pricing.every((row) => row.status === 'DRAFT')).toBe(true);

    const testerConfig = await getPricingConfigForUser({
      uid: 'normal_tester_no_admin',
      cohort: 'default',
    });
    expect(testerConfig.testMode).toBe(true);
    expect(testerConfig.plans).toHaveLength(3);

    // (b) Fallback works even when Firestore pricing collection is completely empty or all INACTIVE
    const fallbackFromEmpty = resolveEffectivePricingPlans({storeRows: [], cohort: 'default'});
    expect(fallbackFromEmpty.plans).toHaveLength(3);

    const inactiveRows = bundle.pricing.map((r) => ({...r, status: 'INACTIVE' as const}));
    const fallbackFromInactive = resolveEffectivePricingPlans({
      storeRows: inactiveRows,
      cohort: 'default',
    });
    expect(fallbackFromInactive.plans).toHaveLength(3);

    // (c) Render the real PricingTestSheet for EACH of the 4 placements and verify every sheet renders cleanly
    for (const item of expectedByPlacement) {
      const matchedPlan = testerConfig.plans.find((p) => p.placements.includes(item.placement));
      expect(matchedPlan).toBeDefined();
      expect(matchedPlan?.planKey).toBe(item.expectedPlanKey);
      expect(matchedPlan?.priceInr).toBeGreaterThan(0);
      expect(matchedPlan?.features.length).toBeGreaterThan(0);

      // Verify empty/inactive fallbacks also cover this placement
      expect(
        fallbackFromEmpty.plans.some((p) => p.placements.includes(item.placement))
      ).toBe(true);
      expect(
        fallbackFromInactive.plans.some((p) => p.placements.includes(item.placement))
      ).toBe(true);

      const html = renderToString(
        React.createElement(
          AppStoreProvider,
          {initialLanguage: 'en'},
          React.createElement(PricingTestSheet, {
            overrideActive: {placement: item.placement, openedAt: Date.now()},
            overrideConfig: testerConfig,
          })
        )
      );

      expect(html).toContain('data-testid="pricing-test-sheet"');
      expect(html).not.toContain('Test mode – no charge');
      expect(html).toContain(item.expectedName);
      expect(html).toContain(item.expectedPriceLabel);
      expect(html).toContain(`Unlock ${item.expectedName}`);
      expect(html).toContain('Not now');
    }

    // (d) Verify useAppStore wires askQuestion deps & mount preload so ask_quota_3 never silently skips
    const storeSrc = fs.readFileSync(path.join(ROOT, 'src/store/useAppStore.tsx'), 'utf8');
    expect(storeSrc).toContain('state.askState?.usedToday');
    expect(storeSrc).toContain('api.getPricingConfig(null)');
    expect(storeSrc).toContain('pricingConfigRef');
  });

  it('7) App shell, WelcomeScreen, HomeTab, and all main tabs render cleanly without runtime errors', () => {
    const appHtml = renderToString(React.createElement(App, {initialPathname: '/'}));
    expect(appHtml).toContain('public-landing-page');

    const screensAndTabs = [
      {name: 'WelcomeScreen', element: React.createElement(WelcomeScreen), marker: 'Divyantar'},
      {name: 'HomeTab', element: React.createElement(HomeTab), marker: 'home-tab-simplified'},
      {name: 'AskTab', element: React.createElement(AskTab), marker: 'ask-chat-thread-root'},
      {name: 'PlanTab', element: React.createElement(PlanTab), marker: 'your next 90 days'},
      {name: 'GuideTab', element: React.createElement(GuideTab), marker: 'guide'},
      {name: 'ServicesTab', element: React.createElement(ServicesTab), marker: 'you-tell-us-more-btn'},
    ];

    for (const view of screensAndTabs) {
      const html = renderToString(
        React.createElement(AppStoreProvider, {initialLanguage: 'en'}, view.element)
      );
      expect(html.length, `${view.name} should render non-empty HTML`).toBeGreaterThan(40);
      expect(html.toLowerCase()).toContain(view.marker.toLowerCase());
    }
  });
});
