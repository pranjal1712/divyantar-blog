import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import {renderToString} from 'react-dom/server';
import {beforeEach, describe, expect, it} from 'vitest';
import {
  buildPhase4ConciseAnswer,
  resetAsksMemoryForTest,
  submitAskQuestion,
} from '../api/ask/service';
import {computeChart} from '../api/chart/engine';
import {getPillarLocalizedName} from '../api/compass/pillars';
import {
  buildFullTestingReportExport,
  getTestingInsights,
  resetInsightReportsMemoryForTest,
} from '../api/console/insights';
import {computeFirstReading, resetOnboardingMemoryForTest} from '../api/onboarding/service';
import {
  buildInAppReminders,
  resetFcmTokensMemoryForTest,
  saveUserNotificationPreferences,
} from '../api/push/service';
import {
  recordFunnelEvent,
  resetSurveysMemoryForTest,
} from '../api/surveys/service';
import {TellUsMoreOverlay} from '../src/components/overlays/TellUsMoreOverlay';
import {AboutScreen} from '../src/components/screens/AboutScreen';
import {ConsentScreen} from '../src/components/screens/ConsentScreen';
import {FirstReadingScreen} from '../src/components/screens/FirstReadingScreen';
import {AskTab} from '../src/components/tabs/AskTab';
import {GuideTab} from '../src/components/tabs/GuideTab';
import {HomeTab} from '../src/components/tabs/HomeTab';
import {PlanTab} from '../src/components/tabs/PlanTab';
import {ServicesTab} from '../src/components/tabs/ServicesTab';
import {CLIENT_PILLARS, getPillarLabel} from '../src/lib/pillars';
import {countWords} from '../src/lib/plainLanguage';
import {AppStoreProvider} from '../src/store/useAppStore';

const ROOT = process.cwd();

describe('Phase 4 — Trust First, Less Input, Comfort + Clarity', () => {
  beforeEach(() => {
    resetOnboardingMemoryForTest();
    resetAsksMemoryForTest();
    resetFcmTokensMemoryForTest();
    resetSurveysMemoryForTest();
    resetInsightReportsMemoryForTest();
  });

  it('1) Onboarding = Give Before You Ask: <= 4 screens before First Reading & real deterministic calculation', () => {
    const storeSrc = fs.readFileSync(path.join(ROOT, 'src/store/useAppStore.tsx'), 'utf8');
    expect(storeSrc).toContain('loadFirstReading');
    expect(storeSrc).toContain('completePhase4Onboarding');
    expect(storeSrc).toContain("screen: 'first_reading'");

    const consentSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/ConsentScreen.tsx'),
      'utf8',
    );
    expect(consentSrc).toContain('consent-single-checkbox');
    expect(consentSrc).toContain('privacy');

    const aboutSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/AboutScreen.tsx'),
      'utf8',
    );
    expect(aboutSrc).toContain('onboarding-birth-details');
    expect(aboutSrc).toMatch(/don['’]t know|don&apos;t know|exact time/i);
    expect(aboutSrc).toContain('completePhase4Onboarding');

    const firstReadingSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/FirstReadingScreen.tsx'),
      'utf8',
    );
    expect(firstReadingSrc).toContain('first-reading-moon-card');
    expect(firstReadingSrc).toContain('What would help you most right now?');
    expect(firstReadingSrc).toContain('first_reading_shown');
    expect(firstReadingSrc).toContain('Skip for now');

    // Deterministic real calculation works with exact birth time
    const exactRes = computeFirstReading(
      {
        name: 'Aarav',
        birthDate: '1993-08-14',
        birthTime: '09:30',
        timeConfidence: 'exact',
        birthPlace: {
          city: 'Bengaluru',
          state: 'Karnataka',
          country: 'India',
          lat: 12.9716,
          lng: 77.5946,
          source: 'cities',
        },
        language: 'en',
      },
      new Date('2026-06-15T06:00:00.000Z'),
    );
    expect(exactRes.ok).toBe(true);
    if (!exactRes.ok) throw new Error(exactRes.error);
    const exact = exactRes.reading;
    expect(exact.moonSign.length).toBeGreaterThan(2);
    expect(exact.currentLifePeriod.planet.length).toBeGreaterThan(2);
    expect(exact.currentLifePeriod.untilLabel.length).toBeGreaterThan(3);
    expect(exact.currentLifePeriod.headline.length).toBeGreaterThan(10);
    expect(exact.currentLifePeriod.reassurance.length).toBeGreaterThan(10);
    expect(exact.nextGoodWindow.dateRange.length).toBeGreaterThan(3);
    expect(['High', 'Medium', 'Low']).toContain(exact.nextGoodWindow.confidence);
    expect(exact.nextGoodWindow.meaning.length).toBeGreaterThan(10);
    expect(exact.basedOn).toContain('Based on');
    expect(exact.currentLifePeriod.headline).not.toMatch(/mahadasha|antardasha/i);

    // Deterministic calculation also works cleanly when birth time is unknown
    const unknownRes = computeFirstReading(
      {
        name: 'Meera',
        birthDate: '1991-03-22',
        birthTime: null,
        timeConfidence: 'unknown',
        birthPlace: {
          city: 'Pune',
          state: 'Maharashtra',
          country: 'India',
          lat: 18.5204,
          lng: 73.8567,
          source: 'cities',
        },
        language: 'en',
      },
      new Date('2026-06-15T06:00:00.000Z'),
    );
    expect(unknownRes.ok).toBe(true);
    if (!unknownRes.ok) throw new Error(unknownRes.error);
    expect(unknownRes.reading.moonSign.length).toBeGreaterThan(2);
    expect(unknownRes.reading.nextGoodWindow.dateRange.length).toBeGreaterThan(3);
  });

  it('2) Simple area names everywhere in EN / Hinglish / HI and ZERO Sanskrit area names in user-facing UI', () => {
    expect(CLIENT_PILLARS.map((p) => p.key)).toEqual([
      'dharma',
      'artha',
      'kama',
      'moksha',
      'swasthya',
    ]);

    // Client + Server English & Hinglish exact simple names
    expect(getPillarLabel('dharma', 'en')).toBe('Career & Work');
    expect(getPillarLabel('artha', 'en')).toBe('Money');
    expect(getPillarLabel('kama', 'en')).toBe('Love & Family');
    expect(getPillarLabel('moksha', 'en')).toBe('Peace of Mind');
    expect(getPillarLabel('swasthya', 'en')).toBe('Health');
    expect(getPillarLabel('dharma', 'hinglish')).toBe('Career & Work');

    expect(getPillarLocalizedName('dharma', 'en')).toBe('Career & Work');
    expect(getPillarLocalizedName('artha', 'en')).toBe('Money');
    expect(getPillarLocalizedName('kama', 'en')).toBe('Love & Family');
    expect(getPillarLocalizedName('moksha', 'en')).toBe('Peace of Mind');
    expect(getPillarLocalizedName('swasthya', 'en')).toBe('Health');

    // Hindi exact simple names
    expect(getPillarLabel('dharma', 'hi')).toBe('करियर');
    expect(getPillarLabel('artha', 'hi')).toBe('पैसा');
    expect(getPillarLabel('kama', 'hi')).toBe('प्यार और परिवार');
    expect(getPillarLabel('moksha', 'hi')).toBe('मन की शांति');
    expect(getPillarLabel('swasthya', 'hi')).toBe('सेहत');

    // Zero Sanskrit area names across all component directories
    const sanskritRe = /\b(Dharma|Artha|Kama|Moksha|Swasthya)\b|धर्म|अर्थ|मोक्ष|स्वास्थ्य/;
    const dirsToScan = [
      'src/components/tabs',
      'src/components/screens',
      'src/components/overlays',
      'src/components/compass',
    ];
    for (const dir of dirsToScan) {
      const fullDir = path.join(ROOT, dir);
      if (!fs.existsSync(fullDir)) continue;
      for (const file of fs.readdirSync(fullDir)) {
        if (!file.endsWith('.tsx')) continue;
        const src = fs.readFileSync(path.join(fullDir, file), 'utf8');
        expect(src, `${dir}/${file} must not display Sanskrit area names`).not.toMatch(sanskritRe);
      }
    }
  });

  it('3) Ask answers follow exact 4-part comfort + clarity shape (<= 90 words, zero fear/guarantees)', () => {
    const chart = computeChart({
      birthDate: '1993-08-14',
      birthTime: '09:30',
      timeConfidence: 'exact',
      lat: 12.9716,
      lng: 77.5946,
      asOfDate: '2026-06-15',
    });

    const built = buildPhase4ConciseAnswer({
      question: 'I feel stressed and stuck — should I switch my job next month or wait?',
      answer: {
        whatIsHappening: 'Your Career & Work cycle is shifting toward clearer footing.',
        oneThingToDo: 'Shortlist two roles and compare real scope before replying.',
        whatToWatch: 'Avoid signing under pressure without written scope.',
        whatTimingSupports: 'Supportive career window: 18–26 Jun.',
      },
      chartFacts: chart.chartFacts,
      language: 'en',
      now: new Date('2026-06-15T06:00:00.000Z'),
    });

    expect(built.empathyLine.length).toBeGreaterThan(10);
    expect(built.timingAnswer).toMatch(/\d/);
    expect(built.timingAnswer.toLowerCase()).toMatch(/confidence|signal/);
    expect((built.onePracticalStep ?? '').length).toBeGreaterThan(8);
    expect(built.basedOnLine).toContain('Based on');
    expect(countWords(built.conciseReply)).toBeLessThanOrEqual(90);
    expect(built.conciseReply).not.toMatch(
      /\b(cursed|doomed|disaster|ruined|100% guaranteed|guaranteed)\b/i,
    );

    const askSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/AskTab.tsx'), 'utf8');
    expect(askSrc).toContain('ask-part-empathy');
    expect(askSrc).toContain('ask-part-timing');
    expect(askSrc).toContain('ask-part-step');
    expect(askSrc).toContain('ask-part-based-on');
  });

  it('4) Less Information, More Comfort: zero streaks, levels, badges, progress rings, or weekly check-in prompts in UI or push reminders', async () => {
    const homeSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/HomeTab.tsx'), 'utf8');
    expect(homeSrc).toContain('home-ask-bar');
    expect(homeSrc).not.toContain('currentStreak');
    expect(homeSrc).not.toContain("openOverlay('checkin')");

    const planSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/PlanTab.tsx'), 'utf8');
    expect(planSrc).not.toContain('DishaProgressRing');
    expect(planSrc).not.toContain('disha-compact-progress');
    expect(planSrc).not.toContain('Weekly check-in');

    const timelineSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/compass/Disha90DayTimeline.tsx'),
      'utf8',
    );
    expect(timelineSrc).toContain('Achha samay');
    expect(timelineSrc).toContain('Taiyaari');
    expect(timelineSrc).toContain('Sambhal kar');
    expect(timelineSrc).not.toContain("'Steady'");
    expect(timelineSrc).not.toContain('type="checkbox"');
    expect(timelineSrc).not.toContain('Weekly check-in');

    const sidebarSrc = fs.readFileSync(path.join(ROOT, 'src/components/Sidebar.tsx'), 'utf8');
    expect(sidebarSrc).not.toContain('DishaProgressRing');
    expect(sidebarSrc).not.toContain('currentStreak');

    const bottomTabsSrc = fs.readFileSync(path.join(ROOT, 'src/components/BottomTabs.tsx'), 'utf8');
    expect(bottomTabsSrc).not.toContain('DishaProgressRing');

    const youSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/ServicesTab.tsx'), 'utf8');
    expect(youSrc).toContain('you-tell-us-more-btn');
    expect(youSrc).not.toContain('you-my-progress-btn');
    expect(youSrc).not.toContain('Weekly check-in');

    const {preferences} = await saveUserNotificationPreferences('u_p4_push', {
      dailyNote: true,
      windowOpeningAlerts: true,
      guideCallUpdates: true,
    });
    const reminders = buildInAppReminders({
      prefs: preferences,
      todayNoteRead: false,
      weeklyCheckInDue: true,
      weeklyCheckInOverdue: true,
      scheduledCallSummary: null,
      openingWindowLabel: 'Career & Work: Jun 18 – Jul 12',
    });
    expect(
      reminders.some((r) => r.type === 'weekly_checkin_due' || r.type === 'weekly_checkin_overdue'),
    ).toBe(false);
    expect(reminders.some((r) => r.type === 'window_opening')).toBe(true);
  });

  it('5) Console Insights tracks Time to first reading & First reading -> first question, removes gamification cards, keeps Pricing Test', async () => {
    await recordFunnelEvent({
      uid: 'u_fr_1',
      visitorKey: 'v_fr_1',
      event: 'first_reading_shown',
      timeToFirstReadingMs: 24_000,
    });
    await submitAskQuestion(
      {
        uid: 'u_fr_1',
        question: 'When is a good window to discuss my role change?',
        situation: 'career',
        pillar: 'dharma',
        chartInput: {
          birthDate: '1993-08-14',
          birthTime: '09:30',
          timeConfidence: 'exact',
          lat: 12.9716,
          lng: 77.5946,
          asOfDate: '2026-06-15',
        },
        now: new Date('2026-06-15T06:00:00.000Z'),
      },
      {
        geminiCaller: async () => ({
          model: 'mock',
          payload: {
            whatIsHappening: 'Steady career window.',
            oneThingToDo: 'Draft a clear note of your goals.',
            whatToWatch: 'Avoid rushing.',
            whatTimingSupports: '18–26 Jun is supportive.',
            factIds: ['MOON_SIGN'],
          },
        }),
      },
    );
    await recordFunnelEvent({
      uid: 'u_fr_2',
      visitorKey: 'v_fr_2',
      event: 'first_reading_shown',
      timeToFirstReadingMs: 30_000,
    });
    await recordFunnelEvent({
      uid: 'u_fr_3',
      visitorKey: 'v_fr_3',
      event: 'first_reading_shown',
      timeToFirstReadingMs: 36_000,
    });

    const {insights} = await getTestingInsights();
    expect(insights.firstReadingMetrics).toBeDefined();
    expect(insights.firstReadingMetrics?.firstReadingCount).toBe(3);
    expect(insights.firstReadingMetrics?.medianTimeToFirstReadingSec).toBe(30);
    expect(insights.firstReadingMetrics?.avgTimeToFirstReadingSec).toBe(30);
    expect(insights.firstReadingMetrics?.firstReadingToFirstQuestionCount).toBe(1);
    expect(insights.firstReadingMetrics?.firstReadingToFirstQuestionPct).toBe(33);
    expect(insights.funnel.some((s) => s.key === 'first_reading_shown')).toBe(true);

    const csv = await buildFullTestingReportExport({}, 'csv');
    expect(csv.body).toContain('First reading -> first question');
    expect(csv.body).toContain('First reading shown:');

    const insightsPageSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/ConsoleInsightsPage.tsx'),
      'utf8',
    );
    expect(insightsPageSrc).toContain('console-first-reading-metrics');
    expect(insightsPageSrc).toContain('Time to first reading');
    expect(insightsPageSrc).toContain('First reading → first question');
    expect(insightsPageSrc).toContain('console-pricing-test-panel');
    expect(insightsPageSrc).not.toContain('W1–W4 Streak retention');
    expect(insightsPageSrc).not.toContain('Weekly check-in completion');
    expect(insightsPageSrc).not.toContain('Disha Level');
  });

  it('6) Fixes preview runtime error (no top-level unauthenticated Firestore probe) & SSR renders all Phase 4 views cleanly', () => {
    const firebaseSrc = fs.readFileSync(path.join(ROOT, 'src/lib/firebase.ts'), 'utf8');
    expect(firebaseSrc).not.toMatch(/^\s*void\s+testConnection\(\);/m);

    const views = [
      {name: 'ConsentScreen', el: React.createElement(ConsentScreen), marker: 'consent-single-checkbox'},
      {name: 'AboutScreen', el: React.createElement(AboutScreen), marker: 'onboarding-birth-details'},
      {name: 'FirstReadingScreen', el: React.createElement(FirstReadingScreen), marker: 'first-reading-screen'},
      {name: 'TellUsMoreOverlay', el: React.createElement(TellUsMoreOverlay), marker: 'tell-us-more-overlay'},
      {name: 'HomeTab', el: React.createElement(HomeTab), marker: 'home-tab-simplified'},
      {name: 'AskTab', el: React.createElement(AskTab), marker: 'ask-chat-thread-root'},
      {name: 'PlanTab', el: React.createElement(PlanTab), marker: 'disha-90d-timeline'},
      {name: 'GuideTab', el: React.createElement(GuideTab), marker: 'guide'},
      {name: 'ServicesTab', el: React.createElement(ServicesTab), marker: 'you-tell-us-more-btn'},
    ];

    for (const v of views) {
      const html = renderToString(React.createElement(AppStoreProvider, null, v.el));
      expect(html.length, `${v.name} should render HTML`).toBeGreaterThan(40);
      expect(html.toLowerCase()).toContain(v.marker.toLowerCase());
    }
  });
});
