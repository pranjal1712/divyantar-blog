import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  decodeAttributionDisplayValue,
  extractNormalizedUserAttribution,
  normalizeAcquisitionSource,
  sanitizeAttributionLabel,
  STANDARD_SOURCE_OPTIONS,
} from '../config/sourceAttribution.ts';
import {issueBetaSessionToken} from '../api/auth/betaSessionToken.ts';
import {
  clearRazorpayStateForTests,
  setRazorpayApiClientForTests,
} from '../api/billing/razorpayService.ts';
import {resetBillingMemoryForTest} from '../api/billing/service.ts';
import {setCallNotificationFetchForTests} from '../api/calls/notifications.ts';
import {
  resetCallsMemoryForTest,
  scheduleCallRequest,
} from '../api/calls/service.ts';
import {resetLaunchFlagOverridesForTest} from '../api/config/launchDefaults.ts';
import {
  clearAnalyticsRollupCacheForTest,
  getConsoleAnalyticsDashboard,
} from '../api/console/analyticsRollup.ts';
import {setConsoleTokenVerifierForTest} from '../api/console/dataAuth.ts';
import {getConsoleUserDetail, listConsoleUsers} from '../api/console/dataService.ts';
import {getAdminDb, resetIsolatedTestDbForTest} from '../api/firebaseAdmin.ts';
import {createApiRouter} from '../api/index.ts';
import {resetOrdersMemoryForTest} from '../api/orders/service.ts';
import {resetSurveysMemoryForTest} from '../api/surveys/service.ts';
import {
  buildCallWhatsAppBookingMessage,
  buildCallWhatsAppHandoffUrl,
  buildPreBookingWhatsAppMessage,
  buildPreBookingWhatsAppUrl,
  formatCallDetailsForCopy,
} from '../src/lib/callWhatsAppHandoff.ts';
import {extractCampaignAttributionFromSearch} from '../src/lib/landingAttribution.ts';
import {ASTROLOGER_CALL_OFFER, BILLING_CATALOG_ITEMS} from '../src/lib/pricingCatalog.ts';
import {PublicPricingPage} from '../src/components/screens/PublicPricingPage.tsx';
import {GuideTab} from '../src/components/tabs/GuideTab.tsx';
import {AppStoreProvider} from '../src/store/useAppStore.tsx';
import type {CallRequestRecord} from '../src/types/ops.ts';

process.env.DIVTARA_TEST_DB = 'memory';

const ROOT = process.cwd();
const TEST_KEY_ID = 'rzp_live_CallFollowupKey1000';
const TEST_KEY_SECRET = 'rzp_live_call_followup_secret_987654';

function signRazorpayCheckout(orderId: string, paymentId: string): string {
  return crypto
    .createHmac('sha256', TEST_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

const VALID_BIRTH_DETAILS = {
  name: 'Ananya Deshmukh',
  dob: '1994-06-15',
  tob: '09:45',
  timeUnknown: false,
  pob: 'Pune, Maharashtra',
  gender: 'female' as const,
};

const VALID_DRAFT = {
  userName: 'Ananya Deshmukh',
  topic: 'Career',
  windows: [
    {date: '2027-01-18', slot: 'Morning' as const},
    {date: '2027-01-19', slot: 'Evening' as const},
  ],
  language: 'English' as const,
  question: 'Should I switch roles before Q2 or wait for a promotion?',
  birthDetails: VALID_BIRTH_DETAILS,
};

let server: http.Server;
let baseUrl = '';

async function httpJson(
  urlPath: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {}
): Promise<{status: number; json: Record<string, unknown>}> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  let payload: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(options.body);
  }
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method ?? 'GET',
    headers,
    body: payload,
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = {raw: text};
  }
  return {status: res.status, json};
}

describe('Paid Call Booking Follow-up: INR 1,000 price, Birth details, Localized WhatsApp, Funnel & Meta UTMs', () => {
  const savedEnv: Record<string, string | undefined> = {};
  const trackedEnv = [
    'PAYWALL_MODE',
    'PAYMENTS_MODE',
    'RAZORPAY_KEY_ID',
    'RAZORPAY_KEY_SECRET',
    'RESEND_API_KEY',
  ];

  beforeAll(async () => {
    for (const k of trackedEnv) savedEnv[k] = process.env[k];
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter());
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    setConsoleTokenVerifierForTest(null);
    clearRazorpayStateForTests();
    setCallNotificationFetchForTests(null);
    for (const k of trackedEnv) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    resetIsolatedTestDbForTest();
    resetCallsMemoryForTest();
    resetOrdersMemoryForTest();
    resetBillingMemoryForTest();
    resetSurveysMemoryForTest();
    clearRazorpayStateForTests();
    clearAnalyticsRollupCacheForTest();
    setCallNotificationFetchForTests(null);
    resetLaunchFlagOverridesForTest();
    process.env.PAYWALL_MODE = 'live';
    process.env.PAYMENTS_MODE = 'live';
    process.env.RAZORPAY_KEY_ID = TEST_KEY_ID;
    process.env.RAZORPAY_KEY_SECRET = TEST_KEY_SECRET;
    delete process.env.RESEND_API_KEY;
  });

  afterEach(() => {
    setConsoleTokenVerifierForTest(null);
    vi.restoreAllMocks();
  });

  // =========================================================================
  // 1. SINGLE CONFIGURED INR 1,000 PRICE ACROSS ORDER, PRICING PAGE & BOOKING UI
  // =========================================================================

  it('1. Enforces INR 1,000 (30 min inclusive) on catalog, pricing page, booking UI, and Razorpay order', async () => {
    expect(ASTROLOGER_CALL_OFFER.priceInr).toBe(1000);
    expect(ASTROLOGER_CALL_OFFER.durationMinutes).toBe(30);
    expect(BILLING_CATALOG_ITEMS.session_astrologer.priceInr).toBe(1000);

    // Public pricing page shows the 1-on-1 astrologer call at ₹1,000 for 30 min
    const pricingHtml = renderToStaticMarkup(React.createElement(PublicPricingPage));
    expect(pricingHtml).toContain('₹1,000');
    expect(pricingHtml).toContain('30 min');
    expect(pricingHtml).toContain('Book 30-min call (₹1,000)');
    expect(pricingHtml).toContain('/start?tab=guide');

    // GuideTab renders INR 1,000 in English, Hindi (Devanagari), and Hinglish without mixing
    const guideEn = renderToStaticMarkup(
      React.createElement(AppStoreProvider, {initialLanguage: 'en'}, React.createElement(GuideTab))
    );
    expect(guideEn).toContain('Pay INR 1,000 and book');
    expect(guideEn).toContain('Have a question before booking?');
    expect(guideEn).toContain('Ask us on WhatsApp');
    expect(guideEn).toContain('guide-birth-dob');
    expect(guideEn).toContain('guide-birth-time-unknown');
    expect(guideEn).toContain('guide-birth-pob');
    expect(guideEn).toContain('guide-call-faq');
    // Zero invented reviews / star ratings / astrologer names in visible text
    const guideEnVisibleText = guideEn.replace(/<[^>]+>/g, ' ');
    expect(guideEnVisibleText).not.toMatch(/4\.9|5\.0|\d+\s*(star|review)|Acharya|Pandit/i);

    const guideHi = renderToStaticMarkup(
      React.createElement(AppStoreProvider, {initialLanguage: 'hi'}, React.createElement(GuideTab))
    );
    expect(guideHi).toContain('₹1,000 देकर बुक करें');
    expect(guideHi).toContain('जन्म विवरण');
    expect(guideHi).toContain('बुक करने से पहले कोई सवाल है?');
    expect(guideHi).toContain('व्हाट्सऐप पर पूछें');
    expect(guideHi).not.toContain('Pay INR 1,000 and book');
    expect(guideHi).not.toContain('Have a question before booking?');

    const guideHinglish = renderToStaticMarkup(
      React.createElement(
        AppStoreProvider,
        {initialLanguage: 'hinglish'},
        React.createElement(GuideTab)
      )
    );
    expect(guideHinglish).toContain('INR 1,000 pay karein aur book karein');
    expect(guideHinglish).toContain('Book karne se pehle koi sawaal hai?');
    expect(guideHinglish).toContain('WhatsApp par poochein');
    expect(guideHinglish).not.toContain('Pay INR 1,000 and book');

    // Razorpay order is created for exactly 100000 paise (INR 1,000)
    const token = issueBetaSessionToken({
      uid: 'u_price_check_1',
      phone: '+919800001000',
      authMode: 'firebase_sms',
    });
    let createdAmount = 0;
    setRazorpayApiClientForTests({
      async createOrder(params) {
        createdAmount = params.amount;
        return {
          id: 'order_price_1000',
          amount: params.amount,
          currency: 'INR',
          receipt: params.receipt,
          status: 'created',
        };
      },
      async fetchPayment(paymentId) {
        return {
          id: paymentId,
          order_id: 'order_price_1000',
          amount: 100000,
          currency: 'INR',
          status: 'captured',
        };
      },
    });
    const orderRes = await httpJson('/api/billing/razorpay/order', {
      method: 'POST',
      token,
      body: {productId: 'session_astrologer', callBookingDraft: VALID_DRAFT},
    });
    expect(orderRes.status).toBe(200);
    expect(createdAmount).toBe(100000);
    expect(orderRes.json.amount).toBe(100000);
  });

  // =========================================================================
  // 2. BOOKING BLOCKED WITHOUT FULL BIRTH DETAILS (ALLOWS timeUnknown=true)
  // =========================================================================

  it('2. Blocks booking (HTTP 400) when birth details are missing or incomplete, and accepts timeUnknown=true', async () => {
    const uid = 'u_birth_validation_1';
    const token = issueBetaSessionToken({
      uid,
      phone: '+919800002000',
      authMode: 'firebase_sms',
    });

    setRazorpayApiClientForTests({
      async createOrder(params) {
        return {
          id: 'order_birth_ok_1',
          amount: params.amount,
          currency: 'INR',
          receipt: params.receipt,
          status: 'created',
        };
      },
      async fetchPayment(paymentId) {
        return {
          id: paymentId,
          order_id: 'order_birth_ok_1',
          amount: 100000,
          currency: 'INR',
          status: 'captured',
        };
      },
    });

    // (a) Completely missing birthDetails -> 400 on /api/billing/razorpay/order
    const {birthDetails: _omit, ...draftWithoutBirth} = VALID_DRAFT;
    const missingOrder = await httpJson('/api/billing/razorpay/order', {
      method: 'POST',
      token,
      body: {productId: 'session_astrologer', callBookingDraft: draftWithoutBirth},
    });
    expect(missingOrder.status).toBe(400);

    // (b) Missing DOB -> 400
    const missingDob = await httpJson('/api/billing/razorpay/order', {
      method: 'POST',
      token,
      body: {
        productId: 'session_astrologer',
        callBookingDraft: {
          ...VALID_DRAFT,
          birthDetails: {...VALID_BIRTH_DETAILS, dob: ''},
        },
      },
    });
    expect(missingDob.status).toBe(400);

    // (c) Missing TOB when timeUnknown=false -> 400
    const missingTob = await httpJson('/api/billing/razorpay/order', {
      method: 'POST',
      token,
      body: {
        productId: 'session_astrologer',
        callBookingDraft: {
          ...VALID_DRAFT,
          birthDetails: {...VALID_BIRTH_DETAILS, tob: '', timeUnknown: false},
        },
      },
    });
    expect(missingTob.status).toBe(400);

    // (d) Missing POB -> 400
    const missingPob = await httpJson('/api/billing/razorpay/order', {
      method: 'POST',
      token,
      body: {
        productId: 'session_astrologer',
        callBookingDraft: {
          ...VALID_DRAFT,
          birthDetails: {...VALID_BIRTH_DETAILS, pob: '   '},
        },
      },
    });
    expect(missingPob.status).toBe(400);

    // (e) Also blocked with 400 on direct /api/calls/request even when user has a prepaid entitlement
    const db = getAdminDb();
    await db.collection('entitlements').doc(uid).set({
      uid,
      clarityPackUnlocked: true,
      guideCallIncluded: true,
      product: 'clarity_pack_call',
      mode: 'LIVE',
      activeOrderId: 'ord_ent_birth_1',
      unlockedAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-01T00:00:00.000Z',
    });
    const missingDirect = await httpJson('/api/calls/request', {
      method: 'POST',
      token,
      body: draftWithoutBirth,
    });
    expect(missingDirect.status).toBe(400);
    expect((await db.collection('callRequests').get()).docs).toHaveLength(0);

    // (f) timeUnknown=true with valid name, dob, pob succeeds and stores timeUnknown=true
    const timeUnknownOk = await httpJson('/api/calls/request', {
      method: 'POST',
      token,
      body: {
        ...VALID_DRAFT,
        birthDetails: {
          name: 'Ananya Deshmukh',
          dob: '1994-06-15',
          tob: '',
          timeUnknown: true,
          pob: 'Pune, Maharashtra',
          gender: 'female',
        },
      },
    });
    expect(timeUnknownOk.status).toBe(200);
    const created = timeUnknownOk.json.callRequest as CallRequestRecord;
    expect(created.birthDetails?.timeUnknown).toBe(true);
    expect(created.birthDetails?.tob).toBe('');
    expect(created.birthDetails?.dob).toBe('1994-06-15');
    expect(created.birthDetails?.pob).toBe('Pune, Maharashtra');
    expect(created.birthDetails?.gender).toBe('female');
  });

  // =========================================================================
  // 3. NO BOOKING WITHOUT VERIFIED PAYMENT + MY BOOKINGS + SCHEDULED TIME
  // =========================================================================

  it('3. Creates booking with birthDetails only after verified payment, surfaces it in GET /api/calls/my, and reflects scheduled time', async () => {
    const uid = 'u_verified_booking_1';
    const token = issueBetaSessionToken({
      uid,
      phone: '+919800003000',
      authMode: 'firebase_sms',
    });

    // Unpaid user gets 402
    const unpaidRes = await httpJson('/api/calls/request', {
      method: 'POST',
      token,
      body: VALID_DRAFT,
    });
    expect(unpaidRes.status).toBe(402);

    const mockOrderId = 'order_followup_3000';
    const mockPaymentId = 'pay_followup_3000';
    setRazorpayApiClientForTests({
      async createOrder(params) {
        return {
          id: mockOrderId,
          amount: params.amount,
          currency: 'INR',
          receipt: params.receipt,
          status: 'created',
        };
      },
      async fetchPayment(paymentId) {
        return {
          id: paymentId,
          order_id: mockOrderId,
          amount: 100000,
          currency: 'INR',
          status: 'captured',
        };
      },
      async fetchOrder(orderId) {
        return {
          id: orderId,
          amount: 100000,
          currency: 'INR',
          status: 'paid',
        };
      },
    });

    const orderRes = await httpJson('/api/billing/razorpay/order', {
      method: 'POST',
      token,
      body: {productId: 'session_astrologer', callBookingDraft: VALID_DRAFT},
    });
    expect(orderRes.status).toBe(200);

    // Before verify: GET /api/calls/my is empty
    const myBefore = await httpJson('/api/calls/my', {token});
    expect(myBefore.status).toBe(200);
    expect(myBefore.json.calls).toEqual([]);

    // Verify payment -> creates booking with full birthDetails
    const verifyRes = await httpJson('/api/billing/razorpay/verify', {
      method: 'POST',
      token,
      body: {
        razorpay_order_id: mockOrderId,
        razorpay_payment_id: mockPaymentId,
        razorpay_signature: signRazorpayCheckout(mockOrderId, mockPaymentId),
      },
    });
    expect(verifyRes.status).toBe(200);
    const booked = verifyRes.json.callRequest as CallRequestRecord;
    expect(booked.paymentStatus).toBe('paid');
    expect(booked.paymentAmountInr).toBe(1000);
    expect(booked.birthDetails).toEqual(VALID_BIRTH_DETAILS);
    expect(booked.topic).toBe('Career');

    // GET /api/calls/my returns the booking
    const myAfter = await httpJson('/api/calls/my', {token});
    expect(myAfter.status).toBe(200);
    const myCalls = myAfter.json.calls as CallRequestRecord[];
    expect(myCalls).toHaveLength(1);
    expect(myCalls[0].id).toBe(booked.id);
    expect(myCalls[0].birthDetails?.pob).toBe('Pune, Maharashtra');

    // Staff schedules the call -> GET /api/calls/my immediately shows confirmed time + join link
    await scheduleCallRequest(booked.id, {
      scheduledAt: '2027-01-18T05:30:00.000Z',
      meetLink: 'https://meet.google.com/div-call-1000',
      guideName: 'Guide Team',
    });
    const myScheduled = await httpJson('/api/calls/my', {token});
    expect(myScheduled.status).toBe(200);
    const scheduledCall = (myScheduled.json.calls as CallRequestRecord[])[0];
    expect(scheduledCall.status).toBe('scheduled');
    expect(scheduledCall.scheduledAt).toBe('2027-01-18T05:30:00.000Z');
    expect(scheduledCall.meetLink).toBe('https://meet.google.com/div-call-1000');

    // Copy details helper for Console Calls includes birth details, payment, windows, and question
    const copiedText = formatCallDetailsForCopy(scheduledCall);
    expect(copiedText).toContain(booked.id);
    expect(copiedText).toContain('Paid INR 1,000');
    expect(copiedText).toContain('Ananya Deshmukh');
    expect(copiedText).toContain('1994-06-15');
    expect(copiedText).toContain('09:45');
    expect(copiedText).toContain('Pune, Maharashtra');
    expect(copiedText).toContain('Female');
    expect(copiedText).toContain('Should I switch roles before Q2');

    // ServicesTab renders My bookings section (loaded via listMyCallRequests) and AskTab has post-answer offer
    const servicesSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/tabs/ServicesTab.tsx'),
      'utf8'
    );
    expect(servicesSrc).toContain('listMyCallRequests');
    expect(servicesSrc).toContain('you-my-bookings-section');
    expect(servicesSrc).toContain('My bookings');
    expect(servicesSrc).toContain('formatIstDateTime');

    const askSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/AskTab.tsx'), 'utf8');
    expect(askSrc).toContain('ask-astrologer-call-offer');
    expect(askSrc).toContain('Want to talk it through with an astrologer?');

    const consoleCallsSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/ConsoleCallsPage.tsx'),
      'utf8'
    );
    expect(consoleCallsSrc).toContain('call-birth-details-');
    expect(consoleCallsSrc).toContain('call-copy-details-');
    expect(consoleCallsSrc).toContain('Copy details');
  });

  // =========================================================================
  // 4. LOCALIZED WHATSAPP PREFILLS (EN, HINDI DEVANAGARI, HINGLISH) — ZERO MIXING
  // =========================================================================

  it('4. Builds post-payment and pre-payment WhatsApp prefills with all fields strictly in English, Hindi (Devanagari), and Hinglish', () => {
    const sampleCall: CallRequestRecord = {
      id: 'call_ord_wa_1000',
      uid: 'u_wa_1',
      packId: null,
      userName: 'Ananya Deshmukh',
      userPhone: '+919876543210',
      birthDetails: VALID_BIRTH_DETAILS,
      topic: 'Career',
      windows: [
        {date: '2027-01-18', slot: 'Morning'},
        {date: '2027-01-19', slot: 'Evening'},
      ],
      language: 'Hindi',
      question: 'Career switch timing in 2027',
      status: 'requested',
      scheduledAt: null,
      meetLink: null,
      guideName: null,
      nextStep: null,
      cancelReason: null,
      paymentStatus: 'paid',
      paymentAmountInr: 1000,
      createdAt: '2027-01-01T08:00:00.000Z',
      updatedAt: '2027-01-01T08:00:00.000Z',
    };

    // ENGLISH
    const urlEn = buildCallWhatsAppHandoffUrl(sampleCall, {uiLanguage: 'en'});
    expect(urlEn.startsWith('https://wa.me/919180281884?text=')).toBe(true);
    const decodedEn = decodeURIComponent(urlEn.split('?text=')[1]);
    expect(decodedEn).toContain('Booking ID: call_ord_wa_1000');
    expect(decodedEn).toContain('Payment: Paid INR 1000');
    expect(decodedEn).toContain('Name: Ananya Deshmukh');
    expect(decodedEn).toContain('Phone: +919876543210');
    expect(decodedEn).toContain('Date of birth:');
    expect(decodedEn).toContain('1994');
    expect(decodedEn).toContain('Time of birth: 09:45');
    expect(decodedEn).toContain('Place of birth: Pune, Maharashtra');
    expect(decodedEn).toContain('Gender: Female');
    expect(decodedEn).toContain('Question: Career switch timing in 2027');
    expect(decodedEn).toContain('Preferred windows (IST):');
    expect(decodedEn).toContain('Language: Hindi');

    // HINDI (Devanagari — zero English field labels!)
    const urlHi = buildCallWhatsAppHandoffUrl(sampleCall, {uiLanguage: 'hi'});
    const decodedHi = decodeURIComponent(urlHi.split('?text=')[1]);
    expect(decodedHi).toContain('बुकिंग आईडी: call_ord_wa_1000');
    expect(decodedHi).toContain('भुगतान: ₹1,000 भुगतान हो गया');
    expect(decodedHi).toContain('नाम: Ananya Deshmukh');
    expect(decodedHi).toContain('फ़ोन: +919876543210');
    expect(decodedHi).toContain('जन्म तारीख:');
    expect(decodedHi).toContain('जन्म समय: 09:45');
    expect(decodedHi).toContain('जन्म स्थान: Pune, Maharashtra');
    expect(decodedHi).toContain('लिंग: महिला');
    expect(decodedHi).toContain('सवाल: Career switch timing in 2027');
    expect(decodedHi).toContain('पसंदीदा समय (IST):');
    expect(decodedHi).toContain('कॉल की भाषा: हिन्दी');
    expect(decodedHi).not.toMatch(/\b(Booking ID|Date of birth|Time of birth|Place of birth|Gender|Question):/);

    // HINDI with timeUnknown=true
    const hiUnknownMsg = buildCallWhatsAppBookingMessage({
      id: 'call_hi_unk',
      name: 'प्रिया',
      dob: '1995-03-10',
      tob: '',
      timeUnknown: true,
      pob: 'जयपुर',
      dateTimeIst: 'सुबह',
      topic: 'करियर',
      language: 'Hindi',
      uiLanguage: 'hi',
    });
    expect(hiUnknownMsg).toContain('जन्म समय: जन्म समय ज्ञात नहीं');

    // HINGLISH
    const urlHinglish = buildCallWhatsAppHandoffUrl(
      {
        ...sampleCall,
        birthDetails: {...VALID_BIRTH_DETAILS, tob: '', timeUnknown: true},
      },
      {uiLanguage: 'hinglish'}
    );
    const decodedHinglish = decodeURIComponent(urlHinglish.split('?text=')[1]);
    expect(decodedHinglish).toContain('Hi Divyantar, mera 30-minute session book ho gaya hai.');
    expect(decodedHinglish).toContain('Booking ID: call_ord_wa_1000');
    expect(decodedHinglish).toContain('Payment: Paid INR 1000');
    expect(decodedHinglish).toContain('Naam: Ananya Deshmukh');
    expect(decodedHinglish).toContain('Janam tareekh:');
    expect(decodedHinglish).toContain('Janam samay: Time pata nahi');
    expect(decodedHinglish).toContain('Janam sthan: Pune, Maharashtra');
    expect(decodedHinglish).toContain('Sawaal: Career switch timing in 2027');
    expect(decodedHinglish).toContain('Call bhasha: Hindi');

    // PRE-PAYMENT WHATSAPP PREFILL (EN / HI / HINGLISH)
    const preEn = buildPreBookingWhatsAppMessage({
      name: 'Ananya',
      topic: 'Career',
      uiLanguage: 'en',
    });
    expect(preEn).toContain('Name: Ananya');
    expect(preEn).toContain('Topic: Career');
    expect(preEn).toContain('30-minute session (INR 1000)');

    const preHi = buildPreBookingWhatsAppMessage({
      name: 'अनन्या',
      topic: 'करियर',
      uiLanguage: 'hi',
    });
    expect(preHi).toContain('नाम: अनन्या');
    expect(preHi).toContain('विषय: करियर');
    expect(preHi).toContain('₹1,000');
    expect(preHi).not.toContain('Name:');

    const preHinglishUrl = buildPreBookingWhatsAppUrl({
      name: 'Ananya',
      topic: 'Career',
      uiLanguage: 'hinglish',
    });
    expect(preHinglishUrl.startsWith('https://wa.me/919180281884?text=')).toBe(true);
    const decodedPreHinglish = decodeURIComponent(preHinglishUrl.split('?text=')[1]);
    expect(decodedPreHinglish).toContain('Naam: Ananya');
    expect(decodedPreHinglish).toContain('main 30-minute session (INR 1000)');
  });

  // =========================================================================
  // 5. BOOKING FUNNEL EVENTS & CONSOLE DASHBOARD ROLLUP
  // =========================================================================

  it('5. Tracks all 7 booking funnel events and rolls them up into Console Analytics Dashboard', async () => {
    const token = issueBetaSessionToken({
      uid: 'u_funnel_user_1',
      phone: '+919800005000',
      authMode: 'firebase_sms',
    });

    const eventsToLog = [
      {event: 'booking_view', visitorKey: 'v_book_1'},
      {event: 'booking_view', visitorKey: 'v_book_2'},
      {event: 'details_done', visitorKey: 'v_book_1'},
      {event: 'details_done', visitorKey: 'v_book_2'},
      {event: 'checkout_open', visitorKey: 'v_book_1'},
      {event: 'checkout_open', visitorKey: 'v_book_2'},
      {event: 'payment_success', visitorKey: 'v_book_1'},
      {event: 'payment_failed', visitorKey: 'v_book_2'},
      {event: 'pre_booking_whatsapp', visitorKey: 'v_book_2'},
      {event: 'post_booking_whatsapp', visitorKey: 'v_book_1'},
    ];

    for (const item of eventsToLog) {
      const res = await httpJson('/api/analytics/event', {
        method: 'POST',
        token,
        body: item,
      });
      expect(res.status).toBe(200);
    }

    clearAnalyticsRollupCacheForTest();
    const dashboard = await getConsoleAnalyticsDashboard({preset: 'today'});
    expect(dashboard.bookingFunnel).toBeDefined();
    const bf = dashboard.bookingFunnel!;
    const stepCounts = Object.fromEntries(bf.steps.map((s) => [s.key, s.count]));
    expect(stepCounts).toEqual({
      bookingView: 2,
      detailsDone: 2,
      checkoutOpen: 2,
      paymentSuccess: 1,
    });
    expect(bf.paymentFailed).toBe(1);
    expect(bf.preBookingWhatsapp).toBe(1);
    expect(bf.postBookingWhatsapp).toBe(1);
  });

  // =========================================================================
  // 6. META UTM MAPPING, URL DECODING (+ / %20), AD NAME IN USERS & DASHBOARD
  // =========================================================================

  it('6. Maps Meta UTM sources (IG/MSG/AN/FB) accurately, decodes + and %20 in campaign/ad names, and surfaces adName in Users & Dashboard', async () => {
    // Standard source options include the new Meta placements
    expect(STANDARD_SOURCE_OPTIONS).toContain('Instagram ads');
    expect(STANDARD_SOURCE_OPTIONS).toContain('Messenger ads');
    expect(STANDARD_SOURCE_OPTIONS).toContain('Audience Network');

    // Case-insensitive Meta UTM mapping
    expect(
      normalizeAcquisitionSource({utmSource: 'Facebook', utmMedium: 'paid'})
    ).toBe('Facebook/Meta ads');
    expect(
      normalizeAcquisitionSource({utmSource: 'FB', utmMedium: 'cpc'})
    ).toBe('Facebook/Meta ads');
    expect(
      normalizeAcquisitionSource({utmSource: 'META', utmMedium: 'paid_social'})
    ).toBe('Facebook/Meta ads');

    // Instagram paid vs organic distinction
    expect(
      normalizeAcquisitionSource({utmSource: 'IG', utmMedium: 'paid'})
    ).toBe('Instagram ads');
    expect(
      normalizeAcquisitionSource({utmSource: 'Instagram', utmMedium: 'cpc'})
    ).toBe('Instagram ads');
    expect(
      normalizeAcquisitionSource({utmSource: 'instagram', utmMedium: 'paid_social'})
    ).toBe('Instagram ads');
    expect(
      normalizeAcquisitionSource({utmSource: 'ig', utmMedium: 'organic'})
    ).toBe('Instagram');
    expect(normalizeAcquisitionSource({utmSource: 'instagram'})).toBe('Instagram');

    // Messenger ads & Audience Network
    expect(normalizeAcquisitionSource({utmSource: 'MSG', utmMedium: 'paid'})).toBe(
      'Messenger ads'
    );
    expect(normalizeAcquisitionSource({utmSource: 'msg'})).toBe('Messenger ads');
    expect(normalizeAcquisitionSource({utmSource: 'AN', utmMedium: 'paid'})).toBe(
      'Audience Network'
    );
    expect(normalizeAcquisitionSource({utmSource: 'an'})).toBe('Audience Network');

    // URL decoding: '+' and '%20' both become clean spaces; PII still stripped
    expect(decodeAttributionDisplayValue('Career+Switch%202027_Reel+01')).toBe(
      'Career Switch 2027_Reel 01'
    );
    expect(sanitizeAttributionLabel('Founder+Story%20Hindi%20Hook+2')).toBe(
      'Founder Story Hindi Hook 2'
    );
    expect(sanitizeAttributionLabel('test@example.com')).toBeUndefined();
    expect(sanitizeAttributionLabel('+919876543210')).toBeUndefined();

    // URL query extraction preserves decoded human-readable campaign & ad name (utm_content)
    const parsedSearch = extractCampaignAttributionFromSearch(
      '?utm_source=IG&utm_medium=paid&utm_campaign=Career+Clarity%20Jan+2027&utm_content=Reel+04%20Timing+Hook'
    );
    expect(parsedSearch.utmSource).toBe('IG');
    expect(parsedSearch.utmMedium).toBe('paid');
    expect(parsedSearch.utmCampaign).toBe('Career Clarity Jan 2027');
    expect(parsedSearch.utmContent).toBe('Reel 04 Timing Hook');

    const normalized = extractNormalizedUserAttribution(parsedSearch, {
      createdAt: '2027-01-01T08:00:00.000Z',
    });
    expect(normalized).toEqual({
      source: 'Instagram ads',
      campaign: 'Career Clarity Jan 2027',
      adName: 'Reel 04 Timing Hook',
      landingPage: '—',
      isPaid: true,
    });

    // Seed user with URL-encoded Meta UTM params in Firestore -> verify Users list, User detail, and Dashboard byAd
    const db = getAdminDb();
    const nowIso = new Date().toISOString();
    await db.collection('users').doc('u_meta_ig_ad_1').set({
      uid: 'u_meta_ig_ad_1',
      name: 'Riya Kapoor',
      phone: '+919811119999',
      createdAt: nowIso,
      updatedAt: nowIso,
      firstTouchAttribution: {
        utmSource: 'ig',
        utmMedium: 'paid',
        utmCampaign: 'Astro+Call%20Campaign',
        utmContent: 'Video+Ad%20V2',
        landingPath: '/start',
      },
    });

    const usersList = await listConsoleUsers({role: 'owner', pageSize: 20});
    const riyaRow = usersList.items.find((u) => u.uid === 'u_meta_ig_ad_1');
    expect(riyaRow).toBeDefined();
    expect(riyaRow?.source).toBe('Instagram ads');
    expect(riyaRow?.campaign).toBe('Astro Call Campaign');
    expect(riyaRow?.adName).toBe('Video Ad V2');

    const riyaDetail = await getConsoleUserDetail({uid: 'u_meta_ig_ad_1', role: 'owner'});
    expect(riyaDetail?.profile.source).toBe('Instagram ads');
    expect(riyaDetail?.profile.campaign).toBe('Astro Call Campaign');
    expect(riyaDetail?.profile.adName).toBe('Video Ad V2');

    clearAnalyticsRollupCacheForTest();
    const dash = await getConsoleAnalyticsDashboard({preset: 'today'});
    const igRow = dash.acquisitionBySource.find((r) => r.source === 'Instagram ads');
    expect(igRow).toBeDefined();
    expect(igRow?.signups).toBe(1);
    expect(igRow?.topAdNames).toContain('Video Ad V2');

    expect(dash.acquisitionByAd).toBeDefined();
    const adRow = dash.acquisitionByAd!.find((a) => a.adName === 'Video Ad V2');
    expect(adRow).toBeDefined();
    expect(adRow?.source).toBe('Instagram ads');
    expect(adRow?.campaign).toBe('Astro Call Campaign');
    expect(adRow?.signups).toBe(1);
  });
});
