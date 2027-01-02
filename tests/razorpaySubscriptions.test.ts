import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createApiRouter} from '../api/index.ts';
import {issueBetaSessionToken} from '../api/auth/betaSessionToken.ts';
import {
  LAUNCH_DEFAULTS,
  resetLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {getRazorpaySubscriptionPlanId} from '../api/config/launchFlags.ts';
import {getAdminDb, resetIsolatedTestDbForTest} from '../api/firebaseAdmin.ts';
import {
  BILLING_SUBSCRIPTIONS,
  applyBillingExpiry,
  consumePooledQuestionCredit,
  getUserBillingState,
  resetBillingMemoryForTest,
} from '../api/billing/service.ts';
import {
  RAZORPAY_SUBSCRIPTION_PLANS,
  formatRenewalDayLabel,
  setRazorpaySubscriptionApiClientForTest,
  type RazorpaySubscriptionApiClient,
} from '../api/billing/razorpaySubscriptions.ts';
import {
  BILLING_CATALOG_ITEMS,
  SUBSCRIPTION_PRICES,
} from '../src/lib/pricingCatalog.ts';
import {PublicPricingPage} from '../src/components/screens/PublicPricingPage.tsx';
import {LegalPages} from '../src/components/screens/LegalPages.tsx';
import {PlansOverlay} from '../src/components/overlays/PlansOverlay.tsx';
import {ServicesTab} from '../src/components/tabs/ServicesTab.tsx';
import {AppStoreProvider} from '../src/store/useAppStore.tsx';

const ROOT = process.cwd();
const KEY_ID = 'rzp_live_SubTestKey12345';
const KEY_SECRET = 'rzp_live_sub_test_secret_24ch';
const WEBHOOK_SECRET = 'whsec_sub_test_secret_12345';

function signSubscriptionVerify(
  paymentId: string,
  subscriptionId: string,
  secret = KEY_SECRET
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${paymentId}|${subscriptionId}`)
    .digest('hex');
}

function signWebhook(rawBody: string, secret = WEBHOOK_SECRET): string {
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
          new Promise<void>((res, rej) => {
            server.close((err) => (err ? rej(err) : res()));
          }),
      });
    });
  });
}

function buildTestApp(): express.Express {
  const app = express();
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as unknown as {rawBody?: Buffer}).rawBody = buf;
      },
    })
  );
  app.use('/api', createApiRouter());
  return app;
}

describe('Razorpay Subscriptions (Plus ₹299/mo, Family ₹599/mo, +₹99/mo extra member add-on)', () => {
  const savedEnv: Record<string, string | undefined> = {};
  const ENV_KEYS = ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'];

  beforeEach(() => {
    for (const k of ENV_KEYS) {
      savedEnv[k] = process.env[k];
    }
    process.env.RAZORPAY_KEY_ID = KEY_ID;
    process.env.RAZORPAY_KEY_SECRET = KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
    resetLaunchFlagOverridesForTest();
    resetIsolatedTestDbForTest();
    resetBillingMemoryForTest();
    setRazorpaySubscriptionApiClientForTest(null);
  });

  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    resetLaunchFlagOverridesForTest();
    setRazorpaySubscriptionApiClientForTest(null);
    vi.restoreAllMocks();
  });

  it('0. Anniversary billing: committed plan IDs, NO start_at in Razorpay payload, and accurate "Renews on {day} every month" label', async () => {
    expect(LAUNCH_DEFAULTS.SUBSCRIPTIONS_ENABLED).toBe('true');
    expect(getRazorpaySubscriptionPlanId('PLUS')).toBe('plan_UFa0WeN4p9JnT4');
    expect(getRazorpaySubscriptionPlanId('FAMILY')).toBe('plan_UFa4FZQ66yQ4T4');

    // Verify ordinal renewal label formatting for anniversary billing (e.g. 19th -> "Renews on 19th every month")
    expect(formatRenewalDayLabel('2026-07-19T12:00:00.000Z')).toBe('Renews on 19th every month');
    expect(formatRenewalDayLabel('2026-08-01T12:00:00.000Z')).toBe('Renews on 1st every month');
    expect(formatRenewalDayLabel('2026-08-02T12:00:00.000Z')).toBe('Renews on 2nd every month');
    expect(formatRenewalDayLabel('2026-08-03T12:00:00.000Z')).toBe('Renews on 3rd every month');

    const ts19 = Math.floor(Date.parse('2026-07-19T12:00:00.000Z') / 1000);
    const capturedPayloads: Array<Record<string, unknown>> = [];
    const mockClient: RazorpaySubscriptionApiClient = {
      async createSubscription(payload) {
        capturedPayloads.push(payload as unknown as Record<string, unknown>);
        return {
          id: 'sub_anniversary_19th',
          plan_id: String(payload.plan_id),
          status: 'created',
          charge_at: ts19,
          current_start: Math.floor(Date.parse('2026-06-19T12:00:00.000Z') / 1000),
          current_end: ts19,
          short_url: 'https://rzp.io/i/sub_anniversary_19th',
        };
      },
      async fetchSubscription(id) {
        return {
          id,
          plan_id: 'plan_UFa0WeN4p9JnT4',
          status: 'active',
          charge_at: ts19,
          current_end: ts19,
        };
      },
      async cancelSubscription(id) {
        return {id, plan_id: 'plan_UFa0WeN4p9JnT4', status: 'cancelled', current_end: ts19};
      },
      async createSubscriptionAddon(subscriptionId) {
        return {id: 'ao_noop', subscription_id: subscriptionId};
      },
    };
    setRazorpaySubscriptionApiClientForTest(mockClient);

    const app = buildTestApp();
    const {baseUrl, close} = await startTestServer(app);
    try {
      const uid = 'sub_user_anniversary';
      const token = issueBetaSessionToken({uid, phone: '+919800000101', authMode: 'firebase_sms'});
      const res = await fetch(`${baseUrl}/api/billing/razorpay/subscription`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({planKey: 'PLUS'}),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.subscriptionId).toBe('sub_anniversary_19th');
      expect(body.planId).toBe('plan_UFa0WeN4p9JnT4');
      expect(body.amountInr).toBe(299);
      expect(body.keyId).toBe(KEY_ID);

      // CRITICAL assertion: NO start_at or fixed-day anchoring in outgoing Razorpay create payload
      expect(capturedPayloads).toHaveLength(1);
      const sent = capturedPayloads[0];
      expect(sent.plan_id).toBe('plan_UFa0WeN4p9JnT4');
      expect(sent.customer_notify).toBe(1);
      expect(sent).not.toHaveProperty('start_at');
      expect(sent).not.toHaveProperty('billing_day');
      expect(sent).not.toHaveProperty('anchor_day');
      expect(Object.keys(sent)).not.toContain('start_at');
    } finally {
      await close();
    }
  });

  it('1. Surfaces clear admin error via real Razorpay HTTP client when Razorpay returns "plan not found" and validates Family extraMembers bounds', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const realFetch = globalThis.fetch.bind(globalThis);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://api.razorpay.com/v1/subscriptions')) {
        return new Response(
          JSON.stringify({
            error: {
              code: 'BAD_REQUEST_ERROR',
              description: 'The id provided does not exist — plan not found',
              field: 'plan_id',
            },
          }),
          {status: 400, headers: {'Content-Type': 'application/json'}}
        );
      }
      return realFetch(input, init);
    });

    const app = buildTestApp();
    const {baseUrl, close} = await startTestServer(app);
    try {
      const uid = 'sub_user_validation';
      const token = issueBetaSessionToken({uid, phone: '+919800000102', authMode: 'firebase_sms'});

      // Unauthenticated -> 401
      const unauth = await fetch(`${baseUrl}/api/billing/razorpay/subscription`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({planKey: 'PLUS'}),
      });
      expect(unauth.status).toBe(401);

      // extraMembers > 0 on PLUS -> 400
      const badPlus = await fetch(`${baseUrl}/api/billing/razorpay/subscription`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({planKey: 'PLUS', extraMembers: 1}),
      });
      expect(badPlus.status).toBe(400);

      // extraMembers > 3 on FAMILY -> 400
      const tooMany = await fetch(`${baseUrl}/api/billing/razorpay/subscription`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({planKey: 'FAMILY', extraMembers: 4}),
      });
      expect(tooMany.status).toBe(400);

      // Plan not found from Razorpay -> 502 with razorpay_plan_not_found + admin console error without secret leakage
      const planErr = await fetch(`${baseUrl}/api/billing/razorpay/subscription`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({planKey: 'FAMILY', extraMembers: 2}),
      });
      expect(planErr.status).toBe(502);
      const errBody = (await planErr.json()) as {error?: string; code?: string};
      expect(errBody.code).toBe('razorpay_plan_not_found');
      expect(JSON.stringify(errBody)).not.toContain(KEY_SECRET);
      expect(
        errSpy.mock.calls.some((args) => {
          const msg = String(args[0] ?? '');
          return (
            msg.includes('[razorpay][subscription_plan_not_found]') &&
            msg.includes('plan_UFa4FZQ66yQ4T4')
          );
        })
      ).toBe(true);
    } finally {
      await close();
    }
  });

  it('2. Verify flow (HMAC payment_id|subscription_id), ownership check, idempotency, and Family initial extra-member add-ons', async () => {
    const createdPayloads: Array<Record<string, unknown>> = [];
    const nowSec = Math.floor(Date.now() / 1000);
    const nextMonthSec = nowSec + 30 * 86400;

    setRazorpaySubscriptionApiClientForTest({
      async createSubscription(payload) {
        createdPayloads.push(payload as unknown as Record<string, unknown>);
        return {
          id: 'sub_family_live_001',
          plan_id: String(payload.plan_id),
          status: 'created',
          charge_at: nextMonthSec,
          current_start: nowSec,
          current_end: nextMonthSec,
        };
      },
      async fetchSubscription(id) {
        return {
          id,
          plan_id: 'plan_UFa4FZQ66yQ4T4',
          status: 'active',
          charge_at: nextMonthSec,
          current_start: nowSec,
          current_end: nextMonthSec,
        };
      },
      async cancelSubscription(id) {
        return {id, plan_id: 'plan_UFa4FZQ66yQ4T4', status: 'cancelled', current_end: nextMonthSec};
      },
      async createSubscriptionAddon(subscriptionId) {
        return {id: 'ao_extra_1', subscription_id: subscriptionId};
      },
    });

    const app = buildTestApp();
    const {baseUrl, close} = await startTestServer(app);
    try {
      const uid = 'sub_user_family_verify';
      const otherUid = 'sub_user_other_attacker';
      const token = issueBetaSessionToken({uid, phone: '+919800000103', authMode: 'firebase_sms'});
      const otherToken = issueBetaSessionToken({
        uid: otherUid,
        phone: '+919800000199',
        authMode: 'firebase_sms',
      });

      // Seed 5 pre-existing one-time question pack credits + one-time Yearly report
      const db = getAdminDb()!;
      await db.doc(`users/${uid}/planState/current`).set(
        {
          questionCredits: 5,
          subscriptionCredits: 0,
          unlockedReports: {nextMonth: false, yearly: true, couple: false},
          purchasedReports: {yearly: true, couple: false},
          hasPaidAny: true,
        },
        {merge: true}
      );

      // Create Family subscription with 1 extra member (+₹99/mo -> ₹698/mo total)
      const createRes = await fetch(`${baseUrl}/api/billing/razorpay/subscription`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({planKey: 'FAMILY', extraMembers: 1}),
      });
      expect(createRes.status).toBe(200);
      const createJson = (await createRes.json()) as {
        subscriptionId: string;
        amountInr: number;
      };
      expect(createJson.subscriptionId).toBe('sub_family_live_001');
      expect(createJson.amountInr).toBe(698);
      expect(createdPayloads[0].addons).toEqual([
        {
          item: {
            name: 'Extra family member (1 slot)',
            amount: 9900,
            currency: 'INR',
          },
        },
      ]);
      expect(createdPayloads[0]).not.toHaveProperty('start_at');

      const paymentId = 'pay_sub_family_001';
      const validSig = signSubscriptionVerify(paymentId, 'sub_family_live_001');

      // Invalid HMAC -> 400
      const badSigRes = await fetch(`${baseUrl}/api/billing/razorpay/subscription/verify`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({
          razorpay_payment_id: paymentId,
          razorpay_subscription_id: 'sub_family_live_001',
          razorpay_signature: 'deadbeef'.repeat(8),
        }),
      });
      expect(badSigRes.status).toBe(400);

      // Different user cannot claim someone else's subscription -> 403
      const hijackRes = await fetch(`${baseUrl}/api/billing/razorpay/subscription/verify`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${otherToken}`},
        body: JSON.stringify({
          razorpay_payment_id: paymentId,
          razorpay_subscription_id: 'sub_family_live_001',
          razorpay_signature: validSig,
        }),
      });
      expect(hijackRes.status).toBe(403);

      // Legitimate verify activates Family + 40 subscriptionCredits while preserving 5 one-time pack credits
      const okRes = await fetch(`${baseUrl}/api/billing/razorpay/subscription/verify`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({
          razorpay_payment_id: paymentId,
          razorpay_subscription_id: 'sub_family_live_001',
          razorpay_signature: validSig,
        }),
      });
      expect(okRes.status).toBe(200);
      const okJson = (await okRes.json()) as {
        ok: boolean;
        alreadyGranted: boolean;
        state: {
          activeSubscription: string;
          subscriptionCredits: number;
          questionCredits: number;
          extraMemberSlots: number;
          unlocked90DayMap: boolean;
          unlockedReports: {nextMonth: boolean; yearly: boolean; couple: boolean};
        };
      };
      expect(okJson.ok).toBe(true);
      expect(okJson.alreadyGranted).toBe(false);
      expect(okJson.state.activeSubscription).toBe('family');
      expect(okJson.state.subscriptionCredits).toBe(40);
      expect(okJson.state.questionCredits).toBe(5);
      expect(okJson.state.extraMemberSlots).toBe(1);
      expect(okJson.state.unlocked90DayMap).toBe(true);
      expect(okJson.state.unlockedReports.nextMonth).toBe(true);
      expect(okJson.state.unlockedReports.couple).toBe(true);
      expect(okJson.state.unlockedReports.yearly).toBe(true);

      // Re-verifying same payment is idempotent (credits stay 40, not 80)
      const dupRes = await fetch(`${baseUrl}/api/billing/razorpay/subscription/verify`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({
          razorpay_payment_id: paymentId,
          razorpay_subscription_id: 'sub_family_live_001',
          razorpay_signature: validSig,
        }),
      });
      expect(dupRes.status).toBe(200);
      const dupJson = (await dupRes.json()) as {
        alreadyGranted: boolean;
        state: {subscriptionCredits: number; questionCredits: number};
      };
      expect(dupJson.alreadyGranted).toBe(true);
      expect(dupJson.state.subscriptionCredits).toBe(40);
      expect(dupJson.state.questionCredits).toBe(5);

      // Purchase history contains the subscription payment
      const purchasesRes = await fetch(`${baseUrl}/api/billing/purchases`, {
        headers: {Authorization: `Bearer ${token}`},
      });
      expect(purchasesRes.status).toBe(200);
      const purchasesJson = (await purchasesRes.json()) as {
        purchases: Array<{razorpaySubscriptionId?: string; status: string; amountInr: number}>;
      };
      expect(
        purchasesJson.purchases.some((p) => p.razorpaySubscriptionId === 'sub_family_live_001')
      ).toBe(true);
    } finally {
      await close();
    }
  });

  it('3. All 7 webhooks (activated, charged with NO rollover, pending 3-day grace, halted keeping one-time packs & reports, cancelled, completed, updated) + credit consume order', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const futureEndSec = nowSec + 30 * 86400;

    setRazorpaySubscriptionApiClientForTest({
      async createSubscription(payload) {
        return {
          id: 'sub_wh_lifecycle_01',
          plan_id: String(payload.plan_id),
          status: 'created',
          charge_at: futureEndSec,
          current_start: nowSec,
          current_end: futureEndSec,
        };
      },
      async fetchSubscription(id) {
        return {
          id,
          plan_id: 'plan_UFa4FZQ66yQ4T4',
          status: 'active',
          charge_at: futureEndSec,
          current_end: futureEndSec,
        };
      },
      async cancelSubscription(id) {
        return {id, plan_id: 'plan_UFa4FZQ66yQ4T4', status: 'cancelled', current_end: futureEndSec};
      },
      async createSubscriptionAddon(subscriptionId) {
        return {id: 'ao_wh_1', subscription_id: subscriptionId};
      },
    });

    const app = buildTestApp();
    const {baseUrl, close} = await startTestServer(app);
    try {
      const uid = 'sub_user_webhooks_1';
      const token = issueBetaSessionToken({uid, phone: '+919800000104', authMode: 'firebase_sms'});

      // Seed 4 one-time pack credits + one-time Yearly report (Couple was NOT purchased one-time)
      const db = getAdminDb()!;
      await db.doc(`users/${uid}/planState/current`).set(
        {
          questionCredits: 4,
          subscriptionCredits: 0,
          freeQuestionUsed: false,
          unlockedReports: {nextMonth: false, yearly: true, couple: false},
          purchasedReports: {yearly: true, couple: false},
          hasPaidAny: true,
        },
        {merge: true}
      );

      // Create Family subscription
      await fetch(`${baseUrl}/api/billing/razorpay/subscription`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({planKey: 'FAMILY'}),
      });

      const sendWebhook = async (
        eventId: string,
        payloadObj: Record<string, unknown>,
        sigOverride?: string
      ) => {
        const raw = JSON.stringify(payloadObj);
        return fetch(`${baseUrl}/api/billing/razorpay/webhook`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-razorpay-signature': sigOverride ?? signWebhook(raw),
            'x-razorpay-event-id': eventId,
          },
          body: raw,
        });
      };

      // Invalid webhook signature -> 400
      const badWh = await sendWebhook(
        'evt_bad_sig',
        {event: 'subscription.activated', payload: {}},
        'bad_signature'
      );
      expect(badWh.status).toBe(400);

      // (a) subscription.activated -> Family active with 40 subscriptionCredits + 4 pack credits
      const actRes = await sendWebhook('evt_sub_act_1', {
        event: 'subscription.activated',
        payload: {
          subscription: {
            entity: {
              id: 'sub_wh_lifecycle_01',
              plan_id: 'plan_UFa4FZQ66yQ4T4',
              status: 'active',
              charge_at: futureEndSec,
              current_start: nowSec,
              current_end: futureEndSec,
              notes: {uid, planKey: 'FAMILY'},
            },
          },
          payment: {entity: {id: 'pay_wh_init_1', amount: 59900}},
        },
      });
      expect(actRes.status).toBe(200);
      let state = await getUserBillingState(uid);
      expect(state.activeSubscription).toBe('family');
      expect(state.subscriptionCredits).toBe(40);
      expect(state.questionCredits).toBe(4);
      expect(state.unlockedReports.couple).toBe(true);

      // Credit consumption priority: free_first -> subscriptionCredits -> questionCredits
      const c1 = await consumePooledQuestionCredit(uid);
      expect(c1.consumed).toBe('free_first');
      const c2 = await consumePooledQuestionCredit(uid);
      expect(c2.consumed).toBe('pooled_credit');
      state = await getUserBillingState(uid);
      expect(state.subscriptionCredits).toBe(39); // spent monthly subscription credit first
      expect(state.questionCredits).toBe(4); // one-time pack untouched!

      // (b) subscription.charged -> resets subscriptionCredits back to 40 (NO rollover — not 79!), keeps 4 pack credits, logs renewal purchase
      const chargedRes = await sendWebhook('evt_sub_charged_2', {
        event: 'subscription.charged',
        payload: {
          subscription: {
            entity: {
              id: 'sub_wh_lifecycle_01',
              plan_id: 'plan_UFa4FZQ66yQ4T4',
              status: 'active',
              charge_at: futureEndSec + 30 * 86400,
              current_start: futureEndSec,
              current_end: futureEndSec + 30 * 86400,
              notes: {uid, planKey: 'FAMILY'},
            },
          },
          payment: {entity: {id: 'pay_wh_renewal_2', amount: 59900}},
        },
      });
      expect(chargedRes.status).toBe(200);
      state = await getUserBillingState(uid);
      expect(state.subscriptionCredits).toBe(40); // NO rollover!
      expect(state.questionCredits).toBe(4); // one-time pack untouched!
      const renewalPurchase = await db.doc('purchases/subpay_pay_wh_renewal_2').get();
      expect(renewalPurchase.exists).toBe(true);
      expect(renewalPurchase.data()?.amountInr).toBe(599);

      // (c) subscription.pending -> paymentIssue=true, 3-day grace window, keeps Family active during grace
      const pendingRes = await sendWebhook('evt_sub_pending_3', {
        event: 'subscription.pending',
        payload: {
          subscription: {
            entity: {
              id: 'sub_wh_lifecycle_01',
              plan_id: 'plan_UFa4FZQ66yQ4T4',
              status: 'pending',
              charge_at: futureEndSec + 30 * 86400,
              current_end: futureEndSec + 30 * 86400,
              notes: {uid, planKey: 'FAMILY'},
            },
          },
        },
      });
      expect(pendingRes.status).toBe(200);
      state = await getUserBillingState(uid);
      expect(state.subscriptionStatus).toBe('pending');
      expect(state.subscriptionPaymentIssue).toBe(true);
      expect(state.subscriptionGraceUntil).toBeTruthy();
      expect(state.activeSubscription).toBe('family'); // still active inside 3-day grace!

      // After 3-day grace expires, applyBillingExpiry revokes subscription benefits but KEEPS one-time packs
      const afterGrace = applyBillingExpiry(
        state,
        new Date(Date.parse(state.subscriptionGraceUntil!) + 60_000)
      ).state;
      expect(afterGrace.activeSubscription).toBe('free');
      expect(afterGrace.subscriptionCredits).toBe(0);
      expect(afterGrace.questionCredits).toBe(4);
      expect(afterGrace.unlockedReports.yearly).toBe(true);
      expect(afterGrace.unlockedReports.couple).toBe(false);

      // (d) subscription.updated -> syncs status & renewal date cleanly
      const updRes = await sendWebhook('evt_sub_updated_4', {
        event: 'subscription.updated',
        payload: {
          subscription: {
            entity: {
              id: 'sub_wh_lifecycle_01',
              plan_id: 'plan_UFa4FZQ66yQ4T4',
              status: 'active',
              charge_at: futureEndSec + 30 * 86400,
              current_end: futureEndSec + 30 * 86400,
              notes: {uid, planKey: 'FAMILY'},
            },
          },
        },
      });
      expect(updRes.status).toBe(200);
      state = await getUserBillingState(uid);
      expect(state.subscriptionStatus).toBe('active');
      expect(state.subscriptionPaymentIssue).toBe(false);

      // (e) subscription.cancelled -> keeps access until currentEnd, then expires cleanly
      const cancelWhRes = await sendWebhook('evt_sub_cancelled_5', {
        event: 'subscription.cancelled',
        payload: {
          subscription: {
            entity: {
              id: 'sub_wh_lifecycle_01',
              plan_id: 'plan_UFa4FZQ66yQ4T4',
              status: 'cancelled',
              current_end: futureEndSec + 30 * 86400,
              notes: {uid, planKey: 'FAMILY'},
            },
          },
        },
      });
      expect(cancelWhRes.status).toBe(200);
      state = await getUserBillingState(uid);
      expect(state.subscriptionStatus).toBe('cancelled');
      expect(state.activeSubscription).toBe('family'); // still active till currentEnd!
      const afterCancelEnd = applyBillingExpiry(
        state,
        new Date((futureEndSec + 30 * 86400 + 120) * 1000)
      ).state;
      expect(afterCancelEnd.activeSubscription).toBe('free');
      expect(afterCancelEnd.subscriptionCredits).toBe(0);
      expect(afterCancelEnd.questionCredits).toBe(4);

      // (f) subscription.halted -> IMMEDIATELY revokes recurring plan benefits, KEEPS one-time pack credits & one-time Yearly report
      const haltedRes = await sendWebhook('evt_sub_halted_6', {
        event: 'subscription.halted',
        payload: {
          subscription: {
            entity: {
              id: 'sub_wh_lifecycle_01',
              plan_id: 'plan_UFa4FZQ66yQ4T4',
              status: 'halted',
              notes: {uid, planKey: 'FAMILY'},
            },
          },
        },
      });
      expect(haltedRes.status).toBe(200);
      state = await getUserBillingState(uid);
      expect(state.activeSubscription).toBe('free');
      expect(state.subscriptionStatus).toBe('halted');
      expect(state.subscriptionCredits).toBe(0);
      expect(state.unlocked90DayMap).toBe(false);
      expect(state.unlockedReports.nextMonth).toBe(false);
      expect(state.unlockedReports.couple).toBe(false);
      expect(state.questionCredits).toBe(4); // one-time pack preserved!
      expect(state.unlockedReports.yearly).toBe(true); // one-time report preserved!

      // Remaining one-time questionCredit is now consumed next
      const cPack = await consumePooledQuestionCredit(uid);
      expect(cPack.consumed).toBe('pooled_credit');
      expect(cPack.remainingCredits).toBe(3);

      // (g) subscription.completed -> marks completed without touching one-time packs
      const compRes = await sendWebhook('evt_sub_completed_7', {
        event: 'subscription.completed',
        payload: {
          subscription: {
            entity: {
              id: 'sub_wh_lifecycle_01',
              plan_id: 'plan_UFa4FZQ66yQ4T4',
              status: 'completed',
              current_end: nowSec - 60,
              notes: {uid, planKey: 'FAMILY'},
            },
          },
        },
      });
      expect(compRes.status).toBe(200);
      state = await getUserBillingState(uid);
      expect(state.subscriptionStatus).toBe('completed');
      expect(state.questionCredits).toBe(3);
    } finally {
      await close();
    }
  });

  it('4. Cancel (cancel_at_cycle_end: 1) and Family extra-member add-on (+₹99/mo up to 3 extra) endpoints work end-to-end', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const nextEndSec = nowSec + 25 * 86400;
    const cancelCalls: Array<{id: string; atEnd: boolean}> = [];
    const addonCalls: Array<{id: string; name: string; amountPaise: number; quantity: number}> = [];

    setRazorpaySubscriptionApiClientForTest({
      async createSubscription(payload) {
        return {
          id: 'sub_manage_01',
          plan_id: String(payload.plan_id),
          status: 'created',
          charge_at: nextEndSec,
          current_start: nowSec,
          current_end: nextEndSec,
        };
      },
      async fetchSubscription(id) {
        return {
          id,
          plan_id: 'plan_UFa4FZQ66yQ4T4',
          status: 'active',
          charge_at: nextEndSec,
          current_start: nowSec,
          current_end: nextEndSec,
        };
      },
      async cancelSubscription(id, cancelAtCycleEnd) {
        cancelCalls.push({id, atEnd: cancelAtCycleEnd});
        return {id, plan_id: 'plan_UFa4FZQ66yQ4T4', status: 'cancelled', current_end: nextEndSec};
      },
      async createSubscriptionAddon(id, addon) {
        addonCalls.push({
          id,
          name: addon.item.name,
          amountPaise: addon.item.amount,
          quantity: addon.quantity,
        });
        return {id: `ao_${addonCalls.length}`, subscription_id: id, quantity: addon.quantity};
      },
    });

    const app = buildTestApp();
    const {baseUrl, close} = await startTestServer(app);
    try {
      const uid = 'sub_user_manage_1';
      const token = issueBetaSessionToken({uid, phone: '+919800000105', authMode: 'firebase_sms'});

      // Create + verify Family subscription
      await fetch(`${baseUrl}/api/billing/razorpay/subscription`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({planKey: 'FAMILY'}),
      });
      await fetch(`${baseUrl}/api/billing/razorpay/subscription/verify`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({
          razorpay_payment_id: 'pay_manage_init',
          razorpay_subscription_id: 'sub_manage_01',
          razorpay_signature: signSubscriptionVerify('pay_manage_init', 'sub_manage_01'),
        }),
      });

      // Add +1 extra family member (+₹99/mo -> 9900 paise)
      const addonRes = await fetch(`${baseUrl}/api/billing/razorpay/subscription/addon`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({extraMembers: 1}),
      });
      expect(addonRes.status).toBe(200);
      const addonJson = (await addonRes.json()) as {
        subscription: {extraMembers: number; amountInr: number};
        state: {extraMemberSlots: number};
      };
      expect(addonCalls).toHaveLength(1);
      expect(addonCalls[0].id).toBe('sub_manage_01');
      expect(addonCalls[0].amountPaise).toBe(9900);
      expect(addonCalls[0].quantity).toBe(1);
      expect(addonJson.subscription.extraMembers).toBe(1);
      expect(addonJson.subscription.amountInr).toBe(698);
      expect(addonJson.state.extraMemberSlots).toBe(1);

      // GET /api/billing/subscription reflects active Family + renewal day label
      const getRes = await fetch(`${baseUrl}/api/billing/subscription`, {
        headers: {Authorization: `Bearer ${token}`},
      });
      expect(getRes.status).toBe(200);
      const getJson = (await getRes.json()) as {
        subscription: {planKey: string; status: string; renewsDayLabel: string};
      };
      expect(getJson.subscription.planKey).toBe('FAMILY');
      expect(getJson.subscription.status).toBe('active');
      expect(getJson.subscription.renewsDayLabel).toMatch(/^Renews on \d+(st|nd|rd|th) every month$/);

      // Cancel at cycle end
      const cancelRes = await fetch(`${baseUrl}/api/billing/razorpay/subscription/cancel`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({}),
      });
      expect(cancelRes.status).toBe(200);
      const cancelJson = (await cancelRes.json()) as {
        subscription: {cancelAtCycleEnd: boolean; status: string};
        state: {activeSubscription: string; subscriptionCancelAtCycleEnd: boolean};
      };
      expect(cancelCalls).toEqual([{id: 'sub_manage_01', atEnd: true}]);
      expect(cancelJson.subscription.cancelAtCycleEnd).toBe(true);
      expect(cancelJson.state.activeSubscription).toBe('family'); // stays active until end of cycle
      expect(cancelJson.state.subscriptionCancelAtCycleEnd).toBe(true);
    } finally {
      await close();
    }
  });

  it('5. Pricing page, Legal pages (/terms & /refund-policy), Welcome screen copy, You tab, and Firestore rules/blueprint are wired', () => {
    // PublicPricingPage shows Plus ₹299/mo, Family ₹599/mo, Subscribe CTAs, Cancel anytime, and 3 subscription FAQs
    const pricingHtml = renderToStaticMarkup(
      React.createElement(PublicPricingPage, {initialPaywallMode: 'live'})
    );
    expect(pricingHtml).toContain('pricing-card-sub-plus');
    expect(pricingHtml).toContain('pricing-card-sub-family');
    expect(pricingHtml).toContain('₹299');
    expect(pricingHtml).toContain('₹599');
    expect(pricingHtml).toContain('Renews on your purchase date every month');
    expect(pricingHtml).toContain('Cancel anytime');
    expect(pricingHtml).toContain('href="/start?plan=plus"');
    expect(pricingHtml).toContain('href="/start?plan=family"');
    expect(pricingHtml).toContain('pricing-subscription-faqs');
    expect(pricingHtml).toContain('How does monthly renewal work?');
    expect(pricingHtml).toContain('How do I cancel?');

    // Terms & Refund policy updated for UPI Autopay/card e-mandate, purchase date renewal, cancel anytime, no partial-month refunds
    const termsHtml = renderToStaticMarkup(React.createElement(LegalPages, {page: 'terms'}));
    expect(termsHtml).toContain('UPI Autopay');
    expect(termsHtml).toContain('card e-mandate');
    expect(termsHtml).toContain('original purchase date every month');
    expect(termsHtml).toContain('cancel anytime');

    const refundHtml = renderToStaticMarkup(
      React.createElement(LegalPages, {page: 'refund-policy'})
    );
    expect(refundHtml).toContain('UPI Autopay');
    expect(refundHtml).toContain('card e-mandate');
    expect(refundHtml).toContain('no partial-month refunds');
    expect(refundHtml).toContain('end of the current paid cycle');

    // PlansOverlay renders Welcome to Plus / Family support and Plans tab
    const plansHtml = renderToStaticMarkup(
      React.createElement(AppStoreProvider, null, React.createElement(PlansOverlay))
    );
    expect(plansHtml).toContain('plans-tab-parivaar');
    const plansSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/overlays/PlansOverlay.tsx'),
      'utf8'
    );
    const i18nSrc = fs.readFileSync(path.join(ROOT, 'src/lib/i18n.ts'), 'utf8');
    expect(plansSrc).toContain('copy.plansWelcomePlusTopbar');
    expect(plansSrc).toContain('copy.plansWelcomeFamilyTopbar');
    expect(plansSrc).toContain('copy.plansWelcomeAddFamilyBtn');
    expect(i18nSrc).toContain('Welcome to Plus');
    expect(i18nSrc).toContain('Welcome to Family');
    expect(i18nSrc).toContain('Add family member');

    // You tab (ServicesTab) renders cleanly and contains subscription management + cancel dialog + pending banner
    const youHtml = renderToStaticMarkup(
      React.createElement(AppStoreProvider, null, React.createElement(ServicesTab))
    );
    expect(youHtml).toContain('you-credits-summary');
    const youSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/ServicesTab.tsx'), 'utf8');
    expect(youSrc).toContain('you-subscription-card');
    expect(youSrc).toContain('Payment issue');
    expect(youSrc).toContain('Cancel subscription');
    expect(youSrc).toContain('Add family member (+₹99/mo)');

    // Firestore rules & blueprint protect subscriptions/{subscriptionId} (owner/guide/admin read; server-write only)
    const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    expect(rules).toContain('match /subscriptions/{subscriptionId}');
    const subRuleMatch = rules.match(/match \/subscriptions\/\{subscriptionId\}[\s\S]*?\n    \}/);
    expect(subRuleMatch?.[0]).toContain('isOwner(resource.data.uid)');
    expect(subRuleMatch?.[0]).toContain('allow create, update, delete: if false;');

    const blueprint = fs.readFileSync(path.join(ROOT, 'firebase-blueprint.json'), 'utf8');
    expect(blueprint).toContain('"/subscriptions/{subscriptionId}"');
  });

  it('6. Divyantar Plus grants 12 monthly credits on activation and renewal (and updates all copy), while Family stays at 40', async () => {
    // Catalog & entitlement definitions
    expect(RAZORPAY_SUBSCRIPTION_PLANS.PLUS.monthlyCredits).toBe(12);
    expect(RAZORPAY_SUBSCRIPTION_PLANS.FAMILY.monthlyCredits).toBe(40);
    expect(SUBSCRIPTION_PRICES.plus.creditsPerMonth).toBe(12);
    expect(SUBSCRIPTION_PRICES.family.creditsPerMonth).toBe(40);
    expect(BILLING_CATALOG_ITEMS.sub_plus.creditsGranted).toBe(12);
    expect(BILLING_CATALOG_ITEMS.sub_family.creditsGranted).toBe(40);
    expect(BILLING_SUBSCRIPTIONS.find((s) => s.key === 'sub_plus')?.creditsGranted).toBe(12);
    expect(BILLING_SUBSCRIPTIONS.find((s) => s.key === 'sub_family')?.creditsGranted).toBe(40);

    // Pricing page Plus card + FAQ, Welcome to Plus screen, and You tab show 12 (never 30)
    const pricingHtml = renderToStaticMarkup(
      React.createElement(PublicPricingPage, {initialPaywallMode: 'live'})
    );
    expect(pricingHtml).toContain('12 questions/month');
    expect(pricingHtml).toContain('Plus (₹299/month) includes 12 monthly questions');
    expect(pricingHtml).toContain('Family (₹599/month) includes 40 shared monthly questions');
    expect(pricingHtml).not.toContain('30 monthly questions');
    expect(pricingHtml).not.toContain('30 questions/month');

    const plansSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/overlays/PlansOverlay.tsx'),
      'utf8'
    );
    const i18nSrc = fs.readFileSync(path.join(ROOT, 'src/lib/i18n.ts'), 'utf8');
    expect(plansSrc).toContain('copy.plansWelcomePlusBullets');
    expect(i18nSrc).toContain('12 monthly questions on your birth chart');
    expect(plansSrc).not.toContain('30 monthly questions');
    expect(i18nSrc).not.toContain('30 monthly questions');

    const youSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/ServicesTab.tsx'), 'utf8');
    expect(youSrc).toContain('12–40 monthly questions');
    expect(youSrc).not.toContain('30–40 monthly questions');

    // End-to-end Plus activation + renewal (including existing Plus user moving from 30 -> 12 on next renewal)
    const nowSec = Math.floor(Date.now() / 1000);
    const nextEndSec = nowSec + 30 * 86400;
    setRazorpaySubscriptionApiClientForTest({
      async createSubscription(payload) {
        return {
          id: 'sub_plus_12_test',
          plan_id: String(payload.plan_id),
          status: 'created',
          charge_at: nextEndSec,
          current_start: nowSec,
          current_end: nextEndSec,
        };
      },
      async fetchSubscription(id) {
        return {
          id,
          plan_id: 'plan_UFa0WeN4p9JnT4',
          status: 'active',
          charge_at: nextEndSec,
          current_start: nowSec,
          current_end: nextEndSec,
        };
      },
      async cancelSubscription(id) {
        return {id, plan_id: 'plan_UFa0WeN4p9JnT4', status: 'cancelled', current_end: nextEndSec};
      },
      async createSubscriptionAddon(subscriptionId) {
        return {id: 'ao_noop', subscription_id: subscriptionId};
      },
    });

    const app = buildTestApp();
    const {baseUrl, close} = await startTestServer(app);
    try {
      const uid = 'sub_user_plus_12';
      const token = issueBetaSessionToken({uid, phone: '+919800000112', authMode: 'firebase_sms'});

      const db = getAdminDb()!;
      await db.doc(`users/${uid}/planState/current`).set(
        {questionCredits: 3, subscriptionCredits: 0, hasPaidAny: true},
        {merge: true}
      );

      // 1) Activate Plus -> 12 subscriptionCredits (and 3 one-time credits preserved)
      await fetch(`${baseUrl}/api/billing/razorpay/subscription`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({planKey: 'PLUS'}),
      });
      const verifyRes = await fetch(`${baseUrl}/api/billing/razorpay/subscription/verify`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({
          razorpay_payment_id: 'pay_plus_init_12',
          razorpay_subscription_id: 'sub_plus_12_test',
          razorpay_signature: signSubscriptionVerify('pay_plus_init_12', 'sub_plus_12_test'),
        }),
      });
      expect(verifyRes.status).toBe(200);
      const verifyJson = (await verifyRes.json()) as {
        message: string;
        state: {activeSubscription: string; subscriptionCredits: number; questionCredits: number};
      };
      expect(verifyJson.state.activeSubscription).toBe('plus');
      expect(verifyJson.state.subscriptionCredits).toBe(12);
      expect(verifyJson.state.questionCredits).toBe(3);
      expect(verifyJson.message).toContain('12 monthly questions');

      // 2) Simulate an existing active Plus user who still had 30 credits from the previous cycle
      await db.doc(`users/${uid}/planState/current`).set({subscriptionCredits: 30}, {merge: true});

      // Next subscription.charged renewal refreshes subscriptionCredits to 12 (no rollover)
      const renewalPayload = JSON.stringify({
        event: 'subscription.charged',
        payload: {
          subscription: {
            entity: {
              id: 'sub_plus_12_test',
              plan_id: 'plan_UFa0WeN4p9JnT4',
              status: 'active',
              charge_at: nextEndSec + 30 * 86400,
              current_start: nextEndSec,
              current_end: nextEndSec + 30 * 86400,
              notes: {uid, planKey: 'PLUS'},
            },
          },
          payment: {entity: {id: 'pay_plus_renew_12', amount: 29900}},
        },
      });
      const renewRes = await fetch(`${baseUrl}/api/billing/razorpay/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signWebhook(renewalPayload),
          'x-razorpay-event-id': 'evt_plus_renew_12',
        },
        body: renewalPayload,
      });
      expect(renewRes.status).toBe(200);
      const afterRenewal = await getUserBillingState(uid);
      expect(afterRenewal.activeSubscription).toBe('plus');
      expect(afterRenewal.subscriptionCredits).toBe(12);
      expect(afterRenewal.questionCredits).toBe(3);
    } finally {
      await close();
    }
  });
});
