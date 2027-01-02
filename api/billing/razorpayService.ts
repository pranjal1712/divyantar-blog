import crypto from 'crypto';
import type {CallBookingDraft, CallRequestRecord} from '../../src/types/ops.ts';
import type {BillingItemKey, UserBillingState} from '../../src/types/v2BuildB.ts';
import {
  createOrGetCallRequestForVerifiedPayment,
  validateCallBookingDraft,
} from '../calls/service.ts';
import {
  getPaymentProvider,
  getPaymentsMode,
  getPaywallMode,
  getRazorpayKeyMode,
  isPhoneInPaymentsTestPhones,
  sanitizeEnvSecret,
  type RazorpayKeyMode,
} from '../config/launchFlags.ts';
import {getIstDateString} from '../daily/ist.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {reportServerError} from '../observability/errorReporting.ts';
import {
  hydrateBillingDoc,
  invalidateUserBillingCache,
  sanitizeBillingStateForClient,
  setUserBillingCache,
} from './service.ts';
import {
  handleRazorpaySubscriptionWebhookEvent,
  type RazorpayApiSubscriptionEntity,
} from './razorpaySubscriptions.ts';
import {
  buildMetaPurchaseEventId,
  sendMetaCapiConversionEvent,
} from './metaCapi.ts';

export interface OrderAttribution {
  landingPath?: string;
  referrerDomain?: string;
  fbclid?: string;
  gclid?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
}

export function sanitizeOrderAttribution(raw?: unknown): OrderAttribution | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const src = raw as Record<string, unknown>;
  const cleanToken = (val: unknown, maxLen: number): string | undefined => {
    if (typeof val !== 'string') return undefined;
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    if (/\S+@\S+\.\S+/.test(trimmed) || /\+?\d[\d\s-]{8,}/.test(trimmed)) return undefined;
    const cleaned = trimmed.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, maxLen);
    return cleaned || undefined;
  };
  const landingPath =
    typeof src.landingPath === 'string' && src.landingPath.trim()
      ? (() => {
          const stripped = src.landingPath
            .split('?')[0]
            .split('#')[0]
            .trim()
            .replace(/\/{2,}/g, '/')
            .replace(/[^a-zA-Z0-9/_-]/g, '')
            .replace(/\/+$/, '');
          if (!stripped) return '/';
          return (stripped.startsWith('/') ? stripped : `/${stripped}`).slice(0, 100);
        })()
      : undefined;
  const referrerDomain =
    typeof src.referrerDomain === 'string' && src.referrerDomain.trim()
      ? src.referrerDomain
          .trim()
          .toLowerCase()
          .replace(/^www\./, '')
          .replace(/[^a-z0-9.-]/g, '')
          .slice(0, 80) || undefined
      : undefined;
  const fbclid = cleanToken(src.fbclid, 120);
  const gclid = cleanToken(src.gclid, 120);
  const utmSource = cleanToken(src.utmSource ?? src.utm_source, 80);
  const utmMedium = cleanToken(src.utmMedium ?? src.utm_medium, 80);
  const utmCampaign = cleanToken(src.utmCampaign ?? src.utm_campaign, 100);
  const utmContent = cleanToken(src.utmContent ?? src.utm_content, 100);
  const out: OrderAttribution = {
    ...(landingPath ? {landingPath} : {}),
    ...(referrerDomain ? {referrerDomain} : {}),
    ...(fbclid ? {fbclid} : {}),
    ...(gclid ? {gclid} : {}),
    ...(utmSource ? {utmSource} : {}),
    ...(utmMedium ? {utmMedium} : {}),
    ...(utmCampaign ? {utmCampaign} : {}),
    ...(utmContent ? {utmContent} : {}),
  };
  return Object.keys(out).length > 0 ? out : undefined;
}

export type RazorpayLaunchProductId =
  | 'pack_1'
  | 'pack_3'
  | 'pack_10'
  | 'report_yearly'
  | 'report_couple'
  | 'session_astrologer';

export type PurchaseProductId =
  | RazorpayLaunchProductId
  | 'sub_plus'
  | 'sub_family'
  | 'addon_extra_member';

export interface RazorpayLaunchProduct {
  productId: RazorpayLaunchProductId;
  title: string;
  description: string;
  amountInr: number;
  amountPaise: number;
  currency: 'INR';
  kind: 'pack' | 'report' | 'session';
  credits: number;
  reportType?: 'yearly' | 'couple';
}

/**
 * Single server-authoritative launch catalog for Razorpay one-time payments.
 * Client NEVER supplies an amount - only productId (plus optional personId/partnerId/callBookingDraft).
 */
export const RAZORPAY_LAUNCH_PRODUCTS: Record<RazorpayLaunchProductId, RazorpayLaunchProduct> = {
  pack_1: {
    productId: 'pack_1',
    title: '1 Question',
    description: 'Divyantar - 1 Question Credit',
    amountInr: 99,
    amountPaise: 9900,
    currency: 'INR',
    kind: 'pack',
    credits: 1,
  },
  pack_3: {
    productId: 'pack_3',
    title: '3 Questions Pack',
    description: 'Divyantar - 3 Questions Pack',
    amountInr: 199,
    amountPaise: 19900,
    currency: 'INR',
    kind: 'pack',
    credits: 3,
  },
  pack_10: {
    productId: 'pack_10',
    title: '10 Questions Pack',
    description: 'Divyantar - 10 Questions Pack',
    amountInr: 499,
    amountPaise: 49900,
    currency: 'INR',
    kind: 'pack',
    credits: 10,
  },
  report_yearly: {
    productId: 'report_yearly',
    title: 'Yearly Report',
    description: 'Divyantar - Full 12-Month Yearly Report',
    amountInr: 399,
    amountPaise: 39900,
    currency: 'INR',
    kind: 'report',
    credits: 0,
    reportType: 'yearly',
  },
  report_couple: {
    productId: 'report_couple',
    title: 'Couple Report',
    description: 'Divyantar - Full Couple Compatibility Report',
    amountInr: 499,
    amountPaise: 49900,
    currency: 'INR',
    kind: 'report',
    credits: 0,
    reportType: 'couple',
  },
  session_astrologer: {
    productId: 'session_astrologer',
    title: 'Astrologer Call (30 min)',
    description: 'Divyantar - 30-Minute Astrologer Call',
    amountInr: 1000,
    amountPaise: 100000,
    currency: 'INR',
    kind: 'session',
    credits: 0,
  },
};

export function isRazorpayLaunchProductId(val: unknown): val is RazorpayLaunchProductId {
  return typeof val === 'string' && Object.prototype.hasOwnProperty.call(RAZORPAY_LAUNCH_PRODUCTS, val);
}

export type PurchaseStatus = 'created' | 'paid' | 'failed' | 'refunded';

export interface PurchaseDoc {
  purchaseId: string;
  uid: string;
  productId: PurchaseProductId;
  productTitle: string;
  amountPaise: number;
  amountInr: number;
  currency: 'INR';
  status: PurchaseStatus;
  razorpayOrderId: string;
  razorpayPaymentId?: string | null;
  razorpayRefundId?: string | null;
  razorpaySubscriptionId?: string | null;
  kind?: 'one_time' | 'subscription';
  mode: 'test' | 'live';
  personId?: string;
  partnerId?: string;
  callBookingDraft?: CallBookingDraft;
  callRequestId?: string | null;
  grantedCredits?: number;
  grantSource?: 'verify' | 'webhook';
  attribution?: OrderAttribution;
  metaEventId?: string | null;
  metaCapiSentAt?: string | null;
  failureReason?: string;
  partialCreditShortfall?: number;
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
  refundedAt?: string;
}

export interface RazorpayOrderCreateResult {
  orderId: string;
  keyId: string;
  amount: number;
  currency: 'INR';
  name: string;
  description: string;
  prefill: {contact: string};
  purchaseId: string;
  mode: 'test' | 'live';
}

export interface RazorpayApiOrderResponse {
  id: string;
  amount: number;
  currency: string;
  receipt?: string;
  status?: string;
}

export interface RazorpayApiPaymentResponse {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
}

export interface RazorpayApiClient {
  createOrder(params: {
    amount: number;
    currency: 'INR';
    receipt: string;
    notes: Record<string, string>;
  }): Promise<RazorpayApiOrderResponse>;
  fetchPayment(paymentId: string): Promise<RazorpayApiPaymentResponse>;
  fetchOrder?(orderId: string): Promise<RazorpayApiOrderResponse>;
}

export class RazorpayHttpError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

let customRazorpayClientForTests: RazorpayApiClient | null = null;
let customRazorpayFetchForTests: typeof fetch | null = null;

export function setRazorpayApiClientForTests(client: RazorpayApiClient | null): void {
  customRazorpayClientForTests = client;
}

export function setRazorpayFetchForTests(fetchFn: typeof fetch | null): void {
  customRazorpayFetchForTests = fetchFn;
}

export function clearRazorpayStateForTests(): void {
  customRazorpayClientForTests = null;
  customRazorpayFetchForTests = null;
}

export interface RazorpayCredentialsDiagnostics {
  keyMode: RazorpayKeyMode;
  keyIdPrefix: string;
  keyIdLooksValid: boolean;
  secretPresent: boolean;
  secretLength: number;
  keyIdHadWhitespaceOrQuotes: boolean;
  secretHadWhitespaceOrQuotes: boolean;
}

function readRazorpayCredentialsInternal(): {
  keyId: string;
  keySecret: string;
  mode: RazorpayKeyMode;
  diagnostics: RazorpayCredentialsDiagnostics;
} {
  const keyIdInfo = sanitizeEnvSecret(process.env.RAZORPAY_KEY_ID);
  const secretInfo = sanitizeEnvSecret(process.env.RAZORPAY_KEY_SECRET);
  const keyId = keyIdInfo.value;
  const keySecret = secretInfo.value;
  const mode = getRazorpayKeyMode();
  const keyIdLooksValid = /^(rzp_test_|rzp_live_)[A-Za-z0-9]{10,}$/.test(keyId);
  return {
    keyId,
    keySecret,
    mode,
    diagnostics: {
      keyMode: mode,
      keyIdPrefix: keyId.slice(0, 9),
      keyIdLooksValid,
      secretPresent: keySecret.length > 0,
      secretLength: keySecret.length,
      keyIdHadWhitespaceOrQuotes: keyIdInfo.hadWhitespaceOrQuotes,
      secretHadWhitespaceOrQuotes: secretInfo.hadWhitespaceOrQuotes,
    },
  };
}

export function getRazorpayCredentials(): {
  keyId: string;
  keySecret: string;
  mode: RazorpayKeyMode;
} {
  const {keyId, keySecret, mode} = readRazorpayCredentialsInternal();
  return {keyId, keySecret, mode};
}

function getRazorpayWebhookSecret(): string {
  return sanitizeEnvSecret(process.env.RAZORPAY_WEBHOOK_SECRET).value;
}

export interface RazorpayParsedError {
  code: string | null;
  description: string | null;
  field: string | null;
  reason: string | null;
}

export function parseRazorpayErrorBody(rawBody: string): RazorpayParsedError {
  const trimmed = (rawBody ?? '').trim();
  if (!trimmed) {
    return {code: null, description: null, field: null, reason: null};
  }
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: {
        code?: unknown;
        description?: unknown;
        field?: unknown;
        reason?: unknown;
      };
    };
    const err = parsed?.error;
    if (err && typeof err === 'object') {
      return {
        code: typeof err.code === 'string' && err.code.trim() ? err.code.trim().slice(0, 80) : null,
        description:
          typeof err.description === 'string' && err.description.trim()
            ? err.description.trim().slice(0, 300)
            : null,
        field: typeof err.field === 'string' && err.field.trim() ? err.field.trim().slice(0, 80) : null,
        reason:
          typeof err.reason === 'string' && err.reason.trim() ? err.reason.trim().slice(0, 120) : null,
      };
    }
  } catch {
    // Non-JSON response (e.g. HTML gateway page)
  }
  return {
    code: 'NON_JSON_RESPONSE',
    description: trimmed.replace(/\s+/g, ' ').slice(0, 200),
    field: null,
    reason: null,
  };
}

export interface SanitizedRazorpayOrderPayload {
  amount: number;
  currency: 'INR';
  receipt: string;
  notes: Record<string, string>;
}

/**
 * Validates and sanitizes the Razorpay POST /v1/orders request body:
 * - amount: strict positive integer in paise (>= 100)
 * - currency: 'INR'
 * - receipt: non-empty string <= 40 characters
 * - notes: max 15 keys, every value coerced to string <= 256 characters
 */
export function buildSanitizedRazorpayOrderPayload(params: {
  amount: number;
  currency: 'INR';
  receipt: string;
  notes?: Record<string, unknown>;
}): SanitizedRazorpayOrderPayload {
  const rawAmount = params.amount;
  if (
    typeof rawAmount !== 'number' ||
    !Number.isFinite(rawAmount) ||
    !Number.isInteger(rawAmount) ||
    rawAmount < 100
  ) {
    throw new RazorpayHttpError(
      500,
      'RAZORPAY_INVALID_AMOUNT',
      'Payment service configuration error'
    );
  }
  const cleanReceipt = String(params.receipt ?? '')
    .trim()
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .slice(0, 40);
  if (!cleanReceipt) {
    throw new RazorpayHttpError(
      500,
      'RAZORPAY_INVALID_RECEIPT',
      'Payment service configuration error'
    );
  }

  const sanitizedNotes: Record<string, string> = {};
  if (params.notes && typeof params.notes === 'object') {
    for (const [rawKey, rawVal] of Object.entries(params.notes)) {
      if (Object.keys(sanitizedNotes).length >= 15) break;
      const key = String(rawKey).trim().slice(0, 64);
      if (!key || rawVal === undefined || rawVal === null) continue;
      const val = String(rawVal).trim().slice(0, 256);
      if (!val) continue;
      sanitizedNotes[key] = val;
    }
  }

  return {
    amount: rawAmount,
    currency: 'INR',
    receipt: cleanReceipt,
    notes: sanitizedNotes,
  };
}

function classifyRazorpayRejection(
  httpStatus: number | null,
  parsed: RazorpayParsedError
): {code: string; clientMessage: string} {
  const isConfigRejection =
    httpStatus === 400 ||
    httpStatus === 401 ||
    httpStatus === 403 ||
    parsed.code === 'BAD_REQUEST_ERROR' ||
    parsed.code === 'AUTHENTICATION_ERROR';
  if (isConfigRejection) {
    return {
      code: 'RAZORPAY_CONFIG_ERROR',
      clientMessage: 'Payment service configuration error',
    };
  }
  return {
    code: 'RAZORPAY_UNAVAILABLE',
    clientMessage: 'Payment service unavailable',
  };
}

async function recordRazorpayApiFailure(params: {
  operation: 'order' | 'verify' | 'refund';
  route: string;
  httpStatus: number | null;
  error: RazorpayParsedError;
  keyMode: RazorpayKeyMode;
  keyIdPrefix: string;
  uid?: string | null;
}): Promise<void> {
  const safePrefix = params.keyIdPrefix.slice(0, 9);
  const tag =
    params.operation === 'order'
      ? '[razorpay][order_error]'
      : params.operation === 'verify'
        ? '[razorpay][verify_error]'
        : '[razorpay][refund_error]';

  const structuredPayload = {
    httpStatus: params.httpStatus,
    error: {
      code: params.error.code,
      description: params.error.description,
      field: params.error.field,
      reason: params.error.reason,
    },
    keyMode: params.keyMode,
    keyIdPrefix: safePrefix,
  };

  const logLine = `${tag} ${JSON.stringify(structuredPayload)}`;
  console.error(logLine);

  const now = new Date();
  const errorDocId = `rzp_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  try {
    await getAdminDb()
      .collection('errorLogs')
      .doc(errorDocId)
      .set({
        id: errorDocId,
        source: 'server',
        dateIst: getIstDateString(now),
        name: `Razorpay_${params.operation}_error`,
        message: logLine.slice(0, 400),
        route: params.route,
        statusCode: params.httpStatus ?? 502,
        razorpay: structuredPayload,
        createdAt: now.toISOString(),
      });
  } catch {
    // never break request flow on logging failure
  }

  try {
    reportServerError(new Error(logLine), {
      route: params.route,
      method: 'POST',
      statusCode: params.httpStatus ?? 502,
      uid: params.uid ?? null,
      source: 'server',
    });
  } catch {
    // ignore
  }
}

function getRazorpayFetch(): typeof fetch {
  return customRazorpayFetchForTests ?? fetch;
}

function getRazorpayApiClient(context?: {uid?: string | null}): RazorpayApiClient {
  if (customRazorpayClientForTests) {
    return customRazorpayClientForTests;
  }
  const {keyId, keySecret, mode, diagnostics} = readRazorpayCredentialsInternal();
  if (!keyId || !keySecret) {
    throw new RazorpayHttpError(
      503,
      'RAZORPAY_NOT_CONFIGURED',
      'Payment service configuration error'
    );
  }
  const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`, 'utf8').toString('base64')}`;
  const fetchFn = getRazorpayFetch();

  return {
    async createOrder(params) {
      const sanitizedPayload = buildSanitizedRazorpayOrderPayload(params);
      let response: Response;
      try {
        response = await fetchFn('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(sanitizedPayload),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (networkErr) {
        const parsed: RazorpayParsedError = {
          code: networkErr instanceof Error && networkErr.name ? networkErr.name : 'NETWORK_ERROR',
          description:
            networkErr instanceof Error ? networkErr.message.slice(0, 200) : 'Network failure',
          field: null,
          reason: 'network_or_timeout',
        };
        await recordRazorpayApiFailure({
          operation: 'order',
          route: '/api/billing/razorpay/order',
          httpStatus: null,
          error: parsed,
          keyMode: mode,
          keyIdPrefix: diagnostics.keyIdPrefix,
          uid: context?.uid,
        });
        throw new RazorpayHttpError(502, 'RAZORPAY_UNAVAILABLE', 'Payment service unavailable');
      }

      if (!response.ok) {
        const rawErr = await response.text().catch(() => '');
        const parsed = parseRazorpayErrorBody(rawErr);
        await recordRazorpayApiFailure({
          operation: 'order',
          route: '/api/billing/razorpay/order',
          httpStatus: response.status,
          error: parsed,
          keyMode: mode,
          keyIdPrefix: diagnostics.keyIdPrefix,
          uid: context?.uid,
        });
        const mapped = classifyRazorpayRejection(response.status, parsed);
        throw new RazorpayHttpError(502, mapped.code, mapped.clientMessage);
      }

      const data = (await response.json().catch(() => null)) as RazorpayApiOrderResponse | null;
      if (!data?.id) {
        await recordRazorpayApiFailure({
          operation: 'order',
          route: '/api/billing/razorpay/order',
          httpStatus: response.status,
          error: {
            code: 'INVALID_RESPONSE',
            description: 'Razorpay order response missing id',
            field: 'id',
            reason: 'invalid_response',
          },
          keyMode: mode,
          keyIdPrefix: diagnostics.keyIdPrefix,
          uid: context?.uid,
        });
        throw new RazorpayHttpError(502, 'RAZORPAY_UNAVAILABLE', 'Payment service unavailable');
      }
      return data;
    },
    async fetchPayment(paymentId) {
      const encodedId = encodeURIComponent(paymentId);
      let response: Response;
      try {
        response = await fetchFn(`https://api.razorpay.com/v1/payments/${encodedId}`, {
          method: 'GET',
          headers: {
            Authorization: authHeader,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(15_000),
        });
      } catch (networkErr) {
        const parsed: RazorpayParsedError = {
          code: networkErr instanceof Error && networkErr.name ? networkErr.name : 'NETWORK_ERROR',
          description:
            networkErr instanceof Error ? networkErr.message.slice(0, 200) : 'Network failure',
          field: null,
          reason: 'network_or_timeout',
        };
        await recordRazorpayApiFailure({
          operation: 'verify',
          route: '/api/billing/razorpay/verify',
          httpStatus: null,
          error: parsed,
          keyMode: mode,
          keyIdPrefix: diagnostics.keyIdPrefix,
          uid: context?.uid,
        });
        throw new RazorpayHttpError(502, 'RAZORPAY_UNAVAILABLE', 'Payment service unavailable');
      }

      if (!response.ok) {
        const rawErr = await response.text().catch(() => '');
        const parsed = parseRazorpayErrorBody(rawErr);
        await recordRazorpayApiFailure({
          operation: 'verify',
          route: '/api/billing/razorpay/verify',
          httpStatus: response.status,
          error: parsed,
          keyMode: mode,
          keyIdPrefix: diagnostics.keyIdPrefix,
          uid: context?.uid,
        });
        const mapped = classifyRazorpayRejection(response.status, parsed);
        throw new RazorpayHttpError(502, mapped.code, mapped.clientMessage);
      }
      return (await response.json()) as RazorpayApiPaymentResponse;
    },
    async fetchOrder(orderId) {
      const encodedId = encodeURIComponent(orderId);
      let response: Response;
      try {
        response = await fetchFn(`https://api.razorpay.com/v1/orders/${encodedId}`, {
          method: 'GET',
          headers: {
            Authorization: authHeader,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(15_000),
        });
      } catch (networkErr) {
        const parsed: RazorpayParsedError = {
          code: networkErr instanceof Error && networkErr.name ? networkErr.name : 'NETWORK_ERROR',
          description:
            networkErr instanceof Error ? networkErr.message.slice(0, 200) : 'Network failure',
          field: null,
          reason: 'network_or_timeout',
        };
        await recordRazorpayApiFailure({
          operation: 'verify',
          route: '/api/billing/razorpay/verify',
          httpStatus: null,
          error: parsed,
          keyMode: mode,
          keyIdPrefix: diagnostics.keyIdPrefix,
          uid: context?.uid,
        });
        throw new RazorpayHttpError(502, 'RAZORPAY_UNAVAILABLE', 'Payment service unavailable');
      }

      if (!response.ok) {
        const rawErr = await response.text().catch(() => '');
        const parsed = parseRazorpayErrorBody(rawErr);
        await recordRazorpayApiFailure({
          operation: 'verify',
          route: '/api/billing/razorpay/verify',
          httpStatus: response.status,
          error: parsed,
          keyMode: mode,
          keyIdPrefix: diagnostics.keyIdPrefix,
          uid: context?.uid,
        });
        const mapped = classifyRazorpayRejection(response.status, parsed);
        throw new RazorpayHttpError(502, mapped.code, mapped.clientMessage);
      }
      return (await response.json()) as RazorpayApiOrderResponse;
    },
  };
}

export interface RazorpaySelfTestResult {
  ok: boolean;
  httpStatus: number | null;
  errorCode: string | null;
  errorDescription: string | null;
  keyMode: RazorpayKeyMode;
  keyIdLooksValid: boolean;
  secretPresent: boolean;
  secretLength: number;
  keyIdHadWhitespaceOrQuotes: boolean;
  secretHadWhitespaceOrQuotes: boolean;
}

/**
 * Admin-only diagnostic probe: calls Razorpay GET /v1/orders?count=1 using
 * sanitized server credentials and returns strictly non-secret diagnostics.
 */
export async function runRazorpaySelfTest(): Promise<RazorpaySelfTestResult> {
  const {keyId, keySecret, mode, diagnostics} = readRazorpayCredentialsInternal();
  const base: Omit<RazorpaySelfTestResult, 'ok' | 'httpStatus' | 'errorCode' | 'errorDescription'> = {
    keyMode: mode,
    keyIdLooksValid: diagnostics.keyIdLooksValid,
    secretPresent: diagnostics.secretPresent,
    secretLength: diagnostics.secretLength,
    keyIdHadWhitespaceOrQuotes: diagnostics.keyIdHadWhitespaceOrQuotes,
    secretHadWhitespaceOrQuotes: diagnostics.secretHadWhitespaceOrQuotes,
  };

  if (!keyId || !keySecret) {
    return {
      ok: false,
      httpStatus: null,
      errorCode: 'RAZORPAY_NOT_CONFIGURED',
      errorDescription: !keyId && !keySecret
        ? 'RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are missing'
        : !keyId
          ? 'RAZORPAY_KEY_ID is missing'
          : 'RAZORPAY_KEY_SECRET is missing',
      ...base,
    };
  }

  const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`, 'utf8').toString('base64')}`;
  const fetchFn = getRazorpayFetch();

  try {
    const response = await fetchFn('https://api.razorpay.com/v1/orders?count=1', {
      method: 'GET',
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (response.ok) {
      return {
        ok: true,
        httpStatus: response.status,
        errorCode: null,
        errorDescription: null,
        ...base,
      };
    }

    const rawErr = await response.text().catch(() => '');
    const parsed = parseRazorpayErrorBody(rawErr);
    await recordRazorpayApiFailure({
      operation: 'order',
      route: '/api/billing/razorpay/selftest',
      httpStatus: response.status,
      error: parsed,
      keyMode: mode,
      keyIdPrefix: diagnostics.keyIdPrefix,
    });
    return {
      ok: false,
      httpStatus: response.status,
      errorCode: parsed.code,
      errorDescription: parsed.description,
      ...base,
    };
  } catch (networkErr) {
    const description =
      networkErr instanceof Error ? networkErr.message.slice(0, 200) : 'Network error';
    const code =
      networkErr instanceof Error && networkErr.name ? networkErr.name : 'NETWORK_ERROR';
    await recordRazorpayApiFailure({
      operation: 'order',
      route: '/api/billing/razorpay/selftest',
      httpStatus: null,
      error: {code, description, field: null, reason: 'network_or_timeout'},
      keyMode: mode,
      keyIdPrefix: diagnostics.keyIdPrefix,
    });
    return {
      ok: false,
      httpStatus: null,
      errorCode: code,
      errorDescription: description,
      ...base,
    };
  }
}

/**
 * Initiates a Razorpay refund via REST API with identical structured failure logging
 * (used when server-initiated refunds are triggered).
 */
export async function createRazorpayRefundApiCall(params: {
  paymentId: string;
  amountPaise?: number;
  notes?: Record<string, string>;
  uid?: string | null;
}): Promise<{id: string; payment_id: string; amount: number; status: string}> {
  const {keyId, keySecret, mode, diagnostics} = readRazorpayCredentialsInternal();
  if (!keyId || !keySecret) {
    throw new RazorpayHttpError(
      503,
      'RAZORPAY_NOT_CONFIGURED',
      'Payment service configuration error'
    );
  }
  const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`, 'utf8').toString('base64')}`;
  const fetchFn = getRazorpayFetch();
  const encodedId = encodeURIComponent(params.paymentId.trim());
  const body: Record<string, unknown> = {};
  if (typeof params.amountPaise === 'number' && Number.isInteger(params.amountPaise) && params.amountPaise >= 100) {
    body.amount = params.amountPaise;
  }
  if (params.notes) {
    const cleanNotes: Record<string, string> = {};
    for (const [k, v] of Object.entries(params.notes)) {
      if (Object.keys(cleanNotes).length >= 15) break;
      const key = k.trim().slice(0, 64);
      const val = String(v).trim().slice(0, 256);
      if (key && val) cleanNotes[key] = val;
    }
    if (Object.keys(cleanNotes).length > 0) body.notes = cleanNotes;
  }

  let response: Response;
  try {
    response = await fetchFn(`https://api.razorpay.com/v1/payments/${encodedId}/refund`, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (networkErr) {
    const parsed: RazorpayParsedError = {
      code: networkErr instanceof Error && networkErr.name ? networkErr.name : 'NETWORK_ERROR',
      description:
        networkErr instanceof Error ? networkErr.message.slice(0, 200) : 'Network failure',
      field: null,
      reason: 'network_or_timeout',
    };
    await recordRazorpayApiFailure({
      operation: 'refund',
      route: '/api/billing/razorpay/refund',
      httpStatus: null,
      error: parsed,
      keyMode: mode,
      keyIdPrefix: diagnostics.keyIdPrefix,
      uid: params.uid,
    });
    throw new RazorpayHttpError(502, 'RAZORPAY_UNAVAILABLE', 'Payment service unavailable');
  }

  if (!response.ok) {
    const rawErr = await response.text().catch(() => '');
    const parsed = parseRazorpayErrorBody(rawErr);
    await recordRazorpayApiFailure({
      operation: 'refund',
      route: '/api/billing/razorpay/refund',
      httpStatus: response.status,
      error: parsed,
      keyMode: mode,
      keyIdPrefix: diagnostics.keyIdPrefix,
      uid: params.uid,
    });
    const mapped = classifyRazorpayRejection(response.status, parsed);
    throw new RazorpayHttpError(502, mapped.code, mapped.clientMessage);
  }

  return (await response.json()) as {id: string; payment_id: string; amount: number; status: string};
}

export function timingSafeHexEqual(expectedHex: string, providedHex: string): boolean {
  const a = expectedHex.trim().toLowerCase();
  const b = providedHex.trim().toLowerCase();
  if (!a || !b || a.length !== b.length || a.length % 2 !== 0) {
    return false;
  }
  if (!/^[0-9a-f]+$/.test(a) || !/^[0-9a-f]+$/.test(b)) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function addDaysIso(base: Date, days: number): string {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

function maxIsoDate(a: string | null | undefined, b: string): string {
  if (!a) return b;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isFinite(ta)) return b;
  return ta > tb ? a : b;
}

function pricingUnlockDocId(uid: string, reportType: 'yearly' | 'couple'): string {
  return `${uid}_report_${reportType}`;
}

export async function createRazorpayOrderForUser(params: {
  uid: string;
  phone?: string | null;
  isAdmin?: boolean;
  productId: unknown;
  personId?: string;
  partnerId?: string;
  callBookingDraft?: unknown;
  attribution?: OrderAttribution;
}): Promise<RazorpayOrderCreateResult> {
  if (!isRazorpayLaunchProductId(params.productId)) {
    throw new RazorpayHttpError(
      400,
      'INVALID_PRODUCT_ID',
      'This product is not available for one-time checkout.'
    );
  }

  let validatedCallDraft: CallBookingDraft | undefined;
  if (params.productId === 'session_astrologer') {
    if (!params.callBookingDraft || typeof params.callBookingDraft !== 'object') {
      throw new RazorpayHttpError(
        400,
        'CALL_BOOKING_DRAFT_REQUIRED',
        'Please choose preferred time windows and enter your question before paying.'
      );
    }
    try {
      const rawDraft = params.callBookingDraft as Record<string, unknown>;
      validatedCallDraft = validateCallBookingDraft({
        windows: rawDraft.windows,
        language: rawDraft.language,
        question: rawDraft.question,
        topic: rawDraft.topic,
        birthDetails: rawDraft.birthDetails,
        userName: rawDraft.userName,
        packId: rawDraft.packId,
      });
    } catch (err) {
      throw new RazorpayHttpError(
        400,
        'INVALID_CALL_BOOKING_DRAFT',
        err instanceof Error ? err.message : 'Please complete your call booking details first.'
      );
    }
  }

  if (getPaymentProvider() !== 'razorpay') {
    throw new RazorpayHttpError(
      403,
      'PAYMENT_PROVIDER_DISABLED',
      'Online payments are not enabled yet.'
    );
  }

  const {keyId, keySecret, mode} = getRazorpayCredentials();
  if (!keyId || !keySecret || mode === 'unconfigured') {
    console.warn(
      `[razorpay][config_missing] ${JSON.stringify({
        operation: 'order',
        checkoutDisabled: true,
        keyMode: mode,
        keyIdPresent: Boolean(keyId),
        secretPresent: Boolean(keySecret),
      })}`
    );
    throw new RazorpayHttpError(
      503,
      'RAZORPAY_NOT_CONFIGURED',
      'Online checkout is temporarily unavailable.'
    );
  }

  if (mode === 'test') {
    if (getPaywallMode() === 'live') {
      if (!params.isAdmin) {
        console.error(
          `[razorpay][mode_mismatch] ${JSON.stringify({
            operation: 'order',
            keyMode: mode,
            keyIdPrefix: keyId.slice(0, 9),
            paywallMode: getPaywallMode(),
            paymentsMode: getPaymentsMode(),
            uid: params.uid,
          })}`
        );
        reportServerError(
          new Error(
            `RAZORPAY_TEST_LIVE_MISMATCH: test key (${keyId.slice(0, 9)}) configured while PAYWALL_MODE=live`
          ),
          {
            route: '/api/billing/razorpay/order',
            method: 'POST',
            statusCode: 403,
            uid: params.uid,
            source: 'server',
          }
        );
        throw new RazorpayHttpError(
          403,
          'RAZORPAY_TEST_LIVE_MISMATCH',
          'Online checkout is temporarily unavailable due to a payment configuration mismatch.'
        );
      }
    } else {
      const allowed = Boolean(params.isAdmin) || isPhoneInPaymentsTestPhones(params.phone);
      if (!allowed) {
        throw new RazorpayHttpError(
          403,
          'RAZORPAY_TEST_MODE_RESTRICTED',
          'Test checkout is restricted to authorized test accounts.'
        );
      }
    }
  } else if (mode === 'live' && (getPaywallMode() !== 'live' || getPaymentsMode() !== 'live')) {
    throw new RazorpayHttpError(
      403,
      'RAZORPAY_LIVE_PAYWALL_INACTIVE',
      'Live checkout is not enabled while beta or test payments mode is active.'
    );
  }

  const product = RAZORPAY_LAUNCH_PRODUCTS[params.productId];
  const purchaseId = `pur_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const nowIso = new Date().toISOString();

  const rawNotes: Record<string, string> = {
    uid: params.uid,
    productId: product.productId,
    purchaseId,
  };
  const cleanPersonId = params.personId?.trim().slice(0, 80);
  const cleanPartnerId = params.partnerId?.trim().slice(0, 80);
  if (cleanPersonId) rawNotes.personId = cleanPersonId;
  if (cleanPartnerId) rawNotes.partnerId = cleanPartnerId;

  const orderPayload = buildSanitizedRazorpayOrderPayload({
    amount: product.amountPaise,
    currency: 'INR',
    receipt: purchaseId,
    notes: rawNotes,
  });

  const client = getRazorpayApiClient({uid: params.uid});
  const rzOrder = await client.createOrder(orderPayload);

  const cleanAttribution = sanitizeOrderAttribution(params.attribution);
  const purchaseDoc: PurchaseDoc = {
    purchaseId,
    uid: params.uid,
    productId: product.productId,
    productTitle: product.title,
    amountPaise: product.amountPaise,
    amountInr: product.amountInr,
    currency: 'INR',
    status: 'created',
    razorpayOrderId: rzOrder.id,
    mode,
    ...(cleanPersonId ? {personId: cleanPersonId} : {}),
    ...(cleanPartnerId ? {partnerId: cleanPartnerId} : {}),
    ...(validatedCallDraft ? {callBookingDraft: validatedCallDraft} : {}),
    ...(cleanAttribution ? {attribution: cleanAttribution} : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const db = getAdminDb();
  await db.collection('purchases').doc(purchaseId).set(purchaseDoc);

  return {
    orderId: rzOrder.id,
    keyId,
    amount: product.amountPaise,
    currency: 'INR',
    name: 'Divyantar',
    description: product.title,
    prefill: {contact: params.phone?.trim() || ''},
    purchaseId,
    mode,
  };
}

async function findPurchaseByRazorpayOrderId(razorpayOrderId: string): Promise<PurchaseDoc | null> {
  const db = getAdminDb();
  const snap = await db
    .collection('purchases')
    .where('razorpayOrderId', '==', razorpayOrderId)
    .limit(1)
    .get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  const data = doc.data() as PurchaseDoc;
  return {...data, purchaseId: data.purchaseId || doc.id};
}

async function findPurchaseByRazorpayPaymentId(
  razorpayPaymentId: string
): Promise<PurchaseDoc | null> {
  const db = getAdminDb();
  const snap = await db
    .collection('purchases')
    .where('razorpayPaymentId', '==', razorpayPaymentId)
    .limit(1)
    .get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  const data = doc.data() as PurchaseDoc;
  return {...data, purchaseId: data.purchaseId || doc.id};
}

/**
 * Atomically grants entitlement for a paid purchase in a Firestore transaction.
 * Idempotent: if the purchase is already 'paid' (e.g. webhook beat verify or replay),
 * returns immediately without double-granting credits or reports.
 */
export async function grantEntitlementForPurchaseTx(params: {
  purchaseId: string;
  razorpayPaymentId: string;
  source: 'verify' | 'webhook';
  now?: Date;
}): Promise<{alreadyPaid: boolean; purchase: PurchaseDoc; state: UserBillingState}> {
  const db = getAdminDb();
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const purchaseRef = db.collection('purchases').doc(params.purchaseId);

  const txResult = await db.runTransaction(async (tx) => {
    const pSnap = await tx.get(purchaseRef);
    if (!pSnap.exists) {
      throw new RazorpayHttpError(404, 'PURCHASE_NOT_FOUND', 'Purchase record not found.');
    }
    const purchase = pSnap.data() as PurchaseDoc;
    const planRef = db.collection('users').doc(purchase.uid).collection('planState').doc('current');
    const planSnap = await tx.get(planRef);
    const currentState = hydrateBillingDoc(
      purchase.uid,
      planSnap.exists ? (planSnap.data() as Partial<UserBillingState>) : {},
      now
    );

    if (purchase.status === 'paid') {
      return {alreadyPaid: true, purchase, state: currentState};
    }
    if (purchase.status === 'refunded') {
      return {alreadyPaid: true, purchase, state: currentState};
    }

    if (!isRazorpayLaunchProductId(purchase.productId)) {
      return {alreadyPaid: true, purchase, state: currentState};
    }
    const product = RAZORPAY_LAUNCH_PRODUCTS[purchase.productId];
    const nextState: UserBillingState = {
      ...currentState,
      unlockedReports: {...currentState.unlockedReports},
      purchasedReports: {...(currentState.purchasedReports ?? {})},
      bookings: [...currentState.bookings],
      purchases: [...currentState.purchases],
      hasPaidAny: true,
      updatedAt: nowIso,
    };

    if (product.kind === 'pack') {
      nextState.questionCredits = Math.max(0, currentState.questionCredits) + product.credits;
      nextState.creditsValidUntil = maxIsoDate(currentState.creditsValidUntil, addDaysIso(now, 90));
    } else if (product.reportType === 'yearly') {
      nextState.unlockedReports.yearly = true;
      nextState.purchasedReports = {...(nextState.purchasedReports ?? {}), yearly: true};
    } else if (product.reportType === 'couple') {
      nextState.unlockedReports.couple = true;
      nextState.purchasedReports = {...(nextState.purchasedReports ?? {}), couple: true};
    } else if (product.kind === 'session') {
      nextState.bookings = [
        {
          id: purchase.purchaseId,
          itemKey: purchase.productId as BillingItemKey,
          label: product.title,
          priceInr: product.amountInr,
          purchasedAt: nowIso,
        },
        ...nextState.bookings.filter((b) => b.id !== purchase.purchaseId),
      ].slice(0, 20);
    }

    nextState.purchases = [
      {
        id: purchase.purchaseId,
        itemKey: purchase.productId as BillingItemKey,
        label: product.title,
        priceInr: product.amountInr,
        purchasedAt: nowIso,
      },
      ...nextState.purchases.filter((p) => p.id !== purchase.purchaseId),
    ].slice(0, 40);

    const updatedPurchase: PurchaseDoc = {
      ...purchase,
      status: 'paid',
      razorpayPaymentId: params.razorpayPaymentId,
      grantedCredits: product.credits,
      grantSource: params.source,
      paidAt: nowIso,
      updatedAt: nowIso,
    };

    tx.set(purchaseRef, updatedPurchase);
    tx.set(planRef, nextState);

    if (product.kind === 'report' && product.reportType) {
      const unlockRef = db
        .collection('pricingUnlocks')
        .doc(pricingUnlockDocId(purchase.uid, product.reportType));
      tx.set(unlockRef, {
        uid: purchase.uid,
        planKey: `report_${product.reportType}`,
        productId: purchase.productId,
        purchaseId: purchase.purchaseId,
        razorpayPaymentId: params.razorpayPaymentId,
        priceInr: product.amountInr,
        unlockedAt: nowIso,
        simulated: false,
      });
    }

    return {alreadyPaid: false, purchase: updatedPurchase, state: nextState};
  });

  setUserBillingCache(txResult.purchase.uid, txResult.state);
  return {
    ...txResult,
    state: sanitizeBillingStateForClient(txResult.state),
  };
}

export async function verifyRazorpayPaymentForUser(params: {
  uid: string;
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
  clientUserAgent?: string | null;
}): Promise<{
  ok: true;
  alreadyGranted: boolean;
  purchase: PurchaseDoc;
  state: UserBillingState;
  callRequest?: CallRequestRecord | null;
  message: string;
  metaEventId: string;
}> {
  const orderId = params.razorpay_order_id.trim();
  const paymentId = params.razorpay_payment_id.trim();
  const signature = params.razorpay_signature.trim();
  if (!orderId || !paymentId || !signature) {
    throw new RazorpayHttpError(400, 'MISSING_VERIFY_FIELDS', 'Missing payment verification fields.');
  }

  const {keySecret, mode} = getRazorpayCredentials();
  if (!keySecret) {
    console.warn(
      `[razorpay][config_missing] ${JSON.stringify({
        operation: 'verify',
        checkoutDisabled: true,
        keyMode: mode,
        secretPresent: false,
      })}`
    );
    throw new RazorpayHttpError(503, 'RAZORPAY_NOT_CONFIGURED', 'Payment verification unavailable.');
  }

  const expectedSig = crypto
    .createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  if (!timingSafeHexEqual(expectedSig, signature)) {
    throw new RazorpayHttpError(400, 'INVALID_RAZORPAY_SIGNATURE', 'Invalid payment signature.');
  }

  const purchase = await findPurchaseByRazorpayOrderId(orderId);
  if (!purchase) {
    throw new RazorpayHttpError(404, 'PURCHASE_NOT_FOUND', 'Order not found.');
  }
  if (purchase.uid !== params.uid) {
    throw new RazorpayHttpError(403, 'PURCHASE_OWNERSHIP_MISMATCH', 'This order belongs to another account.');
  }

  const metaEventId = purchase.metaEventId || buildMetaPurchaseEventId(purchase.razorpayPaymentId || paymentId);

  if (purchase.status === 'paid') {
    const res = await grantEntitlementForPurchaseTx({
      purchaseId: purchase.purchaseId,
      razorpayPaymentId: purchase.razorpayPaymentId || paymentId,
      source: 'verify',
    });
    let callRequest: CallRequestRecord | null = null;
    if (res.purchase.productId === 'session_astrologer' && res.purchase.callBookingDraft) {
      const created = await createOrGetCallRequestForVerifiedPayment({
        uid: res.purchase.uid,
        purchaseId: res.purchase.purchaseId,
        razorpayOrderId: res.purchase.razorpayOrderId,
        razorpayPaymentId: res.purchase.razorpayPaymentId || paymentId,
        amountInr: res.purchase.amountInr,
        productKey: res.purchase.productId,
        callBookingDraft: res.purchase.callBookingDraft,
      });
      callRequest = created.callRequest;
      res.purchase.callRequestId = callRequest.id;
    }
    return {
      ok: true,
      alreadyGranted: true,
      purchase: res.purchase,
      state: res.state,
      ...(callRequest ? {callRequest} : {}),
      message:
        res.purchase.productId === 'session_astrologer'
          ? 'Payment received. Your astrologer call request is confirmed.'
          : `${purchase.productTitle} is already active on your account.`,
      metaEventId,
    };
  }

  // Server-to-server verification against Razorpay REST API
  const client = getRazorpayApiClient({uid: params.uid});
  const rzPayment = await client.fetchPayment(paymentId);
  if (rzPayment.order_id !== orderId) {
    throw new RazorpayHttpError(400, 'ORDER_ID_MISMATCH', 'Payment order mismatch.');
  }
  if (rzPayment.amount !== purchase.amountPaise || rzPayment.currency !== purchase.currency) {
    throw new RazorpayHttpError(400, 'PAYMENT_AMOUNT_MISMATCH', 'Payment amount mismatch.');
  }
  if (rzPayment.status !== 'captured' && rzPayment.status !== 'authorized') {
    throw new RazorpayHttpError(
      400,
      'PAYMENT_NOT_CAPTURED',
      `Payment is not completed (status: ${rzPayment.status}).`
    );
  }
  if (typeof client.fetchOrder === 'function') {
    const rzOrder = await client.fetchOrder(orderId);
    if (rzOrder.id !== orderId) {
      throw new RazorpayHttpError(400, 'ORDER_ID_MISMATCH', 'Payment order mismatch.');
    }
    if (rzOrder.amount !== purchase.amountPaise || rzOrder.currency !== purchase.currency) {
      throw new RazorpayHttpError(400, 'PAYMENT_AMOUNT_MISMATCH', 'Order amount mismatch.');
    }
    if (rzOrder.status && rzOrder.status !== 'paid' && rzPayment.status !== 'captured') {
      throw new RazorpayHttpError(
        400,
        'PAYMENT_NOT_CAPTURED',
        `Order is not paid yet (status: ${rzOrder.status}).`
      );
    }
  }

  const granted = await grantEntitlementForPurchaseTx({
    purchaseId: purchase.purchaseId,
    razorpayPaymentId: paymentId,
    source: 'verify',
  });

  let callRequest: CallRequestRecord | null = null;
  if (granted.purchase.productId === 'session_astrologer' && granted.purchase.callBookingDraft) {
    const created = await createOrGetCallRequestForVerifiedPayment({
      uid: granted.purchase.uid,
      purchaseId: granted.purchase.purchaseId,
      razorpayOrderId: granted.purchase.razorpayOrderId,
      razorpayPaymentId: granted.purchase.razorpayPaymentId || paymentId,
      amountInr: granted.purchase.amountInr,
      productKey: granted.purchase.productId,
      callBookingDraft: granted.purchase.callBookingDraft,
    });
    callRequest = created.callRequest;
    granted.purchase.callRequestId = callRequest.id;
  }

  if (!granted.purchase.metaCapiSentAt) {
    const capiRes = await sendMetaCapiConversionEvent({
      eventName: 'Purchase',
      eventId: metaEventId,
      valueInr: granted.purchase.amountInr,
      contentName: granted.purchase.productId,
      clientUserAgent: params.clientUserAgent,
    });
    if (capiRes.sent) {
      await getAdminDb()
        .collection('purchases')
        .doc(granted.purchase.purchaseId)
        .set({metaEventId, metaCapiSentAt: new Date().toISOString()}, {merge: true})
        .catch(() => {});
    }
  }

  const product =
    purchase.productId in RAZORPAY_LAUNCH_PRODUCTS
      ? RAZORPAY_LAUNCH_PRODUCTS[purchase.productId as RazorpayLaunchProductId]
      : undefined;
  const message =
    product?.kind === 'pack'
      ? `${product.credits} question credit${product.credits === 1 ? '' : 's'} added to your account.`
      : product?.kind === 'session'
        ? 'Payment received. Your astrologer call request is confirmed.'
        : `${product?.title ?? purchase.productTitle} unlocked.`;

  return {
    ok: true,
    alreadyGranted: granted.alreadyPaid,
    purchase: granted.purchase,
    state: granted.state,
    ...(callRequest ? {callRequest} : {}),
    message,
    metaEventId,
  };
}

interface RazorpayWebhookBody {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        error_description?: string;
        error_reason?: string;
      };
    };
    order?: {
      entity?: {
        id?: string;
        amount?: number;
        status?: string;
      };
    };
    refund?: {
      entity?: {
        id?: string;
        payment_id?: string;
        order_id?: string;
        amount?: number;
        status?: string;
      };
    };
    subscription?: {
      entity?: RazorpayApiSubscriptionEntity;
    };
  };
}

export async function processRazorpayWebhook(params: {
  rawBody: Buffer | string;
  signature: string | undefined;
  eventIdHeader?: string | undefined;
}): Promise<{ok: true; duplicate?: boolean; event: string; handled: string}> {
  const webhookSecret = getRazorpayWebhookSecret();
  if (!webhookSecret) {
    console.warn(
      `[razorpay][config_missing] ${JSON.stringify({
        operation: 'webhook',
        webhookDisabled: true,
        webhookSecretPresent: false,
      })}`
    );
    throw new RazorpayHttpError(503, 'WEBHOOK_SECRET_UNSET', 'Webhook secret not configured.');
  }

  const rawBuffer = Buffer.isBuffer(params.rawBody)
    ? params.rawBody
    : Buffer.from(params.rawBody, 'utf8');
  const providedSig = (params.signature ?? '').trim();
  const expectedSig = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBuffer)
    .digest('hex');

  if (!timingSafeHexEqual(expectedSig, providedSig)) {
    throw new RazorpayHttpError(400, 'INVALID_WEBHOOK_SIGNATURE', 'Invalid webhook signature.');
  }

  let parsed: RazorpayWebhookBody;
  try {
    parsed = JSON.parse(rawBuffer.toString('utf8')) as RazorpayWebhookBody;
  } catch {
    throw new RazorpayHttpError(400, 'INVALID_WEBHOOK_JSON', 'Invalid JSON payload.');
  }

  const event = typeof parsed.event === 'string' ? parsed.event.trim() : 'unknown';
  const eventId =
    (params.eventIdHeader && params.eventIdHeader.trim()) ||
    `wh_${crypto.createHash('sha256').update(rawBuffer).digest('hex').slice(0, 32)}`;

  const db = getAdminDb();
  const eventRef = db.collection('webhookEvents').doc(eventId);
  const nowIso = new Date().toISOString();

  // Atomic idempotency check on webhookEvents/{eventId}
  const isDuplicate = await db.runTransaction(async (tx) => {
    const snap = await tx.get(eventRef);
    if (snap.exists) {
      return true;
    }
    tx.set(eventRef, {
      eventId,
      event,
      receivedAt: nowIso,
      processedAt: null,
    });
    return false;
  });

  if (isDuplicate) {
    return {ok: true, duplicate: true, event, handled: 'duplicate_ignored'};
  }

  let handled = 'ignored';
  try {
    if (event === 'payment.captured' || event === 'order.paid') {
      const paymentEntity = parsed.payload?.payment?.entity;
      const orderEntity = parsed.payload?.order?.entity;
      const orderId = (paymentEntity?.order_id || orderEntity?.id || '').trim();
      const paymentId = (paymentEntity?.id || '').trim();
      if (orderId) {
        const purchase = await findPurchaseByRazorpayOrderId(orderId);
        if (purchase) {
          const reportedAmount = paymentEntity?.amount ?? orderEntity?.amount;
          if (typeof reportedAmount === 'number' && reportedAmount !== purchase.amountPaise) {
            reportServerError(
              new Error(`Webhook amount mismatch for purchase ${purchase.purchaseId} (${event})`),
              {
                source: 'server',
                route: '/api/billing/razorpay/webhook',
                method: 'POST',
                statusCode: 200,
                uid: purchase.uid,
              }
            );
            handled = 'amount_mismatch_logged';
          } else {
            const effectivePayId = paymentId || purchase.razorpayPaymentId || `wh_${orderId}`;
            const granted = await grantEntitlementForPurchaseTx({
              purchaseId: purchase.purchaseId,
              razorpayPaymentId: effectivePayId,
              source: 'webhook',
            });
            if (
              granted.purchase.productId === 'session_astrologer' &&
              granted.purchase.callBookingDraft
            ) {
              await createOrGetCallRequestForVerifiedPayment({
                uid: granted.purchase.uid,
                purchaseId: granted.purchase.purchaseId,
                razorpayOrderId: granted.purchase.razorpayOrderId,
                razorpayPaymentId: granted.purchase.razorpayPaymentId || effectivePayId,
                amountInr: granted.purchase.amountInr,
                productKey: granted.purchase.productId,
                callBookingDraft: granted.purchase.callBookingDraft,
              });
            }
            if (!granted.purchase.metaCapiSentAt) {
              const metaEventId =
                granted.purchase.metaEventId || buildMetaPurchaseEventId(effectivePayId);
              const capiRes = await sendMetaCapiConversionEvent({
                eventName: 'Purchase',
                eventId: metaEventId,
                valueInr: granted.purchase.amountInr,
                contentName: granted.purchase.productId,
              });
              if (capiRes.sent) {
                await db
                  .collection('purchases')
                  .doc(granted.purchase.purchaseId)
                  .set({metaEventId, metaCapiSentAt: new Date().toISOString()}, {merge: true})
                  .catch(() => {});
              }
            }
            handled = 'granted';
          }
        } else {
          handled = 'order_not_found';
        }
      }
    } else if (event === 'payment.failed') {
      const paymentEntity = parsed.payload?.payment?.entity;
      const orderId = (paymentEntity?.order_id || '').trim();
      if (orderId) {
        const purchase = await findPurchaseByRazorpayOrderId(orderId);
        if (purchase && purchase.status === 'created') {
          const failureReason =
            paymentEntity?.error_description || paymentEntity?.error_reason || 'Payment failed';
          await db.collection('purchases').doc(purchase.purchaseId).set(
            {
              status: 'failed',
              ...(paymentEntity?.id ? {razorpayPaymentId: paymentEntity.id} : {}),
              failureReason,
              updatedAt: nowIso,
            },
            {merge: true}
          );
          handled = 'marked_failed';
        }
      }
    } else if (event === 'refund.processed') {
      const refundEntity = parsed.payload?.refund?.entity;
      const paymentId = (refundEntity?.payment_id || '').trim();
      const orderId = (refundEntity?.order_id || '').trim();
      const refundId = (refundEntity?.id || '').trim();
      let purchase = paymentId ? await findPurchaseByRazorpayPaymentId(paymentId) : null;
      if (!purchase && orderId) {
        purchase = await findPurchaseByRazorpayOrderId(orderId);
      }
      if (purchase && isRazorpayLaunchProductId(purchase.productId)) {
        const now = new Date();
        const purchaseRef = db.collection('purchases').doc(purchase.purchaseId);
        const planRef = db.collection('users').doc(purchase.uid).collection('planState').doc('current');
        const product = RAZORPAY_LAUNCH_PRODUCTS[purchase.productId];

        let shortfallToLog = 0;
        let updatedBillingState: UserBillingState | null = null;

        // Check if another active paid purchase exists for the same report before re-locking
        let hasOtherPaidSameReport = false;
        if (product.kind === 'report') {
          const otherSnap = await db
            .collection('purchases')
            .where('uid', '==', purchase.uid)
            .where('productId', '==', purchase.productId)
            .where('status', '==', 'paid')
            .limit(5)
            .get();
          hasOtherPaidSameReport = otherSnap.docs.some((d) => d.id !== purchase!.purchaseId);
        }

        await db.runTransaction(async (tx) => {
          const pSnap = await tx.get(purchaseRef);
          if (!pSnap.exists) return;
          const freshPurchase = pSnap.data() as PurchaseDoc;
          if (freshPurchase.status === 'refunded') return;

          const planSnap = await tx.get(planRef);
          const currentState = hydrateBillingDoc(
            freshPurchase.uid,
            planSnap.exists ? (planSnap.data() as Partial<UserBillingState>) : {},
            now
          );
          const nextState: UserBillingState = {
            ...currentState,
            unlockedReports: {...currentState.unlockedReports},
            purchasedReports: {...(currentState.purchasedReports ?? {})},
            bookings: [...currentState.bookings],
            purchases: [...currentState.purchases],
            updatedAt: nowIso,
          };

          if (product.kind === 'pack') {
            const creditsToRevoke = freshPurchase.grantedCredits ?? product.credits;
            const available = Math.max(0, currentState.questionCredits);
            if (available < creditsToRevoke) {
              shortfallToLog = creditsToRevoke - available;
            }
            nextState.questionCredits = Math.max(0, available - creditsToRevoke);
          } else if (product.reportType === 'yearly' && !hasOtherPaidSameReport) {
            nextState.unlockedReports.yearly = false;
            nextState.purchasedReports = {...(nextState.purchasedReports ?? {}), yearly: false};
          } else if (product.reportType === 'couple' && !hasOtherPaidSameReport) {
            nextState.purchasedReports = {...(nextState.purchasedReports ?? {}), couple: false};
            if (currentState.activeSubscription !== 'family') {
              nextState.unlockedReports.couple = false;
            }
          }

          tx.set(
            purchaseRef,
            {
              status: 'refunded',
              ...(refundId ? {razorpayRefundId: refundId} : {}),
              refundedAt: nowIso,
              updatedAt: nowIso,
              ...(shortfallToLog > 0 ? {partialCreditShortfall: shortfallToLog} : {}),
            },
            {merge: true}
          );
          tx.set(planRef, nextState);

          if (product.kind === 'report' && product.reportType && !hasOtherPaidSameReport) {
            const unlockRef = db
              .collection('pricingUnlocks')
              .doc(pricingUnlockDocId(freshPurchase.uid, product.reportType));
            tx.delete(unlockRef);
          }

          updatedBillingState = nextState;
        });

        if (updatedBillingState) {
          setUserBillingCache(purchase.uid, updatedBillingState);
        } else {
          invalidateUserBillingCache(purchase.uid);
        }

        if (shortfallToLog > 0) {
          reportServerError(
            new Error(
              `Refund processed after partial credit use for ${purchase.purchaseId} (shortfall=${shortfallToLog}, refundId=${refundId || 'none'})`
            ),
            {
              source: 'server',
              route: '/api/billing/razorpay/webhook',
              method: 'POST',
              statusCode: 200,
              uid: purchase.uid,
            }
          );
        }
        handled = 'refunded';
      } else {
        handled = 'refund_purchase_not_found';
      }
    } else if (event === 'refund.failed') {
      const refundId = parsed.payload?.refund?.entity?.id || 'unknown';
      reportServerError(
        new Error(`Razorpay refund.failed event received (${refundId}, eventId=${eventId})`),
        {
          source: 'server',
          route: '/api/billing/razorpay/webhook',
          method: 'POST',
          statusCode: 200,
        }
      );
      handled = 'refund_failed_logged';
    } else if (event.startsWith('subscription.')) {
      handled = await handleRazorpaySubscriptionWebhookEvent({
        event,
        eventId,
        payload: parsed.payload ?? {},
      });
    }
  } finally {
    await eventRef
      .set({processedAt: new Date().toISOString(), handled}, {merge: true})
      .catch(() => {});
  }

  return {ok: true, event, handled};
}

export interface ClientPurchaseSummary {
  purchaseId: string;
  productId: PurchaseProductId;
  productTitle: string;
  amountInr: number;
  amountPaise: number;
  currency: 'INR';
  status: PurchaseStatus;
  razorpayOrderId: string;
  razorpayPaymentId: string | null;
  razorpayRefundId: string | null;
  razorpaySubscriptionId?: string | null;
  callRequestId?: string | null;
  kind?: 'one_time' | 'subscription';
  mode: 'test' | 'live';
  createdAt: string;
  paidAt: string | null;
  refundedAt: string | null;
}

function toClientPurchaseSummary(doc: PurchaseDoc): ClientPurchaseSummary {
  return {
    purchaseId: doc.purchaseId,
    productId: doc.productId,
    productTitle: doc.productTitle,
    amountInr: doc.amountInr,
    amountPaise: doc.amountPaise,
    currency: doc.currency,
    status: doc.status,
    razorpayOrderId: doc.razorpayOrderId,
    razorpayPaymentId: doc.razorpayPaymentId ?? null,
    razorpayRefundId: doc.razorpayRefundId ?? null,
    razorpaySubscriptionId: doc.razorpaySubscriptionId ?? null,
    callRequestId: doc.callRequestId ?? null,
    kind: doc.kind ?? 'one_time',
    mode: doc.mode,
    createdAt: doc.createdAt,
    paidAt: doc.paidAt ?? null,
    refundedAt: doc.refundedAt ?? null,
  };
}

export async function listUserPurchases(uid: string): Promise<ClientPurchaseSummary[]> {
  const db = getAdminDb();
  const snap = await db.collection('purchases').where('uid', '==', uid).limit(50).get();
  const list = snap.docs.map((d) => {
    const data = d.data() as PurchaseDoc;
    return toClientPurchaseSummary({...data, purchaseId: data.purchaseId || d.id});
  });
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getUserPurchaseById(
  uid: string,
  purchaseId: string
): Promise<ClientPurchaseSummary | null> {
  const cleanId = purchaseId.trim();
  if (!cleanId) return null;
  const db = getAdminDb();
  const snap = await db.collection('purchases').doc(cleanId).get();
  if (!snap.exists) return null;
  const data = snap.data() as PurchaseDoc;
  if (data.uid !== uid) return null;
  return toClientPurchaseSummary({...data, purchaseId: data.purchaseId || snap.id});
}

export async function listAllPaidPurchases(): Promise<PurchaseDoc[]> {
  try {
    const db = getAdminDb();
    const snap = await db
      .collection('purchases')
      .where('status', '==', 'paid')
      .limit(1000)
      .get();
    return snap.docs.map((d) => {
      const data = d.data() as PurchaseDoc;
      return {...data, purchaseId: data.purchaseId || d.id};
    });
  } catch {
    return [];
  }
}
