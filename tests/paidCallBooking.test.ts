import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  TRACKING_LIVE_AT_ISO,
  UNKNOWN_ACQUISITION_SOURCE,
  normalizeAcquisitionSource,
} from '../config/sourceAttribution.ts';
import {issueBetaSessionToken} from '../api/auth/betaSessionToken.ts';
import {
  clearRazorpayStateForTests,
  setRazorpayApiClientForTests,
} from '../api/billing/razorpayService.ts';
import {resetBillingMemoryForTest} from '../api/billing/service.ts';
import {setCallNotificationFetchForTests} from '../api/calls/notifications.ts';
import {
  createCallRequest,
  getCallRequestById,
  resetCallsMemoryForTest,
} from '../api/calls/service.ts';
import {resetLaunchFlagOverridesForTest} from '../api/config/launchDefaults.ts';
import {setConsoleTokenVerifierForTest} from '../api/console/dataAuth.ts';
import {getAdminDb, resetIsolatedTestDbForTest} from '../api/firebaseAdmin.ts';
import {createApiRouter} from '../api/index.ts';
import {resetOrdersMemoryForTest} from '../api/orders/service.ts';
import {ASTROLOGER_CALL_OFFER} from '../src/lib/pricingCatalog.ts';
import type {CallRequestRecord} from '../src/types/ops.ts';

process.env.DIVTARA_TEST_DB = 'memory';

const ROOT = process.cwd();
const TEST_KEY_ID = 'rzp_live_PaidCallKey9999';
const TEST_KEY_SECRET = 'rzp_live_paid_call_secret_123456';
const TEST_WEBHOOK_SECRET = 'rzp_webhook_paid_call_secret_654321';

function signRazorpayCheckout(orderId: string, paymentId: string): string {
  return crypto
    .createHmac('sha256', TEST_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

function signWebhookBody(rawBody: string): string {
  return crypto
    .createHmac('sha256', TEST_WEBHOOK_SECRET)
    .update(rawBody, 'utf8')
    .digest('hex');
}

const VALID_DRAFT = {
  userName: 'Aarav Sharma',
  windows: [
    {date: '2027-01-15', slot: 'Morning' as const},
    {date: '2027-01-16', slot: 'Evening' as const},
  ],
  language: 'English' as const,
  question: 'When is the best quarter to switch roles in 2027?',
  birthDetails: {
    name: 'Aarav Sharma',
    dob: '1993-08-14',
    tob: '09:30',
    timeUnknown: false,
    pob: 'Bengaluru, Karnataka',
    gender: 'male' as const,
  },
};

let server: http.Server;
let baseUrl = '';

async function httpJson(
  urlPath: string,
  options: {
    method?: string;
    token?: string;
    headers?: Record<string, string>;
    body?: unknown;
    rawBody?: string;
  } = {}
): Promise<{status: number; json: Record<string, unknown>}> {
  const headers: Record<string, string> = {...(options.headers ?? {})};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  let payload: string | undefined;
  if (options.rawBody !== undefined) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    payload = options.rawBody;
  } else if (options.body !== undefined) {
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

describe('Fix 1 (tracking cutoff date) & Fix 2 (paid-only astrologer call booking)', () => {
  const savedEnv: Record<string, string | undefined> = {};
  const trackedEnv = [
    'PAYWALL_MODE',
    'PAYMENTS_MODE',
    'RAZORPAY_KEY_ID',
    'RAZORPAY_KEY_SECRET',
    'RAZORPAY_WEBHOOK_SECRET',
    'RESEND_API_KEY',
  ];

  beforeAll(async () => {
    for (const k of trackedEnv) savedEnv[k] = process.env[k];
    const app = express();
    app.use(
      express.json({
        verify: (req, _res, buf) => {
          (req as express.Request & {rawBody?: Buffer}).rawBody = buf;
        },
      })
    );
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
    clearRazorpayStateForTests();
    setCallNotificationFetchForTests(null);
    resetLaunchFlagOverridesForTest();
    process.env.PAYWALL_MODE = 'live';
    process.env.PAYMENTS_MODE = 'live';
    process.env.RAZORPAY_KEY_ID = TEST_KEY_ID;
    process.env.RAZORPAY_KEY_SECRET = TEST_KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
    delete process.env.RESEND_API_KEY;
  });

  afterEach(() => {
    setConsoleTokenVerifierForTest(null);
    vi.restoreAllMocks();
  });

  // =========================================================================
  // FIX 1: TRACKING CUTOFF DATE
  // =========================================================================

  it('1. Tracking cutoff date is late Dec 2026 (2026-12-30T18:30:00.000Z / 31 Dec 2026 IST) and classifies pre/post cutoff accurately', () => {
    expect(TRACKING_LIVE_AT_ISO).toBe('2026-12-30T18:30:00.000Z');

    // Before cutoff with no attribution -> Unknown (before tracking)
    expect(
      normalizeAcquisitionSource(null, {createdAt: '2026-12-30T18:29:59.000Z'})
    ).toBe(UNKNOWN_ACQUISITION_SOURCE);
    expect(
      normalizeAcquisitionSource(null, {createdAt: '2026-12-20T09:00:00.000Z'})
    ).toBe(UNKNOWN_ACQUISITION_SOURCE);

    // Before cutoff WITH real attribution -> keeps real source
    expect(
      normalizeAcquisitionSource(
        {utmSource: 'instagram', utmCampaign: 'dec_soft_launch'},
        {createdAt: '2026-12-20T09:00:00.000Z'}
      )
    ).toBe('Instagram');

    // On/after cutoff without attribution -> Direct (not Unknown)
    expect(
      normalizeAcquisitionSource(null, {createdAt: '2026-12-30T18:30:00.000Z'})
    ).toBe('Direct');
    expect(
      normalizeAcquisitionSource(null, {createdAt: '2027-01-01T08:00:00.000Z'})
    ).toBe('Direct');

    // After cutoff with referrer/params -> classified normally
    expect(
      normalizeAcquisitionSource(
        {referrerDomain: 'www.google.co.in'},
        {createdAt: '2027-01-01T08:00:00.000Z'}
      )
    ).toBe('Google organic');
  });

  // =========================================================================
  // FIX 2 — TEST 1: UNPAID USER CANNOT CREATE A CALL REQUEST
  // =========================================================================

  it('2. Unpaid user cannot create a call request via API (HTTP 402) and firestore.rules blocks direct client writes', async () => {
    const token = issueBetaSessionToken({
      uid: 'u_unpaid_1',
      phone: '+919800112233',
      authMode: 'firebase_sms',
    });

    // Eligibility reports ₹1,000 configured price and no unused entitlement
    const eligRes = await httpJson('/api/calls/eligibility', {token});
    expect(eligRes.status).toBe(200);
    expect(eligRes.json.available).toBe(true);
    expect(eligRes.json.priceInr).toBe(1000);
    expect(eligRes.json.durationMinutes).toBe(30);
    expect(eligRes.json.hasUnusedEntitlement).toBe(false);
    expect(ASTROLOGER_CALL_OFFER.betaFree).toBe(false);

    // Direct POST /api/calls/request without payment or entitlement -> 402 Payment Required
    const reqRes = await httpJson('/api/calls/request', {
      method: 'POST',
      token,
      body: VALID_DRAFT,
    });
    expect(reqRes.status).toBe(402);
    expect(reqRes.json.code).toBe('CALL_PAYMENT_REQUIRED');

    // Zero callRequests docs created
    const db = getAdminDb();
    const callsSnap = await db.collection('callRequests').get();
    expect(callsSnap.docs).toHaveLength(0);

    // firestore.rules blocks direct client create/update/delete on callRequests
    const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    expect(rules).toMatch(
      /match\s+\/callRequests\/\{requestId\}\s*\{[\s\S]*?allow\s+create,\s*update,\s*delete:\s*if\s+false;/
    );
  });

  // =========================================================================
  // FIX 2 — TEST 2: VERIFIED PAYMENT CREATES EXACTLY ONE LINKED CALL REQUEST
  // =========================================================================

  it('3. Verified Razorpay payment creates exactly one call request linked to order/payment ID (and none before verify)', async () => {
    const uid = 'u_paid_call_1';
    const token = issueBetaSessionToken({
      uid,
      phone: '+919811223344',
      authMode: 'firebase_sms',
    });

    const mockOrderId = 'order_paid_call_001';
    const mockPaymentId = 'pay_paid_call_001';
    let fetchOrderCalled = 0;

    setRazorpayApiClientForTests({
      async createOrder(params) {
        expect(params.amount).toBe(100000); // ₹1,000 in paise
        expect(params.currency).toBe('INR');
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
        fetchOrderCalled += 1;
        return {
          id: orderId,
          amount: 100000,
          currency: 'INR',
          status: 'paid',
        };
      },
    });

    // Step 1: Order creation with draft succeeds, but NO call request exists yet!
    const orderRes = await httpJson('/api/billing/razorpay/order', {
      method: 'POST',
      token,
      body: {
        productId: 'session_astrologer',
        callBookingDraft: VALID_DRAFT,
      },
    });
    expect(orderRes.status).toBe(200);
    expect(orderRes.json.orderId).toBe(mockOrderId);
    expect(orderRes.json.amount).toBe(100000);
    const purchaseId = String(orderRes.json.purchaseId);

    const db = getAdminDb();
    expect((await db.collection('callRequests').get()).docs).toHaveLength(0);

    // Step 2: Invalid signature rejected (400) -> still 0 call requests
    const badSigRes = await httpJson('/api/billing/razorpay/verify', {
      method: 'POST',
      token,
      body: {
        razorpay_order_id: mockOrderId,
        razorpay_payment_id: mockPaymentId,
        razorpay_signature: '0'.repeat(64),
      },
    });
    expect(badSigRes.status).toBe(400);
    expect((await db.collection('callRequests').get()).docs).toHaveLength(0);

    // Step 3: Valid HMAC signature + Razorpay payment & order fetch -> creates exactly 1 call request
    const validSig = signRazorpayCheckout(mockOrderId, mockPaymentId);
    const verifyRes = await httpJson('/api/billing/razorpay/verify', {
      method: 'POST',
      token,
      body: {
        razorpay_order_id: mockOrderId,
        razorpay_payment_id: mockPaymentId,
        razorpay_signature: validSig,
      },
    });
    expect(verifyRes.status).toBe(200);
    expect(fetchOrderCalled).toBe(1);

    const callReq = verifyRes.json.callRequest as CallRequestRecord;
    expect(callReq).toBeDefined();
    expect(callReq.id).toBe(`call_ord_${mockOrderId}`);
    expect(callReq.uid).toBe(uid);
    expect(callReq.paymentStatus).toBe('paid');
    expect(callReq.paymentOrderId).toBe(mockOrderId);
    expect(callReq.paymentId).toBe(mockPaymentId);
    expect(callReq.purchaseId).toBe(purchaseId);
    expect(callReq.paymentAmountInr).toBe(1000);
    expect(callReq.paymentProductKey).toBe('session_astrologer');
    expect(callReq.question).toBe(VALID_DRAFT.question);

    const callsSnap = await db.collection('callRequests').get();
    expect(callsSnap.docs).toHaveLength(1);

    // Purchase doc is linked to the created callRequestId
    const purchaseSnap = await db.collection('purchases').doc(purchaseId).get();
    expect(purchaseSnap.data()?.callRequestId).toBe(callReq.id);
  });

  // =========================================================================
  // FIX 2 — TEST 3: DUPLICATE WEBHOOK + CLIENT VERIFY = ONLY 1 CALL REQUEST
  // =========================================================================

  it('4. Duplicate webhooks (payment.captured + order.paid) and client verify create strictly ONE call request', async () => {
    const uid = 'u_idempotent_call_1';
    const token = issueBetaSessionToken({
      uid,
      phone: '+919822334455',
      authMode: 'firebase_sms',
    });

    const mockOrderId = 'order_idem_call_002';
    const mockPaymentId = 'pay_idem_call_002';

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
      body: {
        productId: 'session_astrologer',
        callBookingDraft: VALID_DRAFT,
      },
    });
    expect(orderRes.status).toBe(200);

    // 1. Webhook payment.captured arrives first
    const capturedBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: mockPaymentId,
            order_id: mockOrderId,
            amount: 100000,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const wh1 = await httpJson('/api/billing/razorpay/webhook', {
      method: 'POST',
      rawBody: capturedBody,
      headers: {
        'x-razorpay-signature': signWebhookBody(capturedBody),
        'x-razorpay-event-id': 'evt_call_captured_1',
      },
    });
    expect(wh1.status).toBe(200);

    // 2. Second webhook order.paid arrives with a NEW event id
    const orderPaidBody = JSON.stringify({
      event: 'order.paid',
      payload: {
        order: {
          entity: {
            id: mockOrderId,
            amount: 100000,
            status: 'paid',
          },
        },
        payment: {
          entity: {
            id: mockPaymentId,
            order_id: mockOrderId,
            amount: 100000,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const wh2 = await httpJson('/api/billing/razorpay/webhook', {
      method: 'POST',
      rawBody: orderPaidBody,
      headers: {
        'x-razorpay-signature': signWebhookBody(orderPaidBody),
        'x-razorpay-event-id': 'evt_call_order_paid_2',
      },
    });
    expect(wh2.status).toBe(200);

    // 3. Client verify also arrives afterwards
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
    expect((verifyRes.json.callRequest as CallRequestRecord)?.id).toBe(`call_ord_${mockOrderId}`);

    // Strictly ONE callRequest doc and ONE alert mail doc exist!
    const db = getAdminDb();
    const callsSnap = await db.collection('callRequests').get();
    expect(callsSnap.docs).toHaveLength(1);
    const mailSnap = await db.collection('mail').get();
    expect(mailSnap.docs).toHaveLength(1);
  });

  // =========================================================================
  // FIX 2 — TEST 4: FAILED / ABANDONED PAYMENT CREATES NO CALL REQUEST
  // =========================================================================

  it('5. Failed and abandoned payments create ZERO call requests', async () => {
    const uid = 'u_failed_call_1';
    const token = issueBetaSessionToken({
      uid,
      phone: '+919833445566',
      authMode: 'firebase_sms',
    });

    const mockOrderId = 'order_failed_call_003';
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
          status: 'failed',
        };
      },
    });

    // User starts checkout (abandoned) -> 0 call requests
    const orderRes = await httpJson('/api/billing/razorpay/order', {
      method: 'POST',
      token,
      body: {
        productId: 'session_astrologer',
        callBookingDraft: VALID_DRAFT,
      },
    });
    expect(orderRes.status).toBe(200);

    const db = getAdminDb();
    expect((await db.collection('callRequests').get()).docs).toHaveLength(0);

    // Webhook payment.failed arrives -> purchase marked failed, still 0 call requests
    const failedBody = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_failed_003',
            order_id: mockOrderId,
            amount: 100000,
            currency: 'INR',
            status: 'failed',
            error_description: 'Insufficient funds',
          },
        },
      },
    });
    const whFail = await httpJson('/api/billing/razorpay/webhook', {
      method: 'POST',
      rawBody: failedBody,
      headers: {
        'x-razorpay-signature': signWebhookBody(failedBody),
        'x-razorpay-event-id': 'evt_call_failed_1',
      },
    });
    expect(whFail.status).toBe(200);
    expect((await db.collection('callRequests').get()).docs).toHaveLength(0);

    // Client cannot bypass via POST /api/calls/request either
    const bypassRes = await httpJson('/api/calls/request', {
      method: 'POST',
      token,
      body: VALID_DRAFT,
    });
    expect(bypassRes.status).toBe(402);
    expect((await db.collection('callRequests').get()).docs).toHaveLength(0);
  });

  // =========================================================================
  // FIX 2 — TEST 5: ENTITLEMENT CONSUMED ATOMICALLY ONCE
  // =========================================================================

  it('6. Prepaid call entitlement is consumed atomically once and rejects second booking with HTTP 402', async () => {
    const uid = 'u_entitled_call_1';
    const token = issueBetaSessionToken({
      uid,
      phone: '+919844556677',
      authMode: 'firebase_sms',
    });
    const db = getAdminDb();

    // Seed a valid prepaid clarity_pack_call entitlement
    await db.collection('entitlements').doc(uid).set({
      uid,
      clarityPackUnlocked: true,
      guideCallIncluded: true,
      product: 'clarity_pack_call',
      mode: 'LIVE',
      activeOrderId: 'ord_clarity_pack_call_777',
      unlockedAt: '2027-01-01T05:00:00.000Z',
      updatedAt: '2027-01-01T05:00:00.000Z',
    });

    // Eligibility sees unused entitlement
    const eligBefore = await httpJson('/api/calls/eligibility', {token});
    expect(eligBefore.status).toBe(200);
    expect(eligBefore.json.hasUnusedEntitlement).toBe(true);

    // First booking succeeds and consumes entitlement
    const firstRes = await httpJson('/api/calls/request', {
      method: 'POST',
      token,
      body: VALID_DRAFT,
    });
    expect(firstRes.status).toBe(200);
    const firstCall = firstRes.json.callRequest as CallRequestRecord;
    expect(firstCall.paymentStatus).toBe('entitlement');
    expect(firstCall.entitlementId).toBe('ord_clarity_pack_call_777');

    // Entitlement doc is now marked consumed and linked
    const entAfter = (await db.collection('entitlements').doc(uid).get()).data();
    expect(entAfter?.guideCallConsumed).toBe(true);
    expect(entAfter?.guideCallRequestId).toBe(firstCall.id);

    // Eligibility now shows hasUnusedEntitlement: false
    const eligAfter = await httpJson('/api/calls/eligibility', {token});
    expect(eligAfter.status).toBe(200);
    expect(eligAfter.json.hasUnusedEntitlement).toBe(false);

    // Second attempt is rejected with 402!
    const secondRes = await httpJson('/api/calls/request', {
      method: 'POST',
      token,
      body: VALID_DRAFT,
    });
    expect(secondRes.status).toBe(402);
    expect(secondRes.json.code).toBe('CALL_PAYMENT_REQUIRED');
    expect((await db.collection('callRequests').get()).docs).toHaveLength(1);

    // Free-access entitlement (activeOrderId: 'free_access') is NOT accepted as paid entitlement
    const freeUid = 'u_free_ent_1';
    await db.collection('entitlements').doc(freeUid).set({
      uid: freeUid,
      clarityPackUnlocked: true,
      guideCallIncluded: true,
      product: 'clarity_pack_call',
      mode: 'BETA',
      activeOrderId: 'free_access',
      unlockedAt: '2027-01-01T05:00:00.000Z',
      updatedAt: '2027-01-01T05:00:00.000Z',
    });
    await expect(
      createCallRequest({
        uid: freeUid,
        ...VALID_DRAFT,
      })
    ).rejects.toThrow(/Payment is required/i);
  });

  // =========================================================================
  // FIX 2 — TEST 6: CONSOLE CALLS PAYMENT STATUS & OWNER-ONLY OVERRIDE + AUDIT
  // =========================================================================

  it('7. Console Calls displays Paid/Entitlement/Unpaid, blocks scheduling Unpaid, and enforces owner-only override with audit log', async () => {
    setConsoleTokenVerifierForTest(async (authHeader) => {
      const token = (authHeader ?? '').replace(/^Bearer\s+/i, '').trim();
      if (token === 'tok_owner') {
        return {uid: 'uid_owner_ankit', email: 'ankit.iitv@gmail.com', emailVerified: true};
      }
      if (token === 'tok_astrologer') {
        return {uid: 'uid_astro_think', email: 'thinkastro21@gmail.com', emailVerified: true};
      }
      return null;
    });

    const db = getAdminDb();

    // Seed 3 callRequests directly:
    // (a) Untouched legacy unpaid doc (no paymentStatus field at all)
    await db.collection('callRequests').doc('call_legacy_unpaid').set({
      id: 'call_legacy_unpaid',
      uid: 'u_legacy_1',
      packId: null,
      userName: 'Legacy Caller',
      userPhone: '+919800000001',
      windows: VALID_DRAFT.windows,
      language: 'English',
      question: 'Legacy unpaid booking from before enforcement',
      status: 'requested',
      scheduledAt: null,
      meetLink: null,
      guideName: null,
      nextStep: null,
      cancelReason: null,
      createdAt: '2026-12-28T10:00:00.000Z',
      updatedAt: '2026-12-28T10:00:00.000Z',
    });
    // (b) Paid call doc
    await db.collection('callRequests').doc('call_ord_paid_99').set({
      id: 'call_ord_paid_99',
      uid: 'u_paid_99',
      packId: null,
      userName: 'Paid Caller',
      userPhone: '+919800000002',
      windows: VALID_DRAFT.windows,
      language: 'Hindi',
      question: 'Paid booking question',
      status: 'requested',
      scheduledAt: null,
      meetLink: null,
      guideName: null,
      nextStep: null,
      cancelReason: null,
      paymentStatus: 'paid',
      paymentOrderId: 'order_paid_99',
      paymentId: 'pay_paid_99',
      paymentAmountInr: 1000,
      paymentProductKey: 'session_astrologer',
      createdAt: '2027-01-01T08:00:00.000Z',
      updatedAt: '2027-01-01T08:00:00.000Z',
    });

    // 1. GET /api/console/calls returns paymentStatus for every call and isOwner flag accurately
    const astroList = await httpJson('/api/console/calls?filter=needs_scheduling', {
      token: 'tok_astrologer',
    });
    expect(astroList.status).toBe(200);
    expect(astroList.json.isOwner).toBe(false);
    const astroCalls = astroList.json.calls as CallRequestRecord[];
    expect(astroCalls.find((c) => c.id === 'call_legacy_unpaid')?.paymentStatus).toBe('unpaid');
    expect(astroCalls.find((c) => c.id === 'call_ord_paid_99')?.paymentStatus).toBe('paid');

    // Verify legacy DB doc was NOT mutated on read!
    const rawLegacyDoc = (await db.collection('callRequests').doc('call_legacy_unpaid').get()).data();
    expect(rawLegacyDoc?.paymentStatus).toBeUndefined();

    const ownerList = await httpJson('/api/console/calls?filter=needs_scheduling', {
      token: 'tok_owner',
    });
    expect(ownerList.status).toBe(200);
    expect(ownerList.json.isOwner).toBe(true);

    const scheduleBody = {
      scheduledAt: '2027-01-15T05:30:00.000Z',
      meetLink: 'https://meet.google.com/abc-defg-hij',
      guideName: 'Acharya Vikram',
    };

    // 2. Astrologer can schedule PAID call normally (200)
    const schedPaid = await httpJson('/api/console/calls/call_ord_paid_99/schedule', {
      method: 'POST',
      token: 'tok_astrologer',
      body: scheduleBody,
    });
    expect(schedPaid.status).toBe(200);

    // 3. Astrologer CANNOT schedule UNPAID call (403), even if passing ownerOverride: true
    const astroUnpaid = await httpJson('/api/console/calls/call_legacy_unpaid/schedule', {
      method: 'POST',
      token: 'tok_astrologer',
      body: {
        ...scheduleBody,
        ownerOverride: true,
        overrideReason: 'Trying to bypass payment check',
      },
    });
    expect(astroUnpaid.status).toBe(403);

    // 4. Owner CANNOT schedule UNPAID call without ownerOverride: true (403)
    const ownerNoOverride = await httpJson('/api/console/calls/call_legacy_unpaid/schedule', {
      method: 'POST',
      token: 'tok_owner',
      body: scheduleBody,
    });
    expect(ownerNoOverride.status).toBe(403);

    // 5. Owner CANNOT override with missing or too-short reason (400)
    const ownerShortReason = await httpJson('/api/console/calls/call_legacy_unpaid/schedule', {
      method: 'POST',
      token: 'tok_owner',
      body: {
        ...scheduleBody,
        ownerOverride: true,
        overrideReason: 'ok',
      },
    });
    expect(ownerShortReason.status).toBe(400);

    // 6. Owner override WITH valid reason succeeds (200), saves override metadata, and writes adminAudit log
    const ownerOverrideOk = await httpJson('/api/console/calls/call_legacy_unpaid/schedule', {
      method: 'POST',
      token: 'tok_owner',
      body: {
        ...scheduleBody,
        ownerOverride: true,
        overrideReason: 'Offline UPI payment receipt verified by founder',
      },
    });
    expect(ownerOverrideOk.status).toBe(200);

    const updatedUnpaid = await getCallRequestById('call_legacy_unpaid');
    expect(updatedUnpaid?.status).toBe('scheduled');
    expect(updatedUnpaid?.unpaidOverride?.actorEmail).toBe('ankit.iitv@gmail.com');
    expect(updatedUnpaid?.unpaidOverride?.reason).toBe(
      'Offline UPI payment receipt verified by founder'
    );

    const auditSnap = await db.collection('adminAudit').get();
    const overrideAudit = auditSnap.docs
      .map((d) => d.data())
      .find((entry) => entry.action === 'call_schedule_unpaid_override');
    expect(overrideAudit).toBeDefined();
    expect(overrideAudit?.target).toBe('call_legacy_unpaid');
    expect(overrideAudit?.actorEmail).toBe('ankit.iitv@gmail.com');
    expect(
      String((overrideAudit?.filters as Record<string, unknown> | undefined)?.reason ?? '')
    ).toContain('Offline UPI payment receipt verified');

    // 7. Verify ConsoleCallsPage renders Payment badge, disabled Schedule button on unpaid, and owner-only override UI
    const consoleSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/ConsoleCallsPage.tsx'),
      'utf8'
    );
    expect(consoleSrc).toContain('call-payment-badge-');
    expect(consoleSrc).toContain('disabled={isBusy || isUnpaid}');
    expect(consoleSrc).toContain('Owner override: schedule unpaid');
    expect(consoleSrc).toContain('isUnpaid && isOwner');
    expect(consoleSrc).toContain('overrideReason');
  });
});
