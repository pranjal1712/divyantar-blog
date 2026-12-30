import fs from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {computeChart} from '../api/chart/engine.ts';
import {computeTwelveMonthAreaWindows} from '../api/compass/rulesEngine.ts';
import {routeAskReadingMethod} from '../api/ask/methodRouter.ts';
import {
  buildV3Answer,
  buildEngineOnlyFallbackAstro,
  resolveAskTopic,
  validateV3LaunchReadiness,
  stripInventedPersonalFacts,
} from '../api/ask/v3Builder.ts';
import {
  computeDailyPanchangWindows,
  intervalsOverlap,
  resolveNonOverlappingBestWindow,
} from '../src/lib/panchangTimings.ts';
import {getUiStrings} from '../src/lib/i18n.ts';
import {submitAskQuestion, resetAsksMemoryForTest} from '../api/ask/service.ts';
import {seedExistingUserForTest} from '../api/onboarding/service.ts';
import type {AskV3Answer} from '../src/types/dailyAsk.ts';

const NOW = new Date('2026-12-20T15:00:00Z'); // Sun 20 Dec 2026, 20:30 IST

function buildSample1MemberHealth() {
  const chart = computeChart({
    birthDate: '1994-08-19',
    birthTime: null,
    timeConfidence: 'unknown',
    lat: 19.076,
    lng: 72.8777,
    asOfDate: '2026-12-20',
  });
  const q =
    'My brother Rohan has been feeling very low energy and poor sleep lately. How does his health look over the next few months?';
  const timing = computeTwelveMonthAreaWindows({chart, pillar: 'swasthya', now: NOW});
  const topic = resolveAskTopic({
    question: q,
    intent: 'general_area',
    area: 'health',
    forProfileId: 'member-rohan',
    profileName: 'Rohan',
    isMemberTarget: true,
    relation: 'sibling',
  });
  const route = routeAskReadingMethod({
    question: q,
    intent: 'general_area',
    pillar: 'swasthya',
    isMemberTarget: true,
  });
  const fb = buildEngineOnlyFallbackAstro({
    question: q,
    language: 'en',
    chart,
    timeUnknown: true,
    area: 'health',
    pillar: 'swasthya',
    rulesEvaluation: null,
    routedPayload: null,
    twelveMonthTiming: timing,
    bestDaySlot: null,
    horizon: 'year',
    profileName: 'Rohan',
    isMemberTarget: true,
    validFactIds: ['F1'],
  });
  const ans = buildV3Answer({
    question: q,
    language: 'en',
    intent: 'general_area',
    area: 'health',
    pillar: 'swasthya',
    methodRoute: route,
    chart,
    timeUnknown: true,
    rulesEvaluation: null,
    routedPayload: null,
    twelveMonthTiming: timing,
    colorTimeline: [],
    empathyLine: fb.empathyLine,
    timingAnswer: fb.timingAnswer,
    practicalStep: fb.rawElaborate.whatToDoSteps[0]?.step || '',
    watchOutFor: fb.rawElaborate.watchOutFor,
    whatToDoSteps: fb.rawElaborate.whatToDoSteps,
    followUpQuestions: [],
    horizon: 'year',
    bestDaySlot: null,
    profileName: 'Rohan',
    isMemberTarget: true,
    relation: 'sibling',
    resolvedTopic: topic,
    now: NOW,
  });
  return {chart, q, timing, topic, ans};
}

function buildSampleCareer(lang: 'en' | 'hinglish') {
  const chart = computeChart({
    birthDate: '1991-03-14',
    birthTime: '08:45',
    timeConfidence: 'exact',
    lat: 28.6139,
    lng: 77.209,
    asOfDate: '2026-12-20',
  });
  const q =
    lang === 'hinglish'
      ? 'Kya mujhe agle 6 mahine mein job switch karna chahiye?'
      : 'Should I switch my job in next 6 months?';
  const timing = computeTwelveMonthAreaWindows({chart, pillar: 'dharma', now: NOW});
  const topic = resolveAskTopic({
    question: q,
    intent: 'general_area',
    area: 'career',
    forProfileId: 'self',
    profileName: 'Aarav',
    isMemberTarget: false,
  });
  const route = routeAskReadingMethod({
    question: q,
    intent: 'general_area',
    pillar: 'dharma',
    isMemberTarget: false,
  });
  const fb = buildEngineOnlyFallbackAstro({
    question: q,
    language: lang,
    chart,
    timeUnknown: false,
    area: 'career',
    pillar: 'dharma',
    rulesEvaluation: null,
    routedPayload: null,
    twelveMonthTiming: timing,
    bestDaySlot: null,
    horizon: 'year',
    profileName: 'Aarav',
    isMemberTarget: false,
    validFactIds: ['F1'],
  });
  const ans = buildV3Answer({
    question: q,
    language: lang,
    intent: 'general_area',
    area: 'career',
    pillar: 'dharma',
    methodRoute: route,
    chart,
    timeUnknown: false,
    rulesEvaluation: null,
    routedPayload: null,
    twelveMonthTiming: timing,
    colorTimeline: [],
    empathyLine: fb.empathyLine,
    timingAnswer: fb.timingAnswer,
    practicalStep: fb.rawElaborate.whatToDoSteps[0]?.step || '',
    watchOutFor: fb.rawElaborate.watchOutFor,
    whatToDoSteps: fb.rawElaborate.whatToDoSteps,
    followUpQuestions: [],
    horizon: 'year',
    bestDaySlot: null,
    profileName: 'Aarav',
    isMemberTarget: false,
    resolvedTopic: topic,
    now: NOW,
  });
  return {chart, q, timing, topic, ans};
}

function buildSample3WhichDayThisWeek() {
  const chart = computeChart({
    birthDate: '1992-07-09',
    birthTime: '14:15',
    timeConfidence: 'exact',
    lat: 12.9716,
    lng: 77.5946,
    asOfDate: '2026-12-20',
  });
  const q = 'Which day this week is best to send an important work proposal?';
  const timing = computeTwelveMonthAreaWindows({chart, pillar: 'dharma', now: NOW});
  const topic = resolveAskTopic({
    question: q,
    intent: 'best_day_week',
    area: 'career',
    forProfileId: 'self',
    profileName: 'Meera',
    isMemberTarget: false,
  });
  const route = routeAskReadingMethod({
    question: q,
    intent: 'best_day_week',
    pillar: 'dharma',
    isMemberTarget: false,
  });
  const wedDate = new Date('2026-12-23T06:30:00Z');
  const resolved = resolveNonOverlappingBestWindow({
    date: wedDate,
    location: {lat: 12.9716, lng: 77.5946},
    preferredSlots: ['10:00 AM – 11:30 AM', '02:00 PM – 03:30 PM'],
    formatStyle: 'spaced',
  });
  const bestDayLabel = `Wed 23 Dec · ${resolved?.label ?? '02:00 PM – 03:30 PM'}`;
  const fb = buildEngineOnlyFallbackAstro({
    question: q,
    language: 'en',
    chart,
    timeUnknown: false,
    area: 'career',
    pillar: 'dharma',
    rulesEvaluation: null,
    routedPayload: null,
    twelveMonthTiming: timing,
    bestDaySlot: bestDayLabel,
    horizon: 'this_week',
    profileName: 'Meera',
    isMemberTarget: false,
    validFactIds: ['F1'],
  });
  const ans = buildV3Answer({
    question: q,
    language: 'en',
    intent: 'best_day_week',
    area: 'career',
    pillar: 'dharma',
    methodRoute: route,
    chart,
    timeUnknown: false,
    rulesEvaluation: null,
    routedPayload: null,
    twelveMonthTiming: timing,
    colorTimeline: [],
    empathyLine: fb.empathyLine,
    timingAnswer: fb.timingAnswer,
    practicalStep: fb.rawElaborate.whatToDoSteps[0]?.step || '',
    watchOutFor: fb.rawElaborate.watchOutFor,
    whatToDoSteps: fb.rawElaborate.whatToDoSteps,
    followUpQuestions: [],
    horizon: 'this_week',
    bestDaySlot: bestDayLabel,
    profileName: 'Meera',
    isMemberTarget: false,
    resolvedTopic: topic,
    now: NOW,
  });
  return {chart, q, timing, topic, ans, resolved};
}

describe('Launch-Fix Round 2 TDD Fixtures (Items 1–13)', () => {
  it('1) Prep-after-good copy: phases after best window use post-move follow-through copy (no resume/exploratory/benchmark prep verbs)', () => {
    const PREP_AFTER_GOOD_RE =
      /\b(?:resume|map\s+target\s+companies|exploratory|benchmark|start\s+outreach|update\s+karein|exploratory\s+calls|jab\s+tak\s+interviews\s+serious|skill\s+gap\s+close)\b/i;

    for (const lang of ['en', 'hinglish'] as const) {
      const {ans, chart, q, timing, topic} = buildSampleCareer(lang);
      const firstGoodIdx = ans.roadAhead.findIndex((p) => p.status === 'good');
      expect(firstGoodIdx).toBeGreaterThanOrEqual(0);
      const postGoodPhases = ans.roadAhead.slice(firstGoodIdx + 1);
      for (const p of postGoodPhases) {
        expect(`${p.phaseName} ${p.whatToDo} ${p.whatToWatch}`).not.toMatch(PREP_AFTER_GOOD_RE);
      }

      // Negative fixture: validator MUST FAIL if post-good phase contains prep verbs even with a relabeled phaseName
      const broken: AskV3Answer = JSON.parse(JSON.stringify(ans));
      if (broken.roadAhead.length > firstGoodIdx + 1) {
        broken.roadAhead[firstGoodIdx + 1].phaseName = 'Follow-through & steady rhythm';
        broken.roadAhead[firstGoodIdx + 1].whatToDo =
          'Tighten your resume with concrete metrics, map target companies, and reconnect with five trusted industry contacts.';
        const check = validateV3LaunchReadiness(broken, {
          chart,
          resolvedTopic: topic,
          targetLanguage: lang,
          allowExactDays: false,
          hasConflict: false,
          timeUnknown: false,
          allowedContextText: q,
          sharedBestWindow: timing.goodWindows[0]?.dateRange ?? null,
          refYear: 2026,
        });
        expect(check.valid).toBe(false);
      }
    }
  });

  it('2) No invented situation / presupposed interviews, offers, or resignation without user context', () => {
    const PRESUPPOSED_RE =
      /\b(?:schedule\s+final\s+interviews|target\s+final-round\s+interviews|lock\s+in\s+written\s+offer\s+terms|negotiate\s+role\s+scope\s+and\s+compensation|before\s+resigning|without\s+a\s+written\s+appointment\s+letter|burning\s+bridges\s+during\s+handover|rushing\s+an\s+exit|final\s+interviews\s+schedule\s+karein|salary\s+negotiate\s+karein)\b/i;

    for (const lang of ['en', 'hinglish'] as const) {
      const {ans, chart, q, timing, topic} = buildSampleCareer(lang);
      const allText = JSON.stringify(ans);
      expect(allText).not.toMatch(PRESUPPOSED_RE);

      // stripInventedPersonalFacts catches presupposed interview/offer/resignation verbs
      const stripped = stripInventedPersonalFacts(
        'Schedule final interviews and lock in written offer terms before resigning.',
        'Should I switch my job in next 6 months?'
      );
      expect(stripped.strippedFacts.length).toBeGreaterThan(0);

      // Negative fixture: validator MUST FAIL on presupposed situation
      const broken: AskV3Answer = JSON.parse(JSON.stringify(ans));
      broken.roadAhead[0].whatToDo =
        'Schedule final interviews, negotiate compensation, and lock in written offer terms before resigning.';
      const check = validateV3LaunchReadiness(broken, {
        chart,
        resolvedTopic: topic,
        targetLanguage: lang,
        allowExactDays: false,
        hasConflict: false,
        timeUnknown: false,
        allowedContextText: q,
        sharedBestWindow: timing.goodWindows[0]?.dateRange ?? null,
        refYear: 2026,
      });
      expect(check.valid).toBe(false);
    }
  });

  it('3) Day-of-week timing question gets true short form: best day & slot, reason, caution, and NO 12-month job-switch roadAhead', () => {
    const {ans, chart, q, topic} = buildSample3WhichDayThisWeek();
    expect(ans.form).toBe('short');
    expect(ans.roadAhead).toEqual([]);
    const allText = JSON.stringify(ans);
    expect(allText).not.toMatch(/active\s+switch\s+window|before\s+resigning|resume|final\s+interviews/i);
    expect(ans.shortAnswer.lines).toMatch(/Wed\s+23\s+Dec/i);

    // Negative fixture: validator MUST FAIL if a day-of-week question includes a 12-month job-switch roadAhead
    const broken: AskV3Answer = {
      ...ans,
      roadAhead: [
        {
          phaseName: 'Active switch window',
          dateRange: 'Dec 2026 – Feb 2027',
          whatToDo: 'Negotiate role scope before resigning.',
          whatToWatch: 'Do not rush.',
          status: 'good',
        },
      ],
    };
    const check = validateV3LaunchReadiness(broken, {
      chart,
      resolvedTopic: topic,
      targetLanguage: 'en',
      allowExactDays: true,
      hasConflict: false,
      timeUnknown: false,
      allowedContextText: q,
      sharedBestWindow: null,
      refYear: 2026,
    });
    expect(check.valid).toBe(false);
  });

  it('4) Health/member answers use immediate health steps, member pronouns, and topic-specific planet meanings (never career/generic copy)', () => {
    const {ans, chart, q, timing, topic} = buildSample1MemberHealth();
    const stepsText = (ans.practicalSteps ?? []).map((s) => `${s.action} ${s.chartReason}`).join(' ');
    expect(stepsText).not.toMatch(/put\s+your\s+key\s+options|non-negotiables|anchor\s+the\s+main\s+conversation/i);
    expect(stepsText).not.toMatch(/\byour\b/i);
    // Health steps must be immediate ("this week" / "now"), never deferring healthcare to Aug–Sep 2027
    expect(stepsText).toMatch(/this\s+week|today|right\s+now|tonight|promptly/i);
    expect(stepsText).not.toMatch(/Aug[–-]Sep\s+2027/i);

    // Planet meanings in Section 3 must be health-relevant, never pasted career/wealth significations
    const factorsText = [
      ...(ans.whatChartSays?.factors ?? []).flatMap((f) => [f.plainTranslation, f.whyItMatters]),
      ans.whatChartSays?.dasha.plainMeaning ?? '',
    ].join(' ');
    expect(factorsText).not.toMatch(/ambition,\s+unconventional\s+turns|value\s+creation|partnerships,\s+comfort/i);

    // Negative fixture: validator MUST FAIL if health answer has career steps or pasted ambition/value-creation planet copy
    const broken: AskV3Answer = JSON.parse(JSON.stringify(ans));
    broken.practicalSteps = [
      {
        chartReason: "Rohan's Rahu–Venus period rewards concrete, steady action.",
        action: 'Put your key options, constraints, and non-negotiables on one page this week.',
      },
    ];
    broken.whatChartSays!.factors[1].whyItMatters =
      "Rohan's Rahu Mahadasha supports steadying Rohan's health through ambition, unconventional turns, and rapid change.";
    const check = validateV3LaunchReadiness(broken, {
      chart,
      resolvedTopic: topic,
      targetLanguage: 'en',
      allowExactDays: false,
      hasConflict: false,
      timeUnknown: true,
      allowedContextText: q,
      sharedBestWindow: timing.goodWindows[0]?.dateRange ?? null,
      refYear: 2026,
    });
    expect(check.valid).toBe(false);
  });

  it('5) Active dasha shows its OWN end date (not a future best window) and notes next sub-period when best window is after current AD', () => {
    const {ans, chart, q, timing, topic} = buildSample1MemberHealth();
    // Rohan's Rahu-Venus AD ends May 2027, while best window is Aug-Sep 2027
    expect(ans.shortAnswer.lines).not.toMatch(/Rahu[–-]Venus\s+period\s*\(\s*Aug/i);
    expect(ans.shortAnswer.lines).toMatch(/May\s+2027/i);
    expect(ans.shortAnswer.lines).toMatch(/next\s+sub-period|sub-period\s+begins|after\s+May\s+2027/i);

    const {ans: hAns} = buildSampleCareer('hinglish');
    expect(hAns.shortAnswer.lines).not.toMatch(/Jupiter[–-]Rahu\s+dasha\s*\(\s*Jan\s+2027\s*\)/i);

    // Negative fixture: validator MUST FAIL on "active Rahu–Venus period (Aug–Sep 2027)" when AD ends May 2027
    const broken: AskV3Answer = JSON.parse(JSON.stringify(ans));
    broken.shortAnswer.lines =
      'For Rohan, the active Rahu–Venus period (Aug–Sep 2027) and Capricorn Moon favour steady routines.';
    const check = validateV3LaunchReadiness(broken, {
      chart,
      resolvedTopic: topic,
      targetLanguage: 'en',
      allowExactDays: false,
      hasConflict: false,
      timeUnknown: true,
      allowedContextText: q,
      sharedBestWindow: timing.goodWindows[0]?.dateRange ?? null,
      refYear: 2026,
    });
    expect(check.valid).toBe(false);
  });

  it('6) No cross-section sentence duplication (realQuestions[0] must NOT repeat shortAnswer >=80%)', () => {
    for (const sample of [buildSample1MemberHealth(), buildSampleCareer('en'), buildSampleCareer('hinglish')]) {
      const {ans, chart, q, timing, topic} = sample;
      const rq0 = ans.realQuestions?.[0]?.answer ?? '';
      expect(rq0.trim()).not.toBe(ans.shortAnswer.lines.trim());

      // Negative fixture: validator MUST FAIL if realQuestions[0] copies shortAnswer
      const broken: AskV3Answer = JSON.parse(JSON.stringify(ans));
      broken.realQuestions![0].answer = broken.shortAnswer.lines;
      const check = validateV3LaunchReadiness(broken, {
        chart,
        resolvedTopic: topic,
        targetLanguage: q.includes('Kya') ? 'hinglish' : 'en',
        allowExactDays: false,
        hasConflict: false,
        timeUnknown: q.includes('Rohan'),
        allowedContextText: q,
        sharedBestWindow: timing.goodWindows[0]?.dateRange ?? null,
        refYear: 2026,
      });
      expect(check.valid).toBe(false);
    }
  });

  it('7) Short Answer is direct (no generic "points to steady, step-by-step progress on this question" filler)', () => {
    const FILLER_RE =
      /points\s+to\s+steady,\s+step-by-step\s+progress\s+on\s+this\s+question|is\s+sawaal\s+mein\s+balanced\s+aur\s+step-by-step\s+progress\s+ka\s+signal/i;

    for (const sample of [
      buildSample1MemberHealth(),
      buildSampleCareer('en'),
      buildSampleCareer('hinglish'),
      buildSample3WhichDayThisWeek(),
    ]) {
      expect(sample.ans.shortAnswer.lines).not.toMatch(FILLER_RE);
    }

    // Negative fixture: validator MUST FAIL on generic filler shortAnswer
    const {ans, chart, q, timing, topic} = buildSampleCareer('en');
    const broken: AskV3Answer = JSON.parse(JSON.stringify(ans));
    broken.shortAnswer.lines =
      'The active Jupiter–Rahu period (through May 2027) and Aquarius Moon points to steady, step-by-step progress on this question.';
    const check = validateV3LaunchReadiness(broken, {
      chart,
      resolvedTopic: topic,
      targetLanguage: 'en',
      allowExactDays: false,
      hasConflict: false,
      timeUnknown: false,
      allowedContextText: q,
      sharedBestWindow: timing.goodWindows[0]?.dateRange ?? null,
      refYear: 2026,
    });
    expect(check.valid).toBe(false);
  });

  it('8) No awkward "career and work house" phrase and no excessive member name repetition in one factor', () => {
    const areaEngineSrc = fs.readFileSync(path.resolve('api/ask/areaEngine.ts'), 'utf8');
    expect(areaEngineSrc).not.toContain('Your ${rule.plainLabel} house');

    const {ans} = buildSample1MemberHealth();
    for (const f of ans.whatChartSays?.factors ?? []) {
      const factorText = `${f.plainTranslation} ${f.whyItMatters}`;
      const rohanCount = (factorText.match(/\bRohan(?:'s)?\b/g) ?? []).length;
      expect(rohanCount).toBeLessThanOrEqual(2);
    }
  });

  it('9) No raw ISO dates (YYYY-MM-DD) anywhere user-facing in AskV3Answer or AskTab dasha renderer', () => {
    const {ans, chart, q, timing, topic} = buildSample1MemberHealth();
    expect(JSON.stringify(ans)).not.toMatch(/\b\d{4}-\d{2}-\d{2}\b/);

    // Negative fixture: validator MUST FAIL if raw ISO date appears in dasha
    const broken: AskV3Answer = JSON.parse(JSON.stringify(ans));
    broken.whatChartSays!.dasha.startDate = '2024-05-22';
    broken.whatChartSays!.dasha.endDate = '2027-05-23';
    const check = validateV3LaunchReadiness(broken, {
      chart,
      resolvedTopic: topic,
      targetLanguage: 'en',
      allowExactDays: false,
      hasConflict: false,
      timeUnknown: true,
      allowedContextText: q,
      sharedBestWindow: timing.goodWindows[0]?.dateRange ?? null,
      refYear: 2026,
    });
    expect(check.valid).toBe(false);
  });

  it('10) Gulika overlap: Wed 23 Dec 2026 Bengaluru best window has 0 overlap with Rahu kaal, Yamaganda, and Gulika', () => {
    const wedDate = new Date('2026-12-23T06:30:00Z');
    const loc = {lat: 12.9716, lng: 77.5946};
    const panchang = computeDailyPanchangWindows(wedDate, loc);
    const resolved = resolveNonOverlappingBestWindow({
      date: wedDate,
      location: loc,
      panchang,
      preferredSlots: ['10:00 AM – 11:30 AM', '02:00 PM – 03:30 PM'],
      formatStyle: 'spaced',
    });
    expect(resolved).not.toBeNull();
    expect(intervalsOverlap(resolved!.interval, panchang.rahuKaal)).toBe(false);
    expect(intervalsOverlap(resolved!.interval, panchang.yamaganda)).toBe(false);
    expect(intervalsOverlap(resolved!.interval, panchang.gulika)).toBe(false);
  });

  it('11) Date chip on Sun 20 Dec 2026 at 20:30 IST never shows "21 Dec" on a 6-month career question', async () => {
    resetAsksMemoryForTest();
    const uid = 'round2_ist_chip_user';
    seedExistingUserForTest(uid, {
      uid,
      phone: '+919876500111',
      name: 'Aarav',
      birthDate: '1991-03-14',
      birthTime: '08:45',
      timeConfidence: 'exact',
      birthPlace: {
        city: 'New Delhi',
        state: 'Delhi',
        country: 'India',
        lat: 28.6139,
        lng: 77.209,
        source: 'cities',
      },
      language: 'en',
      consent: {
        isOver18: true,
        acceptedDataUse: true,
        policyVersion: '1.0',
        acceptedAt: NOW.toISOString(),
      },
      onboardingCompleted: true,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });

    const res = await submitAskQuestion(
      {
        uid,
        question: 'Should I switch my job in next 6 months?',
        situation: 'career',
        language: 'en',
        now: NOW, // Sun 20 Dec 2026 20:30 IST
      },
      {
        geminiAstroCaller: async () => ({parsed: null, model: 'gemini-3.1-flash-lite', lastError: 'fallback'}),
        claudePracticalCaller: async () => ({parsed: null, model: 'gemini-3.1-flash-lite', lastError: 'fallback'}),
        geminiFastCaller: async () => ({parsed: null, model: 'gemini-3.1-flash-lite'}),
        claudeFastCaller: async () => ({parsed: null, model: 'gemini-3.1-flash-lite'}),
      }
    );

    expect(res.ask?.dateIst).toBe('2026-12-20');
    const chipRange = res.ask?.answer?.miniTimingStrip?.windowRange ?? '';
    expect(chipRange).not.toMatch(/\b21\s+Dec\b/i);
  });

  it('12) Hinglish & Hindi v3 section labels live in i18n dictionary and are used by AskTab (no English leaks)', () => {
    const hinglish = getUiStrings('hinglish');
    const hi = getUiStrings('hi');
    const en = getUiStrings('en');

    // Every v3 section & sub-label must exist in i18n
    expect(en.askV3WhyItMatters).toBeTruthy();
    expect(hinglish.askV3WhyItMatters).toBeTruthy();
    expect(hinglish.askV3WhyItMatters).not.toMatch(/^Why it matters$/i);
    expect(hinglish.askV3HelpBeMorePrecise).not.toMatch(/Help Us Be More Precise/i);
    expect(hinglish.askV3Milestones).not.toMatch(/Milestones to Check/i);
    expect(hinglish.askV3HowSure).not.toMatch(/How Sure Is This/i);
    expect(hinglish.askV3WhatsApproximate).not.toMatch(/What's approximate/i);
    expect(hi.askV3WhyItMatters).toMatch(/[\u0900-\u097F]/);
    expect(hi.askV3WhatsApproximate).toMatch(/[\u0900-\u097F]/);

    const askTabSrc = fs.readFileSync(path.resolve('src/components/tabs/AskTab.tsx'), 'utf8');
    expect(askTabSrc).toContain('askV3HelpBeMorePrecise');
    expect(askTabSrc).toContain('askV3Milestones');
    expect(askTabSrc).toContain('askV3HowSure');
    expect(askTabSrc).toContain('askV3WhyItMatters');
    expect(askTabSrc).toContain('askV3WhatsApproximate');
  });
});
