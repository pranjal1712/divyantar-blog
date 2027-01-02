import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import React from 'react';
import {renderToStaticMarkup, renderToString} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {SUPPORT_WHATSAPP} from '../config/brand.ts';
import {LAUNCH_DEFAULTS} from '../api/config/launchDefaults.ts';
import {
  getAiUserDailyCap,
  getAskPaidDailySafetyCap,
  getFreeQuestionResetDays,
  getLaunchFlagsSnapshot,
  getPaymentsMode,
  getPaywallMode,
  isSubscriptionsEnabled,
  resolveUserBillingContext,
} from '../api/config/launchFlags.ts';
import {
  consumePooledQuestionCredit,
  getBillingCatalogForUser,
  getUserBillingState,
  purchaseBillingItemSimulated,
  resetBillingMemoryForTest,
} from '../api/billing/service.ts';
import {
  RazorpayHttpError,
  createRazorpayOrderForUser,
} from '../api/billing/razorpayService.ts';
import {
  getAskState,
  resetAsksMemoryForTest,
  submitAskQuestion,
  submitFreeFollowUp,
} from '../api/ask/service.ts';
import {
  createCallRequest,
  getLatestUserCallRequest,
  markCallWhatsappHandoffShown,
  resetCallsMemoryForTest,
} from '../api/calls/service.ts';
import {listAllFunnelEvents, resetSurveysMemoryForTest} from '../api/surveys/service.ts';
import {issueBetaSessionToken} from '../api/auth/betaSessionToken.ts';
import {createApiRouter} from '../api/index.ts';
import {isTestingOpenReportEnabled} from '../api/orders/service.ts';
import {getAdminDb, resetIsolatedTestDbForTest} from '../api/firebaseAdmin.ts';
import {
  buildCallWhatsAppBookingMessage,
  buildCallWhatsAppHandoffUrl,
  formatCallBookingDateTimeIst,
  getSupportWhatsAppDigits,
  isMobileUserAgent,
} from '../src/lib/callWhatsAppHandoff.ts';
import {PublicLandingPage} from '../src/components/screens/PublicLandingPage.tsx';
import {PublicPricingPage} from '../src/components/screens/PublicPricingPage.tsx';
import {PlansOverlay} from '../src/components/overlays/PlansOverlay.tsx';
import {GuideTab} from '../src/components/tabs/GuideTab.tsx';
import {AppStoreProvider} from '../src/store/useAppStore.tsx';
import type {ChartInput} from '../src/types/chart.ts';
import type {CallRequestRecord} from '../src/types/ops.ts';

const ROOT = process.cwd();

const SAMPLE_CHART_INPUT: ChartInput = {
  birthDate: '1992-07-18',
  birthTime: '08:45',
  timeConfidence: 'exact',
  lat: 19.076,
  lng: 72.8777,
};

async function startTempServer(app: express.Express): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  return await new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise<void>((res, rej) => {
            server.close((err) => (err ? rej(err) : res()));
          }),
      });
    });
  });
}

function makeMockAskHooks() {
  return {
    enableEngineFallback: true,
    geminiAstroCaller: async () => ({
      model: 'mock-gemini',
      parsed: {
        verdict_line: 'Feb–Apr 2027 supports a deliberate career move.',
        empathyLine: 'Planning your next move calmly puts you in a strong spot.',
        timingAnswer: 'February to April 2027 is the clearest window to act.',
        basedOnLine: 'Based on your current Dasha and Moon placement.',
        whatToWatch: 'Avoid rushing into verbal commitments without written terms.',
        onePracticalStep: 'Shortlist two target roles and reach out to one peer this week.',
        factIds: ['MOON_SIGN', 'ASC_SIGN'],
      },
    }),
    claudePracticalCaller: async () => ({
      model: 'mock-claude',
      parsed: {
        practicalStep: 'Shortlist two target roles and reach out to one peer this week.',
      },
    }),
  };
}

describe('Go-Live Switch (Part A) & WhatsApp Call Booking Hand-off (Part B)', () => {
  const TRACKED_ENV = [
    'PAYWALL_MODE',
    'PAYMENTS_MODE',
    'TESTING_OPEN_REPORT',
    'FREE_QUESTION_RESET_DAYS',
    'AI_USER_DAILY_CAP',
    'ASK_PAID_DAILY_SAFETY_CAP',
    'SUBSCRIPTIONS_ENABLED',
    'PAYMENTS_TEST_PHONES',
    'RAZORPAY_KEY_ID',
    'RAZORPAY_KEY_SECRET',
    'RAZORPAY_WEBHOOK_SECRET',
  ];
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const k of TRACKED_ENV) {
      savedEnv[k] = process.env[k];
      delete process.env[k];
    }
    resetIsolatedTestDbForTest();
    resetBillingMemoryForTest();
    resetAsksMemoryForTest();
    resetCallsMemoryForTest();
    resetSurveysMemoryForTest();
  });

  afterEach(() => {
    for (const k of TRACKED_ENV) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    vi.restoreAllMocks();
  });

  // =========================================================================
  // PART A: GO LIVE SWITCH
  // =========================================================================

  it('A1: committed launchDefaults.ts uses production live values with zero client leakage of reset period', () => {
    expect(LAUNCH_DEFAULTS.PAYWALL_MODE).toBe('live');
    expect(LAUNCH_DEFAULTS.PAYMENTS_MODE).toBe('live');
    expect(LAUNCH_DEFAULTS.TESTING_OPEN_REPORT).toBe('false');
    expect(LAUNCH_DEFAULTS.FREE_QUESTION_RESET_DAYS).toBe('20');
    expect(LAUNCH_DEFAULTS.AI_USER_DAILY_CAP).toBe('60');
    expect(LAUNCH_DEFAULTS.ASK_PAID_DAILY_SAFETY_CAP).toBe('20');
    expect(LAUNCH_DEFAULTS.SUBSCRIPTIONS_ENABLED).toBe('true');

    expect(getPaywallMode()).toBe('live');
    expect(getPaymentsMode()).toBe('live');
    expect(isTestingOpenReportEnabled()).toBe(false);
    expect(getFreeQuestionResetDays()).toBe(20);
    expect(getAiUserDailyCap()).toBe(60);
    expect(getAskPaidDailySafetyCap()).toBe(20);
    expect(isSubscriptionsEnabled()).toBe(true);

    // Public launch flags snapshot MUST NOT expose FREE_QUESTION_RESET_DAYS / 20-day interval
    const snapshot = getLaunchFlagsSnapshot();
    const snapshotJson = JSON.stringify(snapshot).toLowerCase();
    expect(snapshotJson).not.toContain('reset');
    expect(snapshotJson).not.toContain('freequestionreset');
    expect(snapshot.paywallMode).toBe('live');
    expect(snapshot.paymentsMode).toBe('live');
  });

  it('A2: live paywall grants 1 free question + included free follow-up, then gates Q2 with no reset period mentioned', async () => {
    const uid = 'golive_user_free_1';
    const phone = '+919822001122';
    const day0 = new Date('2026-12-23T06:00:00.000Z');

    // Initial state: 1 free question available, zero mention of reset period
    const initialAskState = await getAskState(uid, 'career', day0, {phone});
    expect(initialAskState.dailyLimit).toBe(1);
    expect(initialAskState.remainingToday).toBe(1);
    expect(JSON.stringify(initialAskState).toLowerCase()).not.toContain('lastfreequestionat');
    expect(JSON.stringify(initialAskState).toLowerCase()).not.toContain('20 day');

    // 1st question succeeds for free
    const q1 = await submitAskQuestion(
      {
        uid,
        phone,
        question: 'When is a supportive month to switch my job?',
        situation: 'career',
        language: 'en',
        chartInput: SAMPLE_CHART_INPUT,
        now: day0,
      },
      makeMockAskHooks()
    );
    expect(q1.quotaExceeded).toBe(false);
    expect(q1.ask?.answer).toBeTruthy();

    // Included free follow-up on Q1 works without consuming credits
    const followUp = await submitFreeFollowUp(
      {
        uid,
        askId: q1.ask!.id,
        followUpQuestion: 'What should I avoid during March 2027?',
        language: 'en',
        now: new Date(day0.getTime() + 60_000),
      },
      {
        geminiFastCaller: async () => ({
          model: 'mock-gemini',
          parsed: {
            reply: 'Avoid committing verbally before seeing final written terms.',
          },
        }),
      }
    );
    expect(followUp.reply).toBeTruthy();

    // 2nd question hits live paywall with clean copy and ZERO mention of 20-day reset / countdown
    const q2 = await submitAskQuestion(
      {
        uid,
        phone,
        question: 'Is 2027 supportive for starting a consulting business?',
        situation: 'money',
        language: 'en',
        chartInput: SAMPLE_CHART_INPUT,
        now: new Date(day0.getTime() + 120_000),
      },
      makeMockAskHooks()
    );
    expect(q2.quotaExceeded).toBe(true);
    expect(q2.paywall).toBe(true);
    expect(q2.message).toContain('Your free question is used — choose a pack');
    expect(q2.message?.toLowerCase()).not.toMatch(/20\s*day|reset|countdown|tomorrow|midnight/);

    // Client billing catalog MUST NOT leak lastFreeQuestionAt or reset period
    const catalog = await getBillingCatalogForUser(uid, day0, phone);
    const serialized = JSON.stringify(catalog);
    expect(serialized).not.toContain('lastFreeQuestionAt');
    expect(serialized.toLowerCase()).not.toContain('20 day');
    expect(serialized.toLowerCase()).not.toContain('resetdays');
  });

  it('A3: silent 20-day free-question reset works per UID & phone while preserving existing beta credits and unlocked reports', async () => {
    const uid = 'golive_silent_reset_u1';
    const uidSecondAccountSamePhone = 'golive_silent_reset_u2';
    const phone = '+919833004455';
    const day0 = new Date('2026-12-01T06:00:00.000Z');
    const day19 = new Date('2026-12-20T05:59:00.000Z'); // 19 days 23h59m -> still within 20 days
    const day20 = new Date('2026-12-21T06:00:01.000Z'); // > 20 full days -> silent reset!

    // Consume 1st free question on Day 0
    const use1 = await consumePooledQuestionCredit(uid, day0, phone);
    expect(use1.consumed).toBe('free_first');
    expect(use1.state.freeFirstQuestionUsed).toBe(true);
    expect('lastFreeQuestionAt' in (use1.state as unknown as Record<string, unknown>)).toBe(false);

    // Day 19: same UID still gated (freeFirstQuestionUsed stays true)
    const stateDay19 = await getUserBillingState(uid, day19, phone);
    expect(stateDay19.freeFirstQuestionUsed).toBe(true);
    const blockedDay19 = await submitAskQuestion(
      {
        uid,
        phone,
        question: 'When is a good window to buy a flat in Pune?',
        situation: 'money',
        language: 'en',
        chartInput: SAMPLE_CHART_INPUT,
        now: day19,
      },
      makeMockAskHooks()
    );
    expect(blockedDay19.quotaExceeded).toBe(true);
    expect(blockedDay19.paywall).toBe(true);

    // Day 19: a DIFFERENT UID using the SAME phone CANNOT bypass the 20-day window
    const samePhoneStateDay19 = await getUserBillingState(uidSecondAccountSamePhone, day19, phone);
    expect(samePhoneStateDay19.freeFirstQuestionUsed).toBe(true);
    const blockedSamePhoneDay19 = await submitAskQuestion(
      {
        uid: uidSecondAccountSamePhone,
        phone,
        question: 'Is 2027 a supportive year for marriage?',
        situation: 'love',
        language: 'en',
        chartInput: SAMPLE_CHART_INPUT,
        now: day19,
      },
      makeMockAskHooks()
    );
    expect(blockedSamePhoneDay19.quotaExceeded).toBe(true);
    expect(blockedSamePhoneDay19.paywall).toBe(true);

    // Grant existing user paid credits + unlocked Yearly & Couple reports (simulating prior beta/paid entitlements)
    await purchaseBillingItemSimulated({uid, itemKey: 'pack_3'});
    await purchaseBillingItemSimulated({uid, itemKey: 'report_yearly'});
    await purchaseBillingItemSimulated({uid, itemKey: 'report_couple'});

    // Day 20+: silently resets freeFirstQuestionUsed = false WITHOUT taking away credits or unlocked reports
    const stateDay20 = await getUserBillingState(uid, day20, phone);
    expect(stateDay20.freeFirstQuestionUsed).toBe(false);
    expect(stateDay20.questionCredits).toBe(3);
    expect(stateDay20.unlockedReports.yearly).toBe(true);
    expect(stateDay20.unlockedReports.couple).toBe(true);
    expect('lastFreeQuestionAt' in (stateDay20 as unknown as Record<string, unknown>)).toBe(false);

    // Day 20+: asking uses the silently refreshed free allowance first, leaving paid credits untouched
    const useAfterReset = await consumePooledQuestionCredit(uid, day20, phone);
    expect(useAfterReset.consumed).toBe('free_first');
    expect(useAfterReset.state.questionCredits).toBe(3);
    expect(useAfterReset.state.unlockedReports.yearly).toBe(true);
    expect(useAfterReset.state.unlockedReports.couple).toBe(true);
  });

  it('A4: beta pricing labels are removed on landing page, /pricing, and PlansOverlay while real prices & First answer free remain', () => {
    const landingHtml = renderToStaticMarkup(React.createElement(PublicLandingPage));
    expect(landingHtml).toContain('First answer free');
    expect(landingHtml).toContain('₹99');
    expect(landingHtml).toContain('₹199');
    expect(landingHtml).toContain('₹499');
    expect(landingHtml).not.toMatch(/free during beta/i);
    expect(landingHtml).not.toMatch(/launch offer/i);
    expect(landingHtml).not.toMatch(/20\s*days/i);

    const pricingHtml = renderToStaticMarkup(React.createElement(PublicPricingPage));
    expect(pricingHtml).toContain('₹99');
    expect(pricingHtml).toContain('₹199');
    expect(pricingHtml).toContain('₹499');
    expect(pricingHtml).toContain('₹399');
    expect(pricingHtml).toContain('/refund-policy');
    expect(pricingHtml).not.toMatch(/free during beta/i);
    expect(pricingHtml).not.toMatch(/launch offer/i);
    expect(pricingHtml).not.toMatch(/20\s*days/i);

    const plansHtml = renderToString(
      React.createElement(AppStoreProvider, {initialLanguage: 'en'}, React.createElement(PlansOverlay))
    );
    expect(plansHtml).toContain('₹99');
    expect(plansHtml).toContain('₹199');
    expect(plansHtml).toContain('₹499');
    expect(plansHtml).toContain('Paid via Razorpay');
    expect(plansHtml).not.toMatch(/free during beta/i);
    expect(plansHtml).not.toMatch(/nothing is charged/i);
    expect(plansHtml).not.toMatch(/20\s*days/i);
  });

  it('A5: safety guard blocks non-admin orders with 403 when Razorpay key is rzp_test_ while PAYWALL_MODE=live, and live keys ignore PAYMENTS_TEST_PHONES', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // Case 1: Mixed config — PAYWALL_MODE=live + rzp_test_ key -> non-admin MUST be refused (403)
    process.env.PAYWALL_MODE = 'live';
    process.env.PAYMENTS_MODE = 'live';
    process.env.RAZORPAY_KEY_ID = 'rzp_test_MixedCfg9999';
    process.env.RAZORPAY_KEY_SECRET = 'test_secret_value_for_unit_test_1234';
    process.env.PAYMENTS_TEST_PHONES = '+919599533090';

    const ctxMixedNonAdmin = resolveUserBillingContext({
      phone: '+919599533090',
      isAdmin: false,
    });
    expect(ctxMixedNonAdmin.useRazorpayCheckout).toBe(false);
    expect(ctxMixedNonAdmin.showTestModeBadge).toBe(false);

    let caughtErr: unknown = null;
    try {
      await createRazorpayOrderForUser({
        uid: 'u_mixed_nonadmin',
        phone: '+919599533090',
        isAdmin: false,
        productId: 'pack_1',
      });
    } catch (err) {
      caughtErr = err;
    }
    expect(caughtErr).toBeInstanceOf(RazorpayHttpError);
    expect((caughtErr as RazorpayHttpError).statusCode).toBe(403);
    expect((caughtErr as RazorpayHttpError).code).toBe('RAZORPAY_TEST_LIVE_MISMATCH');

    const loggedMismatch = errSpy.mock.calls.some((args) =>
      String(args[0] ?? '').includes('[razorpay][mode_mismatch]')
    );
    expect(loggedMismatch).toBe(true);
    // Secret and full key ID must NEVER appear in logs
    const allLogs = errSpy.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(allLogs).not.toContain('test_secret_value_for_unit_test_1234');
    expect(allLogs).not.toContain('rzp_test_MixedCfg9999');

    // Case 2: Live keys configured — PAYMENTS_TEST_PHONES is completely ignored, NO TEST MODE badge
    process.env.RAZORPAY_KEY_ID = 'rzp_live_ProdKeyExample';
    process.env.RAZORPAY_KEY_SECRET = 'live_secret_value_for_unit_test_5678';
    process.env.PAYMENTS_TEST_PHONES = '+919599533090';

    const ctxLiveTestPhone = resolveUserBillingContext({
      phone: '+919599533090',
      isAdmin: false,
    });
    expect(ctxLiveTestPhone.razorpayMode).toBe('live');
    expect(ctxLiveTestPhone.isTestPaymentsUser).toBe(false);
    expect(ctxLiveTestPhone.showTestModeBadge).toBe(false);
    expect(ctxLiveTestPhone.useRazorpayCheckout).toBe(true);

    const ctxLiveNormalUser = resolveUserBillingContext({
      phone: '+919876543210',
      isAdmin: false,
    });
    expect(ctxLiveNormalUser.useRazorpayCheckout).toBe(true);
    expect(ctxLiveNormalUser.showTestModeBadge).toBe(false);
  });

  // =========================================================================
  // PART B: WHATSAPP BOOKING HAND-OFF
  // =========================================================================

  it('B1: builds URL-encoded https://wa.me/919180281884 link from SUPPORT_WHATSAPP with exact booking message format', () => {
    expect(getSupportWhatsAppDigits(SUPPORT_WHATSAPP)).toBe('919180281884');

    const sampleCall: CallRequestRecord = {
      id: 'call_2026_abc123',
      uid: 'u_handoff_1',
      packId: null,
      userName: 'Aarav Sharma',
      userPhone: '+919876543210',
      windows: [{date: '2026-12-26', slot: 'Evening'}],
      language: 'Hinglish',
      question: 'Career switch & promotion timing? (2027)',
      status: 'requested',
      scheduledAt: '2026-12-26T14:00:00.000Z', // 7:30 PM IST
      meetLink: null,
      guideName: null,
      nextStep: null,
      cancelReason: null,
      whatsappHandoffShown: true,
      createdAt: '2026-12-23T08:00:00.000Z',
      updatedAt: '2026-12-23T08:00:00.000Z',
    };

    const dtIst = formatCallBookingDateTimeIst(sampleCall);
    expect(dtIst).toMatch(/26 Dec/);
    expect(dtIst).toMatch(/7:30\s*PM/i);

    const msg = buildCallWhatsAppBookingMessage({
      id: sampleCall.id,
      name: sampleCall.userName,
      phone: sampleCall.userPhone,
      dateTimeIst: dtIst,
      topic: sampleCall.question,
      language: sampleCall.language,
      paymentStatus: 'paid',
      paymentAmountInr: 1000,
    });

    const lines = msg.split('\n');
    expect(lines).toHaveLength(8);
    expect(lines[0]).toBe('New astrologer call booking');
    expect(lines[1]).toBe('Booking ID: call_2026_abc123');
    expect(lines[2]).toBe('Payment: Paid INR 1000');
    expect(lines[3]).toBe('Name: Aarav Sharma');
    expect(lines[4]).toBe('Phone: +919876543210');
    expect(lines[5]).toBe('Question: Career switch & promotion timing? (2027)');
    expect(lines[6]).toMatch(/^Preferred windows \(IST\): .*26 Dec.*7:30\s*PM/i);
    expect(lines[7]).toBe('Language: Hinglish');

    const url = buildCallWhatsAppHandoffUrl(sampleCall);
    expect(url.startsWith('https://wa.me/919180281884?text=')).toBe(true);
    // Special characters (&, ?, newlines) must be properly URL-encoded
    const queryPart = url.slice('https://wa.me/919180281884?text='.length);
    expect(queryPart).not.toContain('&');
    expect(queryPart).not.toContain('?');
    expect(queryPart).not.toContain('\n');
    expect(decodeURIComponent(queryPart)).toBe(msg);

    // Mobile detection helper
    expect(
      isMobileUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148')
    ).toBe(true);
    expect(
      isMobileUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/126.0.0.0')
    ).toBe(false);
  });

  it('B2: shows Send booking on WhatsApp ONLY after successful booking (never in unsubmitted form) and auto-opens once on mobile', () => {
    // Default unsubmitted GuideTab renders request form — MUST NOT render the hand-off button yet
    const formHtml = renderToString(
      React.createElement(AppStoreProvider, {initialLanguage: 'en'}, React.createElement(GuideTab))
    );
    expect(formHtml).toContain('guide-call-form');
    expect(formHtml).not.toContain('guide-whatsapp-handoff-btn');
    expect(formHtml).not.toContain('Send details on WhatsApp');

    // Verify GuideTab source renders guide-whatsapp-handoff-btn inside renderCallStatusCard (post-booking),
    // uses target="_blank" rel="noopener noreferrer", triggers mobile auto-open once via ref guard,
    // calls markCallWhatsappHandoffShown, and tracks post_booking_whatsapp + call_whatsapp_handoff_click without window.open
    const guideSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/tabs/GuideTab.tsx'),
      'utf8'
    );
    expect(guideSrc).toContain('guide-whatsapp-handoff-btn');
    expect(guideSrc).toContain('Send details on WhatsApp');
    expect(guideSrc).toContain('buildCallWhatsAppHandoffUrl');
    expect(guideSrc).toContain('isMobileUserAgent()');
    expect(guideSrc).toContain('autoOpenedCallIdsRef');
    expect(guideSrc).toContain("'call_whatsapp_handoff_click'");
    expect(guideSrc).toContain("'post_booking_whatsapp'");
    expect(guideSrc).toContain('api.markCallWhatsappHandoffShown');
    expect(guideSrc).not.toContain('window.open');
  });

  it('B3: records whatsappHandoffShown=true on booking, enforces ownership on /whatsapp-handoff endpoint, and records call_whatsapp_handoff_click analytics', async () => {
    const db = getAdminDb();
    await db.collection('entitlements').doc('u_call_owner_1').set({
      uid: 'u_call_owner_1',
      clarityPackUnlocked: true,
      guideCallIncluded: true,
      product: 'clarity_pack_call',
      mode: 'LIVE',
      activeOrderId: 'ord_handoff_1',
      unlockedAt: '2026-12-23T08:00:00.000Z',
      updatedAt: '2026-12-23T08:00:00.000Z',
    });

    // Service layer persistence
    const {callRequest} = await createCallRequest({
      uid: 'u_call_owner_1',
      userName: 'Priya Verma',
      userPhone: '+919844556677',
      windows: [
        {date: '2026-12-27', slot: 'Morning'},
        {date: '2026-12-28', slot: 'Evening'},
      ],
      language: 'English',
      question: 'Best months for relocation?',
      birthDetails: {
        name: 'Priya Verma',
        dob: '1993-10-08',
        tob: '09:15',
        timeUnknown: false,
        pob: 'Hyderabad, Telangana',
        gender: 'female',
      },
    });
    expect(callRequest.whatsappHandoffShown).toBe(true);

    const fetched = await getLatestUserCallRequest('u_call_owner_1');
    expect(fetched?.id).toBe(callRequest.id);
    expect(fetched?.whatsappHandoffShown).toBe(true);

    // Owner vs non-owner check on markCallWhatsappHandoffShown
    await expect(
      markCallWhatsappHandoffShown(callRequest.id, 'u_other_attacker')
    ).rejects.toThrow(/Not authorized/i);
    const validOwner = await markCallWhatsappHandoffShown(callRequest.id, 'u_call_owner_1');
    expect(validOwner.callRequest.whatsappHandoffShown).toBe(true);

    // End-to-end HTTP routes: POST /api/calls/request, POST /api/calls/:id/whatsapp-handoff, POST /api/analytics/event
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter());
    const {baseUrl, close} = await startTempServer(app);

    try {
      await db.collection('entitlements').doc('u_http_call_1').set({
        uid: 'u_http_call_1',
        clarityPackUnlocked: true,
        guideCallIncluded: true,
        product: 'clarity_pack_call',
        mode: 'LIVE',
        activeOrderId: 'ord_handoff_http_1',
        unlockedAt: '2026-12-23T08:00:00.000Z',
        updatedAt: '2026-12-23T08:00:00.000Z',
      });

      const ownerToken = issueBetaSessionToken({
        uid: 'u_http_call_1',
        phone: '+919855667788',
        authMode: 'firebase_sms',
      });
      const otherToken = issueBetaSessionToken({
        uid: 'u_http_call_other',
        phone: '+919855667799',
        authMode: 'firebase_sms',
      });

      const createRes = await fetch(`${baseUrl}/api/calls/request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          userName: 'Meera Nair',
          windows: [
            {date: '2027-01-10', slot: 'Morning'},
            {date: '2027-01-11', slot: 'Evening'},
          ],
          language: 'English',
          question: 'When is a supportive period for my career transition?',
          birthDetails: {
            name: 'Meera Nair',
            dob: '1991-01-25',
            tob: '06:30',
            timeUnknown: false,
            pob: 'Kochi, Kerala',
            gender: 'female',
          },
        }),
      });
      expect(createRes.status).toBe(200);
      const createdBody = (await createRes.json()) as {
        ok: boolean;
        callRequest: CallRequestRecord;
      };
      expect(createdBody.ok).toBe(true);
      expect(createdBody.callRequest.whatsappHandoffShown).toBe(true);

      // Non-owner cannot mark someone else's booking handoff (HTTP 403)
      const hijackRes = await fetch(
        `${baseUrl}/api/calls/${encodeURIComponent(createdBody.callRequest.id)}/whatsapp-handoff`,
        {
          method: 'POST',
          headers: {Authorization: `Bearer ${otherToken}`},
        }
      );
      expect(hijackRes.status).toBe(403);

      // Owner succeeds
      const markRes = await fetch(
        `${baseUrl}/api/calls/${encodeURIComponent(createdBody.callRequest.id)}/whatsapp-handoff`,
        {
          method: 'POST',
          headers: {Authorization: `Bearer ${ownerToken}`},
        }
      );
      expect(markRes.status).toBe(200);
      const markBody = (await markRes.json()) as {
        ok: boolean;
        callRequest: CallRequestRecord;
      };
      expect(markBody.ok).toBe(true);
      expect(markBody.callRequest.whatsappHandoffShown).toBe(true);

      // Analytics event call_whatsapp_handoff_click accepted and stored
      const evRes = await fetch(`${baseUrl}/api/analytics/event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({
          event: 'call_whatsapp_handoff_click',
          visitorKey: 'u_http_call_1',
        }),
      });
      expect(evRes.status).toBe(200);
      const events = await listAllFunnelEvents();
      expect(events.some((e) => e.event === 'call_whatsapp_handoff_click')).toBe(true);
    } finally {
      await close();
    }
  });
});
