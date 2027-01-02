/**
 * Centralized go-live feature switches & safety caps.
 *
 * Non-secret defaults live in `./launchDefaults.ts` so the deployment secrets
 * panel only needs to hold real credentials (<= 6 custom secrets). Every flag
 * remains overridable via `process.env` when set.
 */

import {
  LAUNCH_DEFAULTS,
  getIgnoredNonSecretEnvKeys,
  getLaunchFlag,
  getLaunchListFlag,
  getLaunchTestOverride,
  resolveLaunchFlagWithSource,
  type LaunchDefaultKey,
  type LaunchOverrideKey,
} from './launchDefaults.ts';

export type AuthMode = 'static' | 'sms';
export type PaywallMode = 'beta' | 'live';
export type PaymentsMode = 'test' | 'live';
export type PaymentProvider = 'none' | 'razorpay';

export interface CountryDialOption {
  iso: string;
  code: string;
  label: string;
  flag: string;
}

export const SUPPORTED_COUNTRY_DIAL_OPTIONS: readonly CountryDialOption[] = [
  {iso: 'IN', code: '+91', label: 'India', flag: '🇮🇳'},
  {iso: 'US', code: '+1', label: 'US / Canada', flag: '🇺🇸'},
  {iso: 'CA', code: '+1', label: 'Canada', flag: '🇨🇦'},
  {iso: 'GB', code: '+44', label: 'United Kingdom', flag: '🇬🇧'},
  {iso: 'AE', code: '+971', label: 'UAE', flag: '🇦🇪'},
  {iso: 'SG', code: '+65', label: 'Singapore', flag: '🇸🇬'},
  {iso: 'AU', code: '+61', label: 'Australia', flag: '🇦🇺'},
  {iso: 'DE', code: '+49', label: 'Germany', flag: '🇩🇪'},
] as const;

export function getAuthMode(): AuthMode {
  const raw = getLaunchFlag('AUTH_MODE').toLowerCase();
  if (raw === 'static' || raw === 'fixed_code') {
    return 'static';
  }
  if (raw === 'sms' || raw === 'firebase_sms' || raw === 'otp' || raw === 'live') {
    return 'sms';
  }
  return LAUNCH_DEFAULTS.AUTH_MODE === 'sms' ? 'sms' : 'static';
}

export function getSmsAllowedCountries(): string[] {
  const raw = getLaunchFlag('SMS_ALLOWED_COUNTRIES');
  const parsed = raw
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^[A-Z]{2}$/.test(s));
  return parsed.length > 0 ? Array.from(new Set(parsed)) : ['IN'];
}

export function getAllowedDialCodesForCountries(countries: string[]): string[] {
  const set = new Set(countries.map((c) => c.toUpperCase()));
  const codes = SUPPORTED_COUNTRY_DIAL_OPTIONS.filter((opt) => set.has(opt.iso)).map(
    (opt) => opt.code
  );
  return codes.length > 0 ? Array.from(new Set(codes)) : ['+91'];
}

export function isPhoneCountryAllowedForAuthMode(
  normalizedE164: string,
  authMode: AuthMode = getAuthMode()
): boolean {
  if (authMode !== 'sms') {
    return true;
  }
  const clean = normalizedE164.trim();
  const allowedCountries = getSmsAllowedCountries();
  const allowedDialCodes = getAllowedDialCodesForCountries(allowedCountries);
  return allowedDialCodes.some((dialCode) => clean.startsWith(dialCode));
}

export function resolvePaywallModeWithSource(): {
  value: PaywallMode;
  source: 'launchDefaults' | 'testOverride';
  overridden: boolean;
} {
  const resolved = resolveLaunchFlagWithSource('PAYWALL_MODE');
  const raw = resolved.value.toLowerCase();
  const fallback: PaywallMode = LAUNCH_DEFAULTS.PAYWALL_MODE === 'live' ? 'live' : 'beta';
  if (raw === 'live' || raw === 'beta') {
    return {
      value: raw,
      source: resolved.source,
      overridden: resolved.overridden,
    };
  }
  return {
    value: fallback,
    source: 'launchDefaults',
    overridden: false,
  };
}

export function getPaywallMode(): PaywallMode {
  return resolvePaywallModeWithSource().value;
}

export function isLivePaywallMode(): boolean {
  return getPaywallMode() === 'live';
}

export function resolvePaymentsModeWithSource(): {
  value: PaymentsMode;
  source: 'launchDefaults' | 'testOverride';
  overridden: boolean;
} {
  const resolved = resolveLaunchFlagWithSource('PAYMENTS_MODE');
  const raw = resolved.value.toLowerCase();
  const fallback: PaymentsMode = LAUNCH_DEFAULTS.PAYMENTS_MODE === 'live' ? 'live' : 'test';
  if (raw === 'live' || raw === 'test') {
    return {
      value: raw,
      source: resolved.source,
      overridden: resolved.overridden,
    };
  }
  return {
    value: fallback,
    source: 'launchDefaults',
    overridden: false,
  };
}

export function getPaymentsMode(): PaymentsMode {
  return resolvePaymentsModeWithSource().value;
}

export type RazorpayKeyMode = 'test' | 'live' | 'unconfigured';

export function getPaymentProvider(): PaymentProvider {
  const raw = getLaunchFlag('PAYMENT_PROVIDER').toLowerCase();
  return raw === 'razorpay' ? 'razorpay' : 'none';
}

/**
 * Subscriptions (Plus ₹299/mo, Family ₹599/mo, Extra Member +₹99/mo).
 * Controlled by LAUNCH_DEFAULTS.SUBSCRIPTIONS_ENABLED.
 */
export function isSubscriptionsEnabled(): boolean {
  const raw = getLaunchFlag('SUBSCRIPTIONS_ENABLED').toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on';
}

export function getRazorpaySubscriptionPlanId(planKey: 'PLUS' | 'FAMILY'): string {
  return planKey === 'FAMILY'
    ? getLaunchFlag('RAZORPAY_PLAN_ID_FAMILY')
    : getLaunchFlag('RAZORPAY_PLAN_ID_PLUS');
}

export interface SanitizedEnvSecret {
  value: string;
  hadLeadingOrTrailingWhitespace: boolean;
  hadSurroundingQuotes: boolean;
  hadWhitespaceOrQuotes: boolean;
}

/**
 * Trims leading/trailing whitespace and stray surrounding single/double quotes
 * from environment secrets while reporting whether any cleanup was needed.
 */
export function sanitizeEnvSecret(raw: string | undefined): SanitizedEnvSecret {
  const original = typeof raw === 'string' ? raw : '';
  const trimmed = original.trim();
  const hadLeadingOrTrailingWhitespace = trimmed !== original;
  let cleaned = trimmed;
  let hadSurroundingQuotes = false;

  while (
    cleaned.length >= 2 &&
    ((cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'")))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
    hadSurroundingQuotes = true;
  }

  if (
    cleaned.startsWith('"') ||
    cleaned.startsWith("'") ||
    cleaned.endsWith('"') ||
    cleaned.endsWith("'")
  ) {
    cleaned = cleaned.replace(/^["']+/, '').replace(/["']+$/, '').trim();
    hadSurroundingQuotes = true;
  }

  return {
    value: cleaned,
    hadLeadingOrTrailingWhitespace,
    hadSurroundingQuotes,
    hadWhitespaceOrQuotes: hadLeadingOrTrailingWhitespace || hadSurroundingQuotes,
  };
}

export function getRazorpayKeyMode(
  env: Record<string, string | undefined> = process.env
): RazorpayKeyMode {
  const keyId = sanitizeEnvSecret(env.RAZORPAY_KEY_ID).value;
  if (keyId.startsWith('rzp_test_')) return 'test';
  if (keyId.startsWith('rzp_live_')) return 'live';
  return 'unconfigured';
}

export function isRazorpayConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  const mode = getRazorpayKeyMode(env);
  const secret = sanitizeEnvSecret(env.RAZORPAY_KEY_SECRET).value;
  return mode !== 'unconfigured' && secret.length > 0;
}

function normalizePhoneForList(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s\-()]/g, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('+')) {
    return /^\+[1-9]\d{7,14}$/.test(cleaned) ? cleaned : null;
  }
  if (/^\d{10}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  if (/^\d{11,15}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  return null;
}

function parsePhoneCsvEnv(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  const out = new Set<string>();
  for (const part of raw.split(',')) {
    const normalized = normalizePhoneForList(part);
    if (normalized) out.add(normalized);
  }
  return Array.from(out);
}

export function getPaymentsTestPhones(): string[] {
  return parsePhoneCsvEnv(getLaunchListFlag('PAYMENTS_TEST_PHONES'));
}

export function isPhoneInPaymentsTestPhones(phone?: string | null): boolean {
  if (!phone) return false;
  const normalized = normalizePhoneForList(phone);
  if (!normalized) return false;
  return getPaymentsTestPhones().includes(normalized);
}

export function getTestPhoneAllowlist(): string[] {
  return parsePhoneCsvEnv(getLaunchListFlag('TEST_PHONE_ALLOWLIST'));
}

export function isPhoneInTestPhoneAllowlist(phone?: string | null): boolean {
  if (!phone) return false;
  const normalized = normalizePhoneForList(phone);
  if (!normalized) return false;
  return getTestPhoneAllowlist().includes(normalized);
}

function parseEmailCsv(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  const out = new Set<string>();
  for (const part of raw.split(',')) {
    const email = part.trim().toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      out.add(email);
    }
  }
  return Array.from(out);
}

export function getCallAlertEmails(): string[] {
  return parseEmailCsv(getLaunchListFlag('CALL_ALERT_EMAILS'));
}

export function getConsoleAdminEmails(): string[] {
  return parseEmailCsv(getLaunchListFlag('CONSOLE_ADMIN_EMAILS'));
}

export function getConsoleAstrologerEmails(): string[] {
  return parseEmailCsv(getLaunchListFlag('CONSOLE_ASTROLOGER_EMAILS'));
}

export function getTesterLoginCode(): string {
  const explicit = (process.env.TESTER_LOGIN_CODE ?? '').trim();
  if (explicit) return explicit;
  const fallback = (process.env.STATIC_CODE ?? '').trim();
  return fallback || '123456';
}

export function getMsg91GlobalDailyCap(): number {
  const parsed = Number.parseInt(getLaunchFlag('MSG91_GLOBAL_DAILY_CAP'), 10);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return 500;
  }
  return Math.min(50_000, parsed);
}

/**
 * Presence-only check for MSG91 server secrets. NEVER returns or logs secret values.
 */
export function isMsg91Configured(
  env: Record<string, string | undefined> = process.env
): boolean {
  const authKey = (env.MSG91_AUTHKEY ?? '').trim();
  const templateId = (env.MSG91_OTP_TEMPLATE_ID ?? '').trim();
  return authKey.length > 0 && templateId.length > 0;
}

export interface UserBillingContext {
  effectivePaywallMode: PaywallMode;
  globalPaywallMode: PaywallMode;
  paymentsMode: PaymentsMode;
  paymentProvider: PaymentProvider;
  razorpayMode: RazorpayKeyMode;
  razorpayConfigured: boolean;
  isTestPaymentsUser: boolean;
  useRazorpayCheckout: boolean;
  showTestModeBadge: boolean;
  subscriptionsEnabled: boolean;
}

/**
 * Resolves the effective billing & paywall mode for a specific authenticated user:
 * - If Razorpay keys are missing, checkout is disabled cleanly (never crashes).
 * - If Razorpay keys are rzp_live_: PAYMENTS_TEST_PHONES is ignored; when PAYWALL_MODE=live
 *   and PAYMENTS_MODE=live, everyone gets live paywall + live Razorpay checkout with NO test badge.
 * - If Razorpay keys are rzp_test_ while PAYWALL_MODE=live: refuse checkout for non-admins
 *   (only admins can test), preventing accidental mixed config.
 * - While Razorpay keys are rzp_test_ and PAYWALL_MODE=beta:
 *   ONLY users in PAYMENTS_TEST_PHONES (and admins) get live paywall + Razorpay test checkout
 *   (with TEST MODE badge). All other users keep beta behaviour untouched.
 */
export function resolveUserBillingContext(params: {
  phone?: string | null;
  isAdmin?: boolean;
}): UserBillingContext {
  const globalPaywallMode = getPaywallMode();
  const paymentsMode = getPaymentsMode();
  const paymentProvider = getPaymentProvider();
  const razorpayMode = getRazorpayKeyMode();
  const razorpayConfigured = isRazorpayConfigured();
  const subscriptionsEnabled = isSubscriptionsEnabled();

  // Safety: when live Razorpay keys are active, PAYMENTS_TEST_PHONES is completely ignored.
  // When test keys are active while PAYWALL_MODE=live, only admins may use test checkout.
  const isTestPaymentsUser =
    razorpayMode === 'live'
      ? false
      : globalPaywallMode === 'live'
        ? Boolean(params.isAdmin)
        : Boolean(params.isAdmin) || isPhoneInPaymentsTestPhones(params.phone);

  const useRazorpayTestForUser =
    paymentProvider === 'razorpay' &&
    razorpayConfigured &&
    razorpayMode === 'test' &&
    isTestPaymentsUser;
  const useRazorpayLiveForUser =
    paymentProvider === 'razorpay' &&
    razorpayConfigured &&
    razorpayMode === 'live' &&
    globalPaywallMode === 'live' &&
    paymentsMode === 'live';

  const useRazorpayCheckout = useRazorpayLiveForUser || useRazorpayTestForUser;
  const effectivePaywallMode: PaywallMode =
    globalPaywallMode === 'live' || useRazorpayTestForUser ? 'live' : 'beta';
  const showTestModeBadge = useRazorpayCheckout && razorpayMode === 'test';

  return {
    effectivePaywallMode,
    globalPaywallMode,
    paymentsMode,
    paymentProvider,
    razorpayMode,
    razorpayConfigured,
    isTestPaymentsUser,
    useRazorpayCheckout,
    showTestModeBadge,
    subscriptionsEnabled,
  };
}

function readCodeControlledInt(
  name: LaunchDefaultKey,
  fallback: number,
  min = 0,
  max = 100_000
): number {
  const raw = getLaunchFlag(name);
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return Math.min(max, parsed);
}

function parseOptionalTestInt(
  name: LaunchOverrideKey,
  min = 0,
  max = 100_000
): number | null {
  const raw = getLaunchTestOverride(name);
  if (raw === undefined || raw.trim() === '') return null;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < min) return null;
  return Math.min(max, parsed);
}

function parseDefaultInt(raw: string, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Free daily Ask limit (code-controlled via `api/config/launchDefaults.ts`;
 * completely ignores `process.env` ASK_FREE_* / ASK_DAILY_LIMIT):
 * - In live mode (default): 1 free question (+ silent 20-day reset).
 * - In beta mode (test-only override): 25.
 */
export function getConfiguredAskFreeDailyLimit(): number {
  const betaDefault = parseDefaultInt(LAUNCH_DEFAULTS.ASK_FREE_LIMIT_TESTING, 25);
  const liveDefault = parseDefaultInt(LAUNCH_DEFAULTS.ASK_FREE_DAILY_LIMIT_LIVE, 1);
  const isLive = isLivePaywallMode();
  const explicitFreeTest = parseOptionalTestInt('ASK_FREE_DAILY_LIMIT', 1, 500);
  if (explicitFreeTest !== null) {
    return explicitFreeTest;
  }
  if (isLive) {
    return readCodeControlledInt('ASK_FREE_DAILY_LIMIT_LIVE', liveDefault, 1, 500);
  }
  const explicitDailyTest = parseOptionalTestInt('ASK_DAILY_LIMIT', 1, 500);
  if (explicitDailyTest !== null) {
    return explicitDailyTest;
  }
  return readCodeControlledInt('ASK_FREE_LIMIT_TESTING', betaDefault, 1, 500);
}

export function getAskPaidDailySafetyCap(): number {
  return readCodeControlledInt(
    'ASK_PAID_DAILY_SAFETY_CAP',
    parseDefaultInt(LAUNCH_DEFAULTS.ASK_PAID_DAILY_SAFETY_CAP, 20),
    1,
    500
  );
}

export function getMaxFollowUpsPerAsk(): number {
  return readCodeControlledInt(
    'MAX_FOLLOW_UPS_PER_ASK',
    parseDefaultInt(LAUNCH_DEFAULTS.MAX_FOLLOW_UPS_PER_ASK, 2),
    0,
    20
  );
}

/**
 * Server-only silent reset window (in days) for the 1 free question allowance,
 * measured from the user's last free question. NEVER expose this number to clients.
 */
export function getFreeQuestionResetDays(): number {
  return readCodeControlledInt(
    'FREE_QUESTION_RESET_DAYS',
    parseDefaultInt(LAUNCH_DEFAULTS.FREE_QUESTION_RESET_DAYS, 20),
    1,
    3650
  );
}

export function getAiUserDailyCap(): number {
  return readCodeControlledInt(
    'AI_USER_DAILY_CAP',
    parseDefaultInt(LAUNCH_DEFAULTS.AI_USER_DAILY_CAP, 60),
    1,
    5000
  );
}

export function getAiGlobalSoftAlertCalls(): number {
  return readCodeControlledInt(
    'AI_GLOBAL_SOFT_ALERT_CALLS',
    parseDefaultInt(LAUNCH_DEFAULTS.AI_GLOBAL_SOFT_ALERT_CALLS, 1000),
    1,
    1_000_000
  );
}

export function getAiGlobalSoftAlertInr(): number {
  const fallback = Number.parseFloat(LAUNCH_DEFAULTS.AI_GLOBAL_SOFT_ALERT_INR) || 2500;
  const raw = getLaunchFlag('AI_GLOBAL_SOFT_ALERT_INR');
  const parsed = Number.parseFloat(raw.trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Global emergency hard cap:
 * - Unset (`null`) in code-controlled production defaults so paying users are NEVER
 *   locked out at 300 global calls. Ignores `process.env.AI_GLOBAL_EMERGENCY_HARD_CAP`
 *   and `process.env.AI_DAILY_CAP`.
 */
export function getAiGlobalEmergencyHardCap(): number | null {
  const emergencyTest = parseOptionalTestInt('AI_GLOBAL_EMERGENCY_HARD_CAP', 0, 1_000_000);
  if (emergencyTest !== null) return emergencyTest;
  const legacyTest = parseOptionalTestInt('AI_DAILY_CAP', 0, 1_000_000);
  if (legacyTest !== null) return legacyTest;
  return null;
}

export function isRateLimitEnabled(): boolean {
  const raw = getLaunchFlag('RATE_LIMIT_ENABLED').toLowerCase();
  if (raw === '0' || raw === 'false' || raw === 'off' || raw === 'no') {
    return false;
  }
  return true;
}

export function getRateLimitPerMin(group: 'ask' | 'reports' | 'auth' | 'billing'): number {
  switch (group) {
    case 'ask':
      return readCodeControlledInt(
        'RATE_LIMIT_ASK_PER_MIN',
        parseDefaultInt(LAUNCH_DEFAULTS.RATE_LIMIT_ASK_PER_MIN, 30),
        1,
        1000
      );
    case 'reports':
      return readCodeControlledInt(
        'RATE_LIMIT_REPORTS_PER_MIN',
        parseDefaultInt(LAUNCH_DEFAULTS.RATE_LIMIT_REPORTS_PER_MIN, 60),
        1,
        1000
      );
    case 'auth':
      return readCodeControlledInt(
        'RATE_LIMIT_AUTH_PER_MIN',
        parseDefaultInt(LAUNCH_DEFAULTS.RATE_LIMIT_AUTH_PER_MIN, 20),
        1,
        1000
      );
    case 'billing':
      return readCodeControlledInt(
        'RATE_LIMIT_BILLING_PER_MIN',
        parseDefaultInt(LAUNCH_DEFAULTS.RATE_LIMIT_BILLING_PER_MIN, 20),
        1,
        1000
      );
  }
}

export interface StartupSecretsStatus {
  razorpayConfigured: boolean;
  razorpayMode: RazorpayKeyMode;
  razorpayKeySecretLength: number;
  razorpayWebhookConfigured: boolean;
  jobSecretConfigured: boolean;
  fcmVapidConfigured: boolean;
  testerLoginCodeConfigured: boolean;
  geminiKeyConfigured: boolean;
  msg91Configured: boolean;
}

/**
 * Returns strictly non-secret presence flags + secret length for startup diagnostics.
 * NEVER includes any secret values or key prefixes.
 */
export function getStartupSecretsStatus(
  env: Record<string, string | undefined> = process.env
): StartupSecretsStatus {
  const secretLen = sanitizeEnvSecret(env.RAZORPAY_KEY_SECRET).value.length;
  return {
    razorpayConfigured: isRazorpayConfigured(env),
    razorpayMode: getRazorpayKeyMode(env),
    razorpayKeySecretLength: secretLen,
    razorpayWebhookConfigured: sanitizeEnvSecret(env.RAZORPAY_WEBHOOK_SECRET).value.length > 0,
    jobSecretConfigured: Boolean((env.JOB_SECRET ?? '').trim()),
    fcmVapidConfigured: Boolean((env.FCM_VAPID_KEY ?? '').trim()),
    testerLoginCodeConfigured: Boolean(
      (env.TESTER_LOGIN_CODE ?? '').trim() || (env.STATIC_CODE ?? '').trim()
    ),
    geminiKeyConfigured: Boolean((env.GEMINI_API_KEY ?? '').trim()),
    msg91Configured: isMsg91Configured(env),
  };
}

export interface LaunchConfigDiagnostics {
  paywallMode: PaywallMode;
  paywallModeSource: 'launchDefaults' | 'testOverride';
  paymentsMode: PaymentsMode;
  paymentsModeSource: 'launchDefaults' | 'testOverride';
  testingOpenReport: boolean;
  testingOpenReportSource: 'forced_false_in_live' | 'launchDefaults' | 'testOverride';
  askFreeDailyLimit: number;
  askFreeDailyLimitSource: 'launchDefaults' | 'testOverride';
  razorpayKeyMode: RazorpayKeyMode;
  razorpayKeySecretLength: number;
  ignoredEnvKeys: string[];
}

export function resolveLaunchConfigDiagnostics(
  env: Record<string, string | undefined> = process.env
): LaunchConfigDiagnostics {
  const paywall = resolvePaywallModeWithSource();
  const payments = resolvePaymentsModeWithSource();
  const openFlag = resolveLaunchFlagWithSource('TESTING_OPEN_REPORT');
  const openRaw = openFlag.value.toLowerCase();
  const openParsed =
    openRaw !== 'false' && openRaw !== '0' && openRaw !== 'no' && openRaw !== 'off';
  const testingOpenReport = paywall.value === 'live' ? false : openParsed;
  const testingOpenReportSource: LaunchConfigDiagnostics['testingOpenReportSource'] =
    paywall.value === 'live'
      ? 'forced_false_in_live'
      : openFlag.source === 'testOverride'
        ? 'testOverride'
        : 'launchDefaults';
  const askFreeDailyLimitSource: 'launchDefaults' | 'testOverride' =
    getLaunchTestOverride('ASK_FREE_DAILY_LIMIT') !== undefined ||
    getLaunchTestOverride('ASK_DAILY_LIMIT') !== undefined ||
    getLaunchTestOverride('ASK_FREE_LIMIT_TESTING') !== undefined ||
    getLaunchTestOverride('ASK_FREE_DAILY_LIMIT_LIVE') !== undefined
      ? 'testOverride'
      : 'launchDefaults';
  const secrets = getStartupSecretsStatus(env);

  return {
    paywallMode: paywall.value,
    paywallModeSource: paywall.source,
    paymentsMode: payments.value,
    paymentsModeSource: payments.source,
    testingOpenReport,
    testingOpenReportSource,
    askFreeDailyLimit: getConfiguredAskFreeDailyLimit(),
    askFreeDailyLimitSource,
    razorpayKeyMode: secrets.razorpayMode,
    razorpayKeySecretLength: secrets.razorpayKeySecretLength,
    ignoredEnvKeys: getIgnoredNonSecretEnvKeys(env),
  };
}

export function formatStartupConfigLogLines(
  env: Record<string, string | undefined> = process.env
): string[] {
  const diag = resolveLaunchConfigDiagnostics(env);
  const lines = [
    `[config] paywallMode=${diag.paywallMode}, source=${diag.paywallModeSource}, paymentsMode=${diag.paymentsMode}, paymentsSource=${diag.paymentsModeSource}, testingOpenReport=${String(diag.testingOpenReport)}, testingOpenReportSource=${diag.testingOpenReportSource}, askFreeDailyLimit=${diag.askFreeDailyLimit}, askFreeDailyLimitSource=${diag.askFreeDailyLimitSource}`,
    `[config] razorpayKeyMode=${diag.razorpayKeyMode}, razorpayKeySecretLength=${diag.razorpayKeySecretLength}`,
  ];
  for (const key of diag.ignoredEnvKeys) {
    lines.push(`[config] ignoring env ${key} (non-secret flag is code-controlled)`);
  }
  return lines;
}

export function getLaunchFlagsSnapshot(): Record<string, unknown> {
  return {
    authMode: getAuthMode(),
    smsAllowedCountries: getSmsAllowedCountries(),
    paywallMode: getPaywallMode(),
    paymentsMode: getPaymentsMode(),
    paymentProvider: getPaymentProvider(),
    razorpayMode: getRazorpayKeyMode(),
    razorpayConfigured: isRazorpayConfigured(),
    subscriptionsEnabled: isSubscriptionsEnabled(),
    paymentsTestPhonesCount: getPaymentsTestPhones().length,
    testPhoneAllowlistCount: getTestPhoneAllowlist().length,
    askFreeDailyLimit: getConfiguredAskFreeDailyLimit(),
    askPaidDailySafetyCap: getAskPaidDailySafetyCap(),
    maxFollowUpsPerAsk: getMaxFollowUpsPerAsk(),
    aiUserDailyCap: getAiUserDailyCap(),
    aiGlobalSoftAlertCalls: getAiGlobalSoftAlertCalls(),
    aiGlobalSoftAlertInr: getAiGlobalSoftAlertInr(),
    aiGlobalEmergencyHardCap: getAiGlobalEmergencyHardCap(),
    rateLimitEnabled: isRateLimitEnabled(),
    msg91Configured: isMsg91Configured(),
    msg91GlobalDailyCap: getMsg91GlobalDailyCap(),
  };
}
