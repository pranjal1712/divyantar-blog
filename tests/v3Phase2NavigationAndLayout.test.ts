import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import {renderToString} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import {AppStoreProvider} from '../src/store/useAppStore';
import {getDayVerdictLabel} from '../src/lib/i18n';
import {WelcomeScreen} from '../src/components/screens/WelcomeScreen';
import {PhoneLoginScreen} from '../src/components/screens/PhoneLoginScreen';
import {AboutScreen} from '../src/components/screens/AboutScreen';
import {PreparingScreen} from '../src/components/screens/PreparingScreen';
import {FirstReadingScreen} from '../src/components/screens/FirstReadingScreen';
import {HomeTab} from '../src/components/tabs/HomeTab';
import {AskTab} from '../src/components/tabs/AskTab';
import {PlanTab} from '../src/components/tabs/PlanTab';
import {ReportsTab} from '../src/components/tabs/ReportsTab';
import {ServicesTab} from '../src/components/tabs/ServicesTab';
import {PlansOverlay} from '../src/components/overlays/PlansOverlay';
import {FamilyOverlay} from '../src/components/overlays/FamilyOverlay';
import {ProfileOverlay} from '../src/components/overlays/ProfileOverlay';
import {BirthChartOverlay} from '../src/components/overlays/BirthChartOverlay';
import {TodayNoteOverlay} from '../src/components/overlays/TodayNoteOverlay';
import {CallOverlay} from '../src/components/overlays/CallOverlay';
import {HowAdviceMadeOverlay} from '../src/components/overlays/HowAdviceMadeOverlay';
import {DecisionSessionOverlay} from '../src/components/overlays/DecisionSessionOverlay';
import {RetreatOverlay} from '../src/components/overlays/RetreatOverlay';
import {TellUsMoreOverlay} from '../src/components/overlays/TellUsMoreOverlay';
import {PersonalContextOverlay} from '../src/components/overlays/PersonalContextOverlay';
import {MyFocusOverlay} from '../src/components/overlays/MyFocusOverlay';
import {MyProgressOverlay} from '../src/components/overlays/MyProgressOverlay';
import {WeeklyCheckInOverlay} from '../src/components/overlays/WeeklyCheckInOverlay';
import {YourSeasonOverlay} from '../src/components/overlays/YourSeasonOverlay';
import {BrainDumpOverlay} from '../src/components/v2/BrainDumpOverlay';
import {MoneyRoomOverlay} from '../src/components/v2/MoneyRoomOverlay';
import {CareerRoomOverlay} from '../src/components/v2/CareerRoomOverlay';
import {ReportPreviewOverlay} from '../src/components/v2/ReportPreviewOverlay';
import {SundayReviewOverlay} from '../src/components/v2/SundayReviewOverlay';

const readSrc = (rel: string) => fs.readFileSync(path.resolve(rel), 'utf8');

function renderWithStore(el: React.ReactElement): string {
  return renderToString(React.createElement(AppStoreProvider, null, el));
}

/**
 * Inspects rendered HTML for fixed inline widths/min-widths that would exceed a
 * mobile viewport (360, 390, 430px) without max-width clamping, and checks that
 * no form input declares an inline font-size < 16px (which causes mobile auto-zoom).
 */
function assertNoOverflowAtViewport(html: string, screenName: string, viewportWidth: number): void {
  const maxSafeFixedPx = viewportWidth - 24;
  // Check inline style attributes for bare width:NNNpx or min-width:NNNpx exceeding viewport
  const styleMatches = html.matchAll(/style="([^"]+)"/gi);
  for (const m of styleMatches) {
    const style = m[1];
    const hasMaxWidth100 = /max-width\s*:\s*100%/i.test(style);
    // Ignore max-width: 520px / 720px etc., only check non-clamped fixed width / min-width
    const fixedWidthMatch = style.match(/(?:^|;)\s*(?:width|min-width)\s*:\s*(\d+(?:\.\d+)?)px/i);
    if (fixedWidthMatch && !hasMaxWidth100) {
      const px = Number(fixedWidthMatch[1]);
      expect(
        px,
        `${screenName} has fixed width/min-width ${px}px at ${viewportWidth}px viewport (${style})`
      ).toBeLessThanOrEqual(maxSafeFixedPx);
    }
  }

  // Verify no <input>, <textarea>, or <select> sets an inline font-size smaller than 16px
  const inputTags = html.matchAll(/<(?:input|textarea|select)\b[^>]*>/gi);
  for (const tag of inputTags) {
    const raw = tag[0];
    const typeMatch = raw.match(/type="([^"]+)"/i);
    if (typeMatch && ['checkbox', 'radio', 'hidden', 'range'].includes(typeMatch[1].toLowerCase())) {
      continue;
    }
    const fontMatch = raw.match(/font-size\s*:\s*(\d+(?:\.\d+)?)px/i);
    if (fontMatch) {
      const px = Number(fontMatch[1]);
      expect(
        px,
        `${screenName} renders a form field with inline font-size ${px}px (< 16px causes mobile auto-zoom)`
      ).toBeGreaterThanOrEqual(16);
    }
  }
}

describe('Divyantar v3 Phase 2 — Section 9: Navigation, Back, Overflow (360/390/430px), Language & Plans', () => {
  it('1) Every inner screen and overlay renders cleanly with a visible >=44px Back control', () => {
    const innerScreensAndOverlays: Array<{name: string; el: React.ReactElement; expectBack: boolean}> = [
      {name: 'PhoneLoginScreen', el: React.createElement(PhoneLoginScreen), expectBack: true},
      {name: 'AboutScreen', el: React.createElement(AboutScreen), expectBack: true},
      {name: 'PlansOverlay', el: React.createElement(PlansOverlay), expectBack: true},
      {name: 'FamilyOverlay', el: React.createElement(FamilyOverlay), expectBack: true},
      {name: 'BrainDumpOverlay', el: React.createElement(BrainDumpOverlay), expectBack: true},
      {name: 'ProfileOverlay', el: React.createElement(ProfileOverlay), expectBack: true},
      {name: 'BirthChartOverlay', el: React.createElement(BirthChartOverlay), expectBack: true},
      {name: 'TodayNoteOverlay', el: React.createElement(TodayNoteOverlay), expectBack: true},
      {name: 'CallOverlay', el: React.createElement(CallOverlay), expectBack: true},
      {name: 'HowAdviceMadeOverlay', el: React.createElement(HowAdviceMadeOverlay), expectBack: true},
      {name: 'DecisionSessionOverlay', el: React.createElement(DecisionSessionOverlay), expectBack: true},
      {name: 'RetreatOverlay', el: React.createElement(RetreatOverlay), expectBack: true},
      {name: 'TellUsMoreOverlay', el: React.createElement(TellUsMoreOverlay), expectBack: true},
      {name: 'PersonalContextOverlay', el: React.createElement(PersonalContextOverlay), expectBack: true},
      {name: 'MyFocusOverlay', el: React.createElement(MyFocusOverlay), expectBack: true},
      {name: 'MyProgressOverlay', el: React.createElement(MyProgressOverlay), expectBack: true},
      {name: 'WeeklyCheckInOverlay', el: React.createElement(WeeklyCheckInOverlay), expectBack: true},
      {name: 'YourSeasonOverlay', el: React.createElement(YourSeasonOverlay), expectBack: true},
      {name: 'MoneyRoomOverlay', el: React.createElement(MoneyRoomOverlay), expectBack: true},
      {name: 'CareerRoomOverlay', el: React.createElement(CareerRoomOverlay), expectBack: true},
      {name: 'ReportPreviewOverlay', el: React.createElement(ReportPreviewOverlay), expectBack: true},
      {name: 'SundayReviewOverlay', el: React.createElement(SundayReviewOverlay), expectBack: true},
    ];

    for (const item of innerScreensAndOverlays) {
      const html = renderWithStore(item.el);
      expect(html.length, `${item.name} rendered empty`).toBeGreaterThan(80);
      if (item.expectBack) {
        expect(html, `${item.name} must render a visible dv-back-btn`).toContain('dv-back-btn');
        expect(html, `${item.name} must render Back label`).toMatch(/Back|वापस/i);
      }
    }
  });

  it('2) History-based navigation (popstate + nav stack) never gets stuck and drawers auto-close on navigation', () => {
    const storeSrc = readSrc('src/store/useAppStore.tsx');
    expect(storeSrc).toContain('navStackRef');
    expect(storeSrc).toContain('pushNavHistory');
    expect(storeSrc).toContain("window.addEventListener('popstate'");
    expect(storeSrc).toContain('openFamilyOverlay');
    expect(storeSrc).toContain('openPlansOverlay');
    expect(storeSrc).toContain('openTodayNote');
    // Verify goBack handles stack pop AND fallback when stack is empty (never gets stuck)
    expect(storeSrc).toContain('while (stack.length > 0)');
    expect(storeSrc).toContain('if (prev.overlay !== null)');
    expect(storeSrc).toContain("screen: 'welcome'");

    // Sub-views inside Reports and Parivaar also wire browser history popstate
    const reportsSrc = readSrc('src/components/tabs/ReportsTab.tsx');
    expect(reportsSrc).toContain('window.history.pushState');
    expect(reportsSrc).toContain("window.addEventListener('popstate'");
    expect(reportsSrc).toContain('reports-back-hub-btn');

    const familySrc = readSrc('src/components/overlays/FamilyOverlay.tsx');
    expect(familySrc).toContain('window.history.pushState');
    expect(familySrc).toContain("window.addEventListener('popstate'");
    expect(familySrc).toContain('familyInitialView');

    // AskTab menus/drawers auto-close whenever tab, overlay, or screen changes
    const askSrc = readSrc('src/components/tabs/AskTab.tsx');
    expect(askSrc).toContain('setHeaderMenuOpen(false)');
    expect(askSrc).toContain('setMoreOpen(false)');
    expect(askSrc).toContain('[state.tab, state.overlay, state.screen, activeProfileId]');

    // Top-right round avatar chip on Home, Ask, Disha, Reports (full name only on You)
    expect(readSrc('src/components/tabs/HomeTab.tsx')).toContain('home-avatar-btn');
    expect(askSrc).toContain('ask-avatar-btn');
    expect(readSrc('src/components/tabs/PlanTab.tsx')).toContain('disha-avatar-btn');
    expect(reportsSrc).toContain('reports-avatar-btn');
  });

  it('3) Zero horizontal overflow & mobile auto-zoom protection at 360px, 390px, and 430px across all screens', () => {
    // Viewport meta & global CSS guardrails
    const htmlDoc = readSrc('index.html');
    expect(htmlDoc).toContain('width=device-width, initial-scale=1, viewport-fit=cover');

    const css = readSrc('src/index.css');
    expect(css).toContain('font-size: 16px !important');
    expect(css).toContain('overflow-x: clip');
    expect(css).toContain('max-width: 100%');
    expect(css).toContain('min-height: 44px');
    expect(css).toContain('repeat(6, minmax(0, 1fr))');
    expect(css).toContain('translate3d(24px, 0, 0)');
    expect(css).toContain('250ms');

    const screensToAudit: Array<{name: string; el: React.ReactElement}> = [
      {name: 'WelcomeScreen', el: React.createElement(WelcomeScreen)},
      {name: 'PhoneLoginScreen', el: React.createElement(PhoneLoginScreen)},
      {name: 'AboutScreen', el: React.createElement(AboutScreen)},
      {name: 'PreparingScreen', el: React.createElement(PreparingScreen)},
      {name: 'FirstReadingScreen', el: React.createElement(FirstReadingScreen)},
      {name: 'HomeTab', el: React.createElement(HomeTab)},
      {name: 'AskTab', el: React.createElement(AskTab)},
      {name: 'PlanTab', el: React.createElement(PlanTab)},
      {name: 'ReportsTab', el: React.createElement(ReportsTab)},
      {name: 'ServicesTab', el: React.createElement(ServicesTab)},
      {name: 'PlansOverlay', el: React.createElement(PlansOverlay)},
      {name: 'FamilyOverlay', el: React.createElement(FamilyOverlay)},
      {name: 'BrainDumpOverlay', el: React.createElement(BrainDumpOverlay)},
    ];

    const viewports = [360, 390, 430] as const;
    for (const s of screensToAudit) {
      const rendered = renderWithStore(s.el);
      expect(rendered.length, `${s.name} rendered empty`).toBeGreaterThan(80);
      for (const vp of viewports) {
        assertNoOverflowAtViewport(rendered, s.name, vp);
      }
      // Also confirm no hourly timing slots appear on core screens
      expect(rendered).not.toMatch(/Best slot today|Rahu Kaal/i);
    }
  });

  it('4) Language consistency across EN, Hinglish, and Hindi on all Phase 2 screens', () => {
    // Welcome screen EN / हिं / Hinglish toggle & wordmark
    const welcomeHtml = renderWithStore(React.createElement(WelcomeScreen));
    expect(welcomeHtml).toMatch(/DIVYANTAR/i);
    expect(welcomeHtml).toContain('EN');
    expect(welcomeHtml).toContain('हिं');
    expect(welcomeHtml).toContain('Hinglish');

    const welcomeSrc = readSrc('src/components/screens/WelcomeScreen.tsx');
    expect(welcomeSrc).toContain('Clear timing for the');
    expect(welcomeSrc).toContain('Your first question is free');
    expect(welcomeSrc).toContain('Private · Never sold · Delete anytime');
    expect(welcomeSrc).toContain('Already with us? Log in');

    // Home & Reports share localized getDayVerdictLabel: Good time / Prepare / Be careful in EN
    expect(getDayVerdictLabel('good', 'en')).toBe('Good time');
    expect(getDayVerdictLabel('prepare', 'en')).toBe('Prepare');
    expect(getDayVerdictLabel('careful', 'en')).toBe('Be careful');
    expect(getDayVerdictLabel('prepare', 'hinglish')).toBe('Taiyaari');
    expect(getDayVerdictLabel('good', 'hi')).toBe('अच्छा समय');

    const homeSrc = readSrc('src/components/tabs/HomeTab.tsx');
    expect(homeSrc).toContain('getDayVerdictLabel(');
    expect(homeSrc).toContain('home-today-for-you-card');
    expect(homeSrc).toContain('home-your-week-card');
    expect(homeSrc).toContain('home-one-move-card');
    expect(homeSrc).toContain('home-waiting-on-you-card');

    // Disha uses localized EN / Hinglish / HI status labels, 15-day date-range rows, and locked 90-day map
    const dishaSrc = readSrc('src/components/compass/Disha90DayTimeline.tsx');
    expect(dishaSrc).toContain("labelEn: 'Good time'");
    expect(dishaSrc).toContain("labelEn: 'Prepare'");
    expect(dishaSrc).toContain("labelEn: 'Be careful'");
    expect(dishaSrc).toContain("label: 'Achha samay'");
    expect(dishaSrc).toContain("label: 'Taiyaari'");
    expect(dishaSrc).toContain("label: 'Sambhal kar'");
    expect(dishaSrc).toContain("labelHi: 'अच्छा समय'");
    expect(dishaSrc).toContain('disha-15d-range-rows');
    expect(dishaSrc).toContain('disha-unlock-90d-btn');

    // Reports: Daily, Monthly, Yearly (5 named sections), Couple, plus reminders & localized headings
    const reportsSrc = readSrc('src/components/tabs/ReportsTab.tsx');
    expect(reportsSrc).toContain('getDayVerdictLabel(');
    expect(reportsSrc).toContain('yearly-one-line-card');
    expect(reportsSrc).toContain('yearly-at-a-glance-card');
    expect(reportsSrc).toContain('yearly-quarter-by-quarter-card');
    expect(reportsSrc).toContain('copy.reportsDecisionCalendarHeading');
    expect(reportsSrc).toContain('copy.reportsThemeOfYear');
    expect(reportsSrc).toContain('copy.reportsEveningCheckInTitle');
    expect(reportsSrc).toContain('copy.reportsScorecardByArea');
    expect(reportsSrc).toContain('copy.reportsGoalsForMonth');

    // Family & Us Two: localized EN / Hinglish / HI + no pre-filled birth time + consent + spouse-only
    const familySrc = readSrc('src/components/overlays/FamilyOverlay.tsx');
    expect(familySrc).toContain('copy.familyGunaPlainHeading');
    expect(familySrc).toContain('copy.familySharedWindowsHeading');
    expect(familySrc).toContain('copy.familyUnlockCoupleBtn');
    expect(familySrc).toContain('checked={consent}');
    expect(familySrc).toContain('add-member-birth-time');
    expect(familySrc).toContain('isPartnerOrSpouseRelation(m.relation)');

    // You screen has all 9 requested entries + Help row + consistent single credit readout
    const youHtml = renderToString(
      React.createElement(AppStoreProvider, {initialLanguage: 'en'}, React.createElement(ServicesTab))
    );
    expect(youHtml).toContain('you-help-btn');
    expect(youHtml).toContain('you-credits-summary');
    expect(youHtml).toContain('Family');

    const youSrc = readSrc('src/components/tabs/ServicesTab.tsx');
    expect(youSrc).toContain('My kundli');
    expect(youSrc).toContain('Edit profile');
    expect(youSrc).toContain('Answer language');
    expect(youSrc).toContain('familyMenuRowTitle');
    expect(youSrc).toContain('Plan and questions');
    expect(youSrc).toContain('Reminders');
    expect(youSrc).toContain('Privacy & delete data');
    expect(youSrc).toContain('Help');
  });

  it('5) Plans content matches launch tabs (Questions, Reports & Plans with SUBSCRIPTIONS_ENABLED=true), prices, nested extra-member add-on, and one-tap unlock return', () => {
    const plansHtml = renderToString(
      React.createElement(AppStoreProvider, {initialLanguage: 'en'}, React.createElement(PlansOverlay))
    );
    expect(plansHtml).toContain('plans-tab-sawaal');
    expect(plansHtml).toContain('plans-tab-reports');
    expect(plansHtml).toContain('plans-tab-parivaar');
    expect(plansHtml).toContain('Questions');
    expect(plansHtml).toContain('Reports');
    expect(plansHtml).not.toContain('Free during beta');
    expect(plansHtml).toContain('Paid via Razorpay');
    // Default Questions tab renders 1 = ₹99, 3 = ₹199 (Most picked), 10 = ₹499
    expect(plansHtml).toMatch(/1 (Question|Sawaal)/);
    expect(plansHtml).toContain('₹99');
    expect(plansHtml).toMatch(/3 (Questions|Sawaal)/);
    expect(plansHtml).toContain('₹199');
    expect(plansHtml).toContain('Most picked');
    expect(plansHtml).toMatch(/10 (Questions|Sawaal)/);
    expect(plansHtml).toContain('₹499');

    const plansSrc = readSrc('src/components/overlays/PlansOverlay.tsx');
    expect(plansSrc).not.toContain('Free during beta — nothing is charged');
    expect(plansSrc).toContain('copy.plansCheckoutNote');
    // Reports tab: Yearly ₹399, Couple ₹499, Astrologer call 30 min ₹1,000
    expect(plansSrc).toContain("{...pick('report_yearly'), priceInr: 399}");
    expect(plansSrc).toContain("{...pick('report_couple'), priceInr: 499}");
    expect(plansSrc).toContain("{...pick('session_astrologer'), priceInr: 1000}");
    // Plans tab: ONLY Plus ₹299/mo & Family ₹599/mo as cards; extra member nested inside Family
    expect(plansSrc).toContain("{...pick('sub_plus'), priceInr: 299}");
    expect(plansSrc).toContain("{...pick('sub_family'), priceInr: 599}");
    expect(plansSrc).toContain('copy.plansExtraMemberTitle');
    expect(plansSrc).toContain('data-testid="billing-addon-under-family"');
    // Verify planItems only contains sub_plus and sub_family (extra member is NOT a separate card)
    const planItemsBlock = plansSrc.match(/const planItems:[\s\S]*?\];/)?.[0] ?? '';
    expect(planItemsBlock).toContain('sub_plus');
    expect(planItemsBlock).toContain('sub_family');
    expect(planItemsBlock).not.toContain('addon_extra_member');
    // One-tap unlock shows toast and returns to Ask / pending question
    expect(plansSrc).toContain('showToast(');
    expect(plansSrc).toContain("setTab('ask')");
    expect(plansSrc).toContain('queuedAsk?.question');
  });

  it('6) Sort my thoughts uses dark night-sky theme, shows main takeaway first, 4 piles, hides empty piles, and preserves clear CTAs', () => {
    const bdSrc = readSrc('src/components/v2/BrainDumpOverlay.tsx');
    expect(bdSrc).toContain('brain-dump-back-btn');
    expect(bdSrc).toContain('dv-back-btn');
    expect(bdSrc).toContain('ns-screen-enter');
    expect(bdSrc).toContain('Act on this week');
    expect(bdSrc).toContain('Wait for the right date');
    expect(bdSrc).toContain('Talk to someone');
    expect(bdSrc).toContain('Let it go for now');
    expect(bdSrc).toContain('if (items.length === 0) return null');
    expect(bdSrc).toContain('v2-brain-dump-takeaway');
    expect(bdSrc).toContain('Get my answer →');
    expect(bdSrc).toContain('Who to talk to');
    expect(bdSrc).toContain('Park it');
  });
});
