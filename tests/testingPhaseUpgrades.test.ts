import fs from 'fs';
import path from 'path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {
  AI_DAILY_CAP_MESSAGE,
  MAX_ASK_OUTPUT_TOKENS,
  MAX_DAILY_OUTPUT_TOKENS,
  MAX_PLAN_OUTPUT_TOKENS,
  assertAiDailyCapAvailable,
  computeEstimatedInrCost,
  detectPlaceholderArtifacts,
  getAiCostSummary,
  getAiDailyCap,
  recordAiUsage,
  resetAiUsageMemoryForTest,
  setAiPricingRowsForCostCalculator,
} from '../api/ai/costControl.ts';
import {
  resetAsksMemoryForTest,
  rateAskAnswer,
  submitAskQuestion,
  type AskGeminiCaller,
} from '../api/ask/service.ts';
import {
  DEFAULT_STATIC_BETA_CODE,
  FIXED_CODE_MAX_ATTEMPTS,
  FixedCodeRateLimiter,
  deriveStablePhoneUid,
  getAuthMode,
  getStaticAccessCode,
  isPhoneAllowedForFixedCode,
  performFixedCodeLogin,
  verifyFixedCodeTimingSafe,
} from '../api/auth/fixedCode.ts';
import {
  anonymiseCommentText,
  buildFullTestingReportExport,
  computeRealityScore,
  generateInsightSummaryReport,
  getTestingInsights,
  listInsightReports,
  resetInsightReportsMemoryForTest,
} from '../api/console/insights.ts';
import {buildFallbackPackPlan} from '../api/packs/planWriter.ts';
import {
  openOrGenerateDailyNote,
  rateDailyNote,
  resetDailyMemoryForTest,
} from '../api/daily/service.ts';
import {
  resetReportFeedbackMemoryForTest,
  saveReportFeedback,
} from '../api/packs/reportFeedback.ts';
import {
  generateClarityPack,
  markPackReportViewed,
  resetPacksMemoryForTest,
  setPackWouldActIntent,
  togglePackStepCompletion,
} from '../api/packs/service.ts';
import {NominatimRateLimiter, searchPlacesServer} from '../api/places.ts';
import {
  getSurveyEligibility,
  recordFunnelEvent,
  resetSurveysMemoryForTest,
  submitExitSurvey,
} from '../api/surveys/service.ts';
import {INDIAN_CITIES} from '../data/indianCities.ts';

const SAMPLE_CHART_INPUT = {
  birthDate: '1994-03-14',
  birthTime: '06:20',
  timeConfidence: 'exact' as const,
  lat: 12.9716,
  lng: 77.5946,
};

describe('Testing-phase Upgrade 1: Beta static access code login (default 123456, SMS behind flag)', () => {
  it('defaults AUTH_MODE to sms (from launchDefaults.ts) and supports static/fixed_code toggle', () => {
    expect(getAuthMode(undefined)).toBe('sms');
    expect(getAuthMode('')).toBe('sms');
    expect(getAuthMode('static')).toBe('fixed_code');
    expect(getAuthMode('STATIC')).toBe('fixed_code');
    expect(getAuthMode('fixed_code')).toBe('fixed_code');
    expect(getAuthMode(undefined, 'divyantar.app')).toBe('sms');
    expect(getAuthMode('sms')).toBe('sms');
    expect(getAuthMode('SMS')).toBe('sms');

    const prevStatic = process.env.STATIC_CODE;
    const prevLegacy = process.env.TESTER_LOGIN_CODE;
    delete process.env.STATIC_CODE;
    delete process.env.TESTER_LOGIN_CODE;
    try {
      expect(DEFAULT_STATIC_BETA_CODE).toBe('123456');
      expect(getStaticAccessCode()).toBe('123456');
      process.env.STATIC_CODE = '654321';
      expect(getStaticAccessCode()).toBe('654321');
    } finally {
      if (prevStatic === undefined) delete process.env.STATIC_CODE;
      else process.env.STATIC_CODE = prevStatic;
      if (prevLegacy === undefined) delete process.env.TESTER_LOGIN_CODE;
      else process.env.TESTER_LOGIN_CODE = prevLegacy;
    }
  });

  it('derives deterministic stable ph_ UIDs from E.164 numbers and compares codes timing-safely', () => {
    const u1 = deriveStablePhoneUid('+919876543210');
    const u2 = deriveStablePhoneUid('9876543210');
    expect(u1).toBe(u2);
    expect(u1).toMatch(/^ph_[a-f0-9]{28}$/);
    expect(u1).not.toBe(deriveStablePhoneUid('+919876543211'));

    expect(verifyFixedCodeTimingSafe('123456', '123456')).toBe(true);
    expect(verifyFixedCodeTimingSafe('123457', '123456')).toBe(false);
    expect(verifyFixedCodeTimingSafe('1234', '123456')).toBe(false);
    expect(verifyFixedCodeTimingSafe('', '123456')).toBe(false);
  });

  it('allows ANY valid mobile number with static beta code 123456 (not restricted to TESTER_PHONES) and still grants ADMIN_PHONES claims', async () => {
    const limiter = new FixedCodeRateLimiter();
    let capturedUid = '';
    let capturedClaims: Record<string, unknown> = {};
    let adminRoleDocWritten = false;

    const mockSign = async (uid: string, claims: Record<string, unknown>) => {
      capturedUid = uid;
      capturedClaims = claims;
      return `mock_custom_token_${uid}`;
    };

    expect(isPhoneAllowedForFixedCode('+919844444444')).toBe(true);
    expect(isPhoneAllowedForFixedCode('not-a-phone')).toBe(false);

    // Non-tester number succeeds with default static code 123456
    const prevStatic = process.env.STATIC_CODE;
    const prevLegacy = process.env.TESTER_LOGIN_CODE;
    delete process.env.STATIC_CODE;
    delete process.env.TESTER_LOGIN_CODE;
    try {
      const regularUserOk = await performFixedCodeLogin(
        {phone: '+919844444444', code: '123456', clientIp: '10.0.0.1'},
        {
          authMode: 'fixed_code',
          testerPhonesRaw: '+919811111111',
          adminPhonesRaw: '+919833333333',
          rateLimiter: limiter,
          createCustomTokenFn: mockSign,
        }
      );
      expect(regularUserOk.ok).toBe(true);
      if (regularUserOk.ok) {
        expect(regularUserOk.uid).toBe(deriveStablePhoneUid('+919844444444'));
        expect(regularUserOk.isAdmin).toBe(false);
        expect(regularUserOk.isGuide).toBe(false);
        expect(capturedUid).toBe(regularUserOk.uid);
        expect(capturedClaims.verified_phone).toBe('+919844444444');
        expect(capturedClaims.admin).toBeUndefined();
      }
    } finally {
      if (prevStatic === undefined) delete process.env.STATIC_CODE;
      else process.env.STATIC_CODE = prevStatic;
      if (prevLegacy === undefined) delete process.env.TESTER_LOGIN_CODE;
      else process.env.TESTER_LOGIN_CODE = prevLegacy;
    }

    // ADMIN_PHONES still grants admin + guide claims
    const adminOk = await performFixedCodeLogin(
      {phone: '+919833333333', code: '482910', clientIp: '10.0.0.3'},
      {
        authMode: 'fixed_code',
        expectedCode: '482910',
        testerPhonesRaw: '+919811111111',
        adminPhonesRaw: '+919833333333',
        rateLimiter: limiter,
        createCustomTokenFn: mockSign,
        writeAdminRoleDocsFn: async () => {
          adminRoleDocWritten = true;
        },
      }
    );
    expect(adminOk.ok).toBe(true);
    if (adminOk.ok) {
      expect(adminOk.isAdmin).toBe(true);
      expect(adminOk.isGuide).toBe(true);
      expect(capturedClaims.role).toBe('admin');
      expect(capturedClaims.admin).toBe(true);
      expect(capturedClaims.guide).toBe(true);
      expect(adminRoleDocWritten).toBe(true);
    }
  });

  it('rate-limits wrong fixed codes after 5 attempts per 15 minutes by IP and phone, and blocks fixed-code when AUTH_MODE=sms', async () => {
    let fakeNow = 1_700_000_000_000;
    const limiter = new FixedCodeRateLimiter({now: () => fakeNow});

    for (let i = 0; i < FIXED_CODE_MAX_ATTEMPTS; i++) {
      const res = await performFixedCodeLogin(
        {phone: '+919855555555', code: '000000', clientIp: '203.0.113.5'},
        {
          authMode: 'fixed_code',
          expectedCode: '654321',
          testerPhonesRaw: '+919855555555,+919866666666',
          rateLimiter: limiter,
        }
      );
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe('wrong_code');
    }

    // 6th attempt even with right code is rate limited
    const limited = await performFixedCodeLogin(
      {phone: '+919855555555', code: '654321', clientIp: '203.0.113.5'},
      {
        authMode: 'fixed_code',
        expectedCode: '654321',
        testerPhonesRaw: '+919855555555,+919866666666',
        rateLimiter: limiter,
      }
    );
    expect(limited.ok).toBe(false);
    if (!limited.ok) {
      expect(limited.statusCode).toBe(429);
      expect(limited.code).toBe('rate_limited');
    }

    // Different phone from same IP is also rate limited
    const ipLimited = await performFixedCodeLogin(
      {phone: '+919866666666', code: '654321', clientIp: '203.0.113.5'},
      {
        authMode: 'fixed_code',
        expectedCode: '654321',
        testerPhonesRaw: '+919855555555,+919866666666',
        rateLimiter: limiter,
      }
    );
    expect(ipLimited.ok).toBe(false);
    if (!ipLimited.ok) expect(ipLimited.statusCode).toBe(429);

    // After 15 minutes + 1s, window resets
    fakeNow += 15 * 60 * 1000 + 1000;
    const afterWindow = await performFixedCodeLogin(
      {phone: '+919855555555', code: '654321', clientIp: '203.0.113.5'},
      {
        authMode: 'fixed_code',
        expectedCode: '654321',
        testerPhonesRaw: '+919855555555,+919866666666',
        rateLimiter: limiter,
        createCustomTokenFn: async (uid) => `tok_${uid}`,
      }
    );
    expect(afterWindow.ok).toBe(true);

    // Disabled in sms mode
    const smsMode = await performFixedCodeLogin(
      {phone: '+919855555555', code: '654321'},
      {authMode: 'sms', expectedCode: '654321'}
    );
    expect(smsMode.ok).toBe(false);
    if (!smsMode.ok) expect(smsMode.code).toBe('auth_mode_sms_only');
  });
});

describe('Testing-phase Upgrade 2: AI Cost Controls, Token Caps, Daily Cap & 500+ Indian Cities', () => {
  beforeEach(() => {
    resetAiUsageMemoryForTest();
    resetAsksMemoryForTest();
  });

  it('enforces exact output token ceilings and computes INR cost from editable ai_pricing table', async () => {
    expect(MAX_PLAN_OUTPUT_TOKENS).toBe(2600);
    expect(MAX_ASK_OUTPUT_TOKENS).toBe(700);
    expect(MAX_DAILY_OUTPUT_TOKENS).toBe(400);
    expect(getAiDailyCap(undefined)).toBe(300);
    expect(getAiDailyCap('50')).toBe(50);

    // Default pricing: Claude 255 in / 1275 out per 1M tokens
    const claudeInr = computeEstimatedInrCost('claude-sonnet-4-5', 100_000, 10_000);
    expect(claudeInr).toBeCloseTo(25.5 + 12.75, 4);

    // Custom editable ai_pricing override
    setAiPricingRowsForCostCalculator([
      {
        id: 'p_claude',
        model: 'claude-sonnet-4-5',
        label: 'Custom Claude',
        input_inr_per_1m: 100,
        output_inr_per_1m: 500,
        status: 'ACTIVE',
      },
    ]);
    expect(computeEstimatedInrCost('claude-sonnet-4-5', 100_000, 10_000)).toBeCloseTo(10 + 5, 4);

    // Placeholder artifact detection
    expect(detectPlaceholderArtifacts('Hello [name], your plan is ready.')).toBe(true);
    expect(detectPlaceholderArtifacts('Clear guidance for your career move.')).toBe(false);

    // Usage rollups across days: today / 7-day / per tester / per active day
    const day1 = new Date('2026-11-26T06:00:00Z');
    const day2 = new Date('2026-11-28T06:00:00Z');
    await recordAiUsage({
      model: 'claude-sonnet-4-5',
      feature: 'clarity_pack_plan',
      inputTokens: 100_000,
      outputTokens: 10_000,
      uid: 'u1',
      attemptedClaude: true,
      now: day1,
    });
    await recordAiUsage({
      model: 'gemini-3.1-flash-lite',
      feature: 'ask',
      inputTokens: 50_000,
      outputTokens: 5_000,
      uid: 'u2',
      attemptedClaude: true,
      fellBackFromClaude: true,
      now: day2,
    });

    const summary = await getAiCostSummary({now: day2, testerCount: 2});
    expect(summary.todayCalls).toBe(1);
    expect(summary.last7DaysCalls).toBe(2);
    expect(summary.activeDaysCount).toBe(2);
    expect(summary.fallbackRatePct).toBe(50);
    expect(summary.totalCostInr).toBeGreaterThan(15);
    expect(summary.costPerTesterInr).toBeGreaterThan(7);
    expect(summary.costPerActiveDayInr).toBeGreaterThan(7);
  });

  it('enforces global AI_DAILY_CAP on uncached Ask without charging user quota while still serving cached answers', async () => {
    setLaunchFlagOverridesForTest({AI_DAILY_CAP: '1'});
    const day = new Date('2026-11-28T06:00:00Z');
    let llmCalls = 0;

    const askCaller: AskGeminiCaller = async () => {
      llmCalls++;
      return {
        model: 'gemini-3.1-flash-lite',
        payload: {
          whatIsHappening: 'Steady growth phase for your job switch.',
          oneThingToDo: 'Send two shortlisted recruiters a 3-line summary before 5 PM.',
          whatToWatch: 'Avoid resigning before receiving the written offer letter.',
          factIds: ['MOON_SIGN'],
        },
      };
    };

    try {
      // 1st question uses the 1 global call allowed today
      const first = await submitAskQuestion(
        {
          uid: 'u_cap_1',
          question: 'Should I switch roles before April?',
          situation: 'career',
          chartInput: SAMPLE_CHART_INPUT,
          now: day,
        },
        {geminiCaller: askCaller, testingOpenReport: true}
      );
      expect(first.quotaExceeded).toBe(false);
      expect(first.capReached).toBeFalsy();
      expect(first.state.usedToday).toBe(1);
      expect(llmCalls).toBe(1);

      // Cached repeat still succeeds even though AI_DAILY_CAP=1 is reached!
      const cached = await submitAskQuestion(
        {
          uid: 'u_cap_1',
          question: '  should i switch roles before april??? ',
          situation: 'career',
          chartInput: SAMPLE_CHART_INPUT,
          now: day,
        },
        {geminiCaller: askCaller, testingOpenReport: true}
      );
      expect(cached.cached).toBe(true);
      expect(cached.capReached).toBeFalsy();
      expect(llmCalls).toBe(1);

      // 2nd distinct question from another user hits global AI_DAILY_CAP -> friendly message & ZERO user quota charged
      const capped = await submitAskQuestion(
        {
          uid: 'u_cap_2',
          question: 'Is this a good month to negotiate salary?',
          situation: 'career',
          chartInput: SAMPLE_CHART_INPUT,
          now: day,
        },
        {geminiCaller: askCaller, testingOpenReport: true}
      );
      expect(capped.quotaExceeded).toBe(false);
      expect(capped.capReached).toBe(true);
      expect(capped.message).toBe(AI_DAILY_CAP_MESSAGE);
      expect(capped.state.usedToday).toBe(0);
      expect(llmCalls).toBe(1);

      // Direct assertAiDailyCapAvailable throws
      await expect(assertAiDailyCapAvailable({now: day})).rejects.toThrow(AI_DAILY_CAP_MESSAGE);
    } finally {
      resetLaunchFlagOverridesForTest();
    }
  });

  it('ships 500+ Indian cities with lat/lng/timezone, uses zero external fetches on hits, and falls back to Google Places on misses', async () => {
    expect(INDIAN_CITIES.length).toBeGreaterThanOrEqual(500);
    for (const c of INDIAN_CITIES.slice(0, 25)) {
      expect(c.timezone).toBe('Asia/Kolkata');
      expect(Number.isFinite(c.lat)).toBe(true);
      expect(Number.isFinite(c.lng)).toBe(true);
    }

    let externalCalls = 0;
    const countingFetch = (async () => {
      externalCalls++;
      return new Response(
        JSON.stringify({
          places: [
            {
              displayName: {text: 'Zurich'},
              formattedAddress: 'Zurich, Switzerland',
              location: {latitude: 47.3769, longitude: 8.5417},
              addressComponents: [
                {longText: 'Zurich', types: ['locality']},
                {longText: 'Zurich', types: ['administrative_area_level_1']},
                {longText: 'Switzerland', types: ['country']},
              ],
            },
          ],
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}}
      );
    }) as typeof fetch;

    // Built-in Indian city hit -> ZERO external API calls
    const indianHit = await searchPlacesServer('Jaipur', {
      fetchImpl: countingFetch,
      googlePlacesApiKey: 'test-places-key',
    });
    expect(indianHit.length).toBeGreaterThan(0);
    expect(indianHit[0].city).toBe('Jaipur');
    expect(indianHit[0].timezone).toBe('Asia/Kolkata');
    expect(indianHit[0].source).toBe('cities');
    expect(externalCalls).toBe(0);

    // Non-catalog city -> calls Google Places API once
    const googleFallback = await searchPlacesServer('Zurich', {
      fetchImpl: countingFetch,
      googlePlacesApiKey: 'test-places-key',
      rateLimiter: new NominatimRateLimiter({minIntervalMs: 0}),
    });
    expect(externalCalls).toBe(1);
    expect(googleFallback).toHaveLength(1);
    expect(googleFallback[0].source).toBe('google_places');
    expect(googleFallback[0].city).toBe('Zurich');
  });
});

describe('Testing-phase Upgrade 3: Reality Score, Exit Survey, Testing Insights & Anonymised Summary', () => {
  beforeEach(() => {
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta', TESTING_OPEN_REPORT: 'true'});
    resetAiUsageMemoryForTest();
    resetAsksMemoryForTest();
    resetDailyMemoryForTest();
    resetPacksMemoryForTest();
    resetReportFeedbackMemoryForTest();
    resetSurveysMemoryForTest();
    resetInsightReportsMemoryForTest();
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
  });

  it('computes Reality Score accurately (Accurate=1, Partly=0.5, Not really=0)', () => {
    const empty = computeRealityScore({accurate: 0, partly: 0, notReally: 0});
    expect(empty.realityScore).toBe(0);
    expect(empty.realityScorePct).toBe(0);

    // (2*1 + 2*0.5 + 1*0) / 5 = 3 / 5 = 0.6 -> 60%
    const mixed = computeRealityScore({accurate: 2, partly: 2, notReally: 1});
    expect(mixed.total).toBe(5);
    expect(mixed.accuratePct).toBe(40);
    expect(mixed.partlyPct).toBe(40);
    expect(mixed.notReallyPct).toBe(20);
    expect(mixed.realityScore).toBe(0.6);
    expect(mixed.realityScorePct).toBe(60);
  });

  it('triggers exit survey on Day 3 OR after 5 on-topic asks and stores responses in surveys', async () => {
    const day0 = new Date('2026-11-25T06:00:00Z');
    const day3 = new Date('2026-11-28T06:00:00Z');

    // Day 1 with 0 asks -> not eligible
    const e0 = await getSurveyEligibility('u_srv_day3', day0.toISOString(), day0);
    expect(e0.eligible).toBe(false);

    // Day 3 -> eligible via day_3
    const eDay3 = await getSurveyEligibility('u_srv_day3', day0.toISOString(), day3);
    expect(eDay3.eligible).toBe(true);
    expect(eDay3.triggerReason).toBe('day_3');

    // Submit exit survey -> no longer eligible
    await submitExitSurvey({
      uid: 'u_srv_day3',
      nps: 9,
      decisionUsefulness: 5,
      mostAccurate: 'Notice period step was spot on.',
      whatFeltOff: 'Wanted more detail on timeline.',
      whatsMissing: 'A printable PDF option.',
      triggerReason: 'day_3',
      now: day3,
    });
    const afterSubmit = await getSurveyEligibility('u_srv_day3', day0.toISOString(), day3);
    expect(afterSubmit.eligible).toBe(false);
    expect(afterSubmit.alreadySubmitted).toBe(true);

    // 5 asks on Day 1 -> eligible via five_asks
    const askCaller: AskGeminiCaller = async () => ({
      model: 'gemini-3.1-flash-lite',
      payload: {
        whatIsHappening: 'Clear preparation window.',
        oneThingToDo: 'List two concrete options by 6 PM.',
        whatToWatch: 'Avoid rushing verbal deals.',
        factIds: ['MOON_SIGN'],
      },
    });
    for (let i = 1; i <= 5; i++) {
      await submitAskQuestion(
        {
          uid: 'u_srv_5asks',
          question: `Career check number ${i} for this week?`,
          situation: 'career',
          chartInput: SAMPLE_CHART_INPUT,
          now: day0,
        },
        {geminiCaller: askCaller, testingOpenReport: true}
      );
    }
    const eFive = await getSurveyEligibility('u_srv_5asks', day0.toISOString(), day0);
    expect(eFive.eligible).toBe(true);
    expect(eFive.triggerReason).toBe('five_asks');
  });

  it('strips all PII from comments before sending to Gemini Flash-Lite and aggregates all 8 insight groups + exports', async () => {
    const cleaned = anonymiseCommentText(
      'Hi I am Priya Sharma from Bengaluru, born 1994-03-14 at 06:20 AM, call me on +91 98765 43210 or priya@example.com, id ph_0123456789abcdef0123456789ab.',
      ['Priya Sharma', 'Priya', 'Sharma', 'Bengaluru', '+919876543210']
    );
    expect(cleaned).not.toContain('Priya');
    expect(cleaned).not.toContain('Sharma');
    expect(cleaned).not.toContain('Bengaluru');
    expect(cleaned).not.toContain('1994-03-14');
    expect(cleaned).not.toContain('06:20');
    expect(cleaned).not.toContain('98765');
    expect(cleaned).not.toContain('priya@example.com');
    expect(cleaned).not.toContain('ph_0123456789abcdef0123456789ab');

    const now = new Date('2026-11-28T06:00:00Z');
    await recordFunnelEvent({event: 'link_opened', visitorKey: 'vis_1', uid: 'u_ins_1', now});

    const gen = await generateClarityPack(
      {
        uid: 'u_ins_1',
        userName: 'Priya Sharma',
        userPhone: '+919876543210',
        situation: 'career',
        contextAnswers: [0, 2, 0],
        note: 'Comparing fintech offers',
        chartInput: SAMPLE_CHART_INPUT,
      },
      {
        testingOpenReport: true,
        astroNotesCaller: async () => ({
          payload: {notes: [{theme: 'Timing', text: 'Steady focus ahead.', factIds: ['MOON_SIGN']}]},
          model: 'gemini-3.1-flash-lite',
        }),
        planWriter: async (inp) => ({
          plan: buildFallbackPackPlan(inp),
          writerProvider: 'fallback_playbook',
          warning: null,
        }),
      }
    );
    await markPackReportViewed('u_ins_1', gen.pack.id);
    await togglePackStepCompletion('u_ins_1', gen.pack.id, 0, true);
    await togglePackStepCompletion('u_ins_1', gen.pack.id, 1, true);
    await setPackWouldActIntent('u_ins_1', gen.pack.id, 'yes');

    await saveReportFeedback({
      uid: 'u_ins_1',
      packId: gen.pack.id,
      section: 'what_is_happening',
      rating: 'accurate',
      comment: 'Priya Sharma loved the Bengaluru offer step — super clear!',
    });

    const dailyRes = await openOrGenerateDailyNote(
      {
        uid: 'u_ins_1',
        situation: 'career',
        chartInput: SAMPLE_CHART_INPUT,
        now,
      },
      {
        geminiCaller: async () => ({
          model: 'gemini-3.1-flash-lite',
          payload: {
            title: 'Steady focus on written clarity',
            body: [
              'Today supports calm comparison of offer terms.',
              'Keep your attention on fixed pay and role scope.',
            ],
            action: 'Confirm your top two offer questions in writing before 5 PM.',
            reflectionQuestion: 'Which role detail gives you the clearest peace of mind?',
            factIds: ['MOON_SIGN'],
          },
        }),
        claudeActionCaller: async () => ({
          model: 'gemini-3.1-flash-lite',
          parsed: {
            action: 'Confirm your top two offer questions in writing before 5 PM.',
          },
        }),
      }
    );
    await rateDailyNote('u_ins_1', dailyRes.note.id, 'accurate', 'Good calm nudge today.');

    const askRes = await submitAskQuestion(
      {
        uid: 'u_ins_1',
        question: 'Should I take this offer?',
        situation: 'career',
        chartInput: SAMPLE_CHART_INPUT,
        inputSource: 'chip',
        now,
      },
      {
        geminiCaller: async () => ({
          model: 'gemini-3.1-flash-lite',
          payload: {
            whatIsHappening: 'Clear growth step.',
            oneThingToDo: 'Ask HR for the buyout clause in writing today.',
            whatToWatch: 'Check variable pay split carefully.',
            factIds: ['MOON_SIGN'],
          },
        }),
        testingOpenReport: true,
      }
    );
    if (!askRes.quotaExceeded && askRes.ask) {
      await rateAskAnswer('u_ins_1', askRes.ask.id, 'partly', 'Helpful but wanted salary scripts.');
    }

    await submitExitSurvey({
      uid: 'u_ins_1',
      nps: 10,
      decisionUsefulness: 5,
      mostAccurate: 'Priya felt the 7-day plan was practical.',
      whatFeltOff: 'Sub-period dates could be explained simpler.',
      whatsMissing: 'Remind me via push after 3 days.',
      triggerReason: 'day_3',
      now,
    });

    const {insights} = await getTestingInsights({situation: 'career'}, now);
    expect(insights.cohortCount).toBeGreaterThanOrEqual(1);
    expect(insights.accuracy.overallReport.realityScorePct).toBe(100);
    expect(insights.accuracy.askAnswers.realityScorePct).toBe(50);
    expect(insights.accuracy.dailyNotes.realityScorePct).toBe(100);
    expect(insights.usefulness.tickedOnePlusPct).toBe(100);
    expect(insights.usefulness.wouldAct.yes).toBe(1);
    expect(insights.engagement.chipVsTyped.chip).toBe(1);
    expect(insights.trustWtp.npsScore).toBe(100);
    expect(insights.trustWtp.decisionUsefulness.avgRating).toBe(5);
    expect(insights.trustWtp.decisionUsefulness.highPct).toBe(100);
    expect(insights.dishaEngagement).toBeDefined();

    // Filter out by non-matching situation -> 0 cohort
    const filteredOut = await getTestingInsights({situation: 'family'}, now);
    expect(filteredOut.insights.cohortCount).toBe(0);

    // Summarise feedback sends ONLY anonymised payload to Gemini Flash-Lite
    let promptSentToLlm = '';
    const summaryReport = await generateInsightSummaryReport(
      {situation: 'career'},
      'admin_uid_1',
      {
        now,
        geminiCaller: async (_sys, usr) => {
          promptSentToLlm = usr;
          return {
            model: 'gemini-3.1-flash-lite',
            parsed: {
              executiveNote: 'Testers found practical steps highly accurate.',
              topAccurateThemes: [
                {theme: 'Practical 7-day steps', count: 2, quotes: ['Super clear steps.']},
              ],
              topOffThemes: [
                {theme: 'Sub-period date wording', count: 1, quotes: ['Explain dates simpler.']},
              ],
              topRequests: [
                {theme: '3-day WhatsApp reminder', count: 1, quotes: ['Remind me after 3 days.']},
              ],
            },
          };
        },
      }
    );

    expect(promptSentToLlm).not.toContain('Priya Sharma');
    expect(promptSentToLlm).not.toContain('+919876543210');
    expect(promptSentToLlm).not.toContain('1994-03-14');
    expect(summaryReport.model).toBe('gemini-3.1-flash-lite');
    expect(summaryReport.topAccurateThemes).toHaveLength(1);
    expect((await listInsightReports()).some((r) => r.id === summaryReport.id)).toBe(true);

    // Exports (CSV + JSON)
    const csvExport = await buildFullTestingReportExport({situation: 'career'}, 'csv', now);
    expect(csvExport.filename).toMatch(/^divyantar-testing-report-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(csvExport.body).toContain('Overall Report Reality Score');
    const jsonExport = await buildFullTestingReportExport({situation: 'career'}, 'json', now);
    expect(jsonExport.filename).toMatch(/^divyantar-testing-report-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(jsonExport.body).insights.trustWtp.npsScore).toBe(100);
  }, 45000);
});

describe('Testing-phase Upgrade 4: Firestore rules for custom tokens & new collections', () => {
  const rules = fs.readFileSync(path.resolve(__dirname, '../firestore.rules'), 'utf8');

  it('supports verified_phone custom-token claim, google_places source, and locks ai_pricing, surveys, aiUsage, insightReports, analyticsEvents', () => {
    expect(rules).toContain("'verified_phone' in request.auth.token");
    expect(rules).toContain("'google_places'");
    expect(rules).toContain('match /ai_pricing/{docId}');
    expect(rules).toContain('match /surveys/{surveyId}');
    expect(rules).toContain('match /aiUsage/{dateIst}');
    expect(rules).toContain('match /insightReports/{reportId}');
    expect(rules).toContain('match /analyticsEvents/{eventId}');
  });
});
