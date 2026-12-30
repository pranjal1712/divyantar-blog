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
import {resolveNonOverlappingBestWindow} from '../src/lib/panchangTimings.ts';
import {getDailyReport} from '../api/reports/service.ts';
import {seedExistingUserForTest} from '../api/onboarding/service.ts';
import type {AskV3Answer} from '../src/types/dailyAsk.ts';
import type {LanguageCode} from '../src/types/divtara.ts';

const NOW = new Date('2026-12-20T15:00:00Z'); // Sun 20 Dec 2026

function buildCareerAnswer(
  lang: LanguageCode,
  overrides?: {watchOutFor?: string}
) {
  const chart = computeChart({
    birthDate: '1991-03-14',
    birthTime: '08:45',
    timeConfidence: 'exact',
    lat: 28.6139,
    lng: 77.209,
    asOfDate: '2026-12-20',
  });
  const q =
    lang === 'hi'
      ? 'क्या मुझे अगले 6 महीनों में नौकरी बदलनी चाहिए?'
      : lang === 'hinglish'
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
    watchOutFor: overrides?.watchOutFor ?? fb.rawElaborate.watchOutFor,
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

function buildRohanMemberHealth() {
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

function buildShortTimingAnswer(lang: LanguageCode) {
  const chart = computeChart({
    birthDate: '1992-07-09',
    birthTime: '14:15',
    timeConfidence: 'exact',
    lat: 12.9716,
    lng: 77.5946,
    asOfDate: '2026-12-20',
  });
  const q =
    lang === 'hi'
      ? 'इस सप्ताह एक महत्वपूर्ण वर्क प्रपोज़ल भेजने के लिए सबसे अच्छा दिन कौन सा है?'
      : lang === 'hinglish'
        ? 'Is hafte ek important work proposal bhejne ke liye sabse achha din kaunsa hai?'
        : 'Which day this week is best to send an important work proposal?';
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
    status: 'good',
    formatStyle: 'spaced',
  });
  const bestDaySlot = `Wed 23 Dec · ${resolved?.label ?? '10:30 AM – 12:00 PM'}`;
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
    bestDaySlot,
    horizon: 'this_week',
    profileName: 'Meera',
    isMemberTarget: false,
    validFactIds: ['F1'],
  });
  const ans = buildV3Answer({
    question: q,
    language: lang,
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
    bestDaySlot,
    profileName: 'Meera',
    isMemberTarget: false,
    resolvedTopic: topic,
    now: NOW,
  });
  return {chart, q, topic, ans};
}

describe('Launch-Fix Round 3 — 5 failing-first regression fixtures', () => {
  it('1) Presupposed resignation in watchOutFor / trap (realQuestions[2]) is sanitized and caught by validator, while conditional wording is allowed', () => {
    const leakyTrap =
      'Double-check notice period terms and fixed salary details before handing in a formal resignation.';
    const {chart, q, timing, topic, ans} = buildCareerAnswer('en', {
      watchOutFor: leakyTrap,
    });

    const trapAnswer = ans.realQuestions?.[2]?.answer ?? '';
    expect(trapAnswer).not.toMatch(/handing\s+in\s+a\s+(?:formal\s+)?resignation/i);
    expect(trapAnswer).not.toMatch(/double-check\s+notice\s+period\s+terms/i);

    const checkBuilt = validateV3LaunchReadiness(ans, {
      chart,
      resolvedTopic: topic,
      targetLanguage: 'en',
      timeUnknown: false,
      hasConflict: false,
      allowExactDays: false,
      allowedContextText: q,
      sharedBestWindow: timing.goodWindows[0]?.dateRange ?? null,
      refYear: 2026,
    });
    expect(checkBuilt.valid, checkBuilt.reasons.join(' | ')).toBe(true);

    // Negative fixture: injecting the exact live presupposed-resignation line into realQuestions[2] MUST fail validator
    const mutated: AskV3Answer = {
      ...ans,
      realQuestions: (ans.realQuestions ?? []).map((rq, idx) =>
        idx === 2 ? {...rq, answer: leakyTrap} : rq
      ),
    };
    const checkNeg = validateV3LaunchReadiness(mutated, {
      chart,
      resolvedTopic: topic,
      targetLanguage: 'en',
      timeUnknown: false,
      hasConflict: false,
      allowExactDays: false,
      allowedContextText: q,
      sharedBestWindow: timing.goodWindows[0]?.dateRange ?? null,
      refYear: 2026,
    });
    expect(checkNeg.categories.inventedFacts.valid).toBe(false);

    // Positive conditional phrasing MUST be allowed
    const conditionalLine =
      'If an offer comes through, confirm notice period and salary in writing before resigning.';
    const condCheck = stripInventedPersonalFacts(conditionalLine, q);
    expect(condCheck.strippedFacts).toHaveLength(0);
    expect(condCheck.cleaned).toContain('If an offer comes through');
  });

  it('2) Grammar from template slots: no "focus on <verb>", no mid-sentence cap after "is dauran", no awkward gerund topicPhrase after "for"/"rushing"', () => {
    const en = buildCareerAnswer('en');
    const enQ1 = en.ans.realQuestions?.[0]?.answer ?? '';
    const enQ2 = en.ans.realQuestions?.[1]?.answer ?? '';
    const enAll = JSON.stringify(en.ans);

    expect(enQ2).not.toMatch(/\bfocus\s+on\s+(?:start|build|set|keep|reach|explore|tighten|review|schedule|share)\b/i);
    expect(enQ1).not.toMatch(/\bopening\s+up\s+for\s+timing\b/i);
    expect(enAll).not.toMatch(/\b(?:opening\s+up\s+for|rushing)\s+(?:timing|building|steadying|growing)\b/i);

    const hi = buildCareerAnswer('hinglish');
    const hiQ2 = hi.ans.realQuestions?.[1]?.answer ?? '';
    expect(hiQ2).not.toMatch(/\bis\s+dauran\s+[A-Z][a-z]{2,}/);

    // Negative fixtures MUST fail validator
    const badDoubleVerb: AskV3Answer = {
      ...en.ans,
      realQuestions: (en.ans.realQuestions ?? []).map((rq, idx) =>
        idx === 1
          ? {
              ...rq,
              answer: `${en.ans.roadAhead?.[0]?.dateRange ?? 'Dec 2026 – Jan 2027'} stands out — focus on start focused conversations.`,
            }
          : rq
      ),
    };
    const resDoubleVerb = validateV3LaunchReadiness(badDoubleVerb, {
      chart: en.chart,
      resolvedTopic: en.topic,
      targetLanguage: 'en',
      timeUnknown: false,
      hasConflict: false,
      allowExactDays: false,
      allowedContextText: en.q,
      sharedBestWindow: en.timing.goodWindows[0]?.dateRange ?? null,
      refYear: 2026,
    });
    expect(resDoubleVerb.valid).toBe(false);

    const badMidCap: AskV3Answer = {
      ...hi.ans,
      realQuestions: (hi.ans.realQuestions ?? []).map((rq, idx) =>
        idx === 1
          ? {
              ...rq,
              answer: `${hi.ans.roadAhead?.[0]?.dateRange ?? 'Dec 2026 – Jan 2027'} sabse strong stretch hai — is dauran Focused conversations shuru karein.`,
            }
          : rq
      ),
    };
    const resMidCap = validateV3LaunchReadiness(badMidCap, {
      chart: hi.chart,
      resolvedTopic: hi.topic,
      targetLanguage: 'hinglish',
      timeUnknown: false,
      hasConflict: false,
      allowExactDays: false,
      allowedContextText: hi.q,
      sharedBestWindow: hi.timing.goodWindows[0]?.dateRange ?? null,
      refYear: 2026,
    });
    expect(resMidCap.valid).toBe(false);

    const badGerund: AskV3Answer = {
      ...en.ans,
      realQuestions: (en.ans.realQuestions ?? []).map((rq, idx) =>
        idx === 0
          ? {
              ...rq,
              answer: 'Momentum is opening up for timing a job switch and picking the right role.',
            }
          : rq
      ),
    };
    const resGerund = validateV3LaunchReadiness(badGerund, {
      chart: en.chart,
      resolvedTopic: en.topic,
      targetLanguage: 'en',
      timeUnknown: false,
      hasConflict: false,
      allowExactDays: false,
      allowedContextText: en.q,
      sharedBestWindow: en.timing.goodWindows[0]?.dateRange ?? null,
      refYear: 2026,
    });
    expect(resGerund.valid).toBe(false);
  });

  it('3) Double label prefixes stripped from overallReading across EN, Hinglish, and HI (full & short forms)', () => {
    const shortEn = buildShortTimingAnswer('en');
    const shortHinglish = buildShortTimingAnswer('hinglish');
    const shortHi = buildShortTimingAnswer('hi');
    const fullHinglish = buildCareerAnswer('hinglish');
    const fullHi = buildCareerAnswer('hi');

    const badPrefixRe = /^(?:Bottom\s+line|Overall|In\s+short|Summary|Poora\s+nichod)\s*[:,]|^(?:कुल\s+मिलाकर|सारांश)\s*[:,]/i;
    expect(shortEn.ans.overallReading).not.toMatch(badPrefixRe);
    expect(shortHinglish.ans.overallReading).not.toMatch(badPrefixRe);
    expect(shortHi.ans.overallReading).not.toMatch(badPrefixRe);
    expect(fullHinglish.ans.overallReading).not.toMatch(badPrefixRe);
    expect(fullHi.ans.overallReading).not.toMatch(badPrefixRe);

    // Negative fixture MUST fail validator
    const badPrefixAns: AskV3Answer = {
      ...shortEn.ans,
      overallReading: `Bottom line: ${shortEn.ans.overallReading}`,
    };
    const resPrefix = validateV3LaunchReadiness(badPrefixAns, {
      chart: shortEn.chart,
      resolvedTopic: shortEn.topic,
      targetLanguage: 'en',
      timeUnknown: false,
      hasConflict: false,
      allowExactDays: true,
      allowedContextText: shortEn.q,
      sharedBestWindow: null,
      refYear: 2026,
    });
    expect(resPrefix.valid).toBe(false);
  });

  it('4) Health Sample 1 (Rohan) with 0 good phases never calls a prepare phase the steadiest/supportive window', () => {
    // Exact scenario from Health Sample 1: 4 phases over next 6 months, ZERO good phases (Feb–Mar 2027 is prepare)
    const {chart, q, topic, timing} = buildRohanMemberHealth();
    const zeroGoodTiming = {
      ...timing,
      goodWindows: [],
      windows: timing.windows.filter((w) => w.qualityLabel !== 'Good').slice(0, 4),
    };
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
      twelveMonthTiming: zeroGoodTiming,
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
      twelveMonthTiming: zeroGoodTiming,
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

    const phases = ans.roadAhead ?? [];
    expect(phases.length).toBeGreaterThanOrEqual(3);
    expect(phases.some((p) => p.status === 'good')).toBe(false);

    const shortText = ans.shortAnswer?.lines ?? '';
    const q2Text = ans.realQuestions?.[1]?.answer ?? '';
    const overallText = ans.overallReading ?? '';
    const combinedTimingClaims = `${shortText} ${q2Text} ${overallText}`;

    // Must NOT call any prepare/careful phase the steadiest / most supportive / cleanest / strongest stretch
    expect(combinedTimingClaims).not.toMatch(
      /\b(?:steadiest\s+recovery\s+stretch|most\s+supportive\s+stretch|cleanest\s+supportive\s+window|strongest\s+window|steadier\s+recovery\s+builds\s+in)\b/i
    );
    // Must plainly say no strong supportive window appears in the next 6 months and steady routine matters more
    expect(combinedTimingClaims).toMatch(/no\s+strong\b.*\b6\s+months/i);
    expect(combinedTimingClaims).toMatch(/routine|daily\s+care/i);

    const checkGood = validateV3LaunchReadiness(ans, {
      chart,
      resolvedTopic: topic,
      targetLanguage: 'en',
      timeUnknown: true,
      hasConflict: false,
      allowExactDays: false,
      allowedContextText: q,
      sharedBestWindow: null,
      refYear: 2026,
    });
    expect(checkGood.valid, checkGood.reasons.join(' | ')).toBe(true);

    // Negative fixture: calling a prepare-only phase "offers the steadiest recovery stretch" MUST fail validator
    const mutated: AskV3Answer = {
      ...ans,
      realQuestions: (ans.realQuestions ?? []).map((rq, idx) =>
        idx === 1
          ? {
              ...rq,
              answer: `${phases[1]?.dateRange ?? 'Feb–Mar 2027'} offers the steadiest recovery stretch, rewarding the sleep routine built starting today.`,
            }
          : rq
      ),
    };
    const checkNeg = validateV3LaunchReadiness(mutated, {
      chart,
      resolvedTopic: topic,
      targetLanguage: 'en',
      timeUnknown: true,
      hasConflict: false,
      allowExactDays: false,
      allowedContextText: q,
      sharedBestWindow: null,
      refYear: 2026,
    });
    expect(checkNeg.valid).toBe(false);
  });

  it('5) Home "Today for you" strips vague astrology filler ("as the planets align") and grounds in real chart data', async () => {
    const uid = `r3-daily-filler-${Date.now()}`;
    seedExistingUserForTest(uid, {
      uid,
      phone: '+919876500333',
      name: 'Meera',
      birthDate: '1992-07-09',
      birthTime: '14:15',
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

    const daily = await getDailyReport({
      uid,
      profileId: 'self',
      language: 'en',
      now: NOW,
      headlineCaller: async () => ({
        headline: 'Keep a careful watch on your close relationships today as the planets align.',
        model: 'gemini-2.5-flash',
      }),
    });

    expect(daily.headline).not.toMatch(/as\s+the\s+(?:planets|stars)\s+align|planetary\s+alignment|cosmic\s+energy/i);
    expect(daily.headline.length).toBeGreaterThanOrEqual(20);
  });
});
