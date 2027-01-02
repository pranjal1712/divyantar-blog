import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {computeChart} from '../api/chart/engine.ts';
import {
  buildV3Answer,
  validateV3Section3LaypersonReadability,
} from '../api/ask/v3Builder.ts';
import {formatAskCreditsLeft, getAskCreditStatus} from '../src/lib/askProfileHelpers';

const readSrc = (rel: string) => fs.readFileSync(path.resolve(rel), 'utf8');

describe('Divyantar v3 — Phase 2 UI Redesign & Phase 1b Leftovers', () => {
  it('0a) Section 3 whyItMatters is specific to question + factor in EN, Hinglish, and HI (no generic boilerplate)', () => {
    const chart = computeChart({
      birthDate: '1991-06-14',
      birthTime: '08:45',
      timeConfidence: 'exact',
      lat: 28.6139,
      lng: 77.209,
      asOfDate: '2026-12-18',
    });

    const cases: Array<{
      q: string;
      area: 'career' | 'marriage' | 'money';
      pillar: 'dharma' | 'kama' | 'artha';
      lang: 'en' | 'hinglish' | 'hi';
    }> = [
      {q: 'Should I switch my job this year or wait?', area: 'career', pillar: 'dharma', lang: 'en'},
      {q: 'Kya is saal meri shaadi ka yog ban raha hai?', area: 'marriage', pillar: 'kama', lang: 'hinglish'},
      {q: 'क्या इस साल निवेश और बचत बढ़ाना सही रहेगा?', area: 'money', pillar: 'artha', lang: 'hi'},
    ];

    for (const c of cases) {
      const v3 = buildV3Answer({
        question: c.q,
        language: c.lang,
        intent: 'general_area',
        area: c.area,
        pillar: c.pillar,
        methodRoute: {
          method: 'when_timing',
          questionType: `${c.area}_timing`,
          isTimingQuestion: true,
        } as any,
        chart,
        timeUnknown: false,
        rulesEvaluation: null,
        routedPayload: null,
        twelveMonthTiming: [
          {monthKey: '2027-01', label: 'Jan 2027', status: 'prepare', score: 62},
          {monthKey: '2027-04', label: 'Apr 2027', status: 'good', score: 82},
          {monthKey: '2027-05', label: 'May 2027', status: 'good', score: 85},
          {monthKey: '2027-08', label: 'Aug 2027', status: 'careful', score: 42},
        ] as any,
        colorTimeline: [
          {windowLabel: 'Jan–Mar 2027', status: 'prepare', statusLabel: 'Taiyaari', why: 'Prep window'},
          {windowLabel: 'Apr–May 2027', status: 'good', statusLabel: 'Achha samay', why: 'Strongest window'},
        ],
        empathyLine:
          c.lang === 'hi'
            ? 'अभी का समय तैयारी का है और Apr–May 2027 सबसे स्पष्ट खिड़की है।'
            : c.lang === 'hinglish'
              ? 'Abhi ka samay taiyaari ka hai aur Apr–May 2027 sabse clear window hai.'
              : 'This stretch favours calm preparation, with Apr–May 2027 standing out as the cleanest window.',
        timingAnswer: 'Apr–May 2027',
        practicalStep: null,
        watchOutFor: '',
        whatToDoSteps: [],
        followUpQuestions: [],
        horizon: 'year',
        bestDaySlot: null,
        profileName: 'Aarav',
        isMemberTarget: false,
        now: new Date('2026-12-18T06:00:00Z'),
      });

      expect(v3.whatChartSays).toBeDefined();
      const check = validateV3Section3LaypersonReadability(v3);
      expect(check.valid, `failed for ${c.lang}: ${check.reasons.join('; ')}`).toBe(true);
      for (const f of v3.whatChartSays!.factors) {
        expect(f.whyItMatters).not.toMatch(/levers actually move the needle|shows which levers/i);
        expect(f.whyItMatters.length).toBeGreaterThan(25);
      }
      expect(v3.whatChartSays!.watchOutFactor.whyItMatters).not.toMatch(/levers actually move the needle/i);
    }
  });

  it('0b) AskTab localizes all v3 section headings in EN, Hinglish, and HI (no English leaks in Hinglish)', () => {
    const askSrc = readSrc('src/components/tabs/AskTab.tsx');
    expect(askSrc).toContain("language === 'hinglish' ? 'Seedha jawaab'");
    expect(askSrc).toContain("language === 'hinglish' ? 'Aapke asli sawaal'");
    expect(askSrc).toContain("language === 'hinglish' ? 'Aage ka raasta'");
    expect(askSrc).toContain("language === 'hinglish' ? 'Aapki kundli kya kehti hai'");
    expect(askSrc).toContain("language === 'hinglish' ? 'Dhyan dene wali baat'");
    expect(askSrc).toContain("language === 'hinglish' ? 'Aage kya karein'");
    expect(askSrc).toContain("language === 'hinglish' ? 'Check karne ke padaav'");
    expect(askSrc).toContain("language === 'hinglish' ? 'Yeh kitna pakka hai'");
    expect(askSrc).toContain("language === 'hinglish' ? 'Poora nichod'");
    expect(askSrc).toContain("language === 'hinglish' ? 'Aur sateek banane mein madad karein'");
    expect(askSrc).not.toContain("language === 'hinglish' ? 'Practical steps'");
    expect(askSrc).not.toContain("language === 'hinglish' ? 'Milestones to check'");
    expect(askSrc).not.toContain("language === 'hinglish' ? 'How sure is this'");
    expect(askSrc).not.toContain("language === 'hinglish' ? 'Overall reading'");
    expect(askSrc).not.toContain("language === 'hinglish' ? 'Help me be more precise'");
    expect(askSrc).not.toContain("language === 'hinglish' ? 'Watch-out factor'");
  });

  it('1) Before-login screens (Welcome, Login 1/2, OTP 6 boxes + Verified, Birth 2/2, Reading your chart orbit)', () => {
    const welcome = readSrc('src/components/screens/WelcomeScreen.tsx');
    expect(welcome).toContain('Clear timing for the');
    expect(welcome).toContain('decisions');
    expect(welcome).toContain('that matter.');
    expect(welcome).toContain('Your first question is free');
    expect(welcome).toContain('Private · Never sold · Delete anytime');
    expect(welcome).toContain('Already with us? Log in');
    expect(welcome).toContain('ns-logo-orbit');
    expect(welcome).toContain('landing-lang-toggle');

    const login = readSrc('src/components/screens/PhoneLoginScreen.tsx');
    expect(login).toContain('FunnelStepBar');
    expect(login).toContain('otp-reassurance-copy');
    expect(login).toContain('otp-digit-');
    expect(login).toContain('otp-verified-tick');
    expect(login).toContain('dv-back-btn');

    const about = readSrc('src/components/screens/AboutScreen.tsx');
    expect(about).toContain('FunnelStepBar');
    expect(about).toContain('Reading your chart');
    expect(about).toContain('loading-tick-');
    expect(about).toContain('dv-back-btn');

    const prep = readSrc('src/components/screens/PreparingScreen.tsx');
    expect(prep).toContain('Reading your chart');
    expect(prep).toContain('ns-logo-orbit');
  });

  it('2) Navigation history stack, popstate, >=44px Back buttons on every inner screen, and auto-closing drawers', () => {
    const store = readSrc('src/store/useAppStore.tsx');
    expect(store).toContain('navStackRef');
    expect(store).toContain('goBack');
    expect(store).toContain("addEventListener('popstate'");

    const topBar = readSrc('src/components/overlays/OverlayTopBar.tsx');
    expect(topBar).toContain('dv-back-btn');
    expect(topBar).toContain('overlay-back-btn');

    const brainDump = readSrc('src/components/v2/BrainDumpOverlay.tsx');
    expect(brainDump).toContain('dv-back-btn');
    expect(brainDump).toContain('brain-dump-back-btn');

    const reports = readSrc('src/components/tabs/ReportsTab.tsx');
    expect(reports).toContain('dv-back-btn');
    expect(reports).toContain('reports-back-hub-btn');

    const ask = readSrc('src/components/tabs/AskTab.tsx');
    expect(ask).toContain('setHeaderMenuOpen(false)');
    expect(ask).toContain('setMoreOpen(false)');
    expect(ask).toContain('v3-timeline');
    expect(ask).toContain('ask-shimmer-skeleton');
    expect(ask).toContain('ask-sort-thoughts-card');
  });

  it('3) Zero horizontal overflow, 16px inputs, >=44px tap targets, and 24px/250ms transitions', () => {
    const html = readSrc('index.html');
    expect(html).toContain('width=device-width, initial-scale=1');

    const css = readSrc('src/index.css');
    expect(css).toContain('font-size: 16px !important');
    expect(css).toContain('overflow-x: clip');
    expect(css).toContain('min-height: 44px');
    expect(css).toContain('translate3d(24px, 0, 0)');
    expect(css).toContain('250ms');
    expect(css).toContain('.v3-avatar-chip');
    expect(css).toContain('.v3-timeline');
    expect(css).toContain('.v3-shimmer');
  });

  it('4) Plans overlay has 3 tabs (Questions, Reports, Plans), exact pricing, extra member nested under Family, beta free banner', () => {
    const plans = readSrc('src/components/overlays/PlansOverlay.tsx');
    const i18n = readSrc('src/lib/i18n.ts');
    const catalog = readSrc('src/lib/pricingCatalog.ts');
    expect(plans).toContain('data-testid={`plans-tab-${t.key}`}');
    expect(plans).toContain('copy.plansTabQuestions');
    expect(plans).toContain('copy.plansTabReports');
    expect(plans).toContain('copy.plansTabPlans');
    expect(i18n).toContain("plansTabQuestions: 'Questions'");
    expect(i18n).toContain("plansTabReports: 'Reports'");
    expect(i18n).toContain("plansTabPlans: 'Plans'");
    expect(catalog).toContain('Most picked');
    expect(catalog).toContain('priceInr: 99');
    expect(catalog).toContain('priceInr: 199');
    expect(catalog).toContain('priceInr: 499');
    expect(catalog).toContain('priceInr: 399');
    expect(catalog).toContain('priceInr: 1000');
    expect(catalog).toContain('priceInr: 299');
    expect(catalog).toContain('priceInr: 599');
    expect(plans).toContain('billing-addon-under-family');
    expect(catalog).toContain('add-on to Family');
    expect(plans).not.toContain('Free during beta — nothing is charged');
    expect(i18n).toContain('Paid via Razorpay');
  });

  it('5) Home, Disha, Reports, Parivaar, and You enforce no-hourly-slots, consistent credits, no pre-filled birth time, and spouse-only couple features', () => {
    const home = readSrc('src/components/tabs/HomeTab.tsx');
    expect(home).toContain('home-today-for-you-card');
    expect(home).toContain('home-your-week-card');
    expect(home).toContain('home-one-move-card');
    expect(home).toContain('home-waiting-on-you-card');
    expect(home).toContain('v3-avatar-chip');
    expect(home).toContain('getAskCreditStatus');
    expect(home).not.toContain('dailyNote.bestSlot');

    const disha = readSrc('src/components/compass/Disha90DayTimeline.tsx');
    expect(disha).toContain('disha-period-progress');
    expect(disha).toContain('disha-15d-range-rows');
    expect(disha).not.toContain('day.bestSlot');

    const reports = readSrc('src/components/tabs/ReportsTab.tsx');
    expect(reports).toContain('report-card-daily');
    expect(reports).toContain('report-card-monthly');
    expect(reports).toContain('report-card-yearly');
    expect(reports).toContain('report-card-couple');
    expect(reports).toContain('yearly-more-detail');
    expect(reports).not.toContain('{daily.bestSlot}');
    expect(reports).not.toContain('{daily.rahuKaal}');

    const family = readSrc('src/components/overlays/FamilyOverlay.tsx');
    expect(family).toContain("useState('')");
    expect(family).not.toContain("useState('09:00')");
    expect(family).toContain('isPartnerOrSpouseRelation(m.relation)');
    expect(family).toContain('add-member-birth-time');

    const you = readSrc('src/components/tabs/ServicesTab.tsx');
    expect(you).toContain('getAskCreditStatus');
    expect(you).toContain('formatAskCreditsLeft');
    expect(you).toContain('you-credits-summary');

    // Consistent credit calculation check across screens
    const st = getAskCreditStatus({
      billingState: {
        activeSubscription: 'free',
        questionCredits: 3,
        freeFirstQuestionUsed: true,
      } as any,
      serverRemainingToday: 10,
    });
    expect(st.remainingCredits).toBe(3);
    expect(formatAskCreditsLeft(st.remainingCredits, 'en')).toContain('3');
  });
});
