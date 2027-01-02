import {getLaunchFlag} from '../config/launchDefaults.ts';
import {sanitizeEnvSecret} from '../config/launchFlags.ts';

export type MetaCapiEventName = 'Purchase' | 'Subscribe';

export const META_CAPI_ALLOWED_CUSTOM_DATA_KEYS = [
  'value',
  'currency',
  'content_name',
  'content_type',
  'event_id',
  'num_items',
] as const;

export const META_CAPI_ALLOWED_EVENT_KEYS = [
  'event_name',
  'event_time',
  'event_id',
  'action_source',
  'event_source_url',
  'user_data',
  'custom_data',
] as const;

export const META_CAPI_ALLOWED_USER_DATA_KEYS = ['client_user_agent'] as const;

export type MetaCapiContentType = 'product' | 'service' | 'subscription';

export interface MetaCapiConversionInput {
  eventName: MetaCapiEventName;
  eventId: string;
  valueInr: number;
  contentName: string;
  contentType?: MetaCapiContentType;
  numItems?: number;
  eventSourceUrl?: string | null;
  clientUserAgent?: string | null;
  eventTimeSec?: number;
  pixelIdOverride?: string;
}

export interface MetaCapiSendResult {
  sent: boolean;
  skipped: boolean;
  reason?: string;
  httpStatus?: number;
  eventId: string;
}

const SAFE_CONTENT_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const SAFE_EVENT_ID_RE = /^[a-zA-Z0-9._:-]{1,100}$/;
const ALLOWED_CONTENT_TYPES = new Set<MetaCapiContentType>(['product', 'service', 'subscription']);

let customMetaCapiFetchForTest: typeof fetch | null = null;

export function setMetaCapiFetchForTest(fn: typeof fetch | null): void {
  customMetaCapiFetchForTest = fn;
}

function sanitizeEventId(raw: string): string {
  const clean = raw.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 100);
  return SAFE_EVENT_ID_RE.test(clean) ? clean : `ev_${Date.now()}`;
}

/**
 * Returns the exact sanitized Razorpay payment ID for Purchase event deduplication
 * between browser Meta Pixel (`fbq`) and server-side Conversions API (`CAPI`).
 */
export function buildMetaPurchaseEventId(paymentId: string): string {
  const clean = paymentId.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 100);
  return sanitizeEventId(clean || `pay_${Date.now()}`);
}

export function buildMetaSubscribeEventId(
  subscriptionId: string,
  paymentId?: string | null
): string {
  const cleanSub = subscriptionId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  const cleanPay = (paymentId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  return sanitizeEventId(`subscribe_${cleanSub || 'sub'}_${cleanPay || 'init'}`);
}

export function getMetaCapiConfig(): {
  pixelId: string;
  tokenPresent: boolean;
  enabled: boolean;
} {
  const pixelId = getLaunchFlag('META_PIXEL_ID').replace(/[^0-9]/g, '');
  const token = sanitizeEnvSecret(process.env.META_CAPI_TOKEN).value;
  return {
    pixelId,
    tokenPresent: Boolean(token),
    enabled: Boolean(pixelId && token),
  };
}

function sanitizeEventSourceUrl(raw?: string | null): string {
  const baseUrl = getLaunchFlag('PUBLIC_BASE_URL').replace(/\/+$/, '') || 'https://divyantar.com';
  if (!raw || typeof raw !== 'string') return `${baseUrl}/app`;
  try {
    const parsed = new URL(raw);
    // Strip all query parameters and hash so UTM/fbclid/question text NEVER leak to Meta
    return `${parsed.origin}${parsed.pathname || '/app'}`;
  } catch {
    return `${baseUrl}/app`;
  }
}

/**
 * Sends a server-side Meta Conversions API (CAPI) `Purchase` or `Subscribe` event
 * using `META_PIXEL_ID` (committed config) and `META_CAPI_TOKEN` (secret env var).
 *
 * Strict privacy & safety guarantees:
 * - Skips cleanly with zero network calls when `META_PIXEL_ID` or `META_CAPI_TOKEN` is empty.
 * - Uses the exact same `event_id` returned to the client for browser Pixel deduplication.
 * - NEVER sends names, phone numbers, emails, birth details, question/answer text,
 *   health/emotional content, or UTM/fbclid parameters to Meta (no em/ph advanced matching).
 * - Uses Authorization Bearer header so the secret token never appears in URLs or logs.
 */
export async function sendMetaCapiConversionEvent(
  input: MetaCapiConversionInput
): Promise<MetaCapiSendResult> {
  const eventId = sanitizeEventId(input.eventId);
  const rawPixelId =
    typeof input.pixelIdOverride === 'string'
      ? input.pixelIdOverride
      : getLaunchFlag('META_PIXEL_ID');
  const pixelId = rawPixelId.replace(/[^0-9]/g, '');
  if (!pixelId) {
    return {sent: false, skipped: true, reason: 'meta_pixel_id_empty', eventId};
  }
  const token = sanitizeEnvSecret(process.env.META_CAPI_TOKEN).value;
  if (!token) {
    return {sent: false, skipped: true, reason: 'meta_capi_token_empty', eventId};
  }

  const safeValue =
    typeof input.valueInr === 'number' && Number.isFinite(input.valueInr) && input.valueInr >= 0
      ? Math.round(input.valueInr * 100) / 100
      : 0;
  const rawContentName = (input.contentName || '').trim();
  const safeContentName = SAFE_CONTENT_NAME_RE.test(rawContentName) ? rawContentName : 'divyantar_item';
  const eventTime =
    typeof input.eventTimeSec === 'number' && Number.isFinite(input.eventTimeSec)
      ? Math.floor(input.eventTimeSec)
      : Math.floor(Date.now() / 1000);
  const cleanUa =
    typeof input.clientUserAgent === 'string' && input.clientUserAgent.trim()
      ? input.clientUserAgent.trim().slice(0, 240)
      : undefined;

  const customData: Record<string, string | number> = {
    currency: 'INR',
    value: safeValue,
    content_name: safeContentName,
  };
  if (input.contentType && ALLOWED_CONTENT_TYPES.has(input.contentType)) {
    customData.content_type = input.contentType;
  }
  if (
    typeof input.numItems === 'number' &&
    Number.isInteger(input.numItems) &&
    input.numItems > 0 &&
    input.numItems <= 100
  ) {
    customData.num_items = input.numItems;
  }

  const payload = {
    data: [
      {
        event_name: input.eventName,
        event_time: eventTime,
        event_id: eventId,
        action_source: 'website',
        event_source_url: sanitizeEventSourceUrl(input.eventSourceUrl),
        user_data: cleanUa ? {client_user_agent: cleanUa} : {},
        custom_data: customData,
      },
    ],
  };

  const fetchFn = customMetaCapiFetchForTest ?? fetch;
  try {
    const res = await fetchFn(`https://graph.facebook.com/v21.0/${pixelId}/events`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      console.warn(
        `[meta_capi] ${input.eventName} failed (status=${res.status}, event_id=${eventId})`
      );
      return {
        sent: false,
        skipped: false,
        reason: `http_${res.status}`,
        httpStatus: res.status,
        eventId,
      };
    }
    return {sent: true, skipped: false, httpStatus: res.status, eventId};
  } catch (err) {
    const msg = err instanceof Error ? err.name : 'network_error';
    console.warn(`[meta_capi] ${input.eventName} error (${msg}, event_id=${eventId})`);
    return {sent: false, skipped: false, reason: msg, eventId};
  }
}
