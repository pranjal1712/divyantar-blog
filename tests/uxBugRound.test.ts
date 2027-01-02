import fs from 'node:fs';
import path from 'node:path';
import type {AddressInfo} from 'node:net';
import express from 'express';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {issueBetaSessionToken} from '../api/auth/betaSessionToken.ts';
import {
  clearFirebasePhoneVerifierForTests,
  setFirebasePhoneVerifierForTests,
} from '../api/auth/firebasePhoneService.ts';
import {createCallsRouter} from '../api/calls/routes.ts';
import {resetCallsMemoryForTest} from '../api/calls/service.ts';
import {invalidateUserEntitlementCache, resetOrdersMemoryForTest} from '../api/orders/service.ts';
import {setConsoleTokenVerifierForTest} from '../api/console/dataAuth.ts';
import {createConsoleRouter} from '../api/console/routes.ts';
import {
  getAdminDb,
  resetIsolatedTestDbForTest,
} from '../api/firebaseAdmin.ts';
import {resetRateLimitMemoryForTest} from '../api/middleware/rateLimit.ts';
import {SUPPORT_WHATSAPP_URL} from '../config/brand.ts';
import {ProfileOverlay} from '../src/components/overlays/ProfileOverlay.tsx';
import {
  ChartGenerationLoader,
  ROTATING_STATUS_LINES,
} from '../src/components/screens/ChartGenerationLoader.tsx';
import {PreparingScreen} from '../src/components/screens/PreparingScreen.tsx';
import {PublicAboutPage} from '../src/components/screens/PublicAboutPage.tsx';
import {PublicLandingPage} from '../src/components/screens/PublicLandingPage.tsx';
import {PublicPricingPage} from '../src/components/screens/PublicPricingPage.tsx';
import {PublicSamplePage} from '../src/components/screens/PublicSamplePage.tsx';
import {GuideTab} from '../src/components/tabs/GuideTab.tsx';
import {AppStoreProvider} from '../src/store/useAppStore.tsx';

async function startTestServer(app: express.Express): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise<void>((res, rej) => {
            server.close((err) => (err ? rej(err) : res()));
          }),
      });
    });
  });
}

describe('UX + Bug Round', () => {
  const savedAllowlist = process.env.TEST_PHONE_ALLOWLIST;
  const savedStaticCode = process.env.STATIC_CODE;

  beforeEach(() => {
    resetIsolatedTestDbForTest();
    resetCallsMemoryForTest();
    resetRateLimitMemoryForTest();
    clearFirebasePhoneVerifierForTests();
    setConsoleTokenVerifierForTest(null);
    delete process.env.TEST_PHONE_ALLOWLIST;
    delete process.env.STATIC_CODE;
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
    clearFirebasePhoneVerifierForTests();
    setConsoleTokenVerifierForTest(null);
    resetRateLimitMemoryForTest();
    if (savedAllowlist === undefined) delete process.env.TEST_PHONE_ALLOWLIST;
    else process.env.TEST_PHONE_ALLOWLIST = savedAllowlist;
    if (savedStaticCode === undefined) delete process.env.STATIC_CODE;
    else process.env.STATIC_CODE = savedStaticCode;
  });

  // =========================================================================
  // 1. DELETE ACCOUNT MUST RE-VERIFY BY OTP
  // =========================================================================

  it('1A: rejects DELETE /api/account/data without fresh re-auth or with stale (>5m) Firebase token (401 reauth_required)', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createConsoleRouter());
    const {baseUrl, close} = await startTestServer(app);

    try {
      const uid = 'ph_delete_test_user_1';
      const phone = '+919876543210';
      const sessionToken = issueBetaSessionToken({
        uid,
        normalizedPhone: phone,
        isAdmin: false,
        isGuide: false,
        authMode: 'firebase_sms',
      });

      // 1) No re-auth proof at all -> 401 reauth_required
      const noReauth = await fetch(`${baseUrl}/api/account/data`, {
        method: 'DELETE',
        headers: {Authorization: `Bearer ${sessionToken}`},
      });
      expect(noReauth.status).toBe(401);
      const noReauthJson = (await noReauth.json()) as {code?: string};
      expect(noReauthJson.code).toBe('reauth_required');

      // 2) Stale Firebase ID token (auth_time 10 minutes ago) -> 401 reauth_required
      const staleAuthTime = Math.floor(Date.now() / 1000) - 10 * 60;
      setFirebasePhoneVerifierForTests(async () => ({
        uid: 'fb_uid_stale',
        phone_number: phone,
        auth_time: staleAuthTime,
      }));
      const staleRes = await fetch(`${baseUrl}/api/account/data`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${sessionToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({reauthIdToken: 'stale-fb-token', reauthMode: 'firebase_sms'}),
      });
      expect(staleRes.status).toBe(401);
      const staleJson = (await staleRes.json()) as {code?: string};
      expect(staleJson.code).toBe('reauth_required');

      // 3) Static code for a NON-allowlisted phone -> 401 reauth_required
      process.env.STATIC_CODE = '123456';
      const nonAllowlistRes = await fetch(`${baseUrl}/api/account/data`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${sessionToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({reauthMode: 'static_code', code: '123456'}),
      });
      expect(nonAllowlistRes.status).toBe(401);
      const nonAllowlistJson = (await nonAllowlistRes.json()) as {code?: string};
      expect(nonAllowlistJson.code).toBe('reauth_required');
    } finally {
      await close();
    }
  });

  it('1B: succeeds on DELETE /api/account/data with fresh (<=5m) Firebase ID token, erases profile+family, preserves purchases', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createConsoleRouter());
    const {baseUrl, close} = await startTestServer(app);

    try {
      const uid = 'ph_delete_fresh_user';
      const phone = '+919822334455';
      const db = getAdminDb();

      // Seed user doc, family member, and purchase record
      await db.collection('users').doc(uid).set({uid, phone, name: 'Meera'});
      await db.collection('users').doc(uid).collection('members').doc('mem_1').set({
        id: 'mem_1',
        uid,
        name: 'Rohan',
      });
      await db.collection('purchases').doc('pur_tax_1').set({
        purchaseId: 'pur_tax_1',
        uid,
        amountInr: 99,
        status: 'paid',
      });

      const sessionToken = issueBetaSessionToken({
        uid,
        normalizedPhone: phone,
        isAdmin: false,
        isGuide: false,
        authMode: 'firebase_sms',
      });

      const freshAuthTime = Math.floor(Date.now() / 1000) - 20;
      setFirebasePhoneVerifierForTests(async (tok) => {
        if (tok !== 'fresh-firebase-otp-token') throw new Error('bad token');
        return {
          uid: 'fb_phone_uid_fresh',
          phone_number: phone,
          auth_time: freshAuthTime,
        };
      });

      const res = await fetch(`${baseUrl}/api/account/data`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${sessionToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          reauthIdToken: 'fresh-firebase-otp-token',
          reauthMode: 'firebase_sms',
        }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as {ok: boolean; deletedCollections: string[]};
      expect(body.ok).toBe(true);
      expect(body.deletedCollections).toContain('users');
      expect(body.deletedCollections).toContain('members');
      expect(body.deletedCollections).not.toContain('purchases');

      // Verify user + family deleted, purchases preserved for tax/refund records
      const userSnap = await db.collection('users').doc(uid).get();
      expect(userSnap.exists).toBe(false);
      const memberSnap = await db.collection('users').doc(uid).collection('members').doc('mem_1').get();
      expect(memberSnap.exists).toBe(false);
      const purchaseSnap = await db.collection('purchases').doc('pur_tax_1').get();
      expect(purchaseSnap.exists).toBe(true);
    } finally {
      await close();
    }
  });

  it('1C: allows static-code re-auth on DELETE /api/account/data ONLY for TEST_PHONE_ALLOWLIST numbers', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createConsoleRouter());
    const {baseUrl, close} = await startTestServer(app);

    try {
      const uid = 'ph_delete_tester_allow';
      const phone = '+919900112233';
      setLaunchFlagOverridesForTest({TEST_PHONE_ALLOWLIST: phone});
      process.env.STATIC_CODE = '654321';

      const sessionToken = issueBetaSessionToken({
        uid,
        normalizedPhone: phone,
        isAdmin: false,
        isGuide: false,
      });

      // Wrong static code -> 401 reauth_required
      const badCode = await fetch(`${baseUrl}/api/account/data`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${sessionToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({reauthMode: 'static_code', code: '000000'}),
      });
      expect(badCode.status).toBe(401);

      // Valid static code for allowlisted tester -> 200
      const okRes = await fetch(`${baseUrl}/api/account/data`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${sessionToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({reauthMode: 'static_code', code: '654321'}),
      });
      expect(okRes.status).toBe(200);
      const okJson = (await okRes.json()) as {ok: boolean};
      expect(okJson.ok).toBe(true);
    } finally {
      await close();
    }
  });

  it('1D: delete account screen discloses exact erased items, purchases retention note, and requires Send OTP step', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        AppStoreProvider,
        null,
        React.createElement(ProfileOverlay, {initialMode: 'delete'})
      )
    );
    expect(html).toContain('Delete my account');
    expect(html).toContain('Profile and birth details');
    expect(html).toContain('Birth charts');
    expect(html).toContain('Family profiles');
    expect(html).toContain('Asks and saved questions');
    expect(html).toContain('Reports');
    expect(html).toContain('Purchases history is kept only as required for tax and refund records.');
    expect(html).toContain('Send OTP');
    // Final Delete permanently button is NOT rendered until OTP is requested
    expect(html).not.toContain('confirm-delete-btn');
  });

  // =========================================================================
  // 2. ASTROLOGER CALL SCHEDULING END-TO-END REGRESSION
  // =========================================================================

  it('2A: books a call via POST /api/calls/request (free beta) and surfaces it in GET /api/console/calls for role=astrologer (thinkastro21@gmail.com)', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createCallsRouter());
    const {baseUrl, close} = await startTestServer(app);

    try {
      // Seed thinkastro21@gmail.com as role: 'astrologer' in admins collection
      const db = getAdminDb();
      await db.collection('admins').doc('thinkastro21@gmail.com').set({
        email: 'thinkastro21@gmail.com',
        role: 'astrologer',
        addedAt: new Date().toISOString(),
      });
      await db.collection('admins').doc('analyst@divyantar.com').set({
        email: 'analyst@divyantar.com',
        role: 'analyst',
        addedAt: new Date().toISOString(),
      });

      setConsoleTokenVerifierForTest(async (authHeader) => {
        if (authHeader === 'Bearer astro-google-token') {
          return {
            uid: 'astro_google_uid',
            email: 'thinkastro21@gmail.com',
            emailVerified: true,
          };
        }
        if (authHeader === 'Bearer analyst-google-token') {
          return {
            uid: 'analyst_google_uid',
            email: 'analyst@divyantar.com',
            emailVerified: true,
          };
        }
        return null;
      });

      // Book a call as a regular signed-in user
      const userToken = issueBetaSessionToken({
        uid: 'ph_caller_user_1',
        normalizedPhone: '+919811223344',
        isAdmin: false,
        isGuide: false,
        authMode: 'firebase_sms',
      });

      // Without payment or prepaid entitlement, POST /api/calls/request is rejected (402)
      const unpaidRes = await fetch(`${baseUrl}/api/calls/request`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${userToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userName: 'Aarav',
          windows: [
            {date: '2026-12-25', slot: 'Morning'},
            {date: '2026-12-26', slot: 'Evening'},
          ],
          language: 'English',
          question: 'Should I take the new product lead role in Q1?',
          birthDetails: {
            name: 'Aarav',
            dob: '1993-08-14',
            tob: '09:30',
            timeUnknown: false,
            pob: 'Mumbai, Maharashtra',
          },
        }),
      });
      expect(unpaidRes.status).toBe(402);

      // With a verified paid entitlement, booking succeeds and surfaces in astrologer console
      resetOrdersMemoryForTest();
      await getAdminDb().collection('entitlements').doc('ph_caller_user_1').set({
        uid: 'ph_caller_user_1',
        clarityPackUnlocked: true,
        guideCallIncluded: true,
        product: 'clarity_pack_call',
        mode: 'LIVE',
        activeOrderId: 'ord_ux_bug_1',
        unlockedAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      });
      invalidateUserEntitlementCache('ph_caller_user_1');

      const bookRes = await fetch(`${baseUrl}/api/calls/request`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${userToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userName: 'Aarav',
          windows: [
            {date: '2026-12-25', slot: 'Morning'},
            {date: '2026-12-26', slot: 'Evening'},
          ],
          language: 'English',
          question: 'Should I take the new product lead role in Q1?',
          birthDetails: {
            name: 'Aarav',
            dob: '1993-08-14',
            tob: '09:30',
            timeUnknown: false,
            pob: 'Mumbai, Maharashtra',
          },
        }),
      });
      expect(bookRes.status).toBe(200);
      const bookJson = (await bookRes.json()) as {
        ok: boolean;
        callRequest: {id: string; status: string; question: string};
      };
      expect(bookJson.ok).toBe(true);
      expect(bookJson.callRequest.status).toBe('requested');

      // Astrologer console GET /api/console/calls as thinkastro21@gmail.com sees the booked call
      const consoleRes = await fetch(
        `${baseUrl}/api/console/calls?filter=needs_scheduling`,
        {
          headers: {Authorization: 'Bearer astro-google-token'},
        }
      );
      expect(consoleRes.status).toBe(200);
      const consoleJson = (await consoleRes.json()) as {
        role: string;
        calls: Array<{id: string; question: string; status: string; language: string}>;
      };
      expect(consoleJson.role).toBe('astrologer');
      const matched = consoleJson.calls.find((c) => c.id === bookJson.callRequest.id);
      expect(matched).toBeDefined();
      expect(matched?.question).toBe('Should I take the new product lead role in Q1?');
      expect(matched?.language).toBe('English');

      // Analyst role must NOT access calls console (403)
      const analystRes = await fetch(`${baseUrl}/api/console/calls`, {
        headers: {Authorization: 'Bearer analyst-google-token'},
      });
      expect(analystRes.status).toBe(403);

      // Unauthenticated request rejected (401)
      const unauthRes = await fetch(`${baseUrl}/api/console/calls`);
      expect(unauthRes.status).toBe(401);
    } finally {
      await close();
    }
  });

  it('2B: GuideTab renders booking form immediately without paywall hijack and links to SUPPORT_WHATSAPP_URL', () => {
    const guideSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/tabs/GuideTab.tsx'),
      'utf8'
    );
    expect(guideSrc).not.toContain('openPaywallPlacement');

    const html = renderToStaticMarkup(
      React.createElement(AppStoreProvider, {initialLanguage: 'en'}, React.createElement(GuideTab))
    );
    expect(html).toContain('guide-call-form');
    expect(html).toContain('Pay INR 1,000 and book');
    expect(html).toContain('https://wa.me/919180281884?text=');
    expect(html).toContain('Ask us on WhatsApp');
  });

  // =========================================================================
  // 3. CHART-GENERATION WAIT SCREEN ANIMATION
  // =========================================================================

  it('3: ChartGenerationLoader and PreparingScreen render self-drawing chart, 9 planets, rotating status lines, and reduced-motion rules', () => {
    expect(ROTATING_STATUS_LINES.en).toEqual([
      'Calculating your chart...',
      'Mapping your current dasha...',
      'Finding your timing windows...',
    ]);

    const html = renderToStaticMarkup(
      React.createElement(AppStoreProvider, null, React.createElement(PreparingScreen))
    );
    expect(html).toContain('reading-chart-loading');
    expect(html).toContain('chart-gen-svg');
    expect(html).toContain('dv-chart-draw-box');
    expect(html).toContain('dv-chart-draw-diamond');
    expect(html).toContain('dv-chart-gold-glow');
    expect(html).toContain('chart-gen-status');
    for (const code of ['Su', 'Mo', 'Ma', 'Me', 'Ju', 'Ve', 'Sa', 'Ra', 'Ke']) {
      expect(html).toContain(`chart-gen-planet-${code}`);
    }

    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('dv-chart-draw-diamond');
    expect(css).toContain('dv-planet-glide');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');

    const loaderHtml = renderToStaticMarkup(
      React.createElement(ChartGenerationLoader, {
        title: 'Reading your chart',
        subtitle: 'Just a quiet moment.',
        steps: ['Planets placed', 'Current period found', 'Your guidance is ready'],
        completedCount: 1,
        language: 'en',
      })
    );
    expect(loaderHtml).toContain('Calculating your chart...');
    expect(loaderHtml).toContain('loading-tick-0');
    expect(loaderHtml).toContain('loading-tick-2');
  });

  // =========================================================================
  // 4. PUBLIC WEBSITE LIGHT MOTION
  // =========================================================================

  it('4: public website pages include parallax hero starfield, drawing timing curve, floating phone, scroll reveal, and About orbit icons', () => {
    const landingHtml = renderToStaticMarkup(React.createElement(PublicLandingPage));
    expect(landingHtml).toContain('data-parallax="true"');
    expect(landingHtml).toContain('dv-line-draw');
    expect(landingHtml).toContain('dv-peak-ring');
    expect(landingHtml).toContain('dv-phone-float');
    expect(landingHtml).toContain('dv-reveal');

    const aboutHtml = renderToStaticMarkup(React.createElement(PublicAboutPage));
    expect(aboutHtml).toContain('dv-pillar-orbit');
    expect(aboutHtml).toContain('about-pillar-orbit-0');
    expect(aboutHtml).toContain('dv-reveal');

    const pricingHtml = renderToStaticMarkup(React.createElement(PublicPricingPage));
    expect(pricingHtml).toContain('dv-reveal');

    const sampleHtml = renderToStaticMarkup(React.createElement(PublicSamplePage));
    expect(sampleHtml).toContain('dv-reveal');
  });
});
