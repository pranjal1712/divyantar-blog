import fs from 'node:fs';
import path from 'node:path';
import {beforeAll, describe, expect, it} from 'vitest';
import {
  formatPlainMonthYear,
  localizedStatusLabel,
  stripTildeBeforeDates,
} from '../api/ask/elaborateBuilder.ts';
import {submitAskQuestion} from '../api/ask/service.ts';
import {
  consumePooledQuestionCredit,
  getBillingCatalogForUser,
  purchaseBillingItemSimulated,
} from '../api/billing/service.ts';
import {
  addFamilyMember,
  getCoupleCompatibilityView,
  getFamilyOverview,
  removeFamilyMember,
  updateFamilyMember,
} from '../api/family/service.ts';
import {saveOnboardingIntakeAdmin} from '../api/onboarding/service.ts';
import {
  getDailyReport,
  getDishaForProfile,
  getHomeStepProgress,
  getMonthlyReport,
  getReportReminders,
  getYearlyReport,
  saveDailyEveningCheckIn,
  saveHomeStepProgress,
  saveReportReminders,
} from '../api/reports/service.ts';

const ROOT = process.cwd();

const SAMPLE_PLACE = {
  city: 'Bengaluru',
  state: 'Karnataka',
  country: 'India',
  lat: 12.9716,
  lng: 77.5946,
  timezone: 'Asia/Kolkata',
  source: 'cities' as const,
};

async function seedQaUser(uid: string) {
  await saveOnboardingIntakeAdmin({
    uid,
    phoneFromToken: '+919876543210',
    markOnboardingCompleted: true,
    input: {
      name: 'Aarav',
      birthDate: '1994-08-18',
      birthTime: '08:45',
      timeConfidence: 'exact',
      birthPlace: SAMPLE_PLACE,
      situation: 'career',
      language: 'hinglish',
    },
  });
}

describe('Divyantar v2 Build B — Review Fixes (6a-6e), Family/Couple, Reports, Billing', () => {
  beforeAll(() => {
    process.env.DIVTARA_TEST_DB = 'memory';
  });

  it('Fix 6a-6d: Seedha jawaab <= 2 lines, zero ~ before dates, strict 3-word window labels (no Steady), localized follow-ups & teaser', async () => {
    const uid = 'qa_buildb_fix6_1';
    await seedQaUser(uid);

    expect(stripTildeBeforeDates('Next shift starts ~Feb 2027 and ~16 Jan 2027')).toBe(
      'Next shift starts Feb 2027 and 16 Jan 2027'
    );
    expect(formatPlainMonthYear('2027-02-15')).toBe('Feb 2027');
    expect(localizedStatusLabel('good', 'hinglish')).toBe('Achha samay');
    expect(localizedStatusLabel('prepare', 'hinglish')).toBe('Taiyaari');
    expect(localizedStatusLabel('careful', 'hinglish')).toBe('Sambhal kar');

    const res = await submitAskQuestion({
      uid,
      question: 'Naukri chhodun ya business shuru karun?',
      situation: 'career',
      language: 'hinglish',
    });

    const ans = res.ask?.answer;
    expect(ans).toBeTruthy();
    const elaborate = ans?.elaborateSections;
    expect(elaborate).toBeTruthy();

    // 6a: Seedha jawaab max 2 short lines
    const directLines = (elaborate?.directAnswer ?? '')
      .split('\n')
      .filter((l: string) => l.trim().length > 0);
    expect(directLines.length).toBeGreaterThanOrEqual(1);
    expect(directLines.length).toBeLessThanOrEqual(2);

    // 6b: No '~' before dates anywhere in answer payload
    const serialized = JSON.stringify(ans);
    expect(serialized).not.toMatch(/~\s*(?:\d|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/i);

    // 6c: Never uses 'Steady' as a window label
    expect(serialized).not.toContain('"Steady"');

    // 6d: Hinglish follow-ups & lockedTeaser stay in Hinglish (no English leakage)
    const followUps = ans?.followUpItems ?? [];
    expect(followUps.length).toBeGreaterThanOrEqual(2);
    for (const item of followUps) {
      expect(item.question.toLowerCase()).not.toContain('what should i');
      expect(item.question.toLowerCase()).not.toContain('how should i');
    }
    const teaserText = `${ans?.lockedTeaser?.headline ?? ''} ${ans?.lockedTeaser?.ctaLabel ?? ''}`.toLowerCase();
    expect(teaserText).not.toContain('unlock your');
  }, 30_000);

  it('Fix 6c & 6e: Mobile 390px uses bottom nav (not sidebar) and UI files avoid Steady window label', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
    expect(css).toContain('@media (max-width: 767.98px)');
    expect(css).toContain('.bnav-pill-wrap');

    for (const rel of [
      'src/components/tabs/HomeTab.tsx',
      'src/components/tabs/AskTab.tsx',
      'src/components/tabs/ReportsTab.tsx',
      'src/components/compass/Disha90DayTimeline.tsx',
    ]) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(src).not.toContain("'Steady'");
      expect(src).not.toContain('"Steady"');
    }
  });

  it('Billing & Plans: catalog pricing, simulated pay unlocks, and pooled credit deduction', async () => {
    const uid = 'qa_buildb_billing_1';
    await seedQaUser(uid);

    const catalog = await getBillingCatalogForUser(uid);
    expect(catalog.packs.map((p) => p.priceInr)).toEqual([99, 199, 499]);
    expect(catalog.packs.find((p) => p.key === 'pack_3')?.badge).toBe('Most picked');
    expect(catalog.subscriptions.map((s) => s.priceInr)).toEqual([299, 599, 99]);
    expect(catalog.reportsAndSessions.map((r) => r.priceInr)).toEqual([399, 499, 1000]);
    expect(catalog.freeForever.length).toBeGreaterThanOrEqual(4);

    // Simulated buy 3-pack -> +3 credits, hasPaidAny = true
    const buyPack = await purchaseBillingItemSimulated({uid, itemKey: 'pack_3'});
    expect(buyPack.state.hasPaidAny).toBe(true);
    expect(buyPack.state.questionCredits).toBeGreaterThanOrEqual(3);

    const beforeCredits = buyPack.state.questionCredits;
    const firstUse = await consumePooledQuestionCredit(uid);
    expect(firstUse.consumed).toBe('free_first');
    const secondUse = await consumePooledQuestionCredit(uid);
    expect(secondUse.consumed).toBe('pooled_credit');
    expect(secondUse.remainingCredits).toBe(beforeCredits - 1);

    // Simulated buy Plus -> unlocks 90-day map & nextMonth
    const buyPlus = await purchaseBillingItemSimulated({uid, itemKey: 'sub_plus'});
    expect(buyPlus.state.activeSubscription).toBe('plus');
    expect(buyPlus.state.unlocked90DayMap).toBe(true);
    expect(buyPlus.state.unlockedReports.nextMonth).toBe(true);
  });

  it('Parivaar / Family & Couple: Free=1 limit, Family=3 + extra up to 6, 30d cooldown, Together all-green rule, Ashtakoot /36', async () => {
    const uid = 'qa_buildb_family_1';
    await seedQaUser(uid);

    // Add 1st member (Free limit = 1)
    const m1 = await addFamilyMember({
      uid,
      relation: 'partner',
      name: 'Riya',
      birthDate: '1995-04-12',
      birthTime: '14:20',
      timeConfidence: 'exact',
      birthPlace: SAMPLE_PLACE,
      consent: true,
    });
    expect(m1.member.name).toBe('Riya');

    // Adding 2nd member on Free plan must fail
    await expect(
      addFamilyMember({
        uid,
        relation: 'mother',
        name: 'Sunita',
        birthDate: '1968-11-02',
        birthTime: null,
        timeConfidence: 'unknown',
        birthPlace: SAMPLE_PLACE,
        consent: true,
      })
    ).rejects.toThrow(/limit|slot|Family/i);

    // Update within 24h succeeds
    const updated = await updateFamilyMember({
      uid,
      memberId: m1.member.id,
      name: 'Riya Sharma',
    });
    expect(updated.member.name).toBe('Riya Sharma');

    // Upgrade to Family plan (3 slots) + add 2nd member
    await purchaseBillingItemSimulated({uid, itemKey: 'sub_family'});
    const m2 = await addFamilyMember({
      uid,
      relation: 'mother',
      name: 'Sunita',
      birthDate: '1968-11-02',
      birthTime: null,
      timeConfidence: 'unknown',
      birthPlace: SAMPLE_PLACE,
      consent: true,
    });
    expect(m2.member.name).toBe('Sunita');

    // Verify Together row: allGreen is true ONLY when every member strip is 'good'
    const overview = await getFamilyOverview({uid, area: 'kama', language: 'en'});
    expect(overview.strips.length).toBe(3); // self + Riya + Sunita
    expect(overview.togetherRow.length).toBe(15);
    for (let i = 0; i < 15; i++) {
      const everyGood = overview.strips.every((s) => s.days[i]?.status === 'good');
      expect(overview.togetherRow[i].allGreen).toBe(everyGood);
    }

    // Couple view: Ashtakoot /36 with 8 kootas summing to totalScore
    const couple = await getCoupleCompatibilityView({
      uid,
      memberId: m1.member.id,
      language: 'en',
    });
    expect(couple.maxScore).toBe(36);
    expect(couple.kootas.length).toBe(8);
    const sum = Number(
      couple.kootas.reduce((acc, k) => acc + k.score, 0).toFixed(1)
    );
    expect(couple.totalScore).toBeCloseTo(sum, 1);
    expect(couple.fullReportUnlocked).toBe(true); // Family plan includes couple report
    expect(couple.shared2027Windows.length).toBeGreaterThan(0);

    // Remove 2nd member -> enters 30-day cooldown
    const removed = await removeFamilyMember({uid, memberId: m2.member.id});
    expect(removed.ok).toBe(true);
    const afterRemove = await getFamilyOverview({uid, area: 'kama', language: 'en'});
    expect(afterRemove.pendingCooldownSlots.length).toBe(1);
    expect(afterRemove.usedSlotsIncludingCooldown).toBe(2); // 1 active + 1 cooldown
  });

  it('Reports & Disha: Daily lazy cache + evening check-in, Monthly lock/unlock, Yearly real months + ₹399 unlock, Steps & Reminders', async () => {
    const uid = 'qa_buildb_reports_1';
    await seedQaUser(uid);

    // Daily report lazy caching
    const d1 = await getDailyReport({uid, profileId: 'self', language: 'hinglish'});
    expect(d1.fromCache).toBe(false);
    expect(d1.score).toBeGreaterThanOrEqual(20);
    expect(d1.headlineModel).toContain('gemini-3.1-flash-lite');

    const d2 = await getDailyReport({uid, profileId: 'self', language: 'hinglish'});
    expect(d2.fromCache).toBe(true);

    // Evening check-in persists
    await saveDailyEveningCheckIn({uid, value: 'matched', dateIst: d1.dateIst});
    const d3 = await getDailyReport({uid, profileId: 'self', language: 'hinglish'});
    expect(d3.checkIn).toBe('matched');

    // Monthly report: this month free, next month locked until Plus
    const thisMonth = await getMonthlyReport({uid, profileId: 'self', monthOffset: 0, language: 'en'});
    expect(thisMonth.unlocked).toBe(true);
    expect(thisMonth.scorecardByArea.length).toBe(5);
    expect(thisMonth.goals.length).toBe(3);

    const nextMonthLocked = await getMonthlyReport({uid, profileId: 'self', monthOffset: 1, language: 'en'});
    expect(nextMonthLocked.unlocked).toBe(false);

    // Disha 90-day map locked before Plus
    const dishaLocked = await getDishaForProfile({uid, profileId: 'self', area: 'kama', language: 'en'});
    expect(dishaLocked.free15Days.length).toBe(15);
    expect(dishaLocked.unlocked90DayMap).toBe(false);

    // Yearly report: preview free, full locked until ₹399 simulated pay
    const yLocked = await getYearlyReport({uid, profileId: 'self', year: 2027, language: 'en'});
    expect(yLocked.unlocked).toBe(false);
    expect(yLocked.roadMonths.map((m) => m.monthLabel)).toEqual([
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ]);

    await purchaseBillingItemSimulated({uid, itemKey: 'report_yearly'});
    const yUnlocked = await getYearlyReport({uid, profileId: 'self', year: 2027, language: 'en'});
    expect(yUnlocked.unlocked).toBe(true);

    await purchaseBillingItemSimulated({uid, itemKey: 'sub_plus'});
    const nextMonthUnlocked = await getMonthlyReport({uid, profileId: 'self', monthOffset: 1, language: 'en'});
    expect(nextMonthUnlocked.unlocked).toBe(true);

    const dishaUnlocked = await getDishaForProfile({uid, profileId: 'self', area: 'kama', language: 'en'});
    expect(dishaUnlocked.unlocked90DayMap).toBe(true);

    // Reminders + Home steps persist
    const savedRem = await saveReportReminders(uid, {dailyMorning: false, yearlyShift: true});
    expect(savedRem.dailyMorning).toBe(false);
    const loadedRem = await getReportReminders(uid);
    expect(loadedRem.dailyMorning).toBe(false);

    await saveHomeStepProgress({
      uid,
      askId: 'ask_demo_1',
      steps: [
        {index: 0, text: 'Step 1', done: true},
        {index: 1, text: 'Step 2', done: false},
        {index: 2, text: 'Step 3', done: false},
      ],
    });
    const steps = await getHomeStepProgress(uid);
    expect(steps?.steps[0].done).toBe(true);
  });

  it('Ask with couple forProfileId reads both charts and distress returns helpline with 0 quota', async () => {
    const uid = 'qa_buildb_ask_1';
    await seedQaUser(uid);
    const partner = await addFamilyMember({
      uid,
      relation: 'partner',
      name: 'Meera',
      birthDate: '1996-01-22',
      birthTime: '11:15',
      timeConfidence: 'exact',
      birthPlace: SAMPLE_PLACE,
      consent: true,
    });

    // Distress message -> helpline card, 0 quota used
    const helplineRes = await submitAskQuestion({
      uid,
      question: 'I feel depressed and hopeless, no reason to live',
      situation: 'stuck',
      language: 'en',
      forProfileId: 'self',
    });
    expect(helplineRes.ask?.safetyIntercepted).toBe(true);
    expect(helplineRes.state.usedToday).toBe(0);

    // Couple question -> passes both charts via forProfileId
    const coupleAsk = await submitAskQuestion({
      uid,
      question: 'Hum dono ka 2027 aur shaadi ka samay kaisa rahega?',
      situation: 'love',
      language: 'hinglish',
      forProfileId: `couple:${partner.member.id}`,
    });
    expect(coupleAsk.ask?.offTopic).toBe(false);
    expect(coupleAsk.ask?.forProfileId).toBe(`couple:${partner.member.id}`);
    expect(
      coupleAsk.ask?.answer?.elaborateSections?.directAnswer ||
        coupleAsk.ask?.answer?.timingAnswer
    ).toBeTruthy();
  }, 65_000);

  it('Build B UI polish regressions: Yearly defaults to 2027 in late 2026, Hinglish chips match app language, and mobile UI guards hold', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const {getPersonalizedSuggestedQuestions, matchesSuggestedChipLanguage} = await import(
      '../api/ask/suggestedQuestions.ts'
    );
    const {buildLoopDerivedPrompts} = await import('../src/lib/loopPrompts.ts');

    const uid = 'qa_buildb_polish_1';
    await seedQaUser(uid);

    // 3) Yearly report defaults to 2027 in Dec 2026 (not mostly-past 2026)
    const late2026 = new Date('2026-12-14T10:00:00+05:30');
    const yDefault = await getYearlyReport({uid, profileId: 'self', language: 'hinglish', now: late2026});
    expect(yDefault.year).toBe(2027);
    expect(yDefault.bestWindowLine).toContain('2027');

    // 7) Suggested next-question chips follow app language (Hinglish & Hindi)
    const hinglishPack = await getPersonalizedSuggestedQuestions({
      uid,
      area: 'dharma',
      language: 'hinglish',
      geminiCaller: async () => ({
        provider: 'fallback',
        parsed: null,
        rawText: '',
        model: 'fallback',
        inputTokens: 0,
        outputTokens: 0,
      }),
    });
    expect(hinglishPack.questions.length).toBeGreaterThanOrEqual(3);
    for (const q of hinglishPack.questions) {
      expect(matchesSuggestedChipLanguage(q, 'hinglish')).toBe(true);
    }

    const hiPack = await getPersonalizedSuggestedQuestions({
      uid,
      area: 'kama',
      language: 'hi',
      geminiCaller: async () => ({
        provider: 'fallback',
        parsed: null,
        rawText: '',
        model: 'fallback',
        inputTokens: 0,
        outputTokens: 0,
      }),
    });
    expect(hiPack.questions.length).toBeGreaterThanOrEqual(3);
    for (const q of hiPack.questions) {
      expect(matchesSuggestedChipLanguage(q, 'hi')).toBe(true);
    }

    const hinglishLoops = buildLoopDerivedPrompts({
      openLoops: [
        {
          id: 'loop_1',
          uid,
          text: 'Decide on job offer',
          area: 'dharma',
          pile: 'decide_week',
          status: 'open',
          dueDate: '2027-01-15',
          alertEnabled: false,
          settledReason: null,
          halvedStep: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      area: 'dharma',
      bestWindowDateShort: '18 Jan',
      language: 'hinglish',
    });
    expect(hinglishLoops.length).toBe(1);
    expect(matchesSuggestedChipLanguage(hinglishLoops[0], 'hinglish')).toBe(true);

    // 1 & 2) HomeTab + homeProfileHelpers: safe text extraction, hides Lagna when birth time unknown, label "Aapki kundli", colored segments
    const homeSrc = fs.readFileSync(path.resolve('src/components/tabs/HomeTab.tsx'), 'utf8');
    const homeHelpersSrc = fs.readFileSync(path.resolve('src/lib/homeProfileHelpers.ts'), 'utf8');
    expect(homeHelpersSrc).toContain('safeRenderText');
    expect(homeHelpersSrc).toContain('!timeUnknown && chart.ascendant?.sign');
    expect(homeHelpersSrc).toContain("'Aapki kundli'");
    expect(homeSrc).toContain('formatBestTogetherDays');
    expect(homeSrc).not.toContain('dashaEndText');
    expect(homeSrc).toContain('buildSmoothRoadSegments');

    // 3 & 4) ReportsTab: 2027 default, per-segment colored road, 18px horizontal padding & overflow-x hidden
    const reportsSrc = fs.readFileSync(path.resolve('src/components/tabs/ReportsTab.tsx'), 'utf8');
    expect(reportsSrc).toContain('buildSmoothRoadSegments');
    expect(reportsSrc).not.toContain('stroke="#F2A93B"');
    expect(reportsSrc).toContain("padding: '16px 18px 96px'");
    expect(reportsSrc).toContain("overflowX: 'hidden'");

    // 5) AskTab: single-row compact header with quota pill + overflow menu
    const askSrc = fs.readFileSync(path.resolve('src/components/tabs/AskTab.tsx'), 'utf8');
    expect(askSrc).toContain('data-testid="ask-compact-header"');
    expect(askSrc).toContain('data-testid="ask-header-menu-btn"');
    expect(askSrc).toContain("flexWrap: 'nowrap'");

    // 6) PlaceAutocomplete + AboutScreen: high z-index suggestions + hide error while typing
    const acSrc = fs.readFileSync(path.resolve('src/components/PlaceAutocomplete.tsx'), 'utf8');
    const aboutSrc = fs.readFileSync(path.resolve('src/components/screens/AboutScreen.tsx'), 'utf8');
    expect(acSrc).toContain('zIndex: 120');
    expect(acSrc).toContain('onOpenChange');
    expect(aboutSrc).toContain('!placeDropdownOpen');
    expect(aboutSrc).toContain('if (errorMsg) setErrorMsg(null)');
  });
});

