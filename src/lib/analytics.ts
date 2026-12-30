import {LAUNCH_DEFAULTS} from '../../api/config/launchDefaults';
import {shouldLoadAnalyticsOnPath} from '../../config/publicSeo';
import {captureLandingAttribution, getLandingAttribution} from './landingAttribution';

export const GA4_MEASUREMENT_ID = LAUNCH_DEFAULTS.GA4_MEASUREMENT_ID;
export const META_PIXEL_ID = LAUNCH_DEFAULTS.META_PIXEL_ID;

export type AnalyticsEventName =
  | 'page_view'
  | 'question_typed'
  | 'start_free_click'
  | 'otp_sent'
  | 'login_success'
  | 'birth_details_saved'
  | 'first_answer_shown'
  | 'paywall_view'
  | 'checkout_open'
  | 'payment_success'
  | 'subscribe_success';

export type MetaPixelEventName =
  | 'PageView'
  | 'Lead'
  | 'CompleteRegistration'
  | 'InitiateCheckout'
  | 'Purchase'
  | 'Subscribe';

type AnalyticsParamValue = string | number | boolean;
export type AnalyticsEventParams = Record<string, AnalyticsParamValue | undefined>;

/**
 * Strictly forbidden PII & sensitive content keys — stripped defensively so phone numbers,
 * names, birth details, OTPs, emails, health/emotional context, or raw question text can
 * NEVER leak into analytics or Meta Pixel.
 */
const FORBIDDEN_PII_KEY_RE =
  /phone|mobile|name|dob|birth|time|place|city|lat|lon|lng|question_text|questionText|rawQuestion|prompt|query|email|otp|code|password|token|address|health|medical|symptom|emotion|mood|distress|crisis|fbclid|utm_/i;

const META_SAFE_CONTENT_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/;

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown> | IArguments>;
    gtag?: (...args: unknown[]) => void;
    fbq?: (...args: unknown[]) => void;
    __dvGa4InitialPath?: string;
    __dvMetaInitialPath?: string;
  }
}

export function sanitizeAnalyticsParams(
  params?: AnalyticsEventParams
): Record<string, AnalyticsParamValue> {
  if (!params) return {};
  const out: Record<string, AnalyticsParamValue> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    if (key === 'meta_event_id' || key === 'event_id') continue;
    if (FORBIDDEN_PII_KEY_RE.test(key)) continue;
    if (key === 'question' || key === 'text' || key === 'input') continue;
    if (typeof value === 'string') {
      // Defensive strip of phone-like or email-like strings
      if (/\+?\d[\d\s-]{8,}/.test(value) || /\S+@\S+\.\S+/.test(value)) continue;
      out[key] = value.slice(0, 120);
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      out[key] = value;
    } else if (typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return out;
}

export interface MetaPixelSafeParams {
  value?: number;
  currency?: 'INR';
  content_name?: string;
}

/**
 * Strict allowlist sanitizer for Meta Pixel parameters.
 * ONLY permits `{ value, currency: 'INR', content_name }` where `content_name` is a
 * catalog item/plan slug (e.g. `pack_3`, `report_yearly`, `sub_plus`, `sub_family`).
 * NEVER forwards question text, names, phones, birth details, health/emotional text,
 * landing paths, or UTM/fbclid parameters to Meta.
 */
export function sanitizeMetaPixelParams(
  raw?: Record<string, unknown>
): MetaPixelSafeParams {
  if (!raw) return {};
  const out: MetaPixelSafeParams = {};
  if (typeof raw.value === 'number' && Number.isFinite(raw.value) && raw.value >= 0) {
    out.value = Math.round(raw.value * 100) / 100;
  }
  if (raw.currency === 'INR' || out.value !== undefined) {
    out.currency = 'INR';
  }
  const candidateContentName =
    typeof raw.content_name === 'string'
      ? raw.content_name
      : typeof raw.item_key === 'string'
        ? raw.item_key
        : typeof raw.plan_key === 'string'
          ? raw.plan_key
          : undefined;
  if (candidateContentName) {
    const trimmed = candidateContentName.trim();
    if (META_SAFE_CONTENT_NAME_RE.test(trimmed)) {
      out.content_name = trimmed;
    }
  }
  return out;
}

export function isAnalyticsAllowedForCurrentPath(explicitPathname?: string): boolean {
  const pathname =
    explicitPathname ??
    (typeof window !== 'undefined' ? window.location.pathname || '/' : '/');
  return shouldLoadAnalyticsOnPath(pathname);
}

/**
 * Fires a Meta Pixel standard event via `window.fbq` with strict PII/health scrubbing
 * and optional `eventID` for Conversions API deduplication.
 * Skips silently when Pixel is not loaded (e.g. META_PIXEL_ID empty) or on /console / /admin.
 */
export function trackMetaEvent(
  eventName: MetaPixelEventName,
  params?: Record<string, unknown>,
  eventId?: string,
  explicitPathname?: string
): void {
  if (typeof window === 'undefined') return;
  if (!isAnalyticsAllowedForCurrentPath(explicitPathname)) return;
  if (typeof window.fbq !== 'function') return;

  try {
    const safeEventId =
      typeof eventId === 'string'
        ? eventId.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 100)
        : '';
    if (eventName === 'PageView' || eventName === 'Lead' || eventName === 'CompleteRegistration') {
      if (safeEventId) {
        window.fbq('track', eventName, {}, {eventID: safeEventId});
      } else {
        window.fbq('track', eventName);
      }
      return;
    }
    const cleanParams = sanitizeMetaPixelParams(params);
    if (safeEventId) {
      window.fbq('track', eventName, cleanParams, {eventID: safeEventId});
    } else {
      window.fbq('track', eventName, cleanParams);
    }
  } catch {
    // Non-blocking pixel call
  }
}

/**
 * Pushes a sanitized event to Google Tag Manager dataLayer, sends it directly
 * to GA4 (G-4R5MW34WQS) via gtag(), and maps core conversion events to Meta Pixel
 * (with zero PII/health/UTM forwarding). Automatically suppressed on /console and /admin.
 */
export function trackAnalyticsEvent(
  eventName: AnalyticsEventName,
  params?: AnalyticsEventParams,
  explicitPathname?: string
): void {
  if (typeof window === 'undefined') return;
  if (!isAnalyticsAllowedForCurrentPath(explicitPathname)) return;

  const attribution = getLandingAttribution();
  const safeParams = sanitizeAnalyticsParams({
    landing_path: attribution.landingPath,
    referrer_domain: attribution.referrerDomain,
    ...params,
  });
  try {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: eventName,
      ...safeParams,
    });
    if (typeof window.gtag === 'function') {
      window.gtag('event', eventName, {
        ...safeParams,
        ...(GA4_MEASUREMENT_ID ? {send_to: GA4_MEASUREMENT_ID} : {}),
      });
    }
  } catch {
    // Non-blocking analytics
  }

  // Forward strictly non-PII standard conversion events to Meta Pixel
  const rawEventId =
    typeof params?.meta_event_id === 'string'
      ? params.meta_event_id
      : typeof params?.event_id === 'string'
        ? params.event_id
        : undefined;

  if (eventName === 'start_free_click') {
    trackMetaEvent('Lead', undefined, rawEventId, explicitPathname);
  } else if (eventName === 'login_success') {
    trackMetaEvent('CompleteRegistration', undefined, rawEventId, explicitPathname);
  } else if (eventName === 'checkout_open') {
    trackMetaEvent(
      'InitiateCheckout',
      {
        value: typeof params?.value === 'number' ? params.value : undefined,
        currency: 'INR',
      },
      rawEventId,
      explicitPathname
    );
  } else if (eventName === 'payment_success') {
    trackMetaEvent(
      'Purchase',
      {
        value: typeof params?.value === 'number' ? params.value : undefined,
        currency: 'INR',
        content_name:
          typeof params?.item_key === 'string'
            ? params.item_key
            : typeof params?.pack === 'string'
              ? params.pack
              : typeof params?.content_name === 'string'
                ? params.content_name
                : undefined,
      },
      rawEventId,
      explicitPathname
    );
  } else if (eventName === 'subscribe_success') {
    trackMetaEvent(
      'Subscribe',
      {
        value: typeof params?.value === 'number' ? params.value : undefined,
        currency: 'INR',
        content_name:
          typeof params?.item_key === 'string'
            ? params.item_key
            : typeof params?.plan_key === 'string'
              ? params.plan_key
              : typeof params?.plan === 'string'
                ? params.plan
                : typeof params?.content_name === 'string'
                  ? params.content_name
                  : undefined,
      },
      rawEventId,
      explicitPathname
    );
  }
}

let lastTrackedPagePath: string | null = null;
let lastTrackedMetaPagePath: string | null = null;

function normalizeAnalyticsPath(pagePath: string): string {
  const stripped = (pagePath || '/').split('?')[0].split('#')[0].replace(/\/+$/, '');
  return stripped === '' ? '/' : stripped;
}

/**
 * Sends a page_view event to GA4 (G-4R5MW34WQS), dataLayer, and Meta Pixel (`PageView`)
 * for SPA navigation changes. Guards against double page_views:
 * 1) Skips the initial landing path already recorded by inline gtag('config') / fbq('track','PageView').
 * 2) Deduplicates consecutive calls for the same normalized path.
 */
export function trackPageView(pagePath: string, pageTitle?: string): void {
  if (typeof window === 'undefined') return;
  const cleanPath = normalizeAnalyticsPath(pagePath);
  if (!isAnalyticsAllowedForCurrentPath(cleanPath)) return;

  // Always capture first-touch landing + UTM/fbclid attribution
  captureLandingAttribution(cleanPath);

  // Meta Pixel SPA PageView (guarded against double initial PageView)
  if (lastTrackedMetaPagePath === null && window.__dvMetaInitialPath) {
    const initialMetaPath = normalizeAnalyticsPath(window.__dvMetaInitialPath);
    if (initialMetaPath === cleanPath) {
      lastTrackedMetaPagePath = cleanPath;
    } else {
      lastTrackedMetaPagePath = cleanPath;
      trackMetaEvent('PageView', undefined, undefined, cleanPath);
    }
  } else if (lastTrackedMetaPagePath !== cleanPath) {
    lastTrackedMetaPagePath = cleanPath;
    trackMetaEvent('PageView', undefined, undefined, cleanPath);
  }

  if (lastTrackedPagePath === null && window.__dvGa4InitialPath) {
    const initialPath = normalizeAnalyticsPath(window.__dvGa4InitialPath);
    if (initialPath === cleanPath) {
      lastTrackedPagePath = cleanPath;
      return;
    }
  }

  if (lastTrackedPagePath === cleanPath) return;
  lastTrackedPagePath = cleanPath;

  const title =
    pageTitle || (typeof document !== 'undefined' ? document.title : 'Divyantar');
  trackAnalyticsEvent(
    'page_view',
    {
      page_path: cleanPath,
      page_title: title,
    },
    cleanPath
  );
}

export function resetLastTrackedPageViewForTest(): void {
  lastTrackedPagePath = null;
  lastTrackedMetaPagePath = null;
}

/**
 * Ensures every input, textarea, and select in the DOM carries `data-clarity-mask="true"`
 * so Microsoft Clarity never records phone numbers, names, birth details, or question text.
 */
export function applyClarityMaskingToTree(root: ParentNode | null): void {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const fields = root.querySelectorAll('input, textarea, select');
  fields.forEach((el) => {
    if (el.getAttribute('data-clarity-mask') !== 'true') {
      el.setAttribute('data-clarity-mask', 'true');
    }
  });
}

let clarityObserverInstalled = false;

export function installClarityInputMasking(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (clarityObserverInstalled) return;
  clarityObserverInstalled = true;

  applyClarityMaskingToTree(document);

  if (typeof MutationObserver === 'undefined' || !document.body) return;
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of Array.from(m.addedNodes)) {
        if (node instanceof HTMLElement) {
          if (
            node.tagName === 'INPUT' ||
            node.tagName === 'TEXTAREA' ||
            node.tagName === 'SELECT'
          ) {
            node.setAttribute('data-clarity-mask', 'true');
          } else {
            applyClarityMaskingToTree(node);
          }
        }
      }
    }
  });
  observer.observe(document.body, {childList: true, subtree: true});
}
