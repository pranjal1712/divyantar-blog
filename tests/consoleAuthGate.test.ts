import fs from 'node:fs';
import path from 'node:path';
import type {AddressInfo} from 'node:net';
import express from 'express';
import type {DecodedIdToken} from 'firebase-admin/auth';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {
  resolveConsoleActor,
  setConsoleTokenVerifierForTest,
  verifyConsoleIdToken,
} from '../api/console/dataAuth.ts';
import {createConsoleRouter} from '../api/console/routes.ts';
import {
  getAdminDb,
  grantAdminRoleIfAllowed,
  isAdminToken,
  isGuideOrAdminToken,
  isGuideToken,
  resetIsolatedTestDbForTest,
} from '../api/firebaseAdmin.ts';
import {
  SECURITY_HEADERS,
  buildContentSecurityPolicy,
} from '../api/securityHeadersMiddleware.ts';
import {
  DEFAULT_EXPECTED_AUTH_DOMAINS,
  parseAllowedAuthDomains,
} from '../config/authDomains.ts';
import {injectSeoIntoHtml, shouldLoadAnalyticsOnPath} from '../config/publicSeo.ts';
import {ALLOWED_FIREBASE_AUTH_DOMAINS} from '../src/lib/firebase.ts';
import type {ActiveAuthUser} from '../src/lib/betaSession.ts';
import {
  ConsoleAuthGate,
  ConsoleSignInCard,
  isMobileBrowser,
  maskConsolePhone,
  resolveConsoleRoleForUser,
  startGoogleConsoleSignIn,
  useConsoleAuth,
  type ConsoleAuthRuntime,
  type ConsoleAuthState,
} from '../src/components/console/ConsoleAuthGate.tsx';

function makeActiveUser(overrides: Partial<ActiveAuthUser> = {}): ActiveAuthUser {
  let tokenVersion = 1;
  return {
    uid: 'uid_test_1',
    phoneNumber: null,
    email: null,
    emailVerified: false,
    isBetaTokenSession: false,
    getIdToken: async (forceRefresh?: boolean) => {
      if (forceRefresh) tokenVersion += 1;
      return `tok_v${tokenVersion}`;
    },
    getIdTokenResult: async (forceRefresh?: boolean) => ({
      claims: forceRefresh ? {role: 'admin', admin: true, guide: true} : {},
    }),
    ...overrides,
  };
}

function makeAuthState(overrides: Partial<ConsoleAuthState> = {}): ConsoleAuthState {
  return {
    user: null,
    activeUser: null,
    authReady: true,
    hasRole: false,
    canAccess: false,
    consoleRole: null,
    maskedPhone: null,
    signedInEmail: null,
    isDev: false,
    recheckRole: async () => false,
    signOutAndReset: async () => {},
    getIdToken: async () => null,
    ...overrides,
  };
}

async function startConsoleServer(): Promise<{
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

describe('Console auth gate: Google primary login, 3 staff emails, secondary phone OTP, domains & CSP', () => {
  const originalAdminPhones = process.env.ADMIN_PHONES;
  const originalConsoleAdmins = process.env.CONSOLE_ADMIN_EMAILS;
  const originalConsoleAstrologers = process.env.CONSOLE_ASTROLOGER_EMAILS;

  beforeEach(() => {
    resetIsolatedTestDbForTest();
    setConsoleTokenVerifierForTest(null);
    delete process.env.ADMIN_PHONES;
    delete process.env.CONSOLE_ADMIN_EMAILS;
    delete process.env.CONSOLE_ASTROLOGER_EMAILS;
  });

  afterEach(() => {
    setConsoleTokenVerifierForTest(null);
    if (originalAdminPhones === undefined) delete process.env.ADMIN_PHONES;
    else process.env.ADMIN_PHONES = originalAdminPhones;
    if (originalConsoleAdmins === undefined) delete process.env.CONSOLE_ADMIN_EMAILS;
    else process.env.CONSOLE_ADMIN_EMAILS = originalConsoleAdmins;
    if (originalConsoleAstrologers === undefined) delete process.env.CONSOLE_ASTROLOGER_EMAILS;
    else process.env.CONSOLE_ASTROLOGER_EMAILS = originalConsoleAstrologers;
  });

  it('1. Never renders "access required" before Firebase Auth has resolved (shows loader only)', () => {
    const pendingRuntime: ConsoleAuthRuntime = {
      ensurePersistence: () => new Promise<void>(() => {}),
      resolveRedirectResult: () => new Promise<void>(() => {}),
      subscribeAuth: () => () => {},
      getCurrentUser: () => null,
      syncAuthRole: async () => ({isAdmin: false, isGuide: false}),
      fetchConsoleMe: async () => ({ok: false, status: 401}),
      signOutUser: async () => {},
      isDevPreview: () => false,
    };

    const Harness: React.FC = () => {
      const authState = useConsoleAuth({runtime: pendingRuntime});
      return React.createElement(ConsoleAuthGate, {
        authState,
        loadingLabel: 'Loading Divyantar console…',
        children: React.createElement('div', {'data-testid': 'console-secret-content'}, 'Ops Dashboard'),
      });
    };

    const html = renderToStaticMarkup(React.createElement(Harness));
    expect(html).toContain('data-testid="console-auth-loader"');
    expect(html).toContain('Loading Divyantar console…');
    expect(html).not.toContain('Guide or admin access required');
    expect(html).not.toContain('data-testid="console-no-access-card"');
    expect(html).not.toContain('data-testid="console-google-signin-btn"');
    expect(html).not.toContain('console-secret-content');
  });

  it('2. Signed out state renders "Sign in with Google" as primary login and "Or sign in with phone" as secondary option', () => {
    const signedOutState = makeAuthState({
      authReady: true,
      activeUser: null,
      canAccess: false,
      hasRole: false,
    });

    const html = renderToStaticMarkup(
      React.createElement(ConsoleAuthGate, {
        authState: signedOutState,
        children: React.createElement('div', null, 'Protected Console Body'),
      })
    );

    expect(html).toContain('data-testid="console-google-signin-btn"');
    expect(html).toContain('Sign in with Google');
    expect(html).toContain('data-testid="console-toggle-phone-signin-btn"');
    expect(html).toContain('Or sign in with phone');
    expect(html).toContain('id="console-recaptcha-container"');
    // Phone OTP form stays collapsed behind secondary toggle by default
    expect(html).not.toContain('data-testid="console-phone-login-form"');
    expect(html).not.toContain('Guide or admin access required');
    expect(html).not.toContain('Protected Console Body');

    // When secondary phone option is expanded, the English Phone OTP form renders below Google sign-in
    const expandedPhoneHtml = renderToStaticMarkup(
      React.createElement(ConsoleSignInCard, {
        onSignedIn: () => {},
        defaultShowPhoneForm: true,
      })
    );
    expect(expandedPhoneHtml).toContain('data-testid="console-google-signin-btn"');
    expect(expandedPhoneHtml).toContain('Sign in with Google');
    expect(expandedPhoneHtml).toContain('Or sign in with phone (allowlisted admins)');
    expect(expandedPhoneHtml).toContain('data-testid="console-phone-login-form"');
    expect(expandedPhoneHtml).toContain('Send OTP');
  });

  it('3. Google sign-in uses popup on desktop, falls back to redirect on popup-blocked or mobile, and COOP allows popups', async () => {
    expect(SECURITY_HEADERS['Cross-Origin-Opener-Policy']).toBe('same-origin-allow-popups');

    expect(
      isMobileBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
      )
    ).toBe(true);
    expect(
      isMobileBrowser(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36'
      )
    ).toBe(true);
    expect(
      isMobileBrowser(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36'
      )
    ).toBe(false);

    // Desktop happy path: popup
    const desktopCalls: string[] = [];
    const desktopFlow = await startGoogleConsoleSignIn({
      ensurePersistence: async () => {
        desktopCalls.push('persistence');
      },
      isMobile: () => false,
      popupFn: async () => {
        desktopCalls.push('popup');
      },
      redirectFn: async () => {
        desktopCalls.push('redirect');
      },
    });
    expect(desktopFlow).toBe('popup');
    expect(desktopCalls).toEqual(['persistence', 'popup']);

    // Desktop popup-blocked fallback: redirect
    const fallbackCalls: string[] = [];
    const fallbackFlow = await startGoogleConsoleSignIn({
      ensurePersistence: async () => {
        fallbackCalls.push('persistence');
      },
      isMobile: () => false,
      popupFn: async () => {
        fallbackCalls.push('popup');
        const err = new Error('Popup blocked') as Error & {code?: string};
        err.code = 'auth/popup-blocked';
        throw err;
      },
      redirectFn: async () => {
        fallbackCalls.push('redirect');
      },
    });
    expect(fallbackFlow).toBe('redirect');
    expect(fallbackCalls).toEqual(['persistence', 'popup', 'redirect']);

    // Mobile browser: goes directly to redirect
    const mobileCalls: string[] = [];
    const mobileFlow = await startGoogleConsoleSignIn({
      ensurePersistence: async () => {
        mobileCalls.push('persistence');
      },
      isMobile: () => true,
      popupFn: async () => {
        mobileCalls.push('popup');
      },
      redirectFn: async () => {
        mobileCalls.push('redirect');
      },
    });
    expect(mobileFlow).toBe('redirect');
    expect(mobileCalls).toEqual(['persistence', 'redirect']);
  });

  it('4. Client expected Firebase authorized domains include divyantar.com, www.divyantar.com, and divyantar.ai.studio', () => {
    expect(DEFAULT_EXPECTED_AUTH_DOMAINS).toEqual([
      'divyantar.com',
      'www.divyantar.com',
      'divyantar.ai.studio',
    ]);

    const parsed = parseAllowedAuthDomains(undefined, 'gen-lang-client-0045890588.firebaseapp.com');
    expect(parsed).toContain('divyantar.com');
    expect(parsed).toContain('www.divyantar.com');
    expect(parsed).toContain('divyantar.ai.studio');
    expect(parsed).toContain('gen-lang-client-0045890588.firebaseapp.com');

    expect(ALLOWED_FIREBASE_AUTH_DOMAINS).toContain('divyantar.com');
    expect(ALLOWED_FIREBASE_AUTH_DOMAINS).toContain('www.divyantar.com');
    expect(ALLOWED_FIREBASE_AUTH_DOMAINS).toContain('divyantar.ai.studio');
  });

  it('5. Google sign-in role resolution for thinkastro21@gmail.com, sharma.akanksha2626@gmail.com, and ankit.iitv@gmail.com (including owner role for Erase user data)', async () => {
    // Seed thinkastro21 first to verify ankit.iitv@gmail.com STILL gets owner even when other admin docs already exist
    const db = getAdminDb();
    await db.collection('admins').doc('email_thinkastro21_gmail_com').set({
      email: 'thinkastro21@gmail.com',
      role: 'astrologer',
    });

    // (a) ankit.iitv@gmail.com -> owner (admin + guide + Erase user data)
    const ankitDecoded = {
      uid: 'uid_google_ankit',
      email: 'ankit.iitv@gmail.com',
      email_verified: true,
    } as unknown as DecodedIdToken;
    expect(isAdminToken(ankitDecoded)).toBe(true);
    expect(isGuideOrAdminToken(ankitDecoded)).toBe(true);

    const ankitSync = await grantAdminRoleIfAllowed(ankitDecoded, {
      setClaimsFn: async () => {},
    });
    expect(ankitSync.isAdmin).toBe(true);
    expect(ankitSync.isGuide).toBe(true);
    expect(ankitSync.role).toBe('admin');

    const ankitActor = await resolveConsoleActor({
      uid: 'uid_google_ankit',
      email: 'ankit.iitv@gmail.com',
      emailVerified: true,
    });
    expect(ankitActor?.role).toBe('owner');
    expect(ankitActor?.email).toBe('ankit.iitv@gmail.com');

    // (b) sharma.akanksha2626@gmail.com -> owner / admin
    const akankshaDecoded = {
      uid: 'uid_google_akanksha',
      email: 'sharma.akanksha2626@gmail.com',
      email_verified: true,
    } as unknown as DecodedIdToken;
    expect(isAdminToken(akankshaDecoded)).toBe(true);
    expect(isGuideOrAdminToken(akankshaDecoded)).toBe(true);

    const akankshaSync = await grantAdminRoleIfAllowed(akankshaDecoded, {
      setClaimsFn: async () => {},
    });
    expect(akankshaSync.isAdmin).toBe(true);
    expect(akankshaSync.isGuide).toBe(true);

    const akankshaActor = await resolveConsoleActor({
      uid: 'uid_google_akanksha',
      email: 'sharma.akanksha2626@gmail.com',
      emailVerified: true,
    });
    expect(akankshaActor?.role).toBe('owner');
    expect(akankshaActor?.email).toBe('sharma.akanksha2626@gmail.com');

    // (c) thinkastro21@gmail.com -> astrologer / guide (NOT admin/owner)
    const astroDecoded = {
      uid: 'uid_google_thinkastro',
      email: 'thinkastro21@gmail.com',
      email_verified: true,
    } as unknown as DecodedIdToken;
    expect(isAdminToken(astroDecoded)).toBe(false);
    expect(isGuideToken(astroDecoded)).toBe(true);
    expect(isGuideOrAdminToken(astroDecoded)).toBe(true);

    const astroSync = await grantAdminRoleIfAllowed(astroDecoded, {
      setClaimsFn: async () => {},
    });
    expect(astroSync.isAdmin).toBe(false);
    expect(astroSync.isGuide).toBe(true);
    expect(astroSync.role).toBe('guide');

    const astroActor = await resolveConsoleActor({
      uid: 'uid_google_thinkastro',
      email: 'thinkastro21@gmail.com',
      emailVerified: true,
    });
    expect(astroActor?.role).toBe('astrologer');
    expect(astroActor?.email).toBe('thinkastro21@gmail.com');

    // (d) End-to-end HTTP check on /api/console/data/me & owner-only /api/console/data/privacy/lookup
    setConsoleTokenVerifierForTest(async (authHeader) => {
      const token = (authHeader ?? '').replace(/^Bearer\s+/i, '').trim();
      if (token === 'tok_google_ankit') {
        return {uid: 'uid_google_ankit', email: 'ankit.iitv@gmail.com', emailVerified: true};
      }
      if (token === 'tok_google_akanksha') {
        return {
          uid: 'uid_google_akanksha',
          email: 'sharma.akanksha2626@gmail.com',
          emailVerified: true,
        };
      }
      if (token === 'tok_google_thinkastro') {
        return {uid: 'uid_google_thinkastro', email: 'thinkastro21@gmail.com', emailVerified: true};
      }
      if (token === 'tok_google_stranger') {
        return {uid: 'uid_google_stranger', email: 'stranger@gmail.com', emailVerified: true};
      }
      return null;
    });

    const {baseUrl, close} = await startConsoleServer();
    try {
      // ankit.iitv@gmail.com -> /me returns owner + allowed on owner-only Erase user data lookup
      const ankitMeRes = await fetch(`${baseUrl}/api/console/data/me`, {
        headers: {Authorization: 'Bearer tok_google_ankit'},
      });
      expect(ankitMeRes.status).toBe(200);
      expect(((await ankitMeRes.json()) as {role: string}).role).toBe('owner');

      const ankitPrivacyRes = await fetch(`${baseUrl}/api/console/data/privacy/lookup`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer tok_google_ankit',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({phone: '+919999999999'}),
      });
      // Must NOT be 401/403 (owner role is authorized to run privacy lookup/erase)
      expect(ankitPrivacyRes.status).toBe(200);

      // sharma.akanksha2626@gmail.com -> /me returns owner
      const akankshaMeRes = await fetch(`${baseUrl}/api/console/data/me`, {
        headers: {Authorization: 'Bearer tok_google_akanksha'},
      });
      expect(akankshaMeRes.status).toBe(200);
      expect(((await akankshaMeRes.json()) as {role: string}).role).toBe('owner');

      // thinkastro21@gmail.com -> /me returns astrologer, denied 403 on owner-only privacy lookup
      const astroMeRes = await fetch(`${baseUrl}/api/console/data/me`, {
        headers: {Authorization: 'Bearer tok_google_thinkastro'},
      });
      expect(astroMeRes.status).toBe(200);
      expect(((await astroMeRes.json()) as {role: string}).role).toBe('astrologer');

      const astroPrivacyRes = await fetch(`${baseUrl}/api/console/data/privacy/lookup`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer tok_google_thinkastro',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({phone: '+919999999999'}),
      });
      expect(astroPrivacyRes.status).toBe(403);

      // stranger@gmail.com -> 403
      const strangerMeRes = await fetch(`${baseUrl}/api/console/data/me`, {
        headers: {Authorization: 'Bearer tok_google_stranger'},
      });
      expect(strangerMeRes.status).toBe(403);
    } finally {
      await close();
    }

    // (e) Client resolveConsoleRoleForUser for all 3 Google emails
    const ankitClientRes = await resolveConsoleRoleForUser(
      makeActiveUser({
        uid: 'uid_google_ankit',
        email: 'ankit.iitv@gmail.com',
        emailVerified: true,
        getIdTokenResult: async () => ({claims: {}}),
      }),
      {
        syncAuthRole: async () => ({isAdmin: true, isGuide: true, role: 'admin'}),
        fetchConsoleMe: async () => ({ok: true, status: 200, role: 'owner', email: 'ankit.iitv@gmail.com'}),
      },
      {adminOnly: true}
    );
    expect(ankitClientRes).toEqual({authorized: true, role: 'owner'});

    const akankshaClientRes = await resolveConsoleRoleForUser(
      makeActiveUser({
        uid: 'uid_google_akanksha',
        email: 'sharma.akanksha2626@gmail.com',
        emailVerified: true,
        getIdTokenResult: async () => ({claims: {}}),
      }),
      {
        syncAuthRole: async () => ({isAdmin: true, isGuide: true, role: 'admin'}),
        fetchConsoleMe: async () => ({
          ok: true,
          status: 200,
          role: 'owner',
          email: 'sharma.akanksha2626@gmail.com',
        }),
      },
      {adminOnly: true}
    );
    expect(akankshaClientRes).toEqual({authorized: true, role: 'owner'});

    const astroOpsRes = await resolveConsoleRoleForUser(
      makeActiveUser({
        uid: 'uid_google_thinkastro',
        email: 'thinkastro21@gmail.com',
        emailVerified: true,
        getIdTokenResult: async () => ({claims: {}}),
      }),
      {
        syncAuthRole: async () => ({isAdmin: false, isGuide: true, role: 'guide'}),
        fetchConsoleMe: async () => ({
          ok: true,
          status: 200,
          role: 'astrologer',
          email: 'thinkastro21@gmail.com',
        }),
      },
      {adminOnly: false}
    );
    expect(astroOpsRes).toEqual({authorized: true, role: 'astrologer'});

    const astroAdminOnlyRes = await resolveConsoleRoleForUser(
      makeActiveUser({
        uid: 'uid_google_thinkastro',
        email: 'thinkastro21@gmail.com',
        emailVerified: true,
        getIdTokenResult: async () => ({claims: {}}),
      }),
      {
        syncAuthRole: async () => ({isAdmin: false, isGuide: true, role: 'guide'}),
        fetchConsoleMe: async () => ({
          ok: true,
          status: 200,
          role: 'astrologer',
          email: 'thinkastro21@gmail.com',
        }),
      },
      {adminOnly: true}
    );
    expect(astroAdminOnlyRes).toEqual({authorized: false, role: null});
  });

  it('6. Signed-in admin restores role via syncAuthRole + forced token refresh and sees the console; non-staff sees clear access message with sign-out', async () => {
    const calls: string[] = [];
    let currentClaims: Record<string, unknown> = {};
    const adminUser = makeActiveUser({
      uid: 'uid_owner_phone',
      phoneNumber: '+919900112233',
      getIdToken: async (forceRefresh?: boolean) => {
        calls.push(forceRefresh ? 'getIdToken(true)' : 'getIdToken(false)');
        return forceRefresh ? 'refreshed_owner_token' : 'initial_owner_token';
      },
      getIdTokenResult: async (forceRefresh?: boolean) => {
        calls.push(forceRefresh ? 'getIdTokenResult(true)' : 'getIdTokenResult(false)');
        if (forceRefresh) {
          currentClaims = {role: 'admin', admin: true, guide: true};
        }
        return {claims: currentClaims};
      },
    });

    const result = await resolveConsoleRoleForUser(adminUser, {
      syncAuthRole: async (token) => {
        calls.push(`syncAuthRole(${token})`);
        return {isAdmin: true, isGuide: true, role: 'admin', refreshTokenRequired: true};
      },
      fetchConsoleMe: async (token) => {
        calls.push(`fetchConsoleMe(${token})`);
        if (token === 'refreshed_owner_token') {
          return {ok: true, status: 200, role: 'owner', email: ''};
        }
        return {ok: false, status: 403};
      },
    });

    expect(result).toEqual({authorized: true, role: 'owner'});
    expect(calls).toEqual([
      'getIdToken(false)',
      'getIdTokenResult(false)',
      'syncAuthRole(initial_owner_token)',
      'getIdToken(true)',
      'getIdTokenResult(true)',
      'fetchConsoleMe(refreshed_owner_token)',
    ]);

    const authorizedHtml = renderToStaticMarkup(
      React.createElement(ConsoleAuthGate, {
        authState: makeAuthState({
          authReady: true,
          activeUser: adminUser,
          hasRole: true,
          canAccess: true,
          consoleRole: 'owner',
          maskedPhone: maskConsolePhone(adminUser.phoneNumber),
        }),
        children: React.createElement('div', {'data-testid': 'ops-console-body'}, 'Welcome to Divyantar Console'),
      })
    );
    expect(authorizedHtml).toContain('data-testid="ops-console-body"');
    expect(authorizedHtml).not.toContain('data-testid="console-no-access-card"');

    // Non-admin phone user sees masked phone + sign-out button
    const rawPhone = '+919876543210';
    const masked = maskConsolePhone(rawPhone);
    expect(masked).toBe('+91 ••••••3210');

    const nonAdminPhoneHtml = renderToStaticMarkup(
      React.createElement(ConsoleAuthGate, {
        authState: makeAuthState({
          authReady: true,
          activeUser: makeActiveUser({uid: 'uid_member', phoneNumber: rawPhone}),
          hasRole: false,
          canAccess: false,
          maskedPhone: masked,
        }),
        children: React.createElement('div', null, 'Protected Console Body'),
      })
    );
    expect(nonAdminPhoneHtml).toContain('data-testid="console-no-access-card"');
    expect(nonAdminPhoneHtml).toContain('Guide or admin access required');
    expect(nonAdminPhoneHtml).toContain('+91 ••••••3210');
    expect(nonAdminPhoneHtml).not.toContain('9876543210');
    expect(nonAdminPhoneHtml).toContain('Sign out and use another number');
    expect(nonAdminPhoneHtml).not.toContain('Protected Console Body');

    // Non-allowlisted Google account sees their email + sign-out button
    const nonAdminGoogleHtml = renderToStaticMarkup(
      React.createElement(ConsoleAuthGate, {
        authState: makeAuthState({
          authReady: true,
          activeUser: makeActiveUser({uid: 'uid_stranger', email: 'stranger@gmail.com', emailVerified: true}),
          hasRole: false,
          canAccess: false,
          signedInEmail: 'stranger@gmail.com',
        }),
        children: React.createElement('div', null, 'Protected Console Body'),
      })
    );
    expect(nonAdminGoogleHtml).toContain('stranger@gmail.com');
    expect(nonAdminGoogleHtml).toContain('Sign out and use another account');
  });

  it('7. Secondary ADMIN_PHONES server role resolution still works and verifies tokens cleanly', async () => {
    process.env.ADMIN_PHONES = '+919811223344';
    const ownerPhoneDecoded = {
      uid: 'uid_phone_owner',
      phone_number: '+919811223344',
    } as unknown as DecodedIdToken;

    const syncPhoneRes = await grantAdminRoleIfAllowed(ownerPhoneDecoded, {
      adminPhonesRaw: '+919811223344',
      setClaimsFn: async () => {},
    });
    expect(syncPhoneRes.matchedAdminPhone).toBe(true);
    expect(syncPhoneRes.isAdmin).toBe(true);
    expect(syncPhoneRes.refreshTokenRequired).toBe(true);

    setConsoleTokenVerifierForTest(async (authHeader) => {
      const token = (authHeader ?? '').replace(/^Bearer\s+/i, '').trim();
      if (token === 'tok_owner_phone') {
        return {uid: 'uid_phone_owner', email: '', emailVerified: false, phone: '+919811223344'};
      }
      return null;
    });

    const verified = await verifyConsoleIdToken('Bearer tok_owner_phone');
    expect(verified?.phone).toBe('+919811223344');

    const actor = await resolveConsoleActor({
      uid: 'uid_phone_owner',
      email: '',
      emailVerified: false,
      phone: '+919811223344',
    });
    expect(actor?.role).toBe('owner');
  });

  it('8. /console and /admin still exclude GTM, GA4, Clarity, and Meta, and CSP allows Firebase Auth, Google OAuth & reCAPTCHA', () => {
    for (const privatePath of ['/console', '/console/data', '/console/calls', '/admin', '/admin/chart', '/admin/content']) {
      expect(shouldLoadAnalyticsOnPath(privatePath)).toBe(false);
    }

    const templateHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
    for (const privatePath of ['/console', '/console/data', '/admin', '/admin/chart']) {
      const rendered = injectSeoIntoHtml(templateHtml, privatePath, 'https://divyantar.com');
      expect(rendered).toContain('noindex, nofollow');
      expect(rendered).not.toContain('data-dv-analytics');
      expect(rendered).not.toContain('GTM-W99R8T5M');
      expect(rendered).not.toContain('G-4R5MW34WQS');
      expect(rendered).not.toContain('zzio8tvhfe');
      expect(rendered).not.toContain('fbevents.js');
    }

    const csp = buildContentSecurityPolicy();
    expect(csp).toContain('https://accounts.google.com');
    expect(csp).toContain('https://www.gstatic.com');
    expect(csp).toContain('https://www.recaptcha.net');
    expect(csp).toContain('https://www.google.com');
    expect(csp).toContain('https://identitytoolkit.googleapis.com');
    expect(csp).toContain('https://securetoken.googleapis.com');
    expect(csp).toContain('https://*.firebaseapp.com');
  });
});
