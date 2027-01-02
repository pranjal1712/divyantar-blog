import crypto from 'node:crypto';
import type {AddressInfo} from 'node:net';
import express from 'express';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {deriveStablePhoneUid} from '../api/auth/fixedCode.ts';
import {
  hasPhoneFreeQuestionAllowance,
  resetBillingMemoryForTest,
} from '../api/billing/service.ts';
import {setConsoleTokenVerifierForTest} from '../api/console/dataAuth.ts';
import {
  computePrivacyHash,
  setPrivacyAuthAdapterForTest,
  setPrivacyStepFailureInjectorForTest,
  type PrivacyAuthAdapter,
} from '../api/console/privacyErase.ts';
import {createConsoleRouter} from '../api/console/routes.ts';
import {resetConsoleMemoryForTest} from '../api/console/service.ts';
import {getAdminDb, resetIsolatedTestDbForTest} from '../api/firebaseAdmin.ts';
import {resetRateLimitMemoryForTest} from '../api/middleware/rateLimit.ts';
import {resetOnboardingMemoryForTest} from '../api/onboarding/service.ts';
import {resetOrdersMemoryForTest} from '../api/orders/service.ts';
import {resetReportsMemoryForTest} from '../api/reports/service.ts';
import {EraseUserByPhoneModal} from '../src/components/console/EraseUserByPhoneModal.tsx';
import type {
  ConsolePrivacyAuthSummary,
  ConsolePrivacyEraseResponse,
  ConsolePrivacyLookupResponse,
} from '../src/types/consoleData.ts';

const OWNER_TOKEN = 'tok_owner_privacy';
const ASTROLOGER_TOKEN = 'tok_astrologer_privacy';
const ANALYST_TOKEN = 'tok_analyst_privacy';
const OUTSIDER_TOKEN = 'tok_outsider_privacy';

const TARGET_PHONE = '+919876501234';
const TARGET_NAME = 'Aarav Kulkarni';
const TARGET_EMAIL = 'aarav.kulkarni@example.com';
const TARGET_AUTH_UID = 'fb_auth_uid_aarav_01';

async function startConsoleTestServer(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const app = express();
  app.use(express.json());
  app.use('/api', createConsoleRouter());
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  };
}

function createFakeAuthAdapter(
  initialUsers: ConsolePrivacyAuthSummary[]
): {
  adapter: PrivacyAuthAdapter;
  deletedUids: string[];
  usersByUid: Map<string, ConsolePrivacyAuthSummary>;
} {
  const usersByUid = new Map<string, ConsolePrivacyAuthSummary>();
  for (const u of initialUsers) {
    usersByUid.set(u.uid, {...u});
  }
  const deletedUids: string[] = [];

  const adapter: PrivacyAuthAdapter = {
    async getUserByPhoneNumber(phone: string) {
      for (const u of usersByUid.values()) {
        if (u.phoneNumber === phone) return {...u};
      }
      return null;
    },
    async deleteUser(uid: string) {
      if (!usersByUid.has(uid)) return 'not_found';
      usersByUid.delete(uid);
      deletedUids.push(uid);
      return 'deleted';
    },
  };

  return {adapter, deletedUids, usersByUid};
}

async function seedAdmins(): Promise<void> {
  const db = getAdminDb();
  const nowIso = '2026-12-01T10:00:00.000Z';
  await db.collection('admins').doc('email_owner').set({
    email: 'owner@divyantar.com',
    uid: 'uid_owner_01',
    role: 'owner',
    createdAt: nowIso,
  });
  await db.collection('admins').doc('email_astro').set({
    email: 'astro@divyantar.com',
    uid: 'uid_astro_01',
    role: 'astrologer',
    createdAt: nowIso,
  });
  await db.collection('admins').doc('email_analyst').set({
    email: 'analyst@divyantar.com',
    uid: 'uid_analyst_01',
    role: 'analyst',
    createdAt: nowIso,
  });
}

async function seedCustomerEverywhere(phone = TARGET_PHONE): Promise<{
  uid: string;
  phoneAllowanceDocId: string;
}> {
  const db = getAdminDb();
  const uid = deriveStablePhoneUid(phone);
  const createdAt = '2026-10-15T09:30:00.000Z';
  const userRef = db.collection('users').doc(uid);

  await userRef.set({
    uid,
    name: TARGET_NAME,
    phone,
    email: TARGET_EMAIL,
    birthDate: '1993-07-19',
    birthTime: '06:45',
    birthPlace: {city: 'Pune', state: 'Maharashtra', country: 'India'},
    firebaseAuthUid: TARGET_AUTH_UID,
    language: 'en',
    createdAt,
    updatedAt: createdAt,
  });

  // Subcollections under users/{uid}
  await userRef.collection('consentLogs').doc('c1').set({acceptedAt: createdAt});
  await userRef.collection('members').doc('m1').set({
    id: 'm1',
    uid,
    name: 'Meera Kulkarni',
    relation: 'partner',
    birthDate: '1994-03-11',
  });
  await userRef.collection('planState').doc('current').set({
    uid,
    activeSubscription: 'plus',
    questionCredits: 3,
    subscriptionCredits: 12,
    freeFirstQuestionUsed: true,
    updatedAt: createdAt,
  });
  await userRef.collection('reports').doc('yearly_2026_en').set({title: '2026 Report', uid});
  await userRef.collection('dailyCheckins').doc('2026-12-01').set({value: 'matched'});
  await userRef.collection('stepProgress').doc('current').set({completed: ['step1']});
  await userRef.collection('profileContext').doc('self').set({answers: {job: 'tech'}});
  await userRef.collection('fcmTokens').doc('tok1').set({token: 'fcm_secret_token_1'});

  // Top-level user data collections
  await db.collection('asks').doc('ask_1').set({uid, question: 'When should I switch jobs?', createdAt});
  await db.collection('asks').doc('ask_2').set({uid, question: 'Is 2027 good for marriage?', createdAt});
  await db.collection('askChipClicks').doc('cc_1').set({uid, topic: 'career', createdAt});
  await db.collection('suggestedQuestionsCache').doc(`${uid}_en`).set({uid, questions: ['Q1']});
  await db.collection('packs').doc('pack_1').set({uid, status: 'delivered', createdAt});
  await db.collection('callRequests').doc('call_1').set({uid, phone, status: 'requested', createdAt});
  await db.collection('dailyNotes').doc('dn_1').set({uid, dateIst: '2026-12-01'});
  await db.collection('moods').doc('mood_1').set({uid, dateIst: '2026-12-01', mood: 'calm'});
  await db.collection('checkIns').doc('ci_1').set({uid, dateIst: '2026-12-01'});
  await db.collection('dailyMoves').doc('dm_1').set({uid, dateIst: '2026-12-01'});
  await db.collection('charts').doc(`chart_${uid}`).set({uid, ascendant: 'Leo'});
  await db.collection('summaries').doc(`sum_${uid}`).set({uid, summary: 'Private summary'});
  await db.collection('feedback').doc('fb_1').set({uid, rating: 'accurate'});
  await db.collection('moments').doc('mom_1').set({uid, title: 'Offer received'});
  await db.collection('pricingEvents').doc('pe_1').set({uid, event: 'viewed'});
  await db.collection('pricingUnlocks').doc('pu_1').set({uid, itemKey: 'report_yearly'});
  await db.collection('guideNotes').doc(uid).set({uid, note: 'Private guide note'});
  await db.collection('waQueue').doc('wa_1').set({uid, phone, body: 'Reminder'});
  await db.collection('reportFeedback').doc('rf_1').set({uid, rating: 'accurate'});
  await db.collection('surveys').doc('sv_1').set({uid, score: 5});
  await db.collection('analyticsEvents').doc('ae_1').set({uid, name: 'ask_submitted'});
  await db.collection('pillarRatings').doc('pr_1').set({uid, pillar: 'karma', score: 4});
  await db.collection('openLoops').doc('ol_1').set({uid, title: 'Follow up with HR'});
  await db.collection('qa_fallbacks').doc('qaf_1').set({uid, question: 'Random'});
  await db.collection('entitlements').doc(uid).set({
    uid,
    clarityPack: true,
    guideCallIncluded: true,
    activeOrderId: 'ord_live_001',
  });

  // Per-phone free-question allowance counter (keyed by sha256(phone).slice(0, 40))
  const phoneAllowanceDocId = crypto.createHash('sha256').update(phone).digest('hex').slice(0, 40);
  await db.collection('freeQuestionAllowance').doc(phoneAllowanceDocId).set({
    lastFreeQuestionAt: createdAt,
    uid,
    updatedAt: createdAt,
  });

  // Billing / Order / Refund / Subscription records (MUST be ANONYMISED, NOT deleted!)
  await db.collection('orders').doc('ord_live_001').set({
    id: 'ord_live_001',
    uid,
    product: 'clarity_pack',
    amount: 399,
    currency: 'INR',
    mode: 'LIVE',
    status: 'paid',
    razorpayOrderId: 'order_RzpLive001',
    razorpayPaymentId: 'pay_RzpLive001',
    name: TARGET_NAME,
    phone,
    email: TARGET_EMAIL,
    birthDate: '1993-07-19',
    createdAt,
    paidAt: '2026-10-15T09:32:00.000Z',
  });

  await db.collection('purchases').doc('pur_live_001').set({
    purchaseId: 'pur_live_001',
    uid,
    productId: 'report_yearly',
    productTitle: 'Yearly Report',
    amountPaise: 39900,
    amountInr: 399,
    currency: 'INR',
    status: 'paid',
    razorpayOrderId: 'order_RzpPur001',
    razorpayPaymentId: 'pay_RzpPur001',
    razorpayRefundId: 'rfnd_RzpPur001',
    mode: 'live',
    name: TARGET_NAME,
    phone,
    email: TARGET_EMAIL,
    birthDate: '1993-07-19',
    personId: 'm1',
    attribution: {utm_source: 'meta'},
    createdAt,
    updatedAt: createdAt,
    paidAt: '2026-10-15T09:32:00.000Z',
  });

  await db.collection('subscriptions').doc('sub_live_001').set({
    id: 'sub_live_001',
    uid,
    planKey: 'plus',
    itemKey: 'sub_plus',
    planTitle: 'Divyantar Plus',
    planId: 'plan_UFa0WeN4p9JnT4',
    razorpaySubscriptionId: 'sub_RzpLive001',
    status: 'active',
    amountInr: 299,
    amountPaise: 29900,
    currency: 'INR',
    mode: 'live',
    name: TARGET_NAME,
    phone,
    email: TARGET_EMAIL,
    shortUrl: 'https://rzp.io/i/secret',
    createdAt,
    updatedAt: createdAt,
  });

  await db.collection('refundRequests').doc('ref_live_001').set({
    id: 'ref_live_001',
    uid,
    orderId: 'ord_live_001',
    razorpayRefundId: 'rfnd_RzpRef001',
    amountInr: 399,
    currency: 'INR',
    reason: `Customer ${TARGET_NAME} (${phone}) requested refund`,
    status: 'processed',
    recordedBy: 'owner@divyantar.com',
    name: TARGET_NAME,
    phone,
    email: TARGET_EMAIL,
    createdAt,
  });

  return {uid, phoneAllowanceDocId};
}

describe('Admin: Erase user data by phone (owner-only privacy erasure)', () => {
  beforeEach(async () => {
    resetIsolatedTestDbForTest();
    resetConsoleMemoryForTest();
    resetOnboardingMemoryForTest();
    resetOrdersMemoryForTest();
    resetBillingMemoryForTest();
    resetReportsMemoryForTest();
    resetRateLimitMemoryForTest();
    setPrivacyStepFailureInjectorForTest(null);
    delete process.env.FORCE_RATE_LIMIT_IN_TEST;

    await seedAdmins();

    setConsoleTokenVerifierForTest(async (authHeader) => {
      if (authHeader === `Bearer ${OWNER_TOKEN}`) {
        return {uid: 'uid_owner_01', email: 'owner@divyantar.com', emailVerified: true};
      }
      if (authHeader === `Bearer ${ASTROLOGER_TOKEN}`) {
        return {uid: 'uid_astro_01', email: 'astro@divyantar.com', emailVerified: true};
      }
      if (authHeader === `Bearer ${ANALYST_TOKEN}`) {
        return {uid: 'uid_analyst_01', email: 'analyst@divyantar.com', emailVerified: true};
      }
      if (authHeader === `Bearer ${OUTSIDER_TOKEN}`) {
        return {uid: 'uid_guide_99', email: 'guide@divyantar.com', emailVerified: true};
      }
      return null;
    });
  });

  afterEach(() => {
    setConsoleTokenVerifierForTest(null);
    setPrivacyAuthAdapterForTest(null);
    setPrivacyStepFailureInjectorForTest(null);
    delete process.env.FORCE_RATE_LIMIT_IN_TEST;
  });

  it('previews user by E.164 phone, erases all personal/app collections + Auth + phone counters, anonymises billing records, and writes a PII-free audit log', async () => {
    const {uid, phoneAllowanceDocId} = await seedCustomerEverywhere();
    const fakeAuth = createFakeAuthAdapter([
      {
        uid: TARGET_AUTH_UID,
        phoneNumber: TARGET_PHONE,
        displayName: TARGET_NAME,
        createdAt: '2026-10-15T09:30:00.000Z',
        lastSignInAt: '2026-12-20T08:00:00.000Z',
      },
    ]);
    setPrivacyAuthAdapterForTest(fakeAuth.adapter);

    const server = await startConsoleTestServer();
    try {
      // 1) Preview lookup
      const lookupRes = await fetch(`${server.baseUrl}/api/console/data/privacy/lookup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${OWNER_TOKEN}`,
        },
        body: JSON.stringify({phone: TARGET_PHONE}),
      });
      expect(lookupRes.status).toBe(200);
      const preview = (await lookupRes.json()) as ConsolePrivacyLookupResponse;

      expect(preview.found).toBe(true);
      expect(preview.primaryUid).toBe(uid);
      expect(preview.name).toBe(TARGET_NAME);
      expect(preview.createdAt).toBe('2026-10-15T09:30:00.000Z');
      expect(preview.authUser?.uid).toBe(TARGET_AUTH_UID);
      expect(preview.counts.asks).toBe(2);
      expect(preview.counts.reports).toBe(3); // reports + dailyCheckins + stepProgress
      expect(preview.counts.familyMembers).toBe(1);
      expect(preview.counts.packs).toBe(1);
      expect(preview.counts.questionCredits).toBe(3);
      expect(preview.counts.subscriptionCredits).toBe(12);
      expect(preview.counts.activeSubscription).toBe('plus');
      expect(preview.counts.hasFreePhoneAllowance).toBe(true);
      expect(preview.counts.orders).toBe(1);
      expect(preview.counts.purchases).toBe(1);
      expect(preview.counts.subscriptions).toBe(1);
      expect(preview.counts.refundRequests).toBe(1);
      expect(preview.counts.callRequests).toBe(1);
      expect(preview.counts.dailyData).toBe(4); // dailyNotes + moods + checkIns + dailyMoves

      // 2) Execute erase with double confirmation
      const eraseRes = await fetch(`${server.baseUrl}/api/console/data/privacy/erase`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${OWNER_TOKEN}`,
        },
        body: JSON.stringify({
          phone: TARGET_PHONE,
          confirmPhone: TARGET_PHONE,
          confirmText: 'ERASE',
        }),
      });
      expect(eraseRes.status).toBe(200);
      const erased = (await eraseRes.json()) as ConsolePrivacyEraseResponse;

      expect(erased.ok).toBe(true);
      expect(erased.status).toBe('completed');
      expect(erased.failedSteps).toEqual([]);
      expect(erased.authDeletedCount).toBe(1);
      expect(erased.phoneCountersCleared).toBe(true);
      expect(erased.erasedUid).toBe(`erased_${computePrivacyHash(uid)}`);

      // Verify Firebase Auth user was deleted so number can sign up fresh
      expect(fakeAuth.deletedUids).toEqual([TARGET_AUTH_UID]);
      expect(fakeAuth.usersByUid.size).toBe(0);

      // Verify per-phone free-question counter was cleared
      expect(await hasPhoneFreeQuestionAllowance(TARGET_PHONE)).toBe(false);

      const db = getAdminDb();

      // Verify user doc, all subcollections, entitlements, credits, and top-level personal collections are gone
      expect((await db.collection('users').doc(uid).get()).exists).toBe(false);
      expect((await db.collection('users').doc(uid).collection('consentLogs').get()).size).toBe(0);
      expect((await db.collection('users').doc(uid).collection('members').get()).size).toBe(0);
      expect((await db.collection('users').doc(uid).collection('planState').get()).size).toBe(0);
      expect((await db.collection('users').doc(uid).collection('reports').get()).size).toBe(0);
      expect((await db.collection('users').doc(uid).collection('dailyCheckins').get()).size).toBe(0);
      expect((await db.collection('users').doc(uid).collection('stepProgress').get()).size).toBe(0);
      expect((await db.collection('users').doc(uid).collection('profileContext').get()).size).toBe(0);
      expect((await db.collection('users').doc(uid).collection('fcmTokens').get()).size).toBe(0);
      expect((await db.collection('entitlements').doc(uid).get()).exists).toBe(false);
      expect((await db.collection('freeQuestionAllowance').doc(phoneAllowanceDocId).get()).exists).toBe(false);

      for (const col of [
        'asks',
        'askChipClicks',
        'suggestedQuestionsCache',
        'packs',
        'callRequests',
        'dailyNotes',
        'moods',
        'checkIns',
        'dailyMoves',
        'charts',
        'summaries',
        'feedback',
        'moments',
        'pricingEvents',
        'pricingUnlocks',
        'guideNotes',
        'waQueue',
        'reportFeedback',
        'surveys',
        'analyticsEvents',
        'pillarRatings',
        'openLoops',
        'qa_fallbacks',
      ]) {
        const snap = await db.collection(col).where('uid', '==', uid).get();
        expect(snap.size, `Expected ${col} to be erased`).toBe(0);
      }

      // Verify billing/order/refund/subscription records STILL EXIST and are ANONYMISED (zero PII)
      const ordSnap = await db.collection('orders').doc('ord_live_001').get();
      expect(ordSnap.exists).toBe(true);
      const ordData = ordSnap.data() as Record<string, unknown>;
      expect(ordData.uid).toBe(erased.erasedUid);
      expect(ordData.razorpayOrderId).toBe('order_RzpLive001');
      expect(ordData.razorpayPaymentId).toBe('pay_RzpLive001');
      expect(ordData.amount).toBe(399);
      expect(ordData.currency).toBe('INR');
      expect(ordData.status).toBe('paid');
      expect(ordData.name).toBeUndefined();
      expect(ordData.phone).toBeUndefined();
      expect(ordData.email).toBeUndefined();
      expect(ordData.birthDate).toBeUndefined();

      const purSnap = await db.collection('purchases').doc('pur_live_001').get();
      expect(purSnap.exists).toBe(true);
      const purData = purSnap.data() as Record<string, unknown>;
      expect(purData.uid).toBe(erased.erasedUid);
      expect(purData.purchaseId).toBe('pur_live_001');
      expect(purData.razorpayOrderId).toBe('order_RzpPur001');
      expect(purData.razorpayPaymentId).toBe('pay_RzpPur001');
      expect(purData.razorpayRefundId).toBe('rfnd_RzpPur001');
      expect(purData.amountInr).toBe(399);
      expect(purData.currency).toBe('INR');
      expect(purData.status).toBe('paid');
      expect(purData.name).toBeUndefined();
      expect(purData.phone).toBeUndefined();
      expect(purData.email).toBeUndefined();
      expect(purData.birthDate).toBeUndefined();
      expect(purData.personId).toBeUndefined();

      const subSnap = await db.collection('subscriptions').doc('sub_live_001').get();
      expect(subSnap.exists).toBe(true);
      const subData = subSnap.data() as Record<string, unknown>;
      expect(subData.uid).toBe(erased.erasedUid);
      expect(subData.razorpaySubscriptionId).toBe('sub_RzpLive001');
      expect(subData.amountInr).toBe(299);
      expect(subData.name).toBeUndefined();
      expect(subData.phone).toBeUndefined();
      expect(subData.email).toBeUndefined();

      const refSnap = await db.collection('refundRequests').doc('ref_live_001').get();
      expect(refSnap.exists).toBe(true);
      const refData = refSnap.data() as Record<string, unknown>;
      expect(refData.uid).toBe(erased.erasedUid);
      expect(refData.orderId).toBe('ord_live_001');
      expect(refData.razorpayRefundId).toBe('rfnd_RzpRef001');
      expect(refData.status).toBe('processed');
      expect(refData.name).toBeUndefined();
      expect(refData.phone).toBeUndefined();
      expect(refData.email).toBeUndefined();
      expect(refData.reason).toBeUndefined();

      // Verify privacyRequests audit log has hashed identifiers and ZERO plain phone/name/email
      const auditSnap = await db.collection('privacyRequests').doc(erased.auditLogId).get();
      expect(auditSnap.exists).toBe(true);
      const auditData = auditSnap.data() as Record<string, unknown>;
      expect(auditData.phoneHash).toBe(computePrivacyHash(TARGET_PHONE));
      expect(auditData.uidHash).toBe(computePrivacyHash(uid));
      expect(auditData.actorUid).toBe('uid_owner_01');
      expect(auditData.status).toBe('completed');
      expect(Array.isArray(auditData.collectionsAffected)).toBe(true);
      expect((auditData.collectionsAffected as string[]).length).toBeGreaterThan(20);
      const auditJson = JSON.stringify(auditData);
      expect(auditJson).not.toContain(TARGET_PHONE);
      expect(auditJson).not.toContain(TARGET_NAME);
      expect(auditJson).not.toContain(TARGET_EMAIL);
    } finally {
      await server.close();
    }
  });

  it('rejects non-owner roles (astrologer, analyst, guide/outsider, unauthenticated) with 401/403 and touches zero data', async () => {
    const {uid} = await seedCustomerEverywhere();
    const server = await startConsoleTestServer();
    try {
      const deniedCases = [
        {label: 'unauthenticated', token: null, expectedStatus: 401},
        {label: 'astrologer', token: ASTROLOGER_TOKEN, expectedStatus: 403},
        {label: 'analyst', token: ANALYST_TOKEN, expectedStatus: 403},
        {label: 'guide/outsider', token: OUTSIDER_TOKEN, expectedStatus: 403},
      ];

      for (const tc of deniedCases) {
        const headers: Record<string, string> = {'Content-Type': 'application/json'};
        if (tc.token) headers.Authorization = `Bearer ${tc.token}`;

        const lookupRes = await fetch(`${server.baseUrl}/api/console/data/privacy/lookup`, {
          method: 'POST',
          headers,
          body: JSON.stringify({phone: TARGET_PHONE}),
        });
        expect(lookupRes.status, `lookup should deny ${tc.label}`).toBe(tc.expectedStatus);

        const eraseRes = await fetch(`${server.baseUrl}/api/console/data/privacy/erase`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            phone: TARGET_PHONE,
            confirmPhone: TARGET_PHONE,
            confirmText: 'ERASE',
          }),
        });
        expect(eraseRes.status, `erase should deny ${tc.label}`).toBe(tc.expectedStatus);
      }

      // User data must remain completely untouched
      const db = getAdminDb();
      expect((await db.collection('users').doc(uid).get()).exists).toBe(true);
      expect((await db.collection('asks').where('uid', '==', uid).get()).size).toBe(2);
      expect((await db.collection('privacyRequests').get()).size).toBe(0);
    } finally {
      await server.close();
    }
  });

  it('rejects invalid E.164 phone and mismatched confirmation (phone or ERASE keyword)', async () => {
    const {uid} = await seedCustomerEverywhere();
    const server = await startConsoleTestServer();
    try {
      const badPayloads = [
        {phone: '9876501234', confirmPhone: '9876501234', confirmText: 'ERASE'},
        {phone: TARGET_PHONE, confirmPhone: '+919999999999', confirmText: 'ERASE'},
        {phone: TARGET_PHONE, confirmPhone: TARGET_PHONE, confirmText: 'erase'},
        {phone: TARGET_PHONE, confirmPhone: TARGET_PHONE, confirmText: 'DELETE'},
        {phone: TARGET_PHONE, confirmPhone: '', confirmText: ''},
      ];

      for (const payload of badPayloads) {
        const res = await fetch(`${server.baseUrl}/api/console/data/privacy/erase`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${OWNER_TOKEN}`,
          },
          body: JSON.stringify(payload),
        });
        expect(res.status).toBe(400);
      }

      const db = getAdminDb();
      expect((await db.collection('users').doc(uid).get()).exists).toBe(true);
      expect((await db.collection('privacyRequests').get()).size).toBe(0);
    } finally {
      await server.close();
    }
  });

  it('handles partial failures safely, reports exact failed collections, and supports idempotent re-run', async () => {
    const {uid} = await seedCustomerEverywhere();
    const fakeAuth = createFakeAuthAdapter([
      {
        uid: TARGET_AUTH_UID,
        phoneNumber: TARGET_PHONE,
        displayName: TARGET_NAME,
        createdAt: '2026-10-15T09:30:00.000Z',
        lastSignInAt: null,
      },
    ]);
    setPrivacyAuthAdapterForTest(fakeAuth.adapter);

    // Inject transient failures on two collections
    setPrivacyStepFailureInjectorForTest((step) => {
      if (step === 'asks' || step === 'waQueue') {
        throw new Error(`Simulated transient error on ${step}`);
      }
    });

    const server = await startConsoleTestServer();
    try {
      const firstRes = await fetch(`${server.baseUrl}/api/console/data/privacy/erase`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${OWNER_TOKEN}`,
        },
        body: JSON.stringify({
          phone: TARGET_PHONE,
          confirmPhone: TARGET_PHONE,
          confirmText: 'ERASE',
        }),
      });
      expect(firstRes.status).toBe(200);
      const firstBody = (await firstRes.json()) as ConsolePrivacyEraseResponse;

      expect(firstBody.ok).toBe(false);
      expect(firstBody.status).toBe('partial_failure');
      expect(firstBody.failedSteps.map((s) => s.step).sort()).toEqual(['asks', 'waQueue']);

      const db = getAdminDb();
      // Other collections + users doc + Auth WERE erased even while asks & waQueue failed
      expect((await db.collection('users').doc(uid).get()).exists).toBe(false);
      expect(fakeAuth.deletedUids).toEqual([TARGET_AUTH_UID]);
      expect((await db.collection('asks').where('uid', '==', uid).get()).size).toBe(2);
      expect((await db.collection('waQueue').where('uid', '==', uid).get()).size).toBe(1);

      // Clear failures and re-run idempotently with the same phone
      setPrivacyStepFailureInjectorForTest(null);
      const secondRes = await fetch(`${server.baseUrl}/api/console/data/privacy/erase`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${OWNER_TOKEN}`,
        },
        body: JSON.stringify({
          phone: TARGET_PHONE,
          confirmPhone: TARGET_PHONE,
          confirmText: 'ERASE',
        }),
      });
      expect(secondRes.status).toBe(200);
      const secondBody = (await secondRes.json()) as ConsolePrivacyEraseResponse;

      expect(secondBody.ok).toBe(true);
      expect(secondBody.status).toBe('completed');
      expect(secondBody.failedSteps).toEqual([]);
      expect((await db.collection('asks').where('uid', '==', uid).get()).size).toBe(0);
      expect((await db.collection('waQueue').where('uid', '==', uid).get()).size).toBe(0);
      // Anonymised orders still safely preserved
      expect((await db.collection('orders').doc('ord_live_001').get()).exists).toBe(true);
      // Two audit logs recorded (partial_failure + completed)
      expect((await db.collection('privacyRequests').get()).size).toBe(2);
    } finally {
      await server.close();
    }
  });

  it('enforces rate limiting on the erase endpoint and renders EraseUserByPhoneModal cleanly', async () => {
    process.env.FORCE_RATE_LIMIT_IN_TEST = 'true';
    resetRateLimitMemoryForTest();
    setPrivacyAuthAdapterForTest(createFakeAuthAdapter([]).adapter);

    const server = await startConsoleTestServer();
    try {
      let lastStatus = 0;
      for (let i = 0; i < 6; i++) {
        const res = await fetch(`${server.baseUrl}/api/console/data/privacy/erase`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${OWNER_TOKEN}`,
          },
          body: JSON.stringify({
            phone: TARGET_PHONE,
            confirmPhone: TARGET_PHONE,
            confirmText: 'ERASE',
          }),
        });
        lastStatus = res.status;
        if (i < 5) {
          expect(res.status).toBe(200);
        }
      }
      expect(lastStatus).toBe(429);
    } finally {
      await server.close();
    }

    const modalHtml = renderToStaticMarkup(
      React.createElement(EraseUserByPhoneModal, {
        idToken: OWNER_TOKEN,
        onClose: () => {},
      })
    );
    expect(modalHtml).toContain('Erase user data by phone');
    expect(modalHtml).toContain('E.164 format');
    expect(modalHtml).toContain('erase-phone-input');
    expect(modalHtml).toContain('erase-lookup-btn');
  });
});
