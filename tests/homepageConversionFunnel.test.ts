import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach, describe, expect, it} from 'vitest';
import {computeHomepageFunnelByDay} from '../api/console/insights.ts';
import {FunnelStepBar} from '../src/components/FunnelStepBar.tsx';
import {LiveSampleAnswerCard} from '../src/components/public/LiveSampleAnswerCard.tsx';
import {getRelativeSampleTimeline} from '../src/components/public/sampleTimeline.ts';
import {ConsoleInsightsPage} from '../src/components/screens/ConsoleInsightsPage.tsx';
import {
  HERO_PLACEHOLDER_QUESTIONS,
  HERO_QUICK_CHIPS,
  PublicLandingPage,
  shouldShowStickyMobileCta,
} from '../src/components/screens/PublicLandingPage.tsx';
import {
  buildStartUrlWithQuestion,
  clearFunnelDraft,
  isFunnelBirthDraftReady,
  readFunnelDraft,
  readQuestionFromUrlSearch,
  resolveFunnelResumeStep,
  resolveInitialFunnelQuestion,
  saveFunnelDraft,
} from '../src/lib/funnelDraft.ts';
import type {AnalyticsEventName} from '../src/types/insights.ts';
import fs from 'node:fs';
import path from 'node:path';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

describe('Homepage conversion redesign & 3-step funnel', () => {
  beforeEach(() => {
    const ls = createMemoryStorage();
    const ss = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: ls,
        sessionStorage: ss,
        location: {search: '', pathname: '/'},
      },
      configurable: true,
      writable: true,
    });
    clearFunnelDraft();
  });

  it('renders mobile-first conversion hero with embedded question box, 3 quick chips, trust line, small sample link, and slimmer header', () => {
    const html = renderToStaticMarkup(React.createElement(PublicLandingPage));

    // Headline + 1-line sub
    expect(html).toContain('Know WHEN to act, from your kundli.');
    expect(html).toContain(
      'From your birth chart, we tell you the best months for work, marriage or money, and what'
    );
    expect(html).toContain('First answer free.');

    // Embedded question input + primary CTA inside hero (not old stacked button)
    expect(html).toContain('data-testid="hero-question-input"');
    expect(html).toContain('data-testid="landing-primary-cta"');
    expect(html).toContain('Get my free answer');
    expect(html).not.toContain('Ask your first question — free');

    // 4 cycling placeholder questions configured
    expect(HERO_PLACEHOLDER_QUESTIONS).toEqual([
      'Should I switch jobs this year?',
      'Is 2027 good for marriage?',
      'When should I start my business?',
      'Kya is saal ghar lena sahi hai?',
    ]);

    // 3 quick-question chips
    expect(HERO_QUICK_CHIPS).toHaveLength(3);
    expect(html).toContain('Career switch');
    expect(html).toContain('Marriage timing');
    expect(html).toContain('Money &amp; business');

    // Muted trust line + small text link for sample answer
    expect(html).toContain('No call. No login to start. Private.');
    expect(html).toContain('data-testid="landing-secondary-cta"');
    expect(html).toContain('See a sample answer');

    // Slimmer mobile header + desktop sticky header CTA
    expect(html).toContain('data-testid="desktop-header-cta"');

    // Company name never appears inside <main>
    const mainMatch = html.match(/<main[\s\S]*?<\/main>/i);
    expect(mainMatch?.[0] || '').not.toMatch(/JAASN/i);
  });

  it('renders "How we\'re different" 3 icon tiles + credibility line with zero testimonials, ratings, or user counts', () => {
    const html = renderToStaticMarkup(React.createElement(PublicLandingPage));

    expect(html).toContain('data-testid="how-different-section"');
    expect(html).toContain('Real dates, not vague hints');
    expect(html).toContain('Concrete steps you can take');
    expect(html).toContain('No scare stories. No gemstones to buy.');
    expect(html).toContain('data-testid="credibility-line"');
    expect(html).toContain(
      'Our astrologer comes from three generations of astrologers.'
    );

    // No testimonials, star ratings, or user counts
    expect(html).not.toMatch(/\b4\.[89]\s*\/\s*5\b/i);
    expect(html).not.toMatch(/\b10,000\+|\b50,000\+|\b100k\+/i);
    expect(html).not.toMatch(/happy users|trusted by \d/i);
  });

  it('renders LiveSampleAnswerCard with relative future dates (never past dates) and practical bullets', () => {
    const decNow = new Date(2026, 11, 22); // Dec 22, 2026
    const decTimeline = getRelativeSampleTimeline(decNow);
    const decHtml = renderToStaticMarkup(
      React.createElement(LiveSampleAnswerCard, {now: decNow})
    );

    expect(decHtml).toContain('data-testid="live-sample-answer-card"');
    expect(decHtml).toContain('Should I switch jobs this year?');
    const decText = decHtml.replace(/<[^>]+>/g, '');
    expect(decText).toContain(`Best window: ${decTimeline.bestRangeWithYear}·Supportive`);
    expect(decHtml).toContain('Update resume before it');
    expect(decHtml).toContain('Avoid signing offers in the weak month after');
    expect(decHtml).toContain('Get yours free');
    expect(decHtml).toContain('Sample');

    // Must not show past 2026 months when today is Dec 2026
    expect(decHtml).not.toContain('Aug 2026');
    expect(decHtml).not.toContain('Sep 2026');
    expect(decHtml).not.toContain('Oct 2026');
    expect(decHtml).toContain('Mar 2027');

    // Also verify default (current system date) never emits a past peak year/month
    const today = new Date();
    const currentTimeline = getRelativeSampleTimeline(today);
    const peakMonth = currentTimeline.months[currentTimeline.peakIndex];
    const peakDate = new Date(peakMonth.year, peakMonth.monthIndex, 1);
    const currentMonthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    expect(peakDate.getTime()).toBeGreaterThan(currentMonthStart.getTime());
  });

  it('shows sticky mobile bottom CTA only after scrolling past hero input (hidden while hero input is visible)', () => {
    expect(shouldShowStickyMobileCta(true)).toBe(false);
    expect(shouldShowStickyMobileCta(false)).toBe(true);

    const html = renderToStaticMarkup(React.createElement(PublicLandingPage));
    expect(html).toContain('data-testid="sticky-mobile-cta"');
    expect(html).toContain('Ask your question free');
    // Hidden by default on initial render (hero input visible above the fold)
    expect(html).toContain('data-visible="false"');
    expect(html).toContain('aria-hidden="true"');
  });

  it('carries typed or chip question through URL + local draft without re-typing and resumes mid-way drop-offs', () => {
    const q = 'Should I switch jobs this year?';
    const startUrl = buildStartUrlWithQuestion(q);
    expect(startUrl).toBe('/start?q=Should+I+switch+jobs+this+year%3F');
    expect(readQuestionFromUrlSearch('?q=Should+I+switch+jobs+this+year%3F')).toBe(q);

    // Save Step 1 question -> resumes at birth details ('about')
    saveFunnelDraft({question: q, step: 'about'});
    expect(resolveInitialFunnelQuestion('')).toBe(q);
    expect(resolveFunnelResumeStep(readFunnelDraft())).toBe('about');
    expect(isFunnelBirthDraftReady(readFunnelDraft())).toBe(false);

    // Complete Step 2 birth details -> drop off before OTP -> resumes at Step 3 ('phone') with birth data intact
    saveFunnelDraft({
      question: q,
      name: 'Riya',
      dob: '1995-08-14',
      tob: '09:30',
      timeConfidence: 'exact',
      pob: 'Bengaluru, Karnataka, India',
      birthPlace: {
        city: 'Bengaluru',
        state: 'Karnataka',
        country: 'India',
        lat: 12.9716,
        lng: 77.5946,
        timezone: 'Asia/Kolkata',
        source: 'cities',
      },
      step: 'phone',
    });

    const restored = readFunnelDraft();
    expect(restored?.question).toBe(q);
    expect(restored?.name).toBe('Riya');
    expect(restored?.dob).toBe('1995-08-14');
    expect(isFunnelBirthDraftReady(restored)).toBe(true);
    expect(resolveFunnelResumeStep(restored)).toBe('phone');

    // URL ?q=... overrides stale stored question if user clicks a new prompt
    expect(
      resolveInitialFunnelQuestion('?q=When+should+I+start+my+business%3F')
    ).toBe('When should I start my business?');

    // Store hydrates askDraft & pendingAskQuestion from funnel draft
    const storeSrc = readSource('src/store/useAppStore.tsx');
    expect(storeSrc).toContain('resolveInitialFunnelQuestion');
    expect(storeSrc).toContain('askDraft: readStoredLandingQuestion() ??');
    expect(storeSrc).toContain('pendingAskQuestion: readStoredLandingQuestion()');
    expect(storeSrc).toContain("trackFunnelEvent('first_answer_shown'");
  });

  it('renders 3-step progress bar ("1 Question · 2 Birth details · 3 Get answer") and OTP reassurance copy', () => {
    const step2Html = renderToStaticMarkup(
      React.createElement(FunnelStepBar, {currentStep: 2})
    );
    expect(step2Html).toContain('data-testid="funnel-step-bar"');
    expect(step2Html).toContain('1');
    expect(step2Html).toContain('Question');
    expect(step2Html).toContain('2');
    expect(step2Html).toContain('Birth details');
    expect(step2Html).toContain('3');
    expect(step2Html).toContain('Get answer');
    expect(step2Html).toContain('aria-current="step"');

    const step3Html = renderToStaticMarkup(
      React.createElement(FunnelStepBar, {currentStep: 3})
    );
    expect(step3Html).toContain('Get answer');

    // PhoneLoginScreen contains the exact reassurance line & FunnelStepBar
    const phoneSrc = readSource('src/components/screens/PhoneLoginScreen.tsx');
    expect(phoneSrc).toContain("We'll text a code to save your answer privately.");
    expect(phoneSrc).toContain('FunnelStepBar');

    // AboutScreen tracks birth_details_done and renders FunnelStepBar
    const aboutSrc = readSource('src/components/screens/AboutScreen.tsx');
    expect(aboutSrc).toContain('FunnelStepBar');
    expect(aboutSrc).toContain("trackFunnelEvent('birth_details_done'");

    // PreparingScreen triggers chart-generation animation right after OTP and enters Ask
    const prepSrc = readSource('src/components/screens/PreparingScreen.tsx');
    expect(prepSrc).toContain('ChartGenerationLoader');
    expect(prepSrc).toContain('completePhase4Onboarding');
    expect(prepSrc).toContain('clearFunnelDraft');
  });

  it('aggregates all 8 conversion funnel events by IST day and renders the admin console daily funnel card', () => {
    const routesSrc = readSource('api/surveys/routes.ts');
    const expectedEvents: AnalyticsEventName[] = [
      'hero_view',
      'hero_input_focus',
      'chip_tap',
      'hero_submit',
      'birth_details_done',
      'otp_sent',
      'otp_verified',
      'first_answer_shown',
    ];
    for (const ev of expectedEvents) {
      expect(routesSrc).toContain(`'${ev}'`);
    }

    const mk = (
      id: string,
      visitorKey: string,
      event: AnalyticsEventName,
      dateIst: string,
      createdAt: string
    ) => ({
      id,
      uid: visitorKey,
      visitorKey,
      event,
      dateIst,
      createdAt,
    });

    const events = [
      // Day 1 (2026-12-22 IST): 2 visitors view hero, 1 completes whole funnel
      mk('1', 'v1', 'hero_view', '2026-12-22', '2026-12-22T05:00:00.000Z'),
      mk('2', 'v2', 'hero_view', '2026-12-22', '2026-12-22T05:05:00.000Z'),
      mk('3', 'v1', 'hero_input_focus', '2026-12-22', '2026-12-22T05:06:00.000Z'),
      mk('4', 'v1', 'chip_tap', '2026-12-22', '2026-12-22T05:07:00.000Z'),
      mk('5', 'v1', 'hero_submit', '2026-12-22', '2026-12-22T05:08:00.000Z'),
      mk('6', 'v1', 'birth_details_done', '2026-12-22', '2026-12-22T05:09:00.000Z'),
      mk('7', 'v1', 'otp_sent', '2026-12-22', '2026-12-22T05:10:00.000Z'),
      mk('8', 'v1', 'otp_verified', '2026-12-22', '2026-12-22T05:11:00.000Z'),
      mk('9', 'v1', 'first_answer_shown', '2026-12-22', '2026-12-22T05:12:00.000Z'),
      // Duplicate hero_view from v1 on same day should count once
      mk('10', 'v1', 'hero_view', '2026-12-22', '2026-12-22T06:00:00.000Z'),
      // Previous day (2026-12-21 IST)
      mk('11', 'v3', 'hero_view', '2026-12-21', '2026-12-21T08:00:00.000Z'),
      mk('12', 'v3', 'hero_submit', '2026-12-21', '2026-12-21T08:01:00.000Z'),
    ];

    const byDay = computeHomepageFunnelByDay(events);
    expect(byDay).toHaveLength(2);
    expect(byDay[0]).toMatchObject({
      dateIst: '2026-12-22',
      hero_view: 2,
      hero_input_focus: 1,
      chip_tap: 1,
      hero_submit: 1,
      birth_details_done: 1,
      otp_sent: 1,
      otp_verified: 1,
      first_answer_shown: 1,
      heroToAnswerPct: 50,
    });
    expect(byDay[1]).toMatchObject({
      dateIst: '2026-12-21',
      hero_view: 1,
      hero_submit: 1,
      first_answer_shown: 0,
      heroToAnswerPct: 0,
    });

    // ConsoleInsightsPage renders the new daily funnel card
    const consoleSrc = readSource('src/components/screens/ConsoleInsightsPage.tsx');
    expect(consoleSrc).toContain('console-homepage-funnel-card');
    expect(consoleSrc).toContain('Homepage conversion funnel (by day · IST)');
    expect(consoleSrc).toContain('homepageFunnelByDay');
    expect(typeof ConsoleInsightsPage).toBe('function');
  });
});
