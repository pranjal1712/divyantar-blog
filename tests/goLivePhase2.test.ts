import crypto from 'crypto';
import express from 'express';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {
  clearBetaSessionSecretCacheForTests,
  issueBetaSessionToken,
} from '../api/auth/betaSessionToken.ts';
import {deriveStablePhoneUid} from '../api/auth/fixedCode.ts';
import {createAuthRouter} from '../api/auth/routes.ts';
import {createBillingRouter} from '../api/billing/routes.ts';
import {
  resetBillingMemoryForTest,
  getUserBillingState,
} from '../api/billing/service.ts';
import {
  RAZORPAY_LAUNCH_PRODUCTS,
  buildSanitizedRazorpayOrderPayload,
  clearRazorpayStateForTests,
  createRazorpayRefundApiCall,
  setRazorpayApiClientForTests,
  setRazorpayFetchForTests,
  type RazorpayApiClient,
} from '../api/billing/razorpayService.ts';
import {getRazorpayKeyMode, sanitizeEnvSecret} from '../api/config/launchFlags.ts';
import {
  clearFirebasePhoneVerifierForTests,
  clearOtpRateLimitStateForTests,
  setFirebasePhoneVerifierForTests,
} from '../api/auth/firebasePhoneService.ts';
import {createPricingRouter} from '../api/pricing/routes.ts';
import {resetPricingMemoryForTest} from '../api/pricing/service.ts';
import {getAdminDb} from '../api/firebaseAdmin.ts';
import {resetInMemoryTestFirestore} from '../api/testing/inMemoryFirestore.ts';
import {PublicLandingPage} from '../src/components/screens/PublicLandingPage.tsx';
import {PublicPricingPage} from '../src/components/screens/PublicPricingPage.tsx';
import {PhoneLoginScreen} from '../src/components/screens/PhoneLoginScreen.tsx';
import {PlansOverlay} from '../src/components/overlays/PlansOverlay.tsx';
import {AppStoreProvider} from '../src/store/useAppStore.tsx';
import {BILLING_CATALOG_ITEMS} from '../src/lib/pricingCatalog.ts';

function signRazorpayVerify(orderId: string, paymentId: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

function signRazorpayWebhook(rawBody: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

async function startTestServer(app: express.Express): Promise<{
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
          new Promise<void>((res) => {
            server.close(() => res());
          }),
      });
    });
  });
}

function buildTestExpressApp(): express.Express {
  const app = express();
  app.use(
    express.json({
      limit: '64kb',
      verify: (req, _res, buf) => {
        (req as express.Request & {rawBody?: Buffer}).rawBody = buf;
      },
    })
  );
  app.use('/api', createAuthRouter());
  app.use('/api', createBillingRouter());
  app.use('/api', createPricingRouter());
  return app;
}

describe('Go-Live Phase 2 — Razorpay one-time payments, subscription hiding & Firebase Phone OTP', () => {
  const envBackup: Record<string, string | undefined> = {};
  const trackedVars = [
    'PAYWALL_MODE',
    'PAYMENT_PROVIDER',
    'SUBSCRIPTIONS_ENABLED',
    'PAYMENTS_TEST_PHONES',
    'AUTH_MODE',
    'SMS_ALLOWED_COUNTRIES',
    'TEST_PHONE_ALLOWLIST',
    'TESTER_LOGIN_CODE',
    'STATIC_CODE',
    'RAZORPAY_KEY_ID',
    'RAZORPAY_KEY_SECRET',
    'RAZORPAY_WEBHOOK_SECRET',
    'BETA_SESSION_SECRET',
    'ADMIN_PHONES',
  ];

  let fakePaymentMap = new Map<
    string,
    {id: string; order_id: string; amount: number; currency: string; status: string}
  >();
  let orderCounter = 0;

  const mockRazorpayClient: RazorpayApiClient = {
    async createOrder(params) {
      orderCounter += 1;
      return {
        id: `order_test_${orderCounter}`,
        amount: params.amount,
        currency: params.currency,
        receipt: params.receipt,
        status: 'created',
      };
    },
    async fetchPayment(paymentId) {
      const found = fakePaymentMap.get(paymentId);
      if (!found) {
        throw new Error(`Payment not found: ${paymentId}`);
      }
      return found;
    },
  };

  beforeEach(() => {
    for (const k of trackedVars) {
      envBackup[k] = process.env[k];
      delete process.env[k];
    }
    resetInMemoryTestFirestore();
    resetBillingMemoryForTest();
    resetPricingMemoryForTest();
    clearRazorpayStateForTests();
    clearOtpRateLimitStateForTests();
    clearFirebasePhoneVerifierForTests();
    clearBetaSessionSecretCacheForTests();
    fakePaymentMap = new Map();
    orderCounter = 0;
    process.env.BETA_SESSION_SECRET = 'phase2-test-session-secret-0123456789';
    process.env.RAZORPAY_KEY_ID = 'rzp_test_dummykey123';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_dummy_secret_xyz';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_whsec_dummy_secret_abc';
    setRazorpayApiClientForTests(mockRazorpayClient);
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
    setRazorpayApiClientForTests(null);
    clearFirebasePhoneVerifierForTests();
    clearOtpRateLimitStateForTests();
    for (const k of trackedVars) {
      if (envBackup[k] === undefined) delete process.env[k];
      else process.env[k] = envBackup[k];
    }
    clearBetaSessionSecretCacheForTests();
  });

  it('A/B1) Server catalog enforces one-time launch SKUs only, ignores client amounts, and gates rzp_test_ to PAYMENTS_TEST_PHONES/admins', async () => {
    setLaunchFlagOverridesForTest({
      PAYMENT_PROVIDER: 'razorpay',
      PAYWALL_MODE: 'beta',
      PAYMENTS_TEST_PHONES: '+919876543210',
    });

    const app = buildTestExpressApp();
    const {baseUrl, close} = await startTestServer(app);
    try {
      // Unauthenticated order creation -> 401
      const unauthRes = await fetch(`${baseUrl}/api/billing/razorpay/order`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({productId: 'pack_3'}),
      });
      expect(unauthRes.status).toBe(401);

      // Non-test user in rzp_test_ mode -> 403
      const regularUid = deriveStablePhoneUid('+919000011111');
      const regularToken = issueBetaSessionToken({
        uid: regularUid,
        phone: '+919000011111',
        authMode: 'firebase_sms',
      });
      const nonTestOrder = await fetch(`${baseUrl}/api/billing/razorpay/order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${regularToken}`,
        },
        body: JSON.stringify({productId: 'pack_3'}),
      });
      expect(nonTestOrder.status).toBe(403);

      // Regular beta user still keeps beta simulated unlock when PAYWALL_MODE=beta & rzp_test_
      const regularSim = await fetch(`${baseUrl}/api/billing/purchase`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${regularToken}`,
        },
        body: JSON.stringify({itemKey: 'pack_1'}),
      });
      expect(regularSim.status).toBe(200);

      // Test-phone user in rzp_test_ mode -> allowed for Razorpay, blocked from simulated purchase
      const testerUid = deriveStablePhoneUid('+919876543210');
      const testerToken = issueBetaSessionToken({
        uid: testerUid,
        phone: '+919876543210',
        authMode: 'firebase_sms',
      });

      const testerSim = await fetch(`${baseUrl}/api/billing/purchase`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${testerToken}`,
        },
        body: JSON.stringify({itemKey: 'pack_1'}),
      });
      expect(testerSim.status).toBe(403);

      const testerPricingUnlock = await fetch(`${baseUrl}/api/pricing/unlock`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${testerToken}`,
        },
        body: JSON.stringify({itemKey: 'report_yearly'}),
      });
      expect(testerPricingUnlock.status).toBe(403);

      // Reject subscriptions & astrologer call & unknown products
      for (const badId of ['sub_plus', 'sub_family', 'addon_extra_member', 'session_astrologer', 'nonexistent']) {
        const badRes = await fetch(`${baseUrl}/api/billing/razorpay/order`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${testerToken}`,
          },
          body: JSON.stringify({productId: badId}),
        });
        expect(badRes.status).toBe(400);
      }

      // Valid launch product ignores client-tampered amount and uses server catalog paise
      const okRes = await fetch(`${baseUrl}/api/billing/razorpay/order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${testerToken}`,
        },
        body: JSON.stringify({productId: 'pack_3', amount: 1, amountPaise: 100}),
      });
      expect(okRes.status).toBe(200);
      const orderJson = (await okRes.json()) as {
        orderId: string;
        keyId: string;
        amount: number;
        currency: string;
        name: string;
        description: string;
        purchaseId: string;
        mode: string;
        prefill: {contact: string};
      };
      expect(orderJson.orderId).toBe('order_test_1');
      expect(orderJson.keyId).toBe('rzp_test_dummykey123');
      expect(orderJson.amount).toBe(RAZORPAY_LAUNCH_PRODUCTS.pack_3.amountPaise);
      expect(orderJson.amount).toBe(19900);
      expect(orderJson.currency).toBe('INR');
      expect(orderJson.name).toBe('Divyantar');
      expect(orderJson.mode).toBe('test');
      expect(orderJson.prefill.contact).toBe('+919876543210');

      // Purchase record saved to Firestore purchases/{purchaseId}
      const snap = await getAdminDb().collection('purchases').doc(orderJson.purchaseId).get();
      expect(snap.exists).toBe(true);
      expect(snap.data()?.status).toBe('created');
      expect(snap.data()?.amountPaise).toBe(19900);
      expect(snap.data()?.uid).toBe(testerUid);
      expect(snap.data()?.mode).toBe('test');
    } finally {
      await close();
    }
  });

  it('B2) Verify endpoint enforces HMAC, ownership, Razorpay payment check, and idempotent credit grant', async () => {
    setLaunchFlagOverridesForTest({
      PAYMENT_PROVIDER: 'razorpay',
      PAYWALL_MODE: 'beta',
      PAYMENTS_TEST_PHONES: '+919876543210',
    });

    const app = buildTestExpressApp();
    const {baseUrl, close} = await startTestServer(app);
    try {
      const uid = deriveStablePhoneUid('+919876543210');
      const token = issueBetaSessionToken({uid, phone: '+919876543210', authMode: 'firebase_sms'});
      const otherUid = deriveStablePhoneUid('+919999988888');
      const otherToken = issueBetaSessionToken({
        uid: otherUid,
        phone: '+919999988888',
        authMode: 'firebase_sms',
      });

      const orderRes = await fetch(`${baseUrl}/api/billing/razorpay/order`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({productId: 'pack_3'}),
      });
      const orderData = (await orderRes.json()) as {orderId: string; purchaseId: string};

      const paymentId = 'pay_test_valid_1';
      fakePaymentMap.set(paymentId, {
        id: paymentId,
        order_id: orderData.orderId,
        amount: 19900,
        currency: 'INR',
        status: 'captured',
      });
      const validSig = signRazorpayVerify(
        orderData.orderId,
        paymentId,
        process.env.RAZORPAY_KEY_SECRET!
      );

      // Bad signature -> 400
      const badSigRes = await fetch(`${baseUrl}/api/billing/razorpay/verify`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({
          razorpay_order_id: orderData.orderId,
          razorpay_payment_id: paymentId,
          razorpay_signature: 'deadbeef'.repeat(8),
        }),
      });
      expect(badSigRes.status).toBe(400);

      // Wrong user -> 403
      const wrongUserRes = await fetch(`${baseUrl}/api/billing/razorpay/verify`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${otherToken}`},
        body: JSON.stringify({
          razorpay_order_id: orderData.orderId,
          razorpay_payment_id: paymentId,
          razorpay_signature: validSig,
        }),
      });
      expect(wrongUserRes.status).toBe(403);

      // Amount mismatch from Razorpay GET payment -> 400
      fakePaymentMap.set(paymentId, {
        id: paymentId,
        order_id: orderData.orderId,
        amount: 9900,
        currency: 'INR',
        status: 'captured',
      });
      const mismatchRes = await fetch(`${baseUrl}/api/billing/razorpay/verify`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({
          razorpay_order_id: orderData.orderId,
          razorpay_payment_id: paymentId,
          razorpay_signature: validSig,
        }),
      });
      expect(mismatchRes.status).toBe(400);

      // Restore correct amount and verify twice (second call is idempotent, no double grant)
      fakePaymentMap.set(paymentId, {
        id: paymentId,
        order_id: orderData.orderId,
        amount: 19900,
        currency: 'INR',
        status: 'captured',
      });
      const verify1 = await fetch(`${baseUrl}/api/billing/razorpay/verify`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({
          razorpay_order_id: orderData.orderId,
          razorpay_payment_id: paymentId,
          razorpay_signature: validSig,
        }),
      });
      expect(verify1.status).toBe(200);
      const stateAfter1 = await getUserBillingState(uid);
      expect(stateAfter1.questionCredits).toBe(3);
      expect(stateAfter1.hasPaidAny).toBe(true);

      const verify2 = await fetch(`${baseUrl}/api/billing/razorpay/verify`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({
          razorpay_order_id: orderData.orderId,
          razorpay_payment_id: paymentId,
          razorpay_signature: validSig,
        }),
      });
      expect(verify2.status).toBe(200);
      const stateAfter2 = await getUserBillingState(uid);
      expect(stateAfter2.questionCredits).toBe(3);

      // Purchase history lists user's purchase only
      const histRes = await fetch(`${baseUrl}/api/billing/purchases`, {
        headers: {Authorization: `Bearer ${token}`},
      });
      expect(histRes.status).toBe(200);
      const histJson = (await histRes.json()) as {purchases: Array<{purchaseId: string; status: string; razorpayPaymentId?: string}>};
      expect(histJson.purchases).toHaveLength(1);
      expect(histJson.purchases[0].status).toBe('paid');
      expect(histJson.purchases[0].razorpayPaymentId).toBe(paymentId);

      const otherHist = await fetch(`${baseUrl}/api/billing/purchases`, {
        headers: {Authorization: `Bearer ${otherToken}`},
      });
      const otherHistJson = (await otherHist.json()) as {purchases: unknown[]};
      expect(otherHistJson.purchases).toHaveLength(0);
    } finally {
      await close();
    }
  });

  it('B3) Webhook handles bad sig, dedupe, capture-before-verify, payment.failed, refund.processed (credits & report relock), refund.failed & unknown events', async () => {
    setLaunchFlagOverridesForTest({
      PAYMENT_PROVIDER: 'razorpay',
      PAYWALL_MODE: 'beta',
      PAYMENTS_TEST_PHONES: '+919876543210',
    });

    const app = buildTestExpressApp();
    const {baseUrl, close} = await startTestServer(app);
    try {
      const uid = deriveStablePhoneUid('+919876543210');
      const token = issueBetaSessionToken({uid, phone: '+919876543210', authMode: 'firebase_sms'});
      const whSecret = process.env.RAZORPAY_WEBHOOK_SECRET!;

      // Create 3 orders: pack_10 (for capture-before-verify + refund), report_yearly (for unlock + relock), pack_1 (for payment.failed)
      const createOrder = async (productId: string) => {
        const res = await fetch(`${baseUrl}/api/billing/razorpay/order`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
          body: JSON.stringify({productId}),
        });
        return (await res.json()) as {orderId: string; purchaseId: string; amount: number};
      };

      const pack10Order = await createOrder('pack_10');
      const yearlyOrder = await createOrder('report_yearly');
      const failedOrder = await createOrder('pack_1');

      // 1) Bad signature -> 400
      const badRaw = JSON.stringify({event: 'payment.captured', payload: {}});
      const badWh = await fetch(`${baseUrl}/api/billing/razorpay/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': '00'.repeat(32),
          'x-razorpay-event-id': 'evt_bad_1',
        },
        body: badRaw,
      });
      expect(badWh.status).toBe(400);

      // 2) payment.captured arrives BEFORE /verify for pack_10
      const captureRaw = JSON.stringify({
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: 'pay_wh_pack10',
              order_id: pack10Order.orderId,
              amount: 49900,
              currency: 'INR',
              status: 'captured',
            },
          },
        },
      });
      const captureRes1 = await fetch(`${baseUrl}/api/billing/razorpay/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signRazorpayWebhook(captureRaw, whSecret),
          'x-razorpay-event-id': 'evt_cap_pack10',
        },
        body: captureRaw,
      });
      expect(captureRes1.status).toBe(200);
      expect((await getUserBillingState(uid)).questionCredits).toBe(10);

      // Duplicate eventId -> 200 and ignored
      const captureResDup = await fetch(`${baseUrl}/api/billing/razorpay/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signRazorpayWebhook(captureRaw, whSecret),
          'x-razorpay-event-id': 'evt_cap_pack10',
        },
        body: captureRaw,
      });
      expect(captureResDup.status).toBe(200);
      expect((await getUserBillingState(uid)).questionCredits).toBe(10);

      // Subsequent /verify for same order is idempotent (still 10 credits, not 20)
      fakePaymentMap.set('pay_wh_pack10', {
        id: 'pay_wh_pack10',
        order_id: pack10Order.orderId,
        amount: 49900,
        currency: 'INR',
        status: 'captured',
      });
      const verifyAfterWh = await fetch(`${baseUrl}/api/billing/razorpay/verify`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({
          razorpay_order_id: pack10Order.orderId,
          razorpay_payment_id: 'pay_wh_pack10',
          razorpay_signature: signRazorpayVerify(
            pack10Order.orderId,
            'pay_wh_pack10',
            process.env.RAZORPAY_KEY_SECRET!
          ),
        }),
      });
      expect(verifyAfterWh.status).toBe(200);
      expect((await getUserBillingState(uid)).questionCredits).toBe(10);

      // 3) order.paid unlocks report_yearly
      const yearlyPaidRaw = JSON.stringify({
        event: 'order.paid',
        payload: {
          order: {entity: {id: yearlyOrder.orderId, amount: 39900, status: 'paid'}},
          payment: {
            entity: {
              id: 'pay_wh_yearly',
              order_id: yearlyOrder.orderId,
              amount: 39900,
              currency: 'INR',
              status: 'captured',
            },
          },
        },
      });
      const yearlyPaidRes = await fetch(`${baseUrl}/api/billing/razorpay/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signRazorpayWebhook(yearlyPaidRaw, whSecret),
          'x-razorpay-event-id': 'evt_order_paid_yearly',
        },
        body: yearlyPaidRaw,
      });
      expect(yearlyPaidRes.status).toBe(200);
      expect((await getUserBillingState(uid)).unlockedReports.yearly).toBe(true);

      // 4) payment.failed marks failedOrder failed and grants no credits
      const failRaw = JSON.stringify({
        event: 'payment.failed',
        payload: {
          payment: {
            entity: {
              id: 'pay_wh_fail',
              order_id: failedOrder.orderId,
              amount: 9900,
              currency: 'INR',
              status: 'failed',
              error_description: 'Insufficient funds',
            },
          },
        },
      });
      const failRes = await fetch(`${baseUrl}/api/billing/razorpay/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signRazorpayWebhook(failRaw, whSecret),
          'x-razorpay-event-id': 'evt_fail_1',
        },
        body: failRaw,
      });
      expect(failRes.status).toBe(200);
      const failedSnap = await getAdminDb().collection('purchases').doc(failedOrder.purchaseId).get();
      expect(failedSnap.data()?.status).toBe('failed');
      expect((await getUserBillingState(uid)).questionCredits).toBe(10);

      // 5) refund.processed on pack_10 revokes credits (clamped >= 0 even if some used)
      // Simulate user already spent 4 credits -> 6 remaining; refunding pack_10 clamps to 0
      await getAdminDb()
        .collection('users')
        .doc(uid)
        .collection('planState')
        .doc('current')
        .set({questionCredits: 6}, {merge: true});
      resetBillingMemoryForTest();

      const refundPackRaw = JSON.stringify({
        event: 'refund.processed',
        payload: {
          refund: {entity: {id: 'rfnd_pack10', payment_id: 'pay_wh_pack10', amount: 49900}},
        },
      });
      const refundPackRes = await fetch(`${baseUrl}/api/billing/razorpay/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signRazorpayWebhook(refundPackRaw, whSecret),
          'x-razorpay-event-id': 'evt_rfnd_pack10',
        },
        body: refundPackRaw,
      });
      expect(refundPackRes.status).toBe(200);
      expect((await getUserBillingState(uid)).questionCredits).toBe(0);
      const pack10Snap = await getAdminDb().collection('purchases').doc(pack10Order.purchaseId).get();
      expect(pack10Snap.data()?.status).toBe('refunded');

      // 6) refund.processed on report_yearly re-locks yearly report
      const refundYearlyRaw = JSON.stringify({
        event: 'refund.processed',
        payload: {
          refund: {entity: {id: 'rfnd_yearly', payment_id: 'pay_wh_yearly', amount: 39900}},
        },
      });
      const refundYearlyRes = await fetch(`${baseUrl}/api/billing/razorpay/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signRazorpayWebhook(refundYearlyRaw, whSecret),
          'x-razorpay-event-id': 'evt_rfnd_yearly',
        },
        body: refundYearlyRaw,
      });
      expect(refundYearlyRes.status).toBe(200);
      expect((await getUserBillingState(uid)).unlockedReports.yearly).toBe(false);

      // 7) refund.failed and unknown event types return 200 cleanly
      for (const [evId, evName] of [
        ['evt_rfnd_fail', 'refund.failed'],
        ['evt_unknown_1', 'settlement.processed'],
      ]) {
        const raw = JSON.stringify({event: evName, payload: {}});
        const r = await fetch(`${baseUrl}/api/billing/razorpay/webhook`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-razorpay-signature': signRazorpayWebhook(raw, whSecret),
            'x-razorpay-event-id': evId,
          },
          body: raw,
        });
        expect(r.status).toBe(200);
      }
    } finally {
      await close();
    }
  });

  it('A) SUBSCRIPTIONS_ENABLED=true (default) exposes Plus/Family, and SUBSCRIPTIONS_ENABLED=false override hides them cleanly', async () => {
    const app = buildTestExpressApp();
    const {baseUrl, close} = await startTestServer(app);
    try {
      const uid = deriveStablePhoneUid('+919876543210');
      const token = issueBetaSessionToken({uid, phone: '+919876543210', authMode: 'firebase_sms'});

      // Default (SUBSCRIPTIONS_ENABLED=true) includes Plus, Family & extra member add-on
      const enabledCatRes = await fetch(`${baseUrl}/api/billing/catalog`, {
        headers: {Authorization: `Bearer ${token}`},
      });
      expect(enabledCatRes.status).toBe(200);
      const enabledCatJson = (await enabledCatRes.json()) as {
        subscriptionsEnabled: boolean;
        items: Array<{key: string}>;
      };
      expect(enabledCatJson.subscriptionsEnabled).toBe(true);
      expect(enabledCatJson.items.map((i) => i.key)).toEqual(
        expect.arrayContaining(['sub_plus', 'sub_family', 'addon_extra_member'])
      );

      // Override SUBSCRIPTIONS_ENABLED=false hides subscription items in catalog
      setLaunchFlagOverridesForTest({SUBSCRIPTIONS_ENABLED: 'false'});
      const catRes = await fetch(`${baseUrl}/api/billing/catalog`, {
        headers: {Authorization: `Bearer ${token}`},
      });
      expect(catRes.status).toBe(200);
      const catJson = (await catRes.json()) as {
        subscriptionsEnabled: boolean;
        items: Array<{key: string}>;
      };
      expect(catJson.subscriptionsEnabled).toBe(false);
      const keys = catJson.items.map((i) => i.key);
      expect(keys).not.toContain('sub_plus');
      expect(keys).not.toContain('sub_family');
      expect(keys).not.toContain('addon_extra_member');
      expect(keys).toEqual(
        expect.arrayContaining(['pack_1', 'pack_3', 'pack_10', 'report_yearly', 'report_couple'])
      );

      // PublicPricingPage with initialSubscriptionsEnabled=false shows ONLY the 5 one-time items + refund policy link
      const pricingHiddenHtml = renderToStaticMarkup(
        React.createElement(PublicPricingPage, {
          initialPaywallMode: 'live',
          initialSubscriptionsEnabled: false,
        })
      );
      expect(pricingHiddenHtml).toContain(BILLING_CATALOG_ITEMS.pack_1.title);
      expect(pricingHiddenHtml).toContain(BILLING_CATALOG_ITEMS.pack_3.title);
      expect(pricingHiddenHtml).toContain(BILLING_CATALOG_ITEMS.pack_10.title);
      expect(pricingHiddenHtml).toContain(BILLING_CATALOG_ITEMS.report_yearly.title);
      expect(pricingHiddenHtml).toContain(BILLING_CATALOG_ITEMS.report_couple.title);
      expect(pricingHiddenHtml).toContain('href="/refund-policy"');
      expect(pricingHiddenHtml).not.toContain(BILLING_CATALOG_ITEMS.sub_plus.title);
      expect(pricingHiddenHtml).not.toContain(BILLING_CATALOG_ITEMS.sub_family.title);
      expect(pricingHiddenHtml).not.toContain('₹299');
      expect(pricingHiddenHtml).not.toContain('₹599');
      expect(pricingHiddenHtml).not.toContain('₹1,000');

      // Default PublicPricingPage renders Plus & Family with Subscribe buttons and FAQs
      const pricingLiveHtml = renderToStaticMarkup(
        React.createElement(PublicPricingPage, {initialPaywallMode: 'live'})
      );
      expect(pricingLiveHtml).toContain(BILLING_CATALOG_ITEMS.sub_plus.title);
      expect(pricingLiveHtml).toContain(BILLING_CATALOG_ITEMS.sub_family.title);
      expect(pricingLiveHtml).toContain('₹299');
      expect(pricingLiveHtml).toContain('₹599');
      expect(pricingLiveHtml).toContain('Cancel anytime');

      // PlansOverlay renders Plans tab by default when subscriptions are enabled
      const plansHtml = renderToStaticMarkup(
        React.createElement(AppStoreProvider, null, React.createElement(PlansOverlay))
      );
      expect(plansHtml).toContain('plans-tab-parivaar');
    } finally {
      setLaunchFlagOverridesForTest({SUBSCRIPTIONS_ENABLED: undefined});
      await close();
    }
  });

  it('D) Firebase Phone OTP: India-only check, 5/phone/hr + 20/IP/hr rate limit, TEST_PHONE_ALLOWLIST static bypass, and beta UID preservation', async () => {
    setLaunchFlagOverridesForTest({
      AUTH_MODE: 'sms',
      SMS_ALLOWED_COUNTRIES: 'IN',
      TEST_PHONE_ALLOWLIST: '+919111222333',
    });
    process.env.TESTER_LOGIN_CODE = '654321';

    const app = buildTestExpressApp();
    const {baseUrl, close} = await startTestServer(app);
    try {
      // 1) Non-India number rejected by otp/check
      const nonInRes = await fetch(`${baseUrl}/api/auth/otp/check`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phone: '+14155551234'}),
      });
      expect(nonInRes.status).toBe(400);

      // 2) Allowlisted reviewer phone gets static_tester flow without exposing code, and can log in via fixed-code-login
      const allowCheck = await fetch(`${baseUrl}/api/auth/otp/check`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phone: '+919111222333'}),
      });
      expect(allowCheck.status).toBe(200);
      const allowJson = (await allowCheck.json()) as {flow: string; code?: string};
      expect(allowJson.flow).toBe('static_tester');
      expect(JSON.stringify(allowJson)).not.toContain('654321');
      expect(JSON.stringify(allowJson)).not.toContain('123456');

      const allowLogin = await fetch(`${baseUrl}/api/auth/fixed-code-login`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phone: '+919111222333', code: '654321'}),
      });
      expect(allowLogin.status).toBe(200);

      // Non-allowlisted phone is rejected on fixed-code-login when AUTH_MODE=sms
      const nonAllowFixed = await fetch(`${baseUrl}/api/auth/fixed-code-login`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phone: '+919876543210', code: '654321'}),
      });
      expect(nonAllowFixed.status).toBe(403);

      // 3) Per-phone rate limit: max 5 per hour -> 6th returns 429
      for (let i = 0; i < 5; i++) {
        const ok = await fetch(`${baseUrl}/api/auth/otp/check`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.5'},
          body: JSON.stringify({phone: '+919800000001'}),
        });
        expect(ok.status).toBe(200);
        const body = (await ok.json()) as {flow: string};
        expect(body.flow).toBe('firebase_sms');
      }
      const sixthPhone = await fetch(`${baseUrl}/api/auth/otp/check`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.5'},
        body: JSON.stringify({phone: '+919800000001'}),
      });
      expect(sixthPhone.status).toBe(429);

      // 4) Per-IP rate limit: max 20 per hour across different phones -> 21st returns 429
      for (let i = 0; i < 20; i++) {
        const phone = `+91981111${String(1000 + i)}`;
        const r = await fetch(`${baseUrl}/api/auth/otp/check`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.99'},
          body: JSON.stringify({phone}),
        });
        expect(r.status).toBe(200);
      }
      const twentyFirstIp = await fetch(`${baseUrl}/api/auth/otp/check`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'x-forwarded-for': '10.0.0.99'},
        body: JSON.stringify({phone: '+919811119999'}),
      });
      expect(twentyFirstIp.status).toBe(429);

      // 5) Firebase Phone token exchange maps to existing beta user UID by phone number
      const existingBetaPhone = '+919822334455';
      const existingBetaUid = deriveStablePhoneUid(existingBetaPhone);
      await getAdminDb().collection('users').doc(existingBetaUid).set({
        name: 'Ankit Beta',
        phone: existingBetaPhone,
        dob: '1991-06-15',
      });
      await getAdminDb()
        .collection('users')
        .doc(existingBetaUid)
        .collection('planState')
        .doc('current')
        .set({questionCredits: 4, hasPaidAny: true});

      setFirebasePhoneVerifierForTests(async (idToken: string) => {
        if (idToken !== 'valid_firebase_phone_id_token') {
          throw new Error('Invalid Firebase ID token');
        }
        return {
          uid: 'firebase_random_uid_xyz999',
          phone_number: existingBetaPhone,
        };
      });

      const exchangeRes = await fetch(`${baseUrl}/api/auth/firebase-phone`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idToken: 'valid_firebase_phone_id_token'}),
      });
      expect(exchangeRes.status).toBe(200);
      const exchangeJson = (await exchangeRes.json()) as {
        uid: string;
        phone: string;
        sessionToken: string;
        preservedExistingUser: boolean;
      };
      expect(exchangeJson.uid).toBe(existingBetaUid);
      expect(exchangeJson.preservedExistingUser).toBe(true);
      expect(exchangeJson.sessionToken).toBeTruthy();

      // Returned sessionToken is accepted by authenticated endpoints even in AUTH_MODE=sms!
      const catWithSmsToken = await fetch(`${baseUrl}/api/billing/catalog`, {
        headers: {Authorization: `Bearer ${exchangeJson.sessionToken}`},
      });
      expect(catWithSmsToken.status).toBe(200);
      const catData = (await catWithSmsToken.json()) as {state: {questionCredits: number}};
      expect(catData.state.questionCredits).toBe(4);

      // PhoneLoginScreen in sms mode never shows static code hint (123456) and renders +91 + Send OTP
      const loginHtml = renderToStaticMarkup(
        React.createElement(
          AppStoreProvider,
          null,
          React.createElement(PhoneLoginScreen, {initialAuthMode: 'sms'})
        )
      );
      expect(loginHtml).not.toContain('123456');
      expect(loginHtml).not.toContain('otp-beta-code-hint');
      expect(loginHtml).toContain('+91');
      expect(loginHtml).toContain('recaptcha-container');
      expect(loginHtml).toMatch(/Send OTP|OTP bhejein/);
    } finally {
      await close();
    }
  });

  it('E) Order payload validation: receipt <= 40 chars, strict integer paise, currency INR, notes <= 15 string keys/256 chars, and secret quote/whitespace trimming', async () => {
    // 1) sanitizeEnvSecret trims whitespace and surrounding single/double quotes
    const quotedKey = sanitizeEnvSecret('  "rzp_test_AbCdEfGhIj1234" \n');
    expect(quotedKey.value).toBe('rzp_test_AbCdEfGhIj1234');
    expect(quotedKey.hadLeadingOrTrailingWhitespace).toBe(true);
    expect(quotedKey.hadSurroundingQuotes).toBe(true);
    expect(quotedKey.hadWhitespaceOrQuotes).toBe(true);

    const singleQuotedSecret = sanitizeEnvSecret("'my_secret_value_999' ");
    expect(singleQuotedSecret.value).toBe('my_secret_value_999');
    expect(singleQuotedSecret.hadWhitespaceOrQuotes).toBe(true);

    const cleanVal = sanitizeEnvSecret('rzp_live_CleanKey123456');
    expect(cleanVal.value).toBe('rzp_live_CleanKey123456');
    expect(cleanVal.hadWhitespaceOrQuotes).toBe(false);

    // 2) buildSanitizedRazorpayOrderPayload validates integer paise, receipt <= 40, notes <= 15 string values <= 256
    expect(() =>
      buildSanitizedRazorpayOrderPayload({
        amount: 99.5,
        currency: 'INR',
        receipt: 'pur_valid',
      })
    ).toThrow(/Payment service configuration error/);

    expect(() =>
      buildSanitizedRazorpayOrderPayload({
        amount: 50,
        currency: 'INR',
        receipt: 'pur_valid',
      })
    ).toThrow(/Payment service configuration error/);

    const tooManyNotes: Record<string, unknown> = {};
    for (let i = 0; i < 20; i++) {
      tooManyNotes[`key_${i}`] = i === 0 ? 12345 : `val_${'x'.repeat(300)}`;
    }
    const sanitized = buildSanitizedRazorpayOrderPayload({
      amount: 9900,
      currency: 'INR',
      receipt: `pur_${'a'.repeat(60)}`,
      notes: tooManyNotes,
    });
    expect(sanitized.amount).toBe(9900);
    expect(Number.isInteger(sanitized.amount)).toBe(true);
    expect(sanitized.currency).toBe('INR');
    expect(sanitized.receipt.length).toBeLessThanOrEqual(40);
    expect(Object.keys(sanitized.notes).length).toBe(15);
    expect(sanitized.notes.key_0).toBe('12345');
    expect(typeof sanitized.notes.key_0).toBe('string');
    expect(sanitized.notes.key_1.length).toBe(256);

    // 3) Real HTTP order call trims quoted env secrets, sends Basic base64(keyId:keySecret), integer 9900 paise, INR, receipt <= 40
    setLaunchFlagOverridesForTest({
      PAYMENT_PROVIDER: 'razorpay',
      PAYWALL_MODE: 'beta',
      PAYMENTS_TEST_PHONES: '+919876543210',
    });
    process.env.RAZORPAY_KEY_ID = '  "rzp_test_TrimmedKey1234"  ';
    process.env.RAZORPAY_KEY_SECRET = " 'trimmed_secret_abc987' \n";
    expect(getRazorpayKeyMode()).toBe('test');

    setRazorpayApiClientForTests(null);
    let capturedAuth = '';
    let capturedBody: Record<string, unknown> | null = null;
    setRazorpayFetchForTests((async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      capturedAuth = headers.Authorization ?? '';
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          id: 'order_trimmed_ok_1',
          amount: 9900,
          currency: 'INR',
          receipt: capturedBody.receipt,
          status: 'created',
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}}
      );
    }) as typeof fetch);

    const app = buildTestExpressApp();
    const {baseUrl, close} = await startTestServer(app);
    try {
      const testerToken = issueBetaSessionToken({
        uid: 'uid_trim_tester',
        phone: '+919876543210',
        authMode: 'firebase_sms',
      });
      const res = await fetch(`${baseUrl}/api/billing/razorpay/order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${testerToken}`,
        },
        body: JSON.stringify({productId: 'pack_1'}),
      });
      expect(res.status).toBe(200);
      const expectedBasic = `Basic ${Buffer.from(
        'rzp_test_TrimmedKey1234:trimmed_secret_abc987',
        'utf8'
      ).toString('base64')}`;
      expect(capturedAuth).toBe(expectedBasic);
      expect(capturedBody).not.toBeNull();
      expect(capturedBody!.amount).toBe(9900);
      expect(Number.isInteger(capturedBody!.amount)).toBe(true);
      expect(capturedBody!.currency).toBe('INR');
      expect(typeof capturedBody!.receipt).toBe('string');
      expect((capturedBody!.receipt as string).length).toBeLessThanOrEqual(40);
      const orderJson = (await res.json()) as {keyId: string; orderId: string};
      expect(orderJson.keyId).toBe('rzp_test_TrimmedKey1234');
      expect(orderJson.orderId).toBe('order_trimmed_ok_1');
    } finally {
      await close();
    }
  });

  it('F) Razorpay failure logging ([razorpay][order_error] + errorLogs + zero secret leakage), clearer client errors, and admin-only GET /api/billing/razorpay/selftest', async () => {
    setLaunchFlagOverridesForTest({
      PAYMENT_PROVIDER: 'razorpay',
      PAYWALL_MODE: 'beta',
      PAYMENTS_TEST_PHONES: '+919876543210',
    });
    process.env.ADMIN_PHONES = '+919000000001';
    const fullKeyId = 'rzp_test_SecretSuffix9999';
    const fullKeySecret = 'TOP_SECRET_RZP_VALUE_DO_NOT_LOG';
    process.env.RAZORPAY_KEY_ID = ` "${fullKeyId}" `;
    process.env.RAZORPAY_KEY_SECRET = ` '${fullKeySecret}'\n`;

    setRazorpayApiClientForTests(null);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const app = buildTestExpressApp();
    const {baseUrl, close} = await startTestServer(app);
    try {
      const userToken = issueBetaSessionToken({
        uid: 'uid_rzp_fail_user',
        phone: '+919876543210',
        authMode: 'firebase_sms',
      });
      const adminToken = issueBetaSessionToken({
        uid: 'uid_rzp_admin',
        phone: '+919000000001',
        authMode: 'firebase_sms',
      });

      // 1) Razorpay 401 auth rejection -> 502 'Payment service configuration error', structured [razorpay][order_error], written to errorLogs, zero secrets leaked
      setRazorpayFetchForTests((async () => {
        return new Response(
          JSON.stringify({
            error: {
              code: 'BAD_REQUEST_ERROR',
              description: 'Authentication failed',
              field: 'authorization',
              reason: 'invalid_api_key',
            },
          }),
          {status: 401, headers: {'Content-Type': 'application/json'}}
        );
      }) as typeof fetch);

      const authFailRes = await fetch(`${baseUrl}/api/billing/razorpay/order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userToken}`,
        },
        body: JSON.stringify({productId: 'pack_1'}),
      });
      expect(authFailRes.status).toBe(502);
      const authFailBody = (await authFailRes.json()) as {error: string; code: string};
      expect(authFailBody.error).toBe('Payment service configuration error');
      expect(JSON.stringify(authFailBody)).not.toContain(fullKeySecret);
      expect(JSON.stringify(authFailBody)).not.toContain(fullKeyId);

      const orderErrorLogs = errSpy.mock.calls
        .map((c) => String(c[0] ?? ''))
        .filter((line) => line.startsWith('[razorpay][order_error]'));
      expect(orderErrorLogs.length).toBeGreaterThanOrEqual(1);
      const lastOrderLog = orderErrorLogs[orderErrorLogs.length - 1];
      expect(lastOrderLog).toContain('"httpStatus":401');
      expect(lastOrderLog).toContain('"code":"BAD_REQUEST_ERROR"');
      expect(lastOrderLog).toContain('"description":"Authentication failed"');
      expect(lastOrderLog).toContain('"field":"authorization"');
      expect(lastOrderLog).toContain('"reason":"invalid_api_key"');
      expect(lastOrderLog).toContain('"keyMode":"test"');
      expect(lastOrderLog).toContain('"keyIdPrefix":"rzp_test_"');
      // Must NEVER log keySecret or full keyId
      expect(lastOrderLog).not.toContain(fullKeySecret);
      expect(lastOrderLog).not.toContain('SecretSuffix9999');

      // Verify same structured entry was written to Firestore errorLogs
      const errorLogsSnap = await getAdminDb().collection('errorLogs').get();
      expect(errorLogsSnap.docs.length).toBeGreaterThanOrEqual(1);
      const loggedDoc = errorLogsSnap.docs.find((d) =>
        String(d.data()?.message ?? '').includes('[razorpay][order_error]')
      );
      expect(loggedDoc).toBeDefined();
      const loggedJson = JSON.stringify(loggedDoc!.data());
      expect(loggedJson).toContain('"httpStatus":401');
      expect(loggedJson).toContain('"keyIdPrefix":"rzp_test_"');
      expect(loggedJson).not.toContain(fullKeySecret);
      expect(loggedJson).not.toContain('SecretSuffix9999');

      // 2) Razorpay 503 outage -> 502 'Payment service unavailable'
      setRazorpayFetchForTests((async () => {
        return new Response(
          JSON.stringify({
            error: {
              code: 'SERVER_ERROR',
              description: 'Upstream temporarily overloaded',
              reason: 'gateway_timeout',
            },
          }),
          {status: 503, headers: {'Content-Type': 'application/json'}}
        );
      }) as typeof fetch);

      const outageRes = await fetch(`${baseUrl}/api/billing/razorpay/order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userToken}`,
        },
        body: JSON.stringify({productId: 'pack_1'}),
      });
      expect(outageRes.status).toBe(502);
      const outageBody = (await outageRes.json()) as {error: string};
      expect(outageBody.error).toBe('Payment service unavailable');

      // 3) Refund API call failure also logs structured [razorpay][refund_error] with zero secret leakage
      await expect(
        createRazorpayRefundApiCall({paymentId: 'pay_test_refund_fail', uid: 'uid_rzp_fail_user'})
      ).rejects.toThrow(/Payment service unavailable/);
      const refundLogs = errSpy.mock.calls
        .map((c) => String(c[0] ?? ''))
        .filter((line) => line.startsWith('[razorpay][refund_error]'));
      expect(refundLogs.length).toBeGreaterThanOrEqual(1);
      expect(refundLogs[0]).not.toContain(fullKeySecret);
      expect(refundLogs[0]).not.toContain('SecretSuffix9999');

      // 4) Admin-only GET /api/billing/razorpay/selftest
      // 4a) Unauthenticated -> 401
      const unauthSelfTest = await fetch(`${baseUrl}/api/billing/razorpay/selftest`);
      expect(unauthSelfTest.status).toBe(401);

      // 4b) Authenticated non-admin -> 403
      const nonAdminSelfTest = await fetch(`${baseUrl}/api/billing/razorpay/selftest`, {
        headers: {Authorization: `Bearer ${userToken}`},
      });
      expect(nonAdminSelfTest.status).toBe(403);

      // 4c) Admin -> calls GET /v1/orders?count=1 and reports whitespace/quote flags + key diagnostics without leaking secrets
      let selftestUrl = '';
      setRazorpayFetchForTests((async (url: string | URL | Request) => {
        selftestUrl = String(url);
        return new Response(JSON.stringify({entity: 'collection', count: 0, items: []}), {
          status: 200,
          headers: {'Content-Type': 'application/json'},
        });
      }) as typeof fetch);

      const adminSelfTestRes = await fetch(`${baseUrl}/api/billing/razorpay/selftest`, {
        headers: {Authorization: `Bearer ${adminToken}`},
      });
      expect(adminSelfTestRes.status).toBe(200);
      expect(selftestUrl).toBe('https://api.razorpay.com/v1/orders?count=1');
      const selfTestJson = (await adminSelfTestRes.json()) as Record<string, unknown>;
      expect(selfTestJson).toEqual({
        ok: true,
        httpStatus: 200,
        errorCode: null,
        errorDescription: null,
        keyMode: 'test',
        keyIdLooksValid: true,
        secretPresent: true,
        secretLength: fullKeySecret.length,
        keyIdHadWhitespaceOrQuotes: true,
        secretHadWhitespaceOrQuotes: true,
      });
      expect(JSON.stringify(selfTestJson)).not.toContain(fullKeyId);
      expect(JSON.stringify(selfTestJson)).not.toContain(fullKeySecret);
    } finally {
      errSpy.mockRestore();
      await close();
    }
  });
});
