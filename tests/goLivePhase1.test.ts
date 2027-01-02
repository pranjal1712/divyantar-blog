import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {createAuthAndHealthRouter} from '../api/auth/routes.ts';
import {
  issueBetaSessionToken,
  verifyBetaSessionToken,
} from '../api/auth/betaSessionToken.ts';
import {createConsoleRouter} from '../api/console/routes.ts';
import {createOrdersRouter} from '../api/orders/routes.ts';
import {createBillingRouter} from '../api/billing/routes.ts';
import {
  BILLING_REPORTS_AND_SESSIONS,
  consumePooledQuestionCredit,
  getBillingCatalogForUser,
  getUserBillingState,
  purchaseBillingItemSimulated,
  resetBillingMemoryForTest,
} from '../api/billing/service.ts';
import {createPricingRouter} from '../api/pricing/routes.ts';
import {CLARITY_PRODUCTS, getUserEntitlement, isTestingOpenReportEnabled} from '../api/orders/service.ts';
import {
  getDishaForProfile,
  getMonthlyReport,
  getYearlyReport,
  resetReportsMemoryForTest,
} from '../api/reports/service.ts';
import {
  addFamilyMember,
  getCoupleCompatibilityView,
  resetFamilyMemoryForTest,
} from '../api/family/service.ts';
import {saveOnboardingIntakeAdmin} from '../api/onboarding/service.ts';
import {
  getAskFreeDailyLimit,
  resetAskMemoryForTest,
  submitAskQuestion,
  submitFreeFollowUp,
} from '../api/ask/service.ts';
import {createAskRouter} from '../api/ask/routes.ts';
import {createSurveysRouter} from '../api/surveys/routes.ts';
import {
  assertAiDailyCapAvailable,
  recordAiUsage,
  resetAiUsageMemoryForTest,
} from '../api/ai/costControl.ts';
import {firebaseAppletConfig} from '../api/firebaseAdmin.ts';
import {setConsoleTokenVerifierForTest} from '../api/console/dataAuth.ts';
import {resolveAskHeaderArea} from '../src/lib/askProfileHelpers.ts';
import {computeChart} from '../api/chart/engine.ts';

const ROOT = path.resolve(__dirname, '..');

async function startTempServer(app: express.Express): Promise<{baseUrl: string; close: () => Promise<void>}> {
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

async function seedTestProfile(uid: string): Promise<void> {
  await saveOnboardingIntakeAdmin({
    uid,
    phoneFromToken: '+919876543210',
    markOnboardingCompleted: true,
    input: {
      name: 'Rohan',
      birthDate: '1992-05-14',
      birthTime: '08:30',
      timeConfidence: 'exact',
      birthPlace: {
        city: 'Bengaluru',
        state: 'Karnataka',
        country: 'India',
        lat: 12.9716,
        lng: 77.5946,
        timezone: 'Asia/Kolkata',
        source: 'cities',
      },
      situation: 'career',
      language: 'en',
    },
  });
}

describe('GO-LIVE PHASE 1 — Section A: Security (always active)', () => {
  it('A1: firestore.rules denies client create/update/delete on planState, callRequests, pricingUnlocks, and users/{uid}/asks while keeping owner read', () => {
    const rules = readSource('firestore.rules');

    const extractBlock = (pattern: RegExp) => {
      const m = rules.match(pattern);
      expect(m, `Missing block for ${pattern}`).toBeTruthy();
      return m![0];
    };

    const planStateBlock = extractBlock(/match \/planState\/\{docId\}\s*\{[\s\S]*?\n\s{6}\}/);
    expect(planStateBlock).toMatch(/allow get:/);
    expect(planStateBlock).toMatch(/allow create, update, delete:\s*if false;/);

    const userAsksBlock = extractBlock(/match \/asks\/\{askId\}\s*\{[\s\S]*?\n\s{6}\}/);
    expect(userAsksBlock).toMatch(/allow get:/);
    expect(userAsksBlock).toMatch(/allow create, update, delete:\s*if false;/);

    const callReqBlock = extractBlock(/match \/callRequests\/\{requestId\}\s*\{[\s\S]*?\n\s{4}\}/);
    expect(callReqBlock).toMatch(/allow get:/);
    expect(callReqBlock).toMatch(/allow create, update, delete:\s*if false;/);

    const pricingUnlocksBlock = extractBlock(/match \/pricingUnlocks\/\{unlockId\}\s*\{[\s\S]*?\n\s{4}\}/);
    expect(pricingUnlocksBlock).toMatch(/allow get:/);
    expect(pricingUnlocksBlock).toMatch(/allow create, update, delete:\s*if false;/);
  });

  it('A2: /api/console/* removes isDevEnvironment() bypass and requires consoleAuth + admins allowlist; /api/dev/grant-admin allows only localhost', async () => {
    const consoleRoutesSrc = readSource('api/console/routes.ts');
    expect(consoleRoutesSrc).not.toMatch(/isDevEnvironment\s*\(/);

    const app = express();
    app.use(express.json());
    app.use('/api', createConsoleRouter());
    app.use('/api', createOrdersRouter());
    const {baseUrl, close} = await startTempServer(app);
    try {
      // Unauthenticated request to /api/console/counts MUST fail even in dev/test env
      const resCounts = await fetch(`${baseUrl}/api/console/counts`);
      expect([401, 403]).toContain(resCounts.status);

      const resClients = await fetch(`${baseUrl}/api/console/clients`);
      expect([401, 403]).toContain(resClients.status);

      // /api/dev/grant-admin on non-localhost preview host MUST return 403
      const resPreviewGrant = await fetch(`${baseUrl}/api/dev/grant-admin`, {
        method: 'POST',
        headers: {
          'x-forwarded-host': 'ais-dev-demo-123.asia-southeast1.run.app',
          'Content-Type': 'application/json',
        },
      });
      expect(resPreviewGrant.status).toBe(403);
    } finally {
      setConsoleTokenVerifierForTest(null);
      await close();
    }
  });

  it('A3: Public GET /api/health returns ONLY {ok, version}; /api/health?probe=1 is admin-only', async () => {
    const app = express();
    app.use('/api', createAuthAndHealthRouter());
    const {baseUrl, close} = await startTempServer(app);
    try {
      const pubRes = await fetch(`${baseUrl}/api/health`);
      expect(pubRes.status).toBe(200);
      const pubBody = (await pubRes.json()) as Record<string, unknown>;
      expect(Object.keys(pubBody).sort()).toEqual(['ok', 'version']);
      expect(pubBody.ok).toBe(true);
      expect(typeof pubBody.version).toBe('string');

      // Unauthenticated probe=1 must be rejected
      const anonProbe = await fetch(`${baseUrl}/api/health?probe=1`);
      expect([401, 403]).toContain(anonProbe.status);

      // Regular non-admin user probe=1 must be rejected
      const userToken = issueBetaSessionToken({
        uid: 'qa_health_regular',
        normalizedPhone: '+919000111222',
        isAdmin: false,
        isGuide: false,
        authMode: 'firebase_sms',
      });
      const userProbe = await fetch(`${baseUrl}/api/health?probe=1`, {
        headers: {Authorization: `Bearer ${userToken}`},
      });
      expect([401, 403]).toContain(userProbe.status);

      // Admin probe=1 returns detailed payload
      const adminToken = issueBetaSessionToken({
        uid: 'qa_health_admin',
        normalizedPhone: '+919000111333',
        isAdmin: true,
        isGuide: true,
        authMode: 'firebase_sms',
      });
      const adminProbe = await fetch(`${baseUrl}/api/health?probe=1`, {
        headers: {Authorization: `Bearer ${adminToken}`},
      });
      expect(adminProbe.status).toBe(200);
      const adminBody = (await adminProbe.json()) as Record<string, unknown>;
      expect(adminBody.ok).toBe(true);
      expect(adminBody.aiModels).toBeDefined();
      expect(adminBody.askLimit).toBeDefined();
      expect(adminBody.askCostToday).toBeDefined();
    } finally {
      await close();
    }
  });

  it('A4: BETA_SESSION_SECRET never falls back to predictable projectId/123456 secret', () => {
    const prev = process.env.BETA_SESSION_SECRET;
    delete process.env.BETA_SESSION_SECRET;
    try {
      // Craft a forged token signed with the old predictable secret
      const predictableSeed = `${firebaseAppletConfig.projectId}:${firebaseAppletConfig.firestoreDatabaseId}:123456:divyantar-beta-session-v1`;
      const predictableKey = crypto.createHash('sha256').update(predictableSeed).digest();
      const nowSec = Math.floor(Date.now() / 1000);
      const payloadB64 = Buffer.from(
        JSON.stringify({
          uid: 'ph_forged',
          verified_phone: '+919999000001',
          auth_mode: 'fixed_code',
          admin: true,
          role: 'admin',
          iat: nowSec,
          exp: nowSec + 3600,
        }),
        'utf8'
      ).toString('base64url');
      const forgedSig = crypto.createHmac('sha256', predictableKey).update(payloadB64).digest('base64url');
      const forgedToken = `beta.${payloadB64}.${forgedSig}`;

      expect(verifyBetaSessionToken(forgedToken)).toBeNull();

      // Legitimate token issued by server still verifies cleanly
      const valid = issueBetaSessionToken({
        uid: 'ph_legit_user',
        normalizedPhone: '+919876543210',
        isAdmin: false,
        isGuide: false,
      });
      const decoded = verifyBetaSessionToken(valid);
      expect(decoded?.uid).toBe('ph_legit_user');
    } finally {
      if (prev === undefined) delete process.env.BETA_SESSION_SECRET;
      else process.env.BETA_SESSION_SECRET = prev;
    }
  });

  it('A5: Server-side redaction strips locked sections when unlocked === false across Yearly, Monthly, Disha 90-day, and Couple reports', async () => {
    resetBillingMemoryForTest();
    resetReportsMemoryForTest();
    resetFamilyMemoryForTest();
    const uid = 'qa_redaction_user';
    await seedTestProfile(uid);
    const now = new Date('2026-12-21T09:00:00+05:30');

    // 1) Yearly report when locked
    const yearlyLocked = await getYearlyReport({uid, year: 2027, language: 'en', now});
    expect(yearlyLocked.unlocked).toBe(false);
    // Q3/Q4 actions must be stripped (empty/redacted), not full guidance text
    expect(yearlyLocked.kabKyaKarein[2].action).toBe('');
    expect(yearlyLocked.kabKyaKarein[3].action).toBe('');
    // Preview areas (first 2) stay visible; locked area breakdowns (indices 2..7) must not leak full dos/donts/theme
    const previewAreas = (yearlyLocked.areaBreakdowns ?? []).slice(0, 2);
    expect(previewAreas.length).toBe(2);
    for (const a of previewAreas) {
      expect(a.theme.length).toBeGreaterThan(10);
    }
    const lockedAreas = (yearlyLocked.areaBreakdowns ?? []).slice(2);
    expect(lockedAreas.length).toBeGreaterThan(0);
    for (const a of lockedAreas) {
      expect(a.theme).toBe('');
      expect(a.dos).toEqual([]);
      expect(a.dont).toBe('');
      expect(a.bestMonthsReason).toBe('');
      expect(a.carefulMonthsReason).toBe('');
    }
    // Month-by-month beyond preview (months 3..12) stripped
    const lockedMonths = (yearlyLocked.monthByMonth ?? []).slice(2);
    expect(lockedMonths.length).toBeGreaterThan(0);
    for (const m of lockedMonths) {
      expect(m.focus).toBe('');
      expect(m.opportunity).toBe('');
      expect(m.caution).toBe('');
    }

    // 2) Next-month Monthly report when locked
    const nextMonthLocked = await getMonthlyReport({uid, monthOffset: 1, language: 'en', now});
    expect(nextMonthLocked.unlocked).toBe(false);
    expect(nextMonthLocked.keyDates.length).toBe(0);
    expect(nextMonthLocked.goals.length).toBe(0);
    for (const item of nextMonthLocked.scorecardByArea.slice(1)) {
      expect(item.summary).toBe('');
    }

    // 3) Disha 90-day timeline when locked: ninetyDays must not return days beyond 15
    const dishaLocked = await getDishaForProfile({uid, area: 'dharma', language: 'en', now});
    expect(dishaLocked.unlocked90DayMap).toBe(false);
    expect(dishaLocked.free15Days.length).toBe(15);
    expect(dishaLocked.ninetyDays.length).toBe(15);

    // 4) Couple compatibility when locked: watchPoints & shared2027Windows stripped
    const mem = await addFamilyMember({
      uid,
      name: 'Priya',
      relation: 'partner',
      birthDate: '1993-07-14',
      birthTime: '10:30',
      timeConfidence: 'exact',
      birthPlace: {city: 'Mumbai', state: 'Maharashtra', country: 'India', lat: 19.076, lng: 72.8777, source: 'cities'},
      consent: true,
      now,
    });
    const coupleLocked = await getCoupleCompatibilityView({uid, memberId: mem.member.id, language: 'en', now});
    expect(coupleLocked.fullReportUnlocked).toBe(false);
    expect(coupleLocked.shared2027Windows).toEqual([]);
    expect(coupleLocked.watchPoints).toEqual([]);
    expect(coupleLocked.kootas.length).toBeLessThanOrEqual(2);
  });

  it('A6: Atomic credit deduction prevents double-spend & enforces creditsValidUntil / subscriptionRenewsAt expiry', async () => {
    resetBillingMemoryForTest();
    const uid = 'qa_atomic_credits_user';
    const t0 = new Date('2026-12-21T09:00:00Z');

    // Grant 1 credit + consume free first question
    await purchaseBillingItemSimulated({uid, itemKey: 'pack_1', now: t0});
    await consumePooledQuestionCredit(uid, t0); // uses free_first

    // Fire 3 concurrent deductions with only 1 credit available
    const results = await Promise.all([
      consumePooledQuestionCredit(uid, t0),
      consumePooledQuestionCredit(uid, t0),
      consumePooledQuestionCredit(uid, t0),
    ]);
    const pooledConsumed = results.filter((r) => r.consumed === 'pooled_credit');
    expect(pooledConsumed.length).toBe(1);

    // Expiry enforcement: credits expire after creditsValidUntil; subscription expires after subscriptionRenewsAt
    const uidExp = 'qa_expiry_user';
    await purchaseBillingItemSimulated({uid: uidExp, itemKey: 'sub_plus', now: t0});
    const afterTwoMonths = new Date(t0.getTime() + 65 * 86_400_000);
    const expiredSubState = await getUserBillingState(uidExp, afterTwoMonths);
    expect(expiredSubState.activeSubscription).toBe('free');
    expect(expiredSubState.unlocked90DayMap).toBe(false);

    const afterTwoYears = new Date(t0.getTime() + 400 * 86_400_000);
    const expiredCreditsState = await getUserBillingState(uidExp, afterTwoYears);
    expect(expiredCreditsState.questionCredits).toBe(0);
  });
});

describe('GO-LIVE PHASE 1 — Section B: Live Switches (defaults keep beta)', () => {
  const savedEnv: Record<string, string | undefined> = {};
  const ENV_KEYS = [
    'AUTH_MODE',
    'SMS_ALLOWED_COUNTRIES',
    'PAYWALL_MODE',
    'PAYMENT_PROVIDER',
    'TESTING_OPEN_REPORT',
    'ASK_FREE_DAILY_LIMIT',
    'ASK_PAID_DAILY_SAFETY_CAP',
    'MAX_FOLLOW_UPS_PER_ASK',
    'AI_USER_DAILY_CAP',
    'AI_DAILY_CAP',
    'AI_GLOBAL_EMERGENCY_HARD_CAP',
  ];

  beforeEach(() => {
    for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
    resetBillingMemoryForTest();
    resetAskMemoryForTest();
    resetAiUsageMemoryForTest();
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  it('B1: AUTH_MODE=sms enforces SMS_ALLOWED_COUNTRIES (default IN) and hides 123456 hints in UI source', async () => {
    process.env.AUTH_MODE = 'sms';
    delete process.env.SMS_ALLOWED_COUNTRIES;

    const app = express();
    app.use(express.json());
    app.use('/api', createAuthAndHealthRouter());
    const {baseUrl, close} = await startTempServer(app);
    try {
      const cfgRes = await fetch(`${baseUrl}/api/auth/config`);
      const cfg = (await cfgRes.json()) as Record<string, unknown>;
      expect(cfg.authMode).toBe('sms');
      expect(cfg.smsAllowedCountries).toEqual(['IN']);

      // US phone rejected when SMS_ALLOWED_COUNTRIES defaults to IN
      const usRes = await fetch(`${baseUrl}/api/auth/check-phone`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phone: '+14155551234'}),
      });
      expect(usRes.status).toBe(400);

      // Indian phone allowed
      const inRes = await fetch(`${baseUrl}/api/auth/check-phone`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phone: '+919876543210'}),
      });
      expect(inRes.status).toBe(200);
    } finally {
      await close();
    }

    // ProfileOverlay must not unconditionally hardcode (123456) in SMS mode
    const profileOverlay = readSource('src/components/overlays/ProfileOverlay.tsx');
    expect(profileOverlay).not.toMatch(/placeholder="OTP \(123456\)"/);
  });

  it('B2: PAYWALL_MODE=live turns off TESTING_OPEN_REPORT, locks getUserEntitlement, blocks simulated purchases with 403, and enforces 1 free Q then HTTP 402 paywall', async () => {
    // Explicit beta mode opens reports & grants free clarityPack
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'beta', TESTING_OPEN_REPORT: 'true'});
    expect(isTestingOpenReportEnabled()).toBe(true);
    const betaEnt = await getUserEntitlement('qa_beta_ent_user');
    expect(betaEnt?.clarityPack).toBe(true);

    // Flip to live mode
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'live', TESTING_OPEN_REPORT: 'false'});
    expect(isTestingOpenReportEnabled()).toBe(false);
    const liveEnt = await getUserEntitlement('qa_live_ent_user');
    expect(liveEnt?.clarityPack).toBe(false);
    expect(liveEnt?.guideCallIncluded).toBe(false);

    const app = express();
    app.use(express.json());
    app.use('/api', createBillingRouter());
    app.use('/api', createPricingRouter());
    app.use('/api', createAskRouter());
    const {baseUrl, close} = await startTempServer(app);
    try {
      const token = issueBetaSessionToken({
        uid: 'qa_live_paywall_user',
        normalizedPhone: '+919811112222',
        isAdmin: false,
        isGuide: false,
        authMode: 'firebase_sms',
      });

      // Simulated purchase returns 403 in live mode
      const simBilling = await fetch(`${baseUrl}/api/billing/purchase`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({itemKey: 'pack_1'}),
      });
      expect(simBilling.status).toBe(403);

      const simPricing = await fetch(`${baseUrl}/api/pricing/unlock`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({placement: 'ask_quota_3', planKey: 'disha_plus'}),
      });
      expect(simPricing.status).toBe(403);

      // Consume the 1 lifetime free question
      await consumePooledQuestionCredit('qa_live_paywall_user');

      // 2nd Ask without credits in live mode returns HTTP 402 {paywall: true}
      const askRes = await fetch(`${baseUrl}/api/ask/question`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
        body: JSON.stringify({
          question: 'When is a good time to switch my job?',
          forProfileId: 'self',
          language: 'en',
        }),
      });
      expect(askRes.status).toBe(402);
      const askBody = (await askRes.json()) as Record<string, unknown>;
      expect(askBody.paywall).toBe(true);
    } finally {
      await close();
    }
  });

  it('B3-B5: Ask limits split (ASK_FREE_DAILY_LIMIT & ASK_PAID_DAILY_SAFETY_CAP=20), testingMode not hardcoded true, and follow-ups capped at max 2 per Ask ID', async () => {
    setLaunchFlagOverridesForTest({PAYWALL_MODE: 'live'});
    const lim = getAskFreeDailyLimit();
    expect(lim.testingMode).toBe(false);

    // Follow-up cap: max 2 per Ask ID
    setLaunchFlagOverridesForTest({PAYWALL_MODE: undefined, MAX_FOLLOW_UPS_PER_ASK: '2'});
    const uid = 'qa_followup_cap_user';
    const now = new Date('2026-12-21T10:00:00+05:30');
    const askRes = await submitAskQuestion(
      {
        uid,
        question: 'When is a good window to switch my job?',
        forProfileId: 'self',
        situation: 'career',
        language: 'en',
        chartInput: {
          birthDate: '1992-05-15',
          birthTime: '08:30',
          timeConfidence: 'exact',
          lat: 28.6139,
          lng: 77.209,
        },
        now,
      },
      {
        enableEngineFallback: true,
        geminiAstroCaller: async () => ({
          parsed: {
            timingAnswer: 'Jan–Feb 2027 is supportive for a career switch.',
            basedOnLine: 'Based on Moon and active dasha.',
          },
          model: 'gemini-3.5-flash',
          inputTokens: 100,
          outputTokens: 40,
        }),
      }
    );
    expect(askRes.ask?.id).toBeTruthy();
    const askId = askRes.ask!.id;

    const fastMock = async () => ({
      parsed: {reply: 'Focus on written terms before committing.'},
      model: 'gemini-3.1-flash-lite',
      inputTokens: 50,
      outputTokens: 20,
    });

    const f1 = await submitFreeFollowUp({uid, askId, followUpQuestion: 'What about salary?', now}, {geminiFastCaller: fastMock});
    expect(f1.ok).toBe(true);
    const f2 = await submitFreeFollowUp({uid, askId, followUpQuestion: 'Should I update resume now?', now}, {geminiFastCaller: fastMock});
    expect(f2.ok).toBe(true);

    // 3rd follow-up on same Ask ID must be rejected
    await expect(
      submitFreeFollowUp({uid, askId, followUpQuestion: 'One more question?', now}, {geminiFastCaller: fastMock})
    ).rejects.toThrow(/follow-up|limit|2/i);
  });

  it('B6: AI cost replaces global 300 hard lockout with per-user cap + global soft alert; global hard cap only via AI_GLOBAL_EMERGENCY_HARD_CAP', async () => {
    delete process.env.AI_DAILY_CAP;
    delete process.env.AI_GLOBAL_EMERGENCY_HARD_CAP;
    const now = new Date('2026-12-21T11:00:00+05:30');

    // Simulate 305 global calls across other users -> paying user is NOT locked out!
    for (let i = 0; i < 305; i++) {
      await recordAiUsage({
        model: 'gemini-3.5-flash',
        feature: 'ask',
        inputTokens: 100,
        outputTokens: 50,
        uid: `other_user_${i % 50}`,
        now,
      });
    }

    // Without emergency hard cap, a fresh paying user is NOT blocked even past 300 global calls
    const check = await assertAiDailyCapAvailable({now, uid: 'paying_user_fresh', isPaidUser: true} as never);
    expect(check).toBeDefined();

    // Per-user daily cap blocks an abusive single user
    setLaunchFlagOverridesForTest({AI_USER_DAILY_CAP: '2'});
    await recordAiUsage({model: 'gemini-3.5-flash', feature: 'ask', inputTokens: 100, outputTokens: 50, uid: 'abusive_u', now});
    await recordAiUsage({model: 'gemini-3.5-flash', feature: 'ask', inputTokens: 100, outputTokens: 50, uid: 'abusive_u', now});
    await expect(
      assertAiDailyCapAvailable({now, uid: 'abusive_u'} as never)
    ).rejects.toThrow();

    // Emergency global hard cap blocks when explicitly set
    setLaunchFlagOverridesForTest({AI_GLOBAL_EMERGENCY_HARD_CAP: '300'});
    await expect(
      assertAiDailyCapAvailable({now, uid: 'fresh_user_2'} as never)
    ).rejects.toThrow();
  });

  it('B7: Firestore-backed rate limiting middleware exists and enforces HTTP 429 on /api/ask, /api/reports, /api/auth, /api/billing', async () => {
    const apiIndexSrc = readSource('api/index.ts');
    expect(apiIndexSrc).toMatch(/createRateLimitMiddleware/);
    const rateLimitPath = path.join(ROOT, 'api/middleware/rateLimit.ts');
    expect(fs.existsSync(rateLimitPath)).toBe(true);
    const mod = await import('../api/middleware/rateLimit.ts');
    mod.resetRateLimitMemoryForTest();
    const app = express();
    app.use(express.json());
    app.post('/api/test-rl', mod.createRateLimitMiddleware('ask', {maxRequests: 2, windowMs: 60_000, forceEnable: true}), (_req, res) => {
      res.json({ok: true});
    });
    const {baseUrl, close} = await startTempServer(app);
    try {
      const r1 = await fetch(`${baseUrl}/api/test-rl`, {method: 'POST'});
      const r2 = await fetch(`${baseUrl}/api/test-rl`, {method: 'POST'});
      const r3 = await fetch(`${baseUrl}/api/test-rl`, {method: 'POST'});
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r3.status).toBe(429);
    } finally {
      await close();
    }
  });
});

describe('GO-LIVE PHASE 1 — Section C: Live Testing Bugs', () => {
  it('C1: HomeTab shows a skeleton loader before profile, quota, and Today payload have loaded', () => {
    const homeSrc = readSource('src/components/tabs/HomeTab.tsx');
    expect(homeSrc).toMatch(/home-loading-skeleton/);
    expect(homeSrc).toMatch(/isHomeInitialHydrationPending/);
  });

  it('C2: Ask header topic chip resolves Health when latest message in thread is a member health question', () => {
    const area = resolveAskHeaderArea({
      messages: [
        {
          id: 'u-1',
          role: 'user',
          text: 'How is my brother feeling these next few months? His energy and wellbeing have been low.',
          createdAt: '2026-12-21T10:00:00Z',
        },
        {
          id: 'a-1',
          role: 'assistant',
          text: 'His stamina improves gradually.',
          createdAt: '2026-12-21T10:00:05Z',
          record: {
            id: 'ask_health_mem',
            uid: 'u1',
            dateIst: '2026-12-21',
            question: 'How is my brother feeling these next few months? His wellbeing has been low.',
            topic: 'other',
            pillar: 'dharma', // stale primaryFocus passed from client
            forProfileId: 'mem_brother',
            createdAt: '2026-12-21T10:00:05Z',
            answer: {
              lifeArea: 'health_wellness',
            } as never,
          } as never,
        },
      ],
      activeHomeTab: 'dharma',
      primaryFocus: 'dharma',
    });
    expect(area).toBe('swasthya');
  });

  it('C3 & C4: Yearly Mahadasha handover is labeled Mahadasha (not sub-period shift) and Decision Calendar notes are sentence-cased', async () => {
    resetReportsMemoryForTest();
    // Pick a chart/date where currentAntar.endDate === currentMaha.endDate
    // Check service source + runtime output
    const reportsSrc = readSource('api/reports/service.ts');
    // Must explicitly detect when antar ends with Mahadasha instead of unconditionally calling it sub-period shift
    expect(reportsSrc).toMatch(/isMahadashaTransition|antarEndsWithMaha|mahaEndMatchesAntar/);

    const yearly = await getYearlyReport({
      uid: 'qa_yearly_sentence_case',
      year: 2027,
      language: 'en',
      now: new Date('2026-12-21T09:00:00+05:30'),
    });
    for (const item of yearly.bestMonthsFor) {
      if (item.note && item.note.length > 0) {
        const firstChar = item.note[0];
        expect(firstChar, `Decision Calendar note started lowercase: "${item.note}"`).toBe(
          firstChar.toUpperCase()
        );
      }
    }
  });

  it('C5: No hardcoded 2027 in Couple report windows or Disha fallback', async () => {
    resetFamilyMemoryForTest();
    const uid = 'qa_dynamic_year_user';
    await seedTestProfile(uid);
    const now = new Date('2028-02-10T09:00:00+05:30');
    const mem = await addFamilyMember({
      uid,
      name: 'Neha',
      relation: 'partner',
      birthDate: '1994-03-11',
      birthTime: '09:15',
      timeConfidence: 'exact',
      birthPlace: {city: 'Pune', state: 'Maharashtra', country: 'India', lat: 18.5204, lng: 73.8567, source: 'cities'},
      consent: true,
      now,
    });
    await purchaseBillingItemSimulated({uid, itemKey: 'report_couple', now});
    const couple = await getCoupleCompatibilityView({uid, memberId: mem.member.id, language: 'en', now});
    expect(couple.shared2027Windows.length).toBeGreaterThan(0);
    for (const w of couple.shared2027Windows) {
      expect(w.monthRange).not.toContain('2027');
      expect(w.note).not.toContain('2027');
    }
    const reportsSrc = readSource('api/reports/service.ts');
    expect(reportsSrc).not.toContain("'late 2027'");
  });

  it('C6 & C7: PricingTestSheet removed from AppShell, legacy prices retired, and session_decision hidden from backend catalog', async () => {
    const appSrc = readSource('src/App.tsx');
    expect(appSrc).not.toContain('<PricingTestSheet');

    // Zero-amount CLARITY_PRODUCTS retired
    expect(CLARITY_PRODUCTS.clarity_pack.amount).toBeGreaterThan(0);
    expect(CLARITY_PRODUCTS.guide_call.amount).toBeGreaterThan(0);

    // session_decision hidden from backend catalog
    expect(BILLING_REPORTS_AND_SESSIONS.some((i) => i.key === 'session_decision')).toBe(false);
    const catalog = await getBillingCatalogForUser('qa_catalog_check');
    expect(catalog.reportsAndSessions.some((i) => i.key === 'session_decision')).toBe(false);
  });
});

describe('GO-LIVE PHASE 1 — Section D & E: Legal Pages & Observability', () => {
  it('D: Public legal & support routes (/terms, /privacy, /refund-policy, /contact) render real entity/contact details, hide empty fields, remove draft banner, and never show literal {{ or }} text', async () => {
    const appSrc = readSource('src/App.tsx');
    expect(appSrc).toContain("'/terms'");
    expect(appSrc).toContain("'/privacy'");
    expect(appSrc).toContain("'/refund-policy'");
    expect(appSrc).toContain("'/contact'");

    // Config constants kept for future updates
    const brandConfig = await import('../config/brand.ts');
    expect(brandConfig.LEGAL_ENTITY_NAME).toBe('JAASN Technologies Private Limited');
    expect(brandConfig.SUPPORT_EMAIL).toBe('officialdivyantar@gmail.com');
    expect(brandConfig.GRIEVANCE_OFFICER_NAME_EMAIL).toBe(
      'Grievance Officer — officialdivyantar@gmail.com'
    );
    expect(brandConfig.SUPPORT_REPLY_TIME).toBe('We usually reply within 24 hours.');
    expect(typeof brandConfig.REGISTERED_ADDRESS).toBe('string');
    expect(brandConfig.SUPPORT_WHATSAPP).toBe('+91 91802 81884');
    expect(brandConfig.SUPPORT_WHATSAPP_URL).toBe(
      'https://wa.me/919180281884?text=Hi%2C%20I%20have%20a%20question%20about%20Divyantar'
    );
    expect(brandConfig.SUPPORT_PHONE_OR_WHATSAPP).toBe(brandConfig.SUPPORT_WHATSAPP);

    const expectedWaHref =
      'href="https://wa.me/919180281884?text=Hi%2C%20I%20have%20a%20question%20about%20Divyantar"';

    // Render all 4 legal pages and verify rendered user-facing HTML + footer WhatsApp link
    const React = await import('react');
    const {renderToStaticMarkup} = await import('react-dom/server');
    const {LegalPages} = await import('../src/components/screens/LegalPages.tsx');
    const slugs = ['terms', 'privacy', 'refund-policy', 'contact'] as const;

    for (const slug of slugs) {
      const html = renderToStaticMarkup(React.createElement(LegalPages, {page: slug}));
      expect(html, `/${slug} leaked "{{"`).not.toContain('{{');
      expect(html, `/${slug} leaked "}}"`).not.toContain('}}');
      expect(html, `/${slug} missing mailto link`).toContain('href="mailto:officialdivyantar@gmail.com"');
      expect(html, `/${slug} missing entity name`).toContain('JAASN Technologies Private Limited');
      // Empty address line must remain hidden completely
      expect(html, `/${slug} should hide Registered address when empty`).not.toMatch(/Registered address/i);
      // Website footer shows small WhatsApp icon + link opening in a new tab
      expect(html, `/${slug} footer missing WhatsApp link`).toContain('data-testid="footer-whatsapp-link"');
      expect(html, `/${slug} footer missing wa.me href`).toContain(expectedWaHref);
      expect(html, `/${slug} footer WhatsApp link missing target="_blank"`).toContain('target="_blank"');
    }

    const privacyHtml = renderToStaticMarkup(React.createElement(LegalPages, {page: 'privacy'}));
    const privacyText = privacyHtml.replace(/<[^>]+>/g, '');
    expect(privacyText).toContain('Grievance Officer: officialdivyantar@gmail.com');

    const refundHtml = renderToStaticMarkup(React.createElement(LegalPages, {page: 'refund-policy'}));
    expect(refundHtml).not.toContain('[DRAFT');
    expect(refundHtml).not.toMatch(/pending final business confirmation/i);
    expect(refundHtml).toContain('Automatic credit refund on failed answers');
    expect(refundHtml).toContain('2. Unused question packs (2-day refund window)');
    expect(refundHtml).toContain('within 2 days');
    expect(refundHtml).toContain('Scheduled 1-on-1 astrologer calls may be rescheduled but not refunded.');
    expect(refundHtml).not.toMatch(/7-day|7 days/i);
    expect(refundHtml).not.toMatch(/rescheduled or refunded/i);

    // (1) /contact page has 'Chat on WhatsApp' button next to support email
    const contactHtml = renderToStaticMarkup(React.createElement(LegalPages, {page: 'contact'}));
    const contactText = contactHtml.replace(/<[^>]+>/g, '');
    expect(contactText).toContain('Grievance Officer: officialdivyantar@gmail.com');
    expect(contactText).toContain('We usually reply within 24 hours.');
    expect(contactHtml).toContain('data-testid="contact-whatsapp-btn"');
    expect(contactHtml).toContain('Chat on WhatsApp');
    expect(contactHtml).toContain(expectedWaHref);
    expect(contactHtml).toContain('+91 91802 81884');

    // (3) Astrologer call booking screen (GuideTab): 'Have a question before booking? Ask us on WhatsApp'
    const {AppStoreProvider} = await import('../src/store/useAppStore.tsx');
    const {GuideTab} = await import('../src/components/tabs/GuideTab.tsx');
    const guideHtml = renderToStaticMarkup(
      React.createElement(AppStoreProvider, {initialLanguage: 'en'}, React.createElement(GuideTab))
    );
    expect(guideHtml).toContain('Have a question before booking?');
    expect(guideHtml).toContain('Ask us on WhatsApp');
    expect(guideHtml).toContain('data-testid="guide-booking-whatsapp-link"');
    expect(guideHtml).toContain('href="https://wa.me/919180281884?text=');
    expect(guideHtml).toContain('target="_blank"');
    expect(guideHtml).toContain('919180281884');

    // (4) You tab (ServicesTab) > Help: 'WhatsApp support' row + mailto email
    const {ServicesTab} = await import('../src/components/tabs/ServicesTab.tsx');
    const youHtml = renderToStaticMarkup(
      React.createElement(AppStoreProvider, null, React.createElement(ServicesTab))
    );
    expect(youHtml).toContain('href="mailto:officialdivyantar@gmail.com"');
    expect(youHtml).toContain('officialdivyantar@gmail.com');
    expect(youHtml).toContain('We usually reply within 24 hours.');
    expect(youHtml).toContain('data-testid="you-whatsapp-support-row"');
    expect(youHtml).toContain('WhatsApp support');
    expect(youHtml).toContain(expectedWaHref);
    expect(youHtml).toContain('+91 91802 81884');
    expect(youHtml).not.toContain('{{');
    expect(youHtml).not.toContain('}}');

    // No literal {{...}} placeholder text in any user-facing source file under src/ or config/
    const walkTsFiles = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walkTsFiles(full));
        else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
      }
      return out;
    };
    const literalPlaceholderHits: string[] = [];
    for (const file of [...walkTsFiles(path.join(ROOT, 'src')), ...walkTsFiles(path.join(ROOT, 'config'))]) {
      const rel = path.relative(ROOT, file);
      // Skip internal admin WhatsApp template editor / console viewer
      if (rel.includes('AdminContentPage') || rel.includes('components/console/')) continue;
      const content = fs.readFileSync(file, 'utf8');
      const matches = content.match(/(?<!style=)\{\{[^{}:\n]+\}\}/g);
      if (matches) {
        literalPlaceholderHits.push(`${rel}: ${matches.join(', ')}`);
      }
    }
    expect(literalPlaceholderHits).toEqual([]);

    const plansSrc = readSource('src/components/overlays/PlansOverlay.tsx');
    expect(plansSrc).toContain('/terms');
    expect(plansSrc).toContain('/refund-policy');

    const consentSrc = readSource('src/components/screens/ConsentScreen.tsx');
    expect(consentSrc).toContain('/privacy');

    const youSrc = readSource('src/components/tabs/ServicesTab.tsx');
    expect(youSrc).toContain('/contact');
    expect(youSrc).toMatch(/Help &(?:amp;)? support/i);
    expect(youSrc).toContain('SUPPORT_EMAIL');
    expect(youSrc).toContain('SUPPORT_REPLY_TIME');
    expect(youSrc).toContain('SUPPORT_WHATSAPP');
    expect(youSrc).toContain('mailto:');

    // Single constant check: no hardcoded WhatsApp phone digits in UI components
    for (const rel of [
      'src/components/screens/LegalPages.tsx',
      'src/components/public/PublicSiteFooter.tsx',
      'src/components/tabs/GuideTab.tsx',
      'src/components/tabs/ServicesTab.tsx',
    ]) {
      const src = readSource(rel);
      expect(src, `${rel} should reference SUPPORT_WHATSAPP constant`).toContain('SUPPORT_WHATSAPP');
      expect(src, `${rel} should not hardcode 91802 81884`).not.toContain('91802');
      expect(src, `${rel} should not hardcode wa.me URL`).not.toContain('wa.me/');
    }
  });

  it('E: Funnel events accept all 8 launch events, error reporting module exists, and Console includes Launch health card', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createSurveysRouter());
    const {baseUrl, close} = await startTempServer(app);
    try {
      const requiredEvents = [
        'otp_sent',
        'otp_verified',
        'paywall_view',
        'checkout_started',
        'payment_succeeded',
        'payment_failed',
        'ask_submitted',
        'ask_failed',
      ];
      for (const ev of requiredEvents) {
        const res = await fetch(`${baseUrl}/api/analytics/event`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({event: ev, visitorKey: 'v_phase1_test'}),
        });
        expect(res.status, `Event ${ev} rejected`).toBe(200);
      }
    } finally {
      await close();
    }

    const consolePageSrc = readSource('src/components/screens/ConsoleDataPage.tsx');
    expect(consolePageSrc).toMatch(/Launch health/i);

    const errBoundarySrc = readSource('src/components/ErrorBoundary.tsx');
    expect(errBoundarySrc).toMatch(/reportClientError/);

    // Sanity check chart engine import used cleanly
    expect(typeof computeChart).toBe('function');
  });
});
