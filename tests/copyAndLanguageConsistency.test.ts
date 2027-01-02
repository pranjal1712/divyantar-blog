import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach, describe, expect, it} from 'vitest';
import {
  BANNED_COPY_PATTERN,
  ensureOutputLanguageWithFallback,
  getLanguageValidationFailureLogs,
  resetLanguageValidationFailureLogsForTest,
  validateJsonFieldsLanguage,
  validateModelOutputLanguage,
} from '../api/guidance/language.ts';
import {
  getDailyReport,
  getMonthlyReport,
  getYearlyReport,
  resetReportsMemoryForTest,
} from '../api/reports/service.ts';
import {
  purchaseBillingItemSimulated,
  resetBillingMemoryForTest,
} from '../api/billing/service.ts';
import {PlansOverlay} from '../src/components/overlays/PlansOverlay';
import {PricingTestSheet} from '../src/components/overlays/PricingTestSheet';
import {PublicPricingPage} from '../src/components/screens/PublicPricingPage';
import {AssistantMessageCard} from '../src/components/tabs/AskTab';
import {ReportsTab} from '../src/components/tabs/ReportsTab';
import {AppStoreProvider} from '../src/store/useAppStore';
import type {AskRecord, LanguageCode} from '../src/types/divtara';
import type {PricingConfigResponse} from '../src/types/pricing';

function extractVisibleText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripButtonsForUnlockCheck(html: string): string {
  return extractVisibleText(
    html
      .replace(/<button[\s\S]*?<\/button>/gi, ' ')
      .replace(/<a\b[^>]*href="\/start[^"]*"[\s\S]*?<\/a>/gi, ' ')
  );
}

const DEVANAGARI_RE = /[\u0900-\u097F]/;

const EN_FORBIDDEN_HINGLISH_RE =
  /\b(kab\s+kya\s+karein|dasha\s+aur\s+transits|parivaar|aapki\s+timing\s+reports|kundli\s+aadhar|aage\s+ke\s+sawaal|achha\s+samay|taiyaari|sambhal\s+kar|sawaal|aapka|aapki|aapke|karein|rakhein)\b/i;

const HI_FORBIDDEN_ENGLISH_UI_RE =
  /\b(Good\s+time|Be\s+careful|What\s+to\s+do\s+when|Dasha\s+and\s+transits|Your\s+reports|Chart\s+basis|Next\s+questions|Monthly\s+report|Yearly\s+report|Daily\s+report|Kab\s+kya\s+karein|Aapki\s+timing\s+reports|Unlock\s+full|Best\s+months\s+for)\b/i;

function assertNoBannedCopy(html: string, surface: string): void {
  const text = extractVisibleText(html);
  const bannedMatch = text.match(BANNED_COPY_PATTERN);
  expect(
    bannedMatch,
    `Banned copy "${bannedMatch?.[0]}" found on ${surface}`
  ).toBeNull();

  const nonButtonText = stripButtonsForUnlockCheck(html);
  const unlockMatch = nonButtonText.match(/\bunlock(?:ed|ing|s)?\b/i);
  expect(
    unlockMatch,
    `"unlock" leaked outside a pay button on ${surface}: "${unlockMatch?.[0]}"`
  ).toBeNull();
}

function assertStrictSurfaceLanguage(
  html: string,
  lang: LanguageCode,
  surface: string
): void {
  const text = extractVisibleText(html);
  expect(text.length, `${surface} (${lang}) rendered empty`).toBeGreaterThan(20);
  assertNoBannedCopy(html, `${surface} (${lang})`);

  if (lang === 'en') {
    expect(
      DEVANAGARI_RE.test(text),
      `Devanagari leaked into EN on ${surface}`
    ).toBe(false);
    const leak = text.match(EN_FORBIDDEN_HINGLISH_RE);
    expect(
      leak,
      `Hinglish phrase "${leak?.[0]}" leaked into EN on ${surface}`
    ).toBeNull();
  } else if (lang === 'hinglish') {
    expect(
      DEVANAGARI_RE.test(text),
      `Devanagari leaked into Hinglish on ${surface}`
    ).toBe(false);
  } else if (lang === 'hi') {
    expect(
      DEVANAGARI_RE.test(text),
      `Expected Devanagari Hindi text on ${surface}`
    ).toBe(true);
    const leak = text.match(HI_FORBIDDEN_ENGLISH_UI_RE);
    expect(
      leak,
      `English/Hinglish UI phrase "${leak?.[0]}" leaked into HI on ${surface}`
    ).toBeNull();
  }
}

function buildLocalizedAskRecord(lang: LanguageCode): AskRecord {
  if (lang === 'hi') {
    return {
      id: 'ask-hi-1',
      question: 'क्या इस साल नौकरी बदलना ठीक रहेगा?',
      createdAt: '2026-12-20T08:00:00.000Z',
      language: 'hi',
      answer: {
        directAnswer: 'अप्रैल से जून 2027 बदलाव के लिए सबसे मजबूत समय दिख रहा है। अभी तैयारी पर ध्यान दें।',
        timing: 'अप्रैल–जून 2027',
        chartBasis: 'गुरु महादशा और शनि का गोचर दसवें भाव को सक्रिय कर रहा है।',
        chartStripSummary: 'वृषभ लग्न · कर्क राशि · गुरु महादशा',
        verdictLabel: 'अच्छा समय',
        whatToDo: [
          'मार्च तक अपना रिज्यूमे और पोर्टफोलियो तैयार रखें।',
          'अप्रैल में दो मजबूत कंपनियों से बातचीत शुरू करें।',
        ],
        watchOut: 'फरवरी में जल्दबाज़ी में इस्तीफ़ा देने से बचें।',
        colorTimeline: [
          {
            windowLabel: 'जन–मार्च 2027',
            status: 'prepare',
            statusLabel: 'तैयारी',
            why: 'दसवें भाव में शनि का प्रभाव पहले तैयारी मांगता है।',
          },
          {
            windowLabel: 'अप्रैल–जून 2027',
            status: 'good',
            statusLabel: 'अच्छा समय',
            why: 'गुरु की दृष्टि नए अवसर खोलती है।',
          },
        ],
        followUpQuestions: ['क्या सैलरी में अच्छी बढ़त मिलेगी?'],
      },
    } as unknown as AskRecord;
  }
  if (lang === 'hinglish') {
    return {
      id: 'ask-hinglish-1',
      question: 'Kya is saal naukri badalna theek rahega?',
      createdAt: '2026-12-20T08:00:00.000Z',
      language: 'hinglish',
      answer: {
        directAnswer: 'Apr se Jun 2027 job switch ke liye sabse mazboot samay hai. Abhi taiyaari par dhyan dein.',
        timing: 'Apr–Jun 2027',
        chartBasis: 'Guru mahadasha aur Shani ka gochar 10th house ko active kar raha hai.',
        chartStripSummary: 'Vrishabha lagna · Karka rashi · Guru mahadasha',
        verdictLabel: 'Achha samay',
        whatToDo: [
          'March tak apna resume aur portfolio ready rakhein.',
          'April mein do strong roles ke liye apply karein.',
        ],
        watchOut: 'February mein jaldi mein resignation dene se bachein.',
        colorTimeline: [
          {
            windowLabel: 'Jan–Mar 2027',
            status: 'prepare',
            statusLabel: 'Taiyaari',
            why: '10th house par Shani ka asar pehle taiyaari maangta hai.',
          },
          {
            windowLabel: 'Apr–Jun 2027',
            status: 'good',
            statusLabel: 'Achha samay',
            why: 'Guru ki drishti naye career mauke kholti hai.',
          },
        ],
        followUpQuestions: ['Kya salary mein achha jump milega?'],
      },
    } as unknown as AskRecord;
  }
  return {
    id: 'ask-en-1',
    question: 'Should I switch jobs this year or wait?',
    createdAt: '2026-12-20T08:00:00.000Z',
    language: 'en',
    answer: {
      directAnswer: 'April to June 2027 is your strongest window to switch. Use the next two months to prepare.',
      timing: 'Apr–Jun 2027',
      chartBasis: 'Jupiter major period and Saturn transit are activating your tenth house of career.',
      chartStripSummary: 'Taurus rising · Cancer Moon · Jupiter major period',
      verdictLabel: 'Good time',
      whatToDo: [
        'Update your resume and shortlist target roles by March.',
        'Start serious interviews in April when the window opens.',
      ],
      watchOut: 'Avoid resigning in February without a signed offer.',
      colorTimeline: [
        {
          windowLabel: 'Jan–Mar 2027',
          status: 'prepare',
          statusLabel: 'Prepare',
          why: 'Saturn rewards quiet preparation before you move.',
        },
        {
          windowLabel: 'Apr–Jun 2027',
          status: 'good',
          statusLabel: 'Good time',
          why: 'Jupiter opens cleaner career conversations.',
        },
      ],
      followUpQuestions: ['Will the new role bring a stronger salary jump?'],
    },
  } as unknown as AskRecord;
}

function buildPricingConfig(lang: LanguageCode): PricingConfigResponse {
  if (lang === 'hi') {
    return {
      dailyLimit: 3,
      cohort: 'default',
      plans: [
        {
          id: 'plan-plus',
          planKey: 'disha_plus',
          name: 'Divyantar Plus',
          tagline: 'हर महीने 12 सवाल और मासिक रिपोर्ट',
          priceInr: 299,
          billingCycle: 'month',
          priceLabel: '₹299/माह',
          features: ['हर महीने 12 सवाल', 'मासिक समय रिपोर्ट'],
          placements: ['detailed_report', 'ask_quota_3'],
          variant: 'v1',
          cohorts: ['default'],
          sort_order: 1,
        },
      ],
    } as unknown as PricingConfigResponse;
  }
  if (lang === 'hinglish') {
    return {
      dailyLimit: 3,
      cohort: 'default',
      plans: [
        {
          id: 'plan-plus',
          planKey: 'disha_plus',
          name: 'Divyantar Plus',
          tagline: 'Har mahine 12 sawaal aur monthly report',
          priceInr: 299,
          billingCycle: 'month',
          priceLabel: '₹299/mahina',
          features: ['Har mahine 12 sawaal', 'Monthly timing report'],
          placements: ['detailed_report', 'ask_quota_3'],
          variant: 'v1',
          cohorts: ['default'],
          sort_order: 1,
        },
      ],
    } as unknown as PricingConfigResponse;
  }
  return {
    dailyLimit: 3,
    cohort: 'default',
    plans: [
      {
        id: 'plan-plus',
        planKey: 'disha_plus',
        name: 'Divyantar Plus',
        tagline: '12 questions every month and monthly reports',
        priceInr: 299,
        billingCycle: 'month',
        priceLabel: '₹299/month',
        features: ['12 questions every month', 'Monthly timing reports'],
        placements: ['detailed_report', 'ask_quota_3'],
        variant: 'v1',
        cohorts: ['default'],
        sort_order: 1,
      },
    ],
  } as unknown as PricingConfigResponse;
}

describe('Copy rewrite + strict language consistency', () => {
  beforeEach(() => {
    resetLanguageValidationFailureLogsForTest();
    resetReportsMemoryForTest();
    resetBillingMemoryForTest();
  });

  describe('1. Post-generation language validator', () => {
    it('enforces >= 85% Devanagari for Hindi while allowing Divyantar and ₹ numbers', () => {
      const validHi =
        'अप्रैल से जून 2027 करियर बदलने के लिए अच्छा समय है। Divyantar की सालाना रिपोर्ट ₹399 में मिलती है और इसमें हर महीने की साफ़ तारीख़ें हैं।';
      const pass = validateModelOutputLanguage(validHi, 'hi');
      expect(pass.valid).toBe(true);
      expect(pass.devaRatio).toBeGreaterThanOrEqual(0.85);

      const leakedHi =
        'April to June 2027 is a good time for career growth. अप्रैल में नौकरी बदलने का अच्छा समय है और Jupiter transit मदद करेगा।';
      const fail = validateModelOutputLanguage(leakedHi, 'hi');
      expect(fail.valid).toBe(false);
      expect(fail.devaRatio).toBeLessThan(0.85);
    });

    it('enforces ZERO Devanagari and ZERO Hinglish words for English', () => {
      const validEn =
        'April to June 2027 is your strongest window to switch jobs. Keep your resume updated in March and avoid rushing in February.';
      expect(validateModelOutputLanguage(validEn, 'en').valid).toBe(true);

      const devaLeak = 'April is a good month. अच्छा समय है।';
      expect(validateModelOutputLanguage(devaLeak, 'en').valid).toBe(false);

      for (const bad of [
        'Kab kya karein for your career this quarter.',
        'Your Parivaar chart shows a calm month ahead.',
        'This month is achha samay for new talks.',
        'Check your Kundli aadhar below.',
      ]) {
        const res = validateModelOutputLanguage(bad, 'en');
        expect(res.valid, `Expected EN validator to reject "${bad}"`).toBe(false);
      }
    });

    it('enforces ZERO Devanagari and rejects pure-English paragraphs for Hinglish', () => {
      const validHinglish =
        'Apr se Jun 2027 naukri badalne ke liye achha samay hai. Abhi apna resume tayar rakhein aur jaldi mein faisla na lein.';
      expect(validateModelOutputLanguage(validHinglish, 'hinglish').valid).toBe(true);

      const devaLeak = 'Apr se Jun 2027 नौकरी बदलने ke liye achha samay hai.';
      expect(validateModelOutputLanguage(devaLeak, 'hinglish').valid).toBe(false);

      const pureEnglishPara =
        'Apr se Jun 2027 naukri badalne ke liye achha samay hai.\n\nThis quarter favours steady preparation across your workplace commitments and careful conversations with senior leadership before accepting any new offer.';
      const drift = validateModelOutputLanguage(pureEnglishPara, 'hinglish');
      expect(drift.valid).toBe(false);
      expect(drift.detectedLanguage).toBe('en');
    });
  });

  describe('2. Regenerate-once + translate-failed-fields fallback & category-only logging', () => {
    it('regenerates once and succeeds without needing translation when retry passes', async () => {
      let calls = 0;
      const result = await ensureOutputLanguageWithFallback({
        targetLanguage: 'en',
        category: 'ask_astro',
        generate: async (attempt) => {
          calls++;
          if (attempt === 0) {
            return {
              headline: 'Apr 2027 is achha samay for career.',
              note: 'Prepare quietly during March.',
            };
          }
          return {
            headline: 'April 2027 is a strong window for your career.',
            note: 'Prepare quietly during March.',
          };
        },
        translateFields: async () => {
          throw new Error('Should not translate when retry already passed');
        },
      });

      expect(calls).toBe(2);
      expect(result.valid).toBe(true);
      expect(result.retried).toBe(true);
      expect(result.translated).toBe(false);
      expect(result.data?.headline).toBe('April 2027 is a strong window for your career.');

      const logs = getLanguageValidationFailureLogs();
      expect(logs).toHaveLength(1);
      expect(logs[0].category).toBe('ask_astro');
      expect(logs[0].targetLanguage).toBe('en');
      expect(logs[0].stage).toBe('initial');
      const serialized = JSON.stringify(logs);
      expect(serialized).not.toContain('achha samay');
      expect(serialized).not.toContain('career');
    });

    it('translates ONLY the failed fields when retry still leaks, and logs category only (zero PII)', async () => {
      const translatedInputs: Array<Record<string, string>> = [];
      const result = await ensureOutputLanguageWithFallback({
        targetLanguage: 'hi',
        category: 'yearly_report',
        generate: async () => ({
          headline: 'अप्रैल से जून 2027 करियर के लिए मजबूत समय है।',
          watchOut: 'Avoid big loans for Aarav (+919876543210) during February.',
        }),
        translateFields: async (failedFields) => {
          translatedInputs.push(failedFields);
          return {
            watchOut: 'फ़रवरी में बड़ा क़र्ज़ लेने से बचें।',
          };
        },
      });

      expect(result.valid).toBe(true);
      expect(result.retried).toBe(true);
      expect(result.translated).toBe(true);
      expect(translatedInputs).toHaveLength(1);
      expect(Object.keys(translatedInputs[0])).toEqual(['watchOut']);
      expect(result.data?.headline).toBe('अप्रैल से जून 2027 करियर के लिए मजबूत समय है।');
      expect(result.data?.watchOut).toBe('फ़रवरी में बड़ा क़र्ज़ लेने से बचें।');

      const logs = getLanguageValidationFailureLogs();
      expect(logs.map((l) => `${l.category}:${l.targetLanguage}:${l.stage}`)).toEqual([
        'yearly_report:hi:initial',
        'yearly_report:hi:retry',
      ]);
      const serialized = JSON.stringify(logs);
      expect(serialized).not.toContain('Aarav');
      expect(serialized).not.toContain('9876543210');
      expect(serialized).not.toContain('loans');
    });
  });

  describe('3. Per-language report caching & localized payloads (en, hi, hinglish)', () => {
    const languages: LanguageCode[] = ['en', 'hi', 'hinglish'];
    const fixedNow = new Date('2026-12-20T06:00:00.000Z');

    it('caches daily, monthly, and yearly reports separately per language and validates output language', async () => {
      const uid = 'uid-lang-cache-test';
      await purchaseBillingItemSimulated({uid, itemKey: 'report_yearly', now: fixedNow});

      const dailyHeadlines = new Set<string>();
      const monthlyLabels = new Set<string>();
      const yearlyHeadlines = new Set<string>();

      for (const lang of languages) {
        const d1 = await getDailyReport({uid, language: lang, now: fixedNow});
        const d2 = await getDailyReport({uid, language: lang, now: fixedNow});
        expect(d1.fromCache).toBe(false);
        expect(d2.fromCache).toBe(true);
        dailyHeadlines.add(`${lang}:${d1.dateHuman}:${d1.statusLabel}`);
        const dCheck = validateJsonFieldsLanguage(
          {
            dateHuman: d1.dateHuman,
            statusLabel: d1.statusLabel,
            headline: d1.headline,
            doItem: d1.doItem,
            avoidItem: d1.avoidItem,
            byArea: d1.byArea.map((a) => ({
              label: a.label,
              statusLabel: a.statusLabel,
              note: a.note,
            })),
          },
          lang
        );
        expect(
          dCheck.valid,
          `Daily report (${lang}) failed language check: ${JSON.stringify(dCheck.failedFields)}`
        ).toBe(true);

        const m1 = await getMonthlyReport({uid, language: lang, monthOffset: 0, now: fixedNow});
        const m2 = await getMonthlyReport({uid, language: lang, monthOffset: 0, now: fixedNow});
        expect(m1.fromCache).toBe(false);
        expect(m2.fromCache).toBe(true);
        monthlyLabels.add(`${lang}:${m1.monthLabel}`);
        const mCheck = validateJsonFieldsLanguage(
          {
            monthLabel: m1.monthLabel,
            scorecardByArea: m1.scorecardByArea.map((a) => ({
              label: a.label,
              statusLabel: a.statusLabel,
              summary: a.summary,
            })),
            keyDates: m1.keyDates.map((k) => ({
              dateShort: k.dateShort,
              statusLabel: k.statusLabel,
              note: k.note,
            })),
            goals: m1.goals,
            lastMonthReview: {
              monthLabel: m1.lastMonthReview.monthLabel,
              reflection: m1.lastMonthReview.reflection,
            },
          },
          lang
        );
        expect(
          mCheck.valid,
          `Monthly report (${lang}) failed language check: ${JSON.stringify(mCheck.failedFields)}`
        ).toBe(true);

        const y1 = await getYearlyReport({uid, language: lang, year: 2027, now: fixedNow});
        const y2 = await getYearlyReport({uid, language: lang, year: 2027, now: fixedNow});
        expect(y1.unlocked).toBe(true);
        expect(y1.fromCache).toBe(false);
        expect(y2.fromCache).toBe(true);
        yearlyHeadlines.add(`${lang}:${y1.bestWindowLine}`);
        const yCheck = validateJsonFieldsLanguage(
          {
            bestWindowLine: y1.bestWindowLine,
            roadMonths: y1.roadMonths.map((r) => ({
              monthLabel: r.monthLabel,
              statusLabel: r.statusLabel,
            })),
            kabKyaKarein: y1.kabKyaKarein.map((k) => ({
              monthRange: k.monthRange,
              action: k.action,
              statusLabel: k.statusLabel,
            })),
            biggestShift: y1.biggestShift,
            bestMonthsFor: y1.bestMonthsFor.map((b) => ({
              areaLabel: b.areaLabel,
              months: b.months,
              note: b.note,
            })),
            areaBreakdowns: y1.areaBreakdowns?.map((a) => ({
              areaLabel: a.areaLabel,
              theme: a.theme,
              bestMonths: a.bestMonths,
              bestMonthsReason: a.bestMonthsReason,
              carefulMonths: a.carefulMonths,
              carefulMonthsReason: a.carefulMonthsReason,
              dos: a.dos,
              dont: a.dont,
              keyDateRange: a.keyDateRange,
              keyDateNote: a.keyDateNote,
            })),
            monthByMonth: y1.monthByMonth?.map((m) => ({
              monthLabel: m.monthLabel,
              statusLabel: m.statusLabel,
              focus: m.focus,
              opportunity: m.opportunity,
              caution: m.caution,
            })),
            dashaTransitSection: y1.dashaTransitSection,
            yearPriorities: y1.yearPriorities,
          },
          lang
        );
        expect(
          yCheck.valid,
          `Yearly report (${lang}) failed language check: ${JSON.stringify(yCheck.failedFields)}`
        ).toBe(true);
      }

      expect(dailyHeadlines.size).toBe(3);
      expect(monthlyLabels.size).toBe(3);
      expect(yearlyHeadlines.size).toBe(3);
    });
  });

  describe('4. Render tests across all 3 languages (zero cross-language leaks, zero banned words)', () => {
    const languages: LanguageCode[] = ['en', 'hi', 'hinglish'];
    const fixedNow = new Date('2026-12-20T06:00:00.000Z');

    it('renders Reports hub, Yearly (locked & unlocked), Monthly, Daily, Answer, Paywall, and Pricing page cleanly', async () => {
      for (const lang of languages) {
        const uidLocked = `render-locked-${lang}`;
        const uidUnlocked = `render-unlocked-${lang}`;
        await purchaseBillingItemSimulated({uid: uidUnlocked, itemKey: 'report_yearly', now: fixedNow});

        const [daily, monthly, yearlyLocked, yearlyUnlocked] = await Promise.all([
          getDailyReport({uid: uidLocked, language: lang, now: fixedNow}),
          getMonthlyReport({uid: uidLocked, language: lang, monthOffset: 0, now: fixedNow}),
          getYearlyReport({uid: uidLocked, language: lang, year: 2027, now: fixedNow}),
          getYearlyReport({uid: uidUnlocked, language: lang, year: 2027, now: fixedNow}),
        ]);

        // 1. Reports Hub
        const hubHtml = renderToStaticMarkup(
          React.createElement(
            AppStoreProvider,
            {initialTab: 'reports', initialLanguage: lang},
            React.createElement(ReportsTab, {
              initialView: 'hub',
              initialDaily: daily,
              initialMonthly: monthly,
              initialYearly: yearlyLocked,
            })
          )
        );
        assertStrictSurfaceLanguage(hubHtml, lang, 'Reports hub');

        // 2a. Yearly Report (Locked)
        expect(yearlyLocked.unlocked).toBe(false);
        const yearlyLockedHtml = renderToStaticMarkup(
          React.createElement(
            AppStoreProvider,
            {initialTab: 'reports', initialLanguage: lang},
            React.createElement(ReportsTab, {
              initialView: 'yearly',
              initialYearly: yearlyLocked,
            })
          )
        );
        assertStrictSurfaceLanguage(yearlyLockedHtml, lang, 'Yearly report (locked)');

        // 2b. Yearly Report (Unlocked)
        expect(yearlyUnlocked.unlocked).toBe(true);
        const yearlyUnlockedHtml = renderToStaticMarkup(
          React.createElement(
            AppStoreProvider,
            {initialTab: 'reports', initialLanguage: lang},
            React.createElement(ReportsTab, {
              initialView: 'yearly',
              initialYearly: yearlyUnlocked,
            })
          )
        );
        assertStrictSurfaceLanguage(yearlyUnlockedHtml, lang, 'Yearly report (unlocked)');

        // 3. Monthly Report
        const monthlyHtml = renderToStaticMarkup(
          React.createElement(
            AppStoreProvider,
            {initialTab: 'reports', initialLanguage: lang},
            React.createElement(ReportsTab, {
              initialView: 'monthly',
              initialMonthly: monthly,
            })
          )
        );
        assertStrictSurfaceLanguage(monthlyHtml, lang, 'Monthly report');

        // 4. Daily Report
        const dailyHtml = renderToStaticMarkup(
          React.createElement(
            AppStoreProvider,
            {initialTab: 'reports', initialLanguage: lang},
            React.createElement(ReportsTab, {
              initialView: 'daily',
              initialDaily: daily,
            })
          )
        );
        assertStrictSurfaceLanguage(dailyHtml, lang, 'Daily report');

        // 5. Answer card
        const answerHtml = renderToStaticMarkup(
          React.createElement(
            AppStoreProvider,
            {initialTab: 'ask', initialLanguage: lang},
            React.createElement(AssistantMessageCard, {
              record: buildLocalizedAskRecord(lang),
              language: lang,
              ownerName: 'Aarav',
              isLatestAssistant: true,
              onRate: async () => {},
              onBookGuide: () => {},
              onOpenChart: () => {},
              onOpenPricing: () => {},
              onFreeFollowUp: async () => ({ok: true}),
            })
          )
        );
        assertStrictSurfaceLanguage(answerHtml, lang, 'Answer card');

        // 6a. Paywall (PlansOverlay)
        const plansHtml = renderToStaticMarkup(
          React.createElement(
            AppStoreProvider,
            {initialLanguage: lang},
            React.createElement(PlansOverlay)
          )
        );
        assertStrictSurfaceLanguage(plansHtml, lang, 'Paywall (PlansOverlay)');

        // 6b. Paywall (PricingTestSheet)
        const sheetHtml = renderToStaticMarkup(
          React.createElement(
            AppStoreProvider,
            {initialLanguage: lang},
            React.createElement(PricingTestSheet, {
              overrideActive: {placement: 'detailed_report', openedAt: Date.now()},
              overrideConfig: buildPricingConfig(lang),
            })
          )
        );
        assertStrictSurfaceLanguage(sheetHtml, lang, 'Paywall (PricingTestSheet)');
      }

      // 7. Public Pricing page (exclude explicit /hi language-switcher links in footer)
      const pricingHtml = renderToStaticMarkup(
        React.createElement(PublicPricingPage, {initialPaywallMode: 'live'})
      );
      const pricingWithoutHiLinks = pricingHtml
        .replace(/<a\b[^>]*href="\/hi[^"]*"[\s\S]*?<\/a>/gi, ' ')
        .replace(/हिन्दी\s*\(Hindi\)/g, 'Hindi');
      assertStrictSurfaceLanguage(pricingWithoutHiLinks, 'en', 'Public pricing page');
      expect(pricingHtml).toContain('₹299');
      expect(pricingHtml).toContain('₹599');
      expect(pricingHtml).toContain('12');
      expect(pricingHtml).toContain('40');
    });
  });
});
