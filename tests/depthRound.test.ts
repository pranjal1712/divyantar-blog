import fs from 'node:fs';
import path from 'node:path';
import {describe, it, expect, beforeEach} from 'vitest';
import {
  buildV3Answer,
  resolveAskTopic,
  validateV3LaunchReadiness,
} from '../api/ask/v3Builder.ts';
import {buildElaborateAskBundle} from '../api/ask/elaborateBuilder.ts';
import {
  getPersonalizedSuggestedQuestions,
  resetSuggestedQuestionsCacheForTest,
} from '../api/ask/suggestedQuestions.ts';
import {computeChart} from '../api/chart/engine.ts';
import {computeTwelveMonthAreaWindows} from '../api/compass/rulesEngine.ts';
import {routeAskReadingMethod} from '../api/ask/methodRouter.ts';
import {resetOnboardingMemoryForTest, seedExistingUserForTest} from '../api/onboarding/service.ts';
import {addFamilyMember, resetFamilyMemoryForTest} from '../api/family/service.ts';
import {
  getDailyReport,
  getYearlyReport,
  resetReportsMemoryForTest,
} from '../api/reports/service.ts';
import {purchaseBillingItemSimulated} from '../api/billing/service.ts';
import * as askProfileHelpers from '../src/lib/askProfileHelpers.ts';
import * as homeProfileHelpers from '../src/lib/homeProfileHelpers.ts';
import type {AskChatMessage} from '../src/lib/plainLanguage.ts';
import type {AskV3Answer} from '../src/types/dailyAsk.ts';
import type {ChartResult} from '../src/types/chart.ts';
import type {FirestoreUserProfile} from '../src/types/divtara.ts';

function buildChart(birthDate: string, birthTime: string | null): ChartResult {
  return computeChart({
    birthDate,
    birthTime,
    lat: 19.076,
    lng: 72.8777,
    timeConfidence: birthTime ? 'exact' : 'unknown',
    asOfDate: '2026-12-21',
  });
}

function makeProfile(uid: string, name: string, phone: string): FirestoreUserProfile {
  return {
    uid,
    phone,
    name,
    birthDate: '1991-08-14',
    birthTime: '06:45',
    timeConfidence: 'exact',
    birthPlace: {
      city: 'Mumbai',
      state: 'Maharashtra',
      country: 'India',
      lat: 19.076,
      lng: 72.8777,
      source: 'cities',
    },
    language: 'en',
    consent: {
      isOver18: true,
      acceptedDataUse: true,
      policyVersion: 'v1',
      acceptedAt: '2026-12-21T00:00:00Z',
    },
    onboardingCompleted: true,
    primaryFocus: 'dharma',
    secondaryFocus: 'artha',
    createdAt: '2026-12-21T00:00:00Z',
    updatedAt: '2026-12-21T00:00:00Z',
  };
}

function countV3Words(v3: AskV3Answer): number {
  const parts: string[] = [
    v3.shortAnswer?.lines ?? '',
    ...(v3.realQuestions ?? []).flatMap((rq) => [rq.question, rq.answer]),
    ...(v3.roadAhead ?? []).flatMap((p) => [
      p.phaseName,
      p.dateRange,
      ...(p.doActions?.length ? p.doActions : [p.whatToDo]),
      p.whatToWatch,
      p.chartReason ?? '',
    ]),
    ...(v3.whatChartSays?.factors ?? []).flatMap((f) => [
      f.technicalLine,
      f.plainTranslation,
      f.whyItMatters,
      f.whatThisMeansForYou ?? '',
    ]),
    v3.whatChartSays?.watchOutFactor?.technicalLine ?? '',
    v3.whatChartSays?.watchOutFactor?.plainTranslation ?? '',
    v3.whatChartSays?.watchOutFactor?.whyItMatters ?? '',
    v3.whatChartSays?.watchOutFactor?.whatThisMeansForYou ?? '',
    v3.whatChartSays?.dasha?.plainMeaning ?? '',
    v3.whatChartSays?.whatWouldChangeThisReading || v3.howSure?.whatWouldChangeThisReading || '',
    ...(v3.practicalSteps ?? []).flatMap((s) => [s.action, s.chartReason]),
  ];
  return parts
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean).length;
}

function countSentences(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6).length;
}

describe('Depth Round (A–D) — Failing-First TDD Fixtures', () => {
  beforeEach(() => {
    resetOnboardingMemoryForTest();
    resetFamilyMemoryForTest();
    resetReportsMemoryForTest();
    resetSuggestedQuestionsCacheForTest();
  });

  // A1 & A2: Contextual suggested next questions + validator rejecting generic / past / unlisted suggestions
  it('A1/A2: generates answer-specific suggested next questions (2+ deeper same-topic, max 1 adjacent) and validator rejects generic/past suggestions', () => {
    const now = new Date('2026-12-21T08:00:00Z');
    const chart = buildChart('1991-08-14', '06:45');
    const q = 'Should I switch my job in 2027, or wait for a clearer career opening?';
    const methodRoute = routeAskReadingMethod({question: q, intent: 'general_area', pillar: 'dharma'});
    const resolvedTopic = resolveAskTopic({
      question: q,
      intent: 'general_area',
      area: 'career',
      forProfileId: 'self',
      profileName: 'Ankit',
      isMemberTarget: false,
    });
    const twelveMonthTiming = computeTwelveMonthAreaWindows({chart, pillar: 'dharma', now});

    const v3 = buildV3Answer({
      question: q,
      language: 'en',
      chart,
      timeUnknown: false,
      intent: 'general_area',
      area: 'career',
      pillar: 'dharma',
      methodRoute,
      resolvedTopic,
      rulesEvaluation: null,
      routedPayload: null,
      colorTimeline: [],
      bestDaySlot: null,
      horizon: 'year',
      isMemberTarget: false,
      profileName: 'Ankit',
      now,
      empathyLine: '',
      timingAnswer: '',
      watchOutFor: '',
      practicalStep: '',
      whatToDoSteps: [],
      twelveMonthTiming,
      followUpQuestions: [
        "When is Test's next supportive window for relationships and harmony?",
        "Which career or business sectors fit Test's chart best?",
        'Should I wait until October 2025 to change roles?',
      ],
    });

    const sqs = v3.helpBeMorePrecise?.suggestedNextQuestions ?? [];
    expect(sqs.length).toBe(3);

    const mdLord = chart.dasha.currentMahadasha.lord;
    const adLord = chart.dasha.currentAntardasha.lord;
    const roadRanges = v3.roadAhead.map((p) => p.dateRange);

    for (const sq of sqs) {
      // Must NOT keep generic template or past date
      expect(sq).not.toMatch(/October\s+2025|2025/i);
      expect(sq).not.toMatch(/fit .* chart best|outlook the same for next year|which upcoming phase over the next 6 months matters most/i);
      // Every suggestion MUST cite at least one specific anchor from THIS answer: a roadAhead window, dasha planet, or Sade Sati/Moon sign
      const citesWindow = roadRanges.some((r) => sq.includes(r) || r.split('–').some((part) => part.trim().length >= 6 && sq.includes(part.trim())));
      const citesChartFactor = new RegExp(`\\b(${mdLord}|${adLord}|Sade\\s+Sati|${chart.planets.Moon.sign})\\b`, 'i').test(sq);
      expect(
        citesWindow || citesChartFactor,
        `Suggestion lacks specific window/factor from this answer: "${sq}"`
      ).toBe(true);
    }

    // Validator MUST fail generic templates AND past dates in suggestedNextQuestions
    const poisonedGeneric: AskV3Answer = {
      ...v3,
      helpBeMorePrecise: {
        contextQuestions: v3.helpBeMorePrecise?.contextQuestions ?? [],
        suggestedNextQuestions: [
          "When is Test's next supportive window for relationships and harmony?",
          "Which career or business sectors fit Test's chart best?",
          'Should I wait until October 2025 to switch my job?',
        ],
      },
    };
    const check = validateV3LaunchReadiness(poisonedGeneric, {
      chart,
      resolvedTopic,
      targetLanguage: 'en',
      allowExactDays: false,
      hasConflict: false,
      timeUnknown: false,
      allowedContextText: q,
      refYear: 2026,
      now,
    });
    expect(check.valid).toBe(false);
    expect(check.reasons.some((r) => /generic|specific\s+window|past\s+date/i.test(r))).toBe(true);
  });

  // A3 & D1: Composer suggestion chips above input (no past "October 2025", no career bleed in health thread)
  it('A3/D1: composer suggestion chips derive from latest answer, drop past dates (October 2025), and match thread topic', async () => {
    const resolveComposerSuggestionChips = (
      askProfileHelpers as unknown as {
        resolveComposerSuggestionChips?: (params: {
          messages: AskChatMessage[];
          activeArea: string;
          headerArea: string | null;
          isViewingMember: boolean;
          isViewingCouple: boolean;
          activeMemberFirstName: string | null;
          language: 'en' | 'hi' | 'hinglish';
          prioritizedEmptyPrompts: string[];
          askBankChips: Array<{id: string; text: string}>;
          now?: Date;
        }) => Array<{key: string; text: string; source: 'followup' | 'starter' | 'bank'}>;
      }
    ).resolveComposerSuggestionChips;

    expect(typeof resolveComposerSuggestionChips).toBe('function');

    const healthThread = [
      {id: 'u1', role: 'user', text: "How will my brother's health be? He feels tired often."},
      {
        id: 'a1',
        role: 'assistant',
        text: 'Health reading',
        record: {
          id: 'r1',
          question: "How will my brother's health be? He feels tired often.",
          topic: 'health',
          pillar: 'swasthya',
          answer: {
            lifeArea: 'health',
            v3: {
              version: 'v3',
              form: 'full',
              helpBeMorePrecise: {
                contextQuestions: [],
                suggestedNextQuestions: [
                  'Tiredness Apr–May 2027 tak sudhrega — tab tak kaunsi routine sabse zyada help karegi?',
                  'Saturn–Mercury daur mein Rohan ko kaunse stress triggers avoid karne chahiye?',
                  'Kya work load kam karne se Rohan ki sleep aur stamina Apr–May 2027 tak tez improve hogi?',
                ],
              },
            },
          },
        },
      },
    ] as unknown as AskChatMessage[];

    const chips = resolveComposerSuggestionChips!({
      messages: healthThread,
      activeArea: 'dharma',
      headerArea: 'swasthya',
      isViewingMember: true,
      isViewingCouple: false,
      activeMemberFirstName: 'Rohan',
      language: 'hinglish',
      prioritizedEmptyPrompts: [
        'Should I wait until October 2025 to switch my job?',
        'When is my next career promotion window?',
      ],
      askBankChips: [{id: 'c1', text: 'Should I wait until October 2025 to resign?'}],
      now: new Date('2026-12-21T08:00:00Z'),
    });

    expect(chips.length).toBeGreaterThanOrEqual(2);
    for (const c of chips) {
      expect(c.text).not.toMatch(/October\s+2025|2025/i);
      expect(c.text).not.toMatch(/switch my job|career promotion|resign/i);
    }
    expect(chips[0].text).toContain('Apr–May 2027');

    // Also test empty thread strips past dates like "October 2025"
    const emptyChips = resolveComposerSuggestionChips!({
      messages: [],
      activeArea: 'dharma',
      headerArea: 'dharma',
      isViewingMember: false,
      isViewingCouple: false,
      activeMemberFirstName: null,
      language: 'en',
      prioritizedEmptyPrompts: ['Should I wait until October 2025 to change my job?'],
      askBankChips: [{id: 'c2', text: 'Should I wait until October 2025 to launch my business?'}],
      now: new Date('2026-12-21T08:00:00Z'),
    });
    expect(emptyChips.length).toBeGreaterThanOrEqual(2);
    for (const c of emptyChips) {
      expect(c.text).not.toMatch(/October\s+2025|2025/i);
    }

    // Backend suggestedQuestions service must also strip past dates from Gemini output
    const uid = 'uid_depth_past_chip';
    seedExistingUserForTest(uid, makeProfile(uid, 'Ankit Mittal', '+919820000201'));
    const pack = await getPersonalizedSuggestedQuestions({
      uid,
      area: 'dharma',
      language: 'en',
      now: new Date('2026-12-21T08:00:00Z'),
      geminiCaller: async () => ({
        parsed: {
          questions: [
            'Should I wait until October 2025 to switch my job?',
            'Is March 2024 better for an appraisal discussion?',
            'When is my next strong career window in 2027?',
          ],
        },
        model: 'gemini-3.1-flash-lite',
        inputTokens: 100,
        outputTokens: 60,
      }),
    });
    for (const q of pack.questions) {
      expect(q).not.toMatch(/2024|2025/i);
    }

    // AskTab.tsx must wire resolveComposerSuggestionChips into ask-prompt-rail
    const askTabSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/tabs/AskTab.tsx'), 'utf8');
    expect(askTabSrc).toContain('resolveComposerSuggestionChips');
  });

  // B1: Ask answer depth — realQuestions 2-3 sentences, roadAhead 2 do's + 1 watch-out + chartReason, chart factors whatThisMeansForYou, whatWouldChangeThisReading, 350-550 words
  it('B1: deepens full v3 Ask answers to 350–550 words with rich Real Questions, Road Ahead (2 do + watch + chartReason), Chart Means-For-You, and What Would Change', () => {
    const now = new Date('2026-12-21T08:00:00Z');
    const chart = buildChart('1991-08-14', '06:45');
    const q = 'Should I switch my job in 2027 or hold on for a better role?';
    const methodRoute = routeAskReadingMethod({question: q, intent: 'general_area', pillar: 'dharma'});
    const resolvedTopic = resolveAskTopic({
      question: q,
      intent: 'general_area',
      area: 'career',
      forProfileId: 'self',
      profileName: 'Ankit',
      isMemberTarget: false,
    });
    const twelveMonthTiming = computeTwelveMonthAreaWindows({chart, pillar: 'dharma', now});

    const v3 = buildV3Answer({
      question: q,
      language: 'en',
      chart,
      timeUnknown: false,
      intent: 'general_area',
      area: 'career',
      pillar: 'dharma',
      methodRoute,
      resolvedTopic,
      rulesEvaluation: null,
      routedPayload: null,
      colorTimeline: [],
      bestDaySlot: null,
      horizon: 'year',
      isMemberTarget: false,
      profileName: 'Ankit',
      now,
      empathyLine: '',
      timingAnswer: '',
      watchOutFor: '',
      practicalStep: '',
      whatToDoSteps: [],
      twelveMonthTiming,
      followUpQuestions: [],
    });

    // Real questions: each answer 2–3 sentences
    expect(v3.realQuestions?.length).toBeGreaterThanOrEqual(3);
    for (const rq of v3.realQuestions ?? []) {
      const sentCount = countSentences(rq.answer);
      expect(sentCount, `Real question answer too thin (${sentCount} sentences): "${rq.answer}"`).toBeGreaterThanOrEqual(2);
      expect(sentCount, `Real question answer too long (${sentCount} sentences): "${rq.answer}"`).toBeLessThanOrEqual(4);
    }

    // Road ahead: each phase has 2 concrete doActions, 1 whatToWatch, and a 1-line chartReason
    expect(v3.roadAhead.length).toBeGreaterThanOrEqual(3);
    for (const phase of v3.roadAhead) {
      expect(phase.doActions?.length, `Phase "${phase.phaseName}" missing 2 doActions`).toBe(2);
      expect(phase.whatToWatch.trim().length).toBeGreaterThan(15);
      expect(phase.chartReason?.trim().length ?? 0, `Phase "${phase.phaseName}" missing chartReason`).toBeGreaterThan(15);
    }

    // What chart says: every factor + watchOutFactor has a question-tied whatThisMeansForYou
    for (const f of v3.whatChartSays?.factors ?? []) {
      expect(f.whatThisMeansForYou?.trim().length ?? 0, `Factor "${f.technicalLine}" missing whatThisMeansForYou`).toBeGreaterThan(20);
    }
    expect(v3.whatChartSays?.watchOutFactor?.whatThisMeansForYou?.trim().length ?? 0).toBeGreaterThan(20);

    // "What would change this reading" line present
    const changeLine = v3.whatChartSays?.whatWouldChangeThisReading || v3.howSure?.whatWouldChangeThisReading || '';
    expect(changeLine.trim().length).toBeGreaterThan(25);

    // Practical steps: 3 steps, at least 1 explicitly for this week
    expect(v3.practicalSteps?.length).toBe(3);
    expect(v3.practicalSteps!.some((s) => /\bthis\s+week\b/i.test(s.action))).toBe(true);

    // Word range guide: full answer ~350–550 words (allow narrow buffer 340–600 while aiming squarely inside 350–550)
    const wc = countV3Words(v3);
    expect(wc, `Full answer word count ${wc} outside 350–550 target`).toBeGreaterThanOrEqual(350);
    expect(wc, `Full answer word count ${wc} outside 350–550 target`).toBeLessThanOrEqual(550);

    // Must still pass launch readiness validation cleanly!
    const check = validateV3LaunchReadiness(v3, {
      chart,
      resolvedTopic,
      targetLanguage: 'en',
      allowExactDays: false,
      hasConflict: false,
      timeUnknown: false,
      allowedContextText: q,
      refYear: 2026,
      now,
    });
    expect(check.valid, `Launch readiness failed: ${check.reasons.join('; ')}`).toBe(true);

    // Short-form timing question stays short
    const shortQ = 'Which day this week is best to send my job application?';
    const shortRoute = routeAskReadingMethod({question: shortQ, intent: 'best_day_week', pillar: 'dharma'});
    const shortV3 = buildV3Answer({
      question: shortQ,
      language: 'en',
      chart,
      timeUnknown: false,
      intent: 'best_day_week',
      area: 'career',
      pillar: 'dharma',
      methodRoute: shortRoute,
      rulesEvaluation: null,
      routedPayload: null,
      colorTimeline: [],
      bestDaySlot: 'Tue 22 Dec · 10:30 AM – 12:00 PM',
      horizon: 'this_week',
      isMemberTarget: false,
      profileName: 'Ankit',
      now,
      empathyLine: '',
      timingAnswer: '',
      watchOutFor: '',
      practicalStep: '',
      whatToDoSteps: [],
      twelveMonthTiming,
      followUpQuestions: [],
    });
    expect(shortV3.form).toBe('short');
    expect(countV3Words(shortV3)).toBeLessThan(220);
  });

  // B2 & D2: Health answers have 3 health-specific practical steps (incl. this week) and NEVER show "experienced person / reality check"
  it('B2/D2: removes generic "experienced person reality check" from health answers in both elaborateBuilder and v3Builder', () => {
    const now = new Date('2026-12-21T08:00:00Z');
    const chart = buildChart('1994-06-15', null);
    const q = 'Mere bhai ki health agle kuch mahinon mein kaisi rahegi? Use aksar thakaan rehti hai.';
    const methodRoute = routeAskReadingMethod({question: q, intent: 'general_area', pillar: 'swasthya'});
    const twelveMonthTiming = computeTwelveMonthAreaWindows({chart, pillar: 'swasthya', now});

    const elaborate = buildElaborateAskBundle({
      question: q,
      language: 'hinglish',
      intent: 'general_area',
      area: 'health',
      pillar: 'swasthya',
      methodRoute,
      chart,
      timeUnknown: true,
      routedPayload: null,
      twelveMonthTiming,
      dailyPayload: {
        window: {
          dateRange: twelveMonthTiming.goodWindows[0]?.dateRange || 'Jan 2027 – Mar 2027',
          qualityLabel: 'Good',
          reason: 'Steady recovery stretch',
        },
      } as unknown as Parameters<typeof buildElaborateAskBundle>[0]['dailyPayload'],
      rawGemini: undefined,
      empathyLine: '',
      timingAnswer: '',
      basedOnLine: '',
      practicalStep: '',
      practicalEvidence: null,
      bestDaySlot: null,
      todayIst: '2026-12-21',
      horizon: 'short_term',
      profileMode: 'member',
      profileName: 'Rohan',
    });

    const elaborateStepsText = elaborate.elaborateSections.whatToDoSteps.map((s) => `${s.step} ${s.why}`).join(' ');
    expect(elaborateStepsText).not.toMatch(/experienced\s+person|reality\s+check|अनुभवी\s+व्यक्ति|decision-maker|non-negotiables/i);

    const resolvedTopic = resolveAskTopic({
      question: q,
      intent: 'general_area',
      area: 'health',
      forProfileId: 'mem_rohan',
      profileName: 'Rohan',
      isMemberTarget: true,
      relation: 'brother',
    });

    const v3 = buildV3Answer({
      question: q,
      language: 'hinglish',
      chart,
      timeUnknown: true,
      intent: 'general_area',
      area: 'health',
      pillar: 'swasthya',
      methodRoute,
      resolvedTopic,
      rulesEvaluation: null,
      routedPayload: null,
      colorTimeline: [],
      bestDaySlot: null,
      horizon: 'short_term',
      isMemberTarget: true,
      profileName: 'Rohan',
      relation: 'brother',
      now,
      empathyLine: '',
      timingAnswer: '',
      watchOutFor: '',
      practicalStep: '',
      whatToDoSteps: [
        {
          step: 'Is hafte kisi ek experienced person ke saath reality check karein.',
          why: 'Chart timing ke saath grounded feedback decision ko safe banata hai.',
        },
      ],
      twelveMonthTiming,
      followUpQuestions: [],
    });

    expect(v3.practicalSteps?.length).toBe(3);
    const v3StepsText = (v3.practicalSteps ?? []).map((s) => `${s.action} ${s.chartReason}`).join(' ');
    expect(v3StepsText).not.toMatch(/experienced\s+person|reality\s+check|अनुभवी\s+व्यक्ति|non-negotiables/i);
    expect(v3.practicalSteps!.some((s) => /\bis\s+hafte\b/i.test(s.action))).toBe(true);
  });

  // C: Deep Annual (Yearly) Report — 8 areas, 12 months, dasha/transit section, 3 priorities, shared timeline alignment
  it('C: generates detailed Annual Report with all 8 areas matching shared 12-month timeline, 12 month entries, dasha/transit section, and 3 priorities', async () => {
    const uid = 'uid_depth_yearly';
    const now = new Date('2026-12-21T08:00:00Z');
    seedExistingUserForTest(uid, makeProfile(uid, 'Ankit Mittal', '+919820000202'));

    await purchaseBillingItemSimulated({uid, itemKey: 'report_yearly', now});
    const report = await getYearlyReport({
      uid,
      profileId: 'self',
      year: 2027,
      language: 'en',
      now,
    });

    // Must use first name only, never full name "Ankit Mittal"
    expect(report.profileName).toBe('Ankit');
    expect(JSON.stringify(report)).not.toContain('Ankit Mittal');

    // All 8 areas present
    const expectedAreas = [
      'career',
      'money',
      'relationships',
      'health',
      'family',
      'home_property',
      'learning',
      'spiritual',
    ];
    expect(report.areaBreakdowns?.length).toBe(8);
    expect(report.areaBreakdowns!.map((a) => a.areaKey)).toEqual(expectedAreas);

    const chart = buildChart('1991-08-14', '06:45');
    const timelineAnchor = new Date(Date.UTC(2027, 0, 1, 6, 30, 0));

    for (const area of report.areaBreakdowns!) {
      expect(countSentences(area.theme), `Area ${area.areaKey} theme needs 2 sentences`).toBeGreaterThanOrEqual(2);
      expect(area.bestMonths.trim().length).toBeGreaterThan(3);
      expect(area.bestMonthsReason.trim().length).toBeGreaterThan(15);
      expect(area.carefulMonths.trim().length).toBeGreaterThan(3);
      expect(area.carefulMonthsReason.trim().length).toBeGreaterThan(15);
      expect(area.dos.length).toBe(2);
      expect(area.dont.trim().length).toBeGreaterThan(12);
      expect(area.keyDateRange.trim().length).toBeGreaterThan(3);
      expect(area.keyDateNote.trim().length).toBeGreaterThan(10);

      // Consistent with shared 12-month timeline
      const shared = computeTwelveMonthAreaWindows({chart, pillar: area.pillar, now: timelineAnchor});
      const sharedBest = shared.goodWindows[0] ?? shared.windows.find((w) => w.qualityLabel === 'Good') ?? null;
      if (sharedBest) {
        expect(area.bestMonths).toBe(sharedBest.dateRange);
      }
    }

    // 12 month-by-month entries
    expect(report.monthByMonth?.length).toBe(12);
    for (let i = 0; i < 12; i++) {
      const m = report.monthByMonth![i];
      expect(m.monthIndex).toBe(i);
      expect(m.focus.trim().length).toBeGreaterThan(10);
      expect(m.opportunity.trim().length).toBeGreaterThan(10);
      expect(m.caution.trim().length).toBeGreaterThan(10);
    }

    // Dasha/transit section
    expect(report.dashaTransitSection).toBeTruthy();
    expect(report.dashaTransitSection!.mainPeriod.lord).toBe(chart.dasha.currentMahadasha.lord);
    expect(report.dashaTransitSection!.subPeriod.lord).toBe(chart.dasha.currentAntardasha.lord);
    expect(report.dashaTransitSection!.mainPeriod.plainNote.length).toBeGreaterThan(20);
    expect(report.dashaTransitSection!.subPeriod.plainNote.length).toBeGreaterThan(20);
    expect(report.dashaTransitSection!.changesDuringYear.length).toBeGreaterThanOrEqual(1);
    expect(report.dashaTransitSection!.summary.length).toBeGreaterThan(30);

    // Closing "Your 3 priorities for the year"
    expect(report.yearPriorities?.length).toBe(3);
    for (const p of report.yearPriorities!) {
      expect(p.trim().length).toBeGreaterThan(15);
    }
  });

  // D3: First name only everywhere user-facing
  it('D3: uses first name only (never full surname "Ankit Mittal") in Home greeting, Daily headline, and member displayName', async () => {
    const uid = 'uid_depth_firstname';
    const now = new Date('2026-12-21T08:00:00Z');
    seedExistingUserForTest(uid, makeProfile(uid, 'Ankit Mittal', '+919820000203'));

    let capturedPrompt = '';
    const daily = await getDailyReport({
      uid,
      profileId: 'self',
      language: 'en',
      now,
      headlineCaller: async (prompt) => {
        capturedPrompt = prompt;
        return {
          headline: 'Ankit Mittal, with the Moon in Revati, move one work priority forward today.',
          model: 'gemini-3.1-flash-lite',
        };
      },
    });

    expect(capturedPrompt).not.toContain('Ankit Mittal');
    expect(daily.profileName).toBe('Ankit');
    expect(daily.headline).not.toContain('Ankit Mittal');
    expect(daily.headline).toContain('Ankit');

    // Member with full name also displays first name only in resolveSelectedProfileView
    const added = await addFamilyMember({
      uid,
      name: 'Rohan Mittal',
      relation: 'sibling',
      birthDate: '1994-06-15',
      birthTime: null,
      timeConfidence: 'unknown',
      birthPlace: {
        city: 'Mumbai',
        state: 'Maharashtra',
        country: 'India',
        lat: 19.076,
        lng: 72.8777,
        source: 'cities',
      },
      consent: true,
    });

    const view = homeProfileHelpers.resolveSelectedProfileView({
      selectedProfileId: added.member.id,
      language: 'en',
      ownerName: 'Ankit Mittal',
      ownerChart: null,
      ownerTimeConfidence: 'exact',
      ownerTob: '06:45',
      familyMembers: [added.member],
    });
    expect(view.displayName).toBe('Rohan');
    expect(view.kundliTitle).not.toContain('Mittal');
  });
});
