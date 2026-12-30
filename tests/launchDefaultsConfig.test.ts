import fs from 'fs';
import path from 'path';
import express from 'express';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  CUSTOM_SECRET_NAMES,
  LAUNCH_DEFAULTS,
  getLaunchFlag,
  getLaunchListFlag,
} from '../api/config/launchDefaults.ts';
import {
  formatStartupConfigLogLines,
  getAiGlobalSoftAlertCalls,
  getAiGlobalSoftAlertInr,
  getAiUserDailyCap,
  getAskPaidDailySafetyCap,
  getAuthMode as getLaunchAuthMode,
  getConfiguredAskFreeDailyLimit,
  getMaxFollowUpsPerAsk,
  getPaymentProvider,
  getPaymentsMode,
  getPaymentsTestPhones,
  getPaywallMode,
  getRateLimitPerMin,
  getStartupSecretsStatus,
  getSmsAllowedCountries,
  getTestPhoneAllowlist,
  isRateLimitEnabled,
  isRazorpayConfigured,
  isSubscriptionsEnabled,
  resolveLaunchConfigDiagnostics,
  resolvePaywallModeWithSource,
  resolveUserBillingContext,
} from '../api/config/launchFlags.ts';
import {getPublicBaseUrl} from '../api/config/publicUrl.ts';
import {getAuthMode as getFixedCodeAuthMode} from '../api/auth/fixedCode.ts';
import {issueBetaSessionToken} from '../api/auth/betaSessionToken.ts';
import {resolveConfiguredAyanamsa} from '../api/astro/provider.ts';
import {getAskFreeDailyLimit} from '../api/ask/service.ts';
import {createApiRouter} from '../api/index.ts';
import {isTestingOpenReportEnabled} from '../api/orders/service.ts';
import {
  getFirestoreDatabaseId,
  getLegacyFirestoreDatabaseId,
  resetIsolatedTestDbForTest,
} from '../api/firebaseAdmin.ts';

const ROOT = process.cwd();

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

describe('Committed launchDefaults.ts & minimal-secrets configuration', () => {
  const TRACKED_ENV_KEYS = [
    ...Object.keys(LAUNCH_DEFAULTS),
    ...CUSTOM_SECRET_NAMES,
    'GEMINI_API_KEY',
    'STATIC_CODE',
    'APP_URL',
    'APP_PUBLIC_URL',
    'ASK_FREE_DAILY_LIMIT',
    'ASK_DAILY_LIMIT',
  ];

  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const k of TRACKED_ENV_KEYS) {
      savedEnv[k] = process.env[k];
      delete process.env[k];
    }
    resetIsolatedTestDbForTest();
  });

  afterEach(() => {
    for (const k of TRACKED_ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    vi.restoreAllMocks();
  });

  it('commits exact production non-secret defaults in api/config/launchDefaults.ts', () => {
    expect(LAUNCH_DEFAULTS.AUTH_MODE).toBe('sms');
    expect(LAUNCH_DEFAULTS.PAYMENT_PROVIDER).toBe('razorpay');
    expect(LAUNCH_DEFAULTS.PAYWALL_MODE).toBe('live');
    expect(LAUNCH_DEFAULTS.PAYMENTS_MODE).toBe('live');
    expect(LAUNCH_DEFAULTS.TESTING_OPEN_REPORT).toBe('false');
    expect(LAUNCH_DEFAULTS.FREE_QUESTION_RESET_DAYS).toBe('20');
    expect(LAUNCH_DEFAULTS.SUBSCRIPTIONS_ENABLED).toBe('true');
    expect(LAUNCH_DEFAULTS.RAZORPAY_PLAN_ID_PLUS).toBe('plan_UFa0WeN4p9JnT4');
    expect(LAUNCH_DEFAULTS.RAZORPAY_PLAN_ID_FAMILY).toBe('plan_UFa4FZQ66yQ4T4');
    expect(LAUNCH_DEFAULTS.SMS_ALLOWED_COUNTRIES).toBe('IN');
    expect(LAUNCH_DEFAULTS.PUBLIC_BASE_URL).toBe('https://divyantar.com');
    expect(LAUNCH_DEFAULTS.ASTRO_AYANAMSA).toBe('Lahiri');
    expect(LAUNCH_DEFAULTS.ASK_FREE_LIMIT_TESTING).toBe('25');
    expect(LAUNCH_DEFAULTS.PAYMENTS_TEST_PHONES).toBe('+919599533090');
    expect(LAUNCH_DEFAULTS.TEST_PHONE_ALLOWLIST).toBe('+919000500000');

    // Runtime resolvers pick up committed production live defaults when env is empty
    expect(getLaunchAuthMode()).toBe('sms');
    expect(getFixedCodeAuthMode()).toBe('sms');
    expect(getPaymentProvider()).toBe('razorpay');
    expect(getPaywallMode()).toBe('live');
    expect(getPaymentsMode()).toBe('live');
    expect(isSubscriptionsEnabled()).toBe(true);
    expect(getSmsAllowedCountries()).toEqual(['IN']);
    expect(getPublicBaseUrl()).toBe('https://divyantar.com');
    expect(resolveConfiguredAyanamsa()).toBe('Lahiri');
    expect(getConfiguredAskFreeDailyLimit()).toBe(1);
    expect(getAskFreeDailyLimit()).toMatchObject({dailyLimit: 1, testingMode: false});
    expect(getPaymentsTestPhones()).toEqual(['+919599533090']);
    expect(getTestPhoneAllowlist()).toEqual(['+919000500000']);
    expect(isTestingOpenReportEnabled()).toBe(false);
    expect(getAskPaidDailySafetyCap()).toBe(20);
    expect(getMaxFollowUpsPerAsk()).toBe(2);
    expect(getAiUserDailyCap()).toBe(60);
    expect(getAiGlobalSoftAlertCalls()).toBe(1000);
    expect(getAiGlobalSoftAlertInr()).toBe(2500);
    expect(isRateLimitEnabled()).toBe(true);
    expect(getRateLimitPerMin('ask')).toBe(30);
    expect(getRateLimitPerMin('reports')).toBe(60);
    expect(getRateLimitPerMin('auth')).toBe(20);
    expect(getRateLimitPerMin('billing')).toBe(20);
    expect(getFirestoreDatabaseId()).toBe('divyantar-prod');
    expect(getLegacyFirestoreDatabaseId()).toBeTruthy();
  });

  it('IGNORES process.env completely for all non-secret launch flags (even PAYWALL_MODE=beta) and always uses launchDefaults.ts', async () => {
    process.env.AUTH_MODE = 'static';
    process.env.PAYMENT_PROVIDER = 'none';
    process.env.PAYWALL_MODE = 'beta';
    process.env.PAYMENTS_MODE = 'test';
    process.env.TESTING_OPEN_REPORT = 'true';
    process.env.SUBSCRIPTIONS_ENABLED = 'false';
    process.env.SMS_ALLOWED_COUNTRIES = 'US,GB';
    process.env.PUBLIC_BASE_URL = 'https://stale.example.com/';
    process.env.ASTRO_AYANAMSA = 'KP';
    process.env.PAYMENTS_TEST_PHONES = '+919111122222';
    process.env.TEST_PHONE_ALLOWLIST = '';
    process.env.ASK_FREE_LIMIT_TESTING = '99';
    process.env.ASK_FREE_DAILY_LIMIT = '99';
    process.env.ASK_DAILY_LIMIT = '99';
    process.env.FREE_QUESTION_RESET_DAYS = '999';
    process.env.RATE_LIMIT_ENABLED = 'false';
    process.env.RATE_LIMIT_ASK_PER_MIN = '999';
    process.env.AI_USER_DAILY_CAP = '2';
    process.env.AI_GLOBAL_EMERGENCY_HARD_CAP = '1';
    process.env.AI_DAILY_CAP = '1';

    // Every non-secret resolver MUST ignore process.env and stay at launchDefaults.ts
    expect(getLaunchAuthMode()).toBe('sms');
    expect(getFixedCodeAuthMode()).toBe('sms');
    expect(getPaymentProvider()).toBe('razorpay');
    expect(getPaywallMode()).toBe('live');
    expect(getPaymentsMode()).toBe('live');
    expect(isTestingOpenReportEnabled()).toBe(false);
    expect(isSubscriptionsEnabled()).toBe(true);
    expect(getSmsAllowedCountries()).toEqual(['IN']);
    expect(getPublicBaseUrl()).toBe('https://divyantar.com');
    expect(resolveConfiguredAyanamsa()).toBe('Lahiri');
    expect(getPaymentsTestPhones()).toEqual(['+919599533090']);
    expect(getTestPhoneAllowlist()).toEqual(['+919000500000']);
    expect(getConfiguredAskFreeDailyLimit()).toBe(1);
    expect(getAskFreeDailyLimit()).toMatchObject({dailyLimit: 1, testingMode: false});
    expect(isRateLimitEnabled()).toBe(true);
    expect(getRateLimitPerMin('ask')).toBe(30);
    expect(getAiUserDailyCap()).toBe(60);
    expect(getLaunchFlag('PUBLIC_BASE_URL')).toBe('https://divyantar.com');
    expect(getLaunchListFlag('PAYMENTS_TEST_PHONES')).toBe('+919599533090');

    // GET /api/auth/config MUST still return paywallMode='live' and testingOpenReport=false
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter());
    const {baseUrl, close} = await startTempServer(app);
    try {
      const res = await fetch(`${baseUrl}/api/auth/config`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.paywallMode).toBe('live');
      expect(body.testingOpenReport).toBe(false);
      expect(body.authMode).toBe('sms');
      expect(body.paymentProvider).toBe('razorpay');
      expect(body.subscriptionsEnabled).toBe(true);
      expect(body.publicBaseUrl).toBe('https://divyantar.com');
    } finally {
      await close();
    }
  });

  it('boots cleanly with zero secrets set; disables Razorpay checkout (with admin log) and job endpoints safely', async () => {
    // Zero secrets present in env
    const secrets = getStartupSecretsStatus();
    expect(secrets.razorpayConfigured).toBe(false);
    expect(secrets.razorpayKeySecretLength).toBe(0);
    expect(secrets.jobSecretConfigured).toBe(false);
    expect(secrets.fcmVapidConfigured).toBe(false);
    expect(isRazorpayConfigured()).toBe(false);

    // Billing context disables Razorpay checkout gracefully even for test phone
    const billingCtx = resolveUserBillingContext({
      phone: '+919599533090',
      isAdmin: false,
    });
    expect(billingCtx.paymentProvider).toBe('razorpay');
    expect(billingCtx.razorpayConfigured).toBe(false);
    expect(billingCtx.useRazorpayCheckout).toBe(false);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter());
    const {baseUrl, close} = await startTempServer(app);

    try {
      // Core public routes still boot and return 200
      const healthRes = await fetch(`${baseUrl}/api/health`);
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toMatchObject({ok: true});

      const authCfgRes = await fetch(`${baseUrl}/api/auth/config`);
      expect(authCfgRes.status).toBe(200);
      const authCfg = (await authCfgRes.json()) as Record<string, unknown>;
      expect(authCfg.authMode).toBe('sms');
      expect(authCfg.paymentProvider).toBe('razorpay');
      expect(authCfg.paywallMode).toBe('live');
      expect(authCfg.subscriptionsEnabled).toBe(true);
      expect(authCfg.publicBaseUrl).toBe('https://divyantar.com');

      const pushCfgRes = await fetch(`${baseUrl}/api/push/config`);
      expect(pushCfgRes.status).toBe(200);
      expect(await pushCfgRes.json()).toMatchObject({enabled: false, vapidKey: null});

      // Missing Razorpay keys -> 503 RAZORPAY_NOT_CONFIGURED + clear admin log
      const token = issueBetaSessionToken({
        uid: 'ph_missing_rzp_user',
        phone: '+919599533090',
        authMode: 'firebase_sms',
      });
      const orderRes = await fetch(`${baseUrl}/api/billing/razorpay/order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({productId: 'pack_1'}),
      });
      expect(orderRes.status).toBe(503);
      const orderBody = (await orderRes.json()) as {code?: string};
      expect(orderBody.code).toBe('RAZORPAY_NOT_CONFIGURED');
      expect(
        warnSpy.mock.calls.some((args) =>
          String(args[0] ?? '').includes('[razorpay][config_missing]')
        )
      ).toBe(true);

      // Missing JOB_SECRET -> /api/jobs/* cleanly returns 503 (never accepts empty header)
      const jobRes = await fetch(`${baseUrl}/api/jobs/daily-push`, {
        method: 'POST',
        headers: {'X-Job-Secret': ''},
      });
      expect(jobRes.status).toBe(503);

      const jobQueueRes = await fetch(`${baseUrl}/api/jobs/push-queue`, {
        method: 'POST',
      });
      expect(jobQueueRes.status).toBe(503);
    } finally {
      await close();
    }
  });

  it('lists ONLY the 7 real custom secrets in .env.example and DEPLOY.md', () => {
    const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
    const assignedKeys = envExample
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'))
      .map((line) => line.split('=')[0]?.trim());

    expect(assignedKeys).toEqual([...CUSTOM_SECRET_NAMES]);
    expect(assignedKeys).toHaveLength(7);

    // Every secret assignment in .env.example must be empty (no real secret values)
    for (const line of envExample.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      expect(trimmed).toMatch(/^[A-Z0-9_]+=""$/);
    }

    const deployMd = fs.readFileSync(path.join(ROOT, 'DEPLOY.md'), 'utf8');
    for (const secretName of CUSTOM_SECRET_NAMES) {
      expect(deployMd).toContain(secretName);
    }
    expect(deployMd).toContain('api/config/launchDefaults.ts');
  });

  it('returns paywallMode=live, testingOpenReport=false, and Cache-Control: no-store on GET /api/auth/config with NO env overrides', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter());
    const {baseUrl, close} = await startTempServer(app);

    try {
      const res = await fetch(`${baseUrl}/api/auth/config`);
      expect(res.status).toBe(200);
      const cacheControl = (res.headers.get('cache-control') || '').toLowerCase();
      expect(cacheControl).toContain('no-store');

      const body = (await res.json()) as {
        paywallMode: string;
        testingOpenReport: boolean;
        paymentProvider: string;
        subscriptionsEnabled: boolean;
      };
      expect(body.paywallMode).toBe('live');
      expect(body.testingOpenReport).toBe(false);
      expect(body.paymentProvider).toBe('razorpay');
      expect(body.subscriptionsEnabled).toBe(true);
    } finally {
      await close();
    }
  });

  it('logs [config] launchDefaults, razorpayKeyMode + razorpayKeySecretLength, and name-only ignoring warnings without leaking values', () => {
    // 1. Clean env with live Razorpay keys
    const liveLines = formatStartupConfigLogLines({
      RAZORPAY_KEY_ID: 'rzp_live_DummyKey12345',
      RAZORPAY_KEY_SECRET: 'live_secret_24_chars_xyz',
    });
    expect(liveLines).toHaveLength(2);
    expect(liveLines[0]).toContain('[config] paywallMode=live, source=launchDefaults');
    expect(liveLines[0]).toContain('paymentsMode=live, paymentsSource=launchDefaults');
    expect(liveLines[0]).toContain('testingOpenReport=false, testingOpenReportSource=forced_false_in_live');
    expect(liveLines[0]).toContain('askFreeDailyLimit=1, askFreeDailyLimitSource=launchDefaults');
    expect(liveLines[1]).toBe('[config] razorpayKeyMode=live, razorpayKeySecretLength=24');
    expect(liveLines.join('\n')).not.toContain('rzp_live_DummyKey12345');
    expect(liveLines.join('\n')).not.toContain('live_secret_24_chars_xyz');

    // 2. Stale resurfaced non-secret env vars -> ignored AND warned with NAME ONLY (no values)
    const noisyEnv = {
      PAYWALL_MODE: 'beta_secret_value_should_not_log',
      TESTING_OPEN_REPORT: 'true',
      TEST_PHONE_ALLOWLIST: '+919999999999',
      ASK_FREE_EXTRA_LEGACY: '42',
      RAZORPAY_KEY_ID: 'rzp_test_DummyKey99999',
      RAZORPAY_KEY_SECRET: 'test_sec_14ch!',
    };
    const noisyLines = formatStartupConfigLogLines(noisyEnv);
    expect(noisyLines[0]).toContain('[config] paywallMode=live, source=launchDefaults');
    expect(noisyLines[0]).toContain('testingOpenReport=false, testingOpenReportSource=forced_false_in_live');
    expect(noisyLines[1]).toBe('[config] razorpayKeyMode=test, razorpayKeySecretLength=14');
    expect(noisyLines).toContain(
      '[config] ignoring env PAYWALL_MODE (non-secret flag is code-controlled)'
    );
    expect(noisyLines).toContain(
      '[config] ignoring env TESTING_OPEN_REPORT (non-secret flag is code-controlled)'
    );
    expect(noisyLines).toContain(
      '[config] ignoring env TEST_PHONE_ALLOWLIST (non-secret flag is code-controlled)'
    );
    expect(noisyLines).toContain(
      '[config] ignoring env ASK_FREE_EXTRA_LEGACY (non-secret flag is code-controlled)'
    );
    const joined = noisyLines.join('\n');
    expect(joined).not.toContain('beta_secret_value_should_not_log');
    expect(joined).not.toContain('+919999999999');
    expect(joined).not.toContain('rzp_test_DummyKey99999');
    expect(joined).not.toContain('test_sec_14ch!');

    // 3. resolvePaywallModeWithSource stays live unconditionally
    expect(resolvePaywallModeWithSource()).toMatchObject({
      value: 'live',
      source: 'launchDefaults',
      overridden: false,
    });
    const diag = resolveLaunchConfigDiagnostics(noisyEnv);
    expect(diag.paywallMode).toBe('live');
    expect(diag.testingOpenReport).toBe(false);
    expect(diag.razorpayKeyMode).toBe('test');
    expect(diag.razorpayKeySecretLength).toBe(14);
    expect(diag.ignoredEnvKeys).toEqual([
      'ASK_FREE_EXTRA_LEGACY',
      'PAYWALL_MODE',
      'TESTING_OPEN_REPORT',
      'TEST_PHONE_ALLOWLIST',
    ]);
  });

  it('keeps client defaults aligned with live mode and removes stale beta pricing copy & SW caching hazards', () => {
    const pricingSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/PublicPricingPage.tsx'),
      'utf8'
    );
    expect(pricingSrc.toLowerCase()).not.toContain('free during beta');
    expect(pricingSrc).toContain("initialPaywallMode = 'live'");

    const plansOverlaySrc = fs.readFileSync(
      path.join(ROOT, 'src/components/overlays/PlansOverlay.tsx'),
      'utf8'
    );
    expect(plansOverlaySrc).toContain("useState<'beta' | 'live'>('live')");
    expect(plansOverlaySrc.toLowerCase()).not.toContain('free during beta');

    const storeSrc = fs.readFileSync(path.join(ROOT, 'src/store/useAppStore.tsx'), 'utf8');
    expect(storeSrc).toContain('testingOpenReport: false,');
    expect(storeSrc).not.toContain('testingOpenReport: true');

    const viteConfigSrc = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    expect(viteConfigSrc).toContain('skipWaiting: true');
    expect(viteConfigSrc).toContain('clientsClaim: true');
    expect(viteConfigSrc).toContain('cleanupOutdatedCaches: true');
  });
});
