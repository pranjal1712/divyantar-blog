/**
 * Committed non-secret launch configuration defaults for Divyantar.
 *
 * WHY THIS FILE IS CODE-CONTROLLED (IGNORES process.env):
 * The AI Studio Secrets panel retains ~10 custom secrets and can resurface
 * deleted/duplicate non-secret entries (PAYWALL_MODE, AUTH_MODE,
 * TEST_PHONE_ALLOWLIST, etc.) across publishes.
 *
 * RULES:
 * - Store ONLY non-secret flags & defaults here.
 * - NEVER put API keys, private secrets, webhook secrets, or login codes here.
 * - Every non-secret launch flag IGNORES `process.env` completely at runtime
 *   and always resolves from `LAUNCH_DEFAULTS`.
 * - If any non-secret flag is present in `process.env` at startup, we log a
 *   warning with its NAME ONLY: `[config] ignoring env X (non-secret flag is code-controlled)`.
 *
 * REAL SECRETS (the ONLY 6 custom secrets read from `process.env`):
 * - RAZORPAY_KEY_ID
 * - RAZORPAY_KEY_SECRET
 * - RAZORPAY_WEBHOOK_SECRET
 * - TESTER_LOGIN_CODE
 * - FCM_VAPID_KEY
 * - JOB_SECRET
 * (GEMINI_API_KEY is managed separately by AI Studio.)
 */

export const LAUNCH_DEFAULTS = {
  // Authentication & SMS
  AUTH_MODE: 'sms',
  SMS_ALLOWED_COUNTRIES: 'IN',
  TEST_PHONE_ALLOWLIST: '+919000500000',
  MSG91_GLOBAL_DAILY_CAP: '500',

  // Payments & Paywall
  PAYMENT_PROVIDER: 'razorpay',
  PAYWALL_MODE: 'live',
  PAYMENTS_MODE: 'live',
  SUBSCRIPTIONS_ENABLED: 'true',
  RAZORPAY_PLAN_ID_PLUS: 'plan_UFa0WeN4p9JnT4',
  RAZORPAY_PLAN_ID_FAMILY: 'plan_UFa4FZQ66yQ4T4',
  PAYMENTS_TEST_PHONES: '+919599533090',

  // Canonical public URL
  PUBLIC_BASE_URL: 'https://divyantar.com',

  // Analytics & Search Indexing (committed non-secret IDs/keys)
  GOOGLE_TAG_ID: '',
  GA4_MEASUREMENT_ID: '',
  CLARITY_PROJECT_ID: '',
  // Paste Meta Pixel ID here (digits only). Left empty -> pixel is skipped cleanly.
  META_PIXEL_ID: '',
  INDEXNOW_KEY: '4f8c2a9d6e1b7034a5c8e2f91b4d6a30',
  JOB_CHANGE_PAGE_PUBLISHED: 'false',
  INDEX_RASHI_AND_HINDI: 'false',

  // Astrology engine
  ASTRO_AYANAMSA: 'Lahiri',

  // Quotas, safety caps & rate limits
  TESTING_OPEN_REPORT: 'false',
  FREE_QUESTION_RESET_DAYS: '20',
  ASK_FREE_LIMIT_TESTING: '25',
  ASK_FREE_DAILY_LIMIT_LIVE: '1',
  ASK_PAID_DAILY_SAFETY_CAP: '20',
  MAX_FOLLOW_UPS_PER_ASK: '2',
  AI_USER_DAILY_CAP: '60',
  AI_GLOBAL_SOFT_ALERT_CALLS: '1000',
  AI_GLOBAL_SOFT_ALERT_INR: '2500',
  RATE_LIMIT_ENABLED: 'true',
  RATE_LIMIT_ASK_PER_MIN: '30',
  RATE_LIMIT_REPORTS_PER_MIN: '60',
  RATE_LIMIT_AUTH_PER_MIN: '20',
  RATE_LIMIT_BILLING_PER_MIN: '20',

  // Firestore databases
  FIRESTORE_DATABASE_ID: '(default)',
  LEGACY_FIRESTORE_DATABASE_ID: '(default)',

  // Call booking alert recipients & console staff allowlist (non-secret emails)
  CALL_ALERT_EMAILS:
    'thinkastro21@gmail.com,sharma.akanksha2626@gmail.com,ankit.iitv@gmail.com',
  CONSOLE_ADMIN_EMAILS:
    'ankit.iitv@gmail.com,sharma.akanksha2626@gmail.com',
  CONSOLE_ASTROLOGER_EMAILS: 'thinkastro21@gmail.com',
} as const;

export type LaunchDefaultKey = keyof typeof LAUNCH_DEFAULTS;

export type LaunchAliasEnvKey =
  | 'ASK_FREE_DAILY_LIMIT'
  | 'ASK_DAILY_LIMIT'
  | 'AI_GLOBAL_EMERGENCY_HARD_CAP'
  | 'AI_DAILY_CAP';

export type LaunchOverrideKey = LaunchDefaultKey | LaunchAliasEnvKey;

/**
 * Exhaustive list of non-secret env var names that are code-controlled and
 * completely ignored when present in `process.env`.
 */
export const CODE_CONTROLLED_NON_SECRET_ENV_KEYS = [
  'PAYWALL_MODE',
  'PAYMENTS_MODE',
  'TESTING_OPEN_REPORT',
  'ASK_FREE_LIMIT_TESTING',
  'ASK_FREE_DAILY_LIMIT',
  'ASK_FREE_DAILY_LIMIT_LIVE',
  'ASK_DAILY_LIMIT',
  'ASK_PAID_DAILY_SAFETY_CAP',
  'MAX_FOLLOW_UPS_PER_ASK',
  'FREE_QUESTION_RESET_DAYS',
  'SUBSCRIPTIONS_ENABLED',
  'RAZORPAY_PLAN_ID_PLUS',
  'RAZORPAY_PLAN_ID_FAMILY',
  'AUTH_MODE',
  'PAYMENT_PROVIDER',
  'SMS_ALLOWED_COUNTRIES',
  'PUBLIC_BASE_URL',
  'GOOGLE_TAG_ID',
  'GA4_MEASUREMENT_ID',
  'CLARITY_PROJECT_ID',
  'META_PIXEL_ID',
  'INDEXNOW_KEY',
  'JOB_CHANGE_PAGE_PUBLISHED',
  'INDEX_RASHI_AND_HINDI',
  'ASTRO_AYANAMSA',
  'PAYMENTS_TEST_PHONES',
  'TEST_PHONE_ALLOWLIST',
  'MSG91_GLOBAL_DAILY_CAP',
  'RATE_LIMIT_ENABLED',
  'RATE_LIMIT_ASK_PER_MIN',
  'RATE_LIMIT_REPORTS_PER_MIN',
  'RATE_LIMIT_AUTH_PER_MIN',
  'RATE_LIMIT_BILLING_PER_MIN',
  'AI_USER_DAILY_CAP',
  'AI_GLOBAL_SOFT_ALERT_CALLS',
  'AI_GLOBAL_SOFT_ALERT_INR',
  'AI_GLOBAL_EMERGENCY_HARD_CAP',
  'AI_DAILY_CAP',
  'CALL_ALERT_EMAILS',
  'CONSOLE_ADMIN_EMAILS',
  'CONSOLE_ASTROLOGER_EMAILS',
] as const;

const CODE_CONTROLLED_KEY_SET = new Set<string>(CODE_CONTROLLED_NON_SECRET_ENV_KEYS);

/**
 * The ONLY custom secrets read from the deployment environment.
 * GEMINI_API_KEY is managed separately by AI Studio.
 */
export const CUSTOM_SECRET_NAMES = [
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
  'TESTER_LOGIN_CODE',
  'FCM_VAPID_KEY',
  'JOB_SECRET',
  'META_CAPI_TOKEN',
  'MSG91_AUTHKEY',
  'MSG91_OTP_TEMPLATE_ID',
] as const;

export const PLATFORM_MANAGED_SECRET_NAMES = ['GEMINI_API_KEY'] as const;

export interface ResolvedLaunchFlag {
  value: string;
  source: 'launchDefaults' | 'testOverride';
  overridden: boolean;
}

// Explicit programmatic test-only overrides (Vitest ONLY; NEVER reads process.env).
const testOnlyFlagOverrides = new Map<string, string>();

/**
 * Test-only programmatic helper for unit tests that need to exercise alternate
 * modes (e.g. beta mode, static auth, low safety caps) without reading `process.env`.
 * Completely inert outside Vitest.
 */
export function setLaunchFlagOverridesForTest(
  overrides: Partial<Record<LaunchOverrideKey, string | undefined>>
): void {
  if (typeof process === 'undefined' || process.env?.VITEST !== 'true') return;
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) {
      testOnlyFlagOverrides.delete(k);
    } else {
      testOnlyFlagOverrides.set(k, v);
    }
  }
}

export function resetLaunchFlagOverridesForTest(): void {
  testOnlyFlagOverrides.clear();
}

export function getLaunchTestOverride(key: LaunchOverrideKey): string | undefined {
  if (typeof process === 'undefined' || process.env?.VITEST !== 'true') return undefined;
  return testOnlyFlagOverrides.has(key) ? testOnlyFlagOverrides.get(key) : undefined;
}

/**
 * Resolves a scalar launch flag strictly from committed `LAUNCH_DEFAULTS`.
 * `process.env` is ALWAYS ignored so stale secret-store duplicates cannot alter
 * production behaviour.
 */
export function resolveLaunchFlagWithSource(key: LaunchDefaultKey): ResolvedLaunchFlag {
  const testVal = getLaunchTestOverride(key);
  if (testVal !== undefined) {
    const cleaned = testVal.trim();
    if (cleaned !== '') {
      return {
        value: cleaned,
        source: 'testOverride',
        overridden: cleaned !== LAUNCH_DEFAULTS[key],
      };
    }
  }
  return {
    value: LAUNCH_DEFAULTS[key],
    source: 'launchDefaults',
    overridden: false,
  };
}

/**
 * Reads a scalar non-secret launch flag from `LAUNCH_DEFAULTS`.
 * Always ignores `process.env`.
 */
export function getLaunchFlag(key: LaunchDefaultKey): string {
  return resolveLaunchFlagWithSource(key).value;
}

/**
 * Reads a CSV/list non-secret launch flag from `LAUNCH_DEFAULTS`.
 * Always ignores `process.env`.
 */
export function getLaunchListFlag(
  key:
    | 'PAYMENTS_TEST_PHONES'
    | 'TEST_PHONE_ALLOWLIST'
    | 'CALL_ALERT_EMAILS'
    | 'CONSOLE_ADMIN_EMAILS'
    | 'CONSOLE_ASTROLOGER_EMAILS'
): string {
  const testVal = getLaunchTestOverride(key);
  if (testVal !== undefined) {
    return testVal.trim();
  }
  return LAUNCH_DEFAULTS[key];
}

/**
 * Detects any code-controlled non-secret env vars currently present in `env`
 * (including any `ASK_FREE_*` key). Returns ONLY key names — NEVER values —
 * so startup logs can warn safely without exposing data.
 */
export function getIgnoredNonSecretEnvKeys(
  env: Record<string, string | undefined> = process.env
): string[] {
  const found = new Set<string>();
  for (const key of Object.keys(env)) {
    const raw = env[key];
    if (typeof raw !== 'string') continue;
    if (CODE_CONTROLLED_KEY_SET.has(key) || /^ASK_FREE_/i.test(key)) {
      found.add(key);
    }
  }
  return Array.from(found).sort();
}
