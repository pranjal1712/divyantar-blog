/**
 * First-touch and last-touch landing & campaign attribution (zero PII).
 * Captures the visitor's initial landing path (stripped of ?query and #hash so
 * question text never leaks), external referrer domain, optional campaign
 * parameters (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`,
 * `fbclid`, `gclid`), and in-app browser signature (`Instagram`, `FBAN`, `FBAV`, `FB_IAB`,
 * `WhatsApp`) once at first touch and persists it in a first-party cookie + localStorage
 * for 90 days without overwriting. Stores last-touch separately.
 * NEVER forwarded with PII or health/emotional content to Meta Pixel or Meta CAPI.
 */

import {
  ATTRIBUTION_TTL_MS,
  ATTRIBUTION_TTL_SECONDS,
  detectInAppBrowserFromUserAgent,
  FIRST_TOUCH_COOKIE_NAME,
  LAST_TOUCH_COOKIE_NAME,
  normalizeInAppBrowserSignature,
  sanitizeAttributionLabel,
  type InAppBrowserSignature,
} from '../../config/sourceAttribution.ts';

export const LANDING_ATTRIBUTION_STORAGE_KEY = 'divyantar_landing_attr_v1';
export const LAST_TOUCH_ATTRIBUTION_STORAGE_KEY = 'divyantar_last_touch_attr_v1';
export {FIRST_TOUCH_COOKIE_NAME, LAST_TOUCH_COOKIE_NAME, ATTRIBUTION_TTL_SECONDS};

export interface LandingAttribution {
  landingPath: string;
  referrerDomain: string;
  fbclid?: string;
  gclid?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  inAppBrowser?: InAppBrowserSignature;
  capturedAt?: string;
}

let inMemoryFirstTouch: LandingAttribution | null = null;
let inMemoryLastTouch: LandingAttribution | null = null;

export function sanitizeLandingPath(rawPath?: string | null): string {
  const input = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!input) return '/';
  // Always strip query string and hash first so ?q=... question text can never leak
  const withoutQuery = input.split('?')[0].split('#')[0].trim();
  if (!withoutQuery) return '/';
  // If a full URL was accidentally passed, extract pathname only
  let pathname = withoutQuery;
  if (/^https?:\/\//i.test(pathname)) {
    try {
      pathname = new URL(pathname).pathname || '/';
    } catch {
      pathname = '/';
    }
  }
  const normalized = pathname
    .replace(/\/{2,}/g, '/')
    .replace(/[^a-zA-Z0-9/_-]/g, '')
    .replace(/\/+$/, '');
  if (!normalized || normalized === '') return '/';
  const withLeadingSlash = normalized.startsWith('/') ? normalized : `/${normalized}`;
  return withLeadingSlash.slice(0, 100);
}

export function sanitizeAttributionParam(raw?: string | null, maxLen = 120): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  // Defensively reject anything resembling an email or phone number
  if (/\S+@\S+\.\S+/.test(trimmed) || /\+?\d[\d\s-]{8,}/.test(trimmed)) {
    return undefined;
  }
  const clean = trimmed.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, maxLen);
  return clean || undefined;
}

export function extractCampaignAttributionFromSearch(
  rawSearch?: string | null
): Pick<
  LandingAttribution,
  'fbclid' | 'gclid' | 'utmSource' | 'utmMedium' | 'utmCampaign' | 'utmContent' | 'utmTerm'
> {
  if (!rawSearch || typeof rawSearch !== 'string') return {};
  const qIndex = rawSearch.indexOf('?');
  const queryPart = qIndex >= 0 ? rawSearch.slice(qIndex + 1).split('#')[0] : rawSearch.split('#')[0];
  if (!queryPart) return {};
  try {
    const params = new URLSearchParams(queryPart);
    const fbclid = sanitizeAttributionParam(params.get('fbclid'), 120);
    const gclid = sanitizeAttributionParam(params.get('gclid'), 120);
    const utmSource = sanitizeAttributionParam(params.get('utm_source'), 80);
    const utmMedium = sanitizeAttributionParam(params.get('utm_medium'), 80);
    const utmCampaign = sanitizeAttributionLabel(params.get('utm_campaign'), 120);
    const utmContent = sanitizeAttributionLabel(params.get('utm_content'), 120);
    const utmTerm = sanitizeAttributionLabel(params.get('utm_term'), 120);
    return {
      ...(fbclid ? {fbclid} : {}),
      ...(gclid ? {gclid} : {}),
      ...(utmSource ? {utmSource} : {}),
      ...(utmMedium ? {utmMedium} : {}),
      ...(utmCampaign ? {utmCampaign} : {}),
      ...(utmContent ? {utmContent} : {}),
      ...(utmTerm ? {utmTerm} : {}),
    };
  } catch {
    return {};
  }
}

function normalizeHost(host?: string | null): string {
  if (!host || typeof host !== 'string') return '';
  return host
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/[^a-z0-9.-]/g, '')
    .slice(0, 80);
}

export function extractReferrerDomain(
  rawReferrer?: string | null,
  currentHost?: string | null
): string {
  if (!rawReferrer || typeof rawReferrer !== 'string') return 'direct';
  const trimmed = rawReferrer.trim();
  if (!trimmed) return 'direct';

  let host = '';
  try {
    host = normalizeHost(new URL(trimmed).hostname);
  } catch {
    // Allow plain hostnames in tests/manual inputs if no scheme
    if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(trimmed)) {
      host = normalizeHost(trimmed);
    } else {
      return 'direct';
    }
  }

  if (!host) return 'direct';
  const current = normalizeHost(currentHost);
  if (host === 'divyantar.com' || (current && host === current)) {
    return 'direct';
  }
  return host;
}

function isExpired(capturedAt?: string, nowMs: number = Date.now()): boolean {
  if (!capturedAt) return false;
  const parsed = Date.parse(capturedAt);
  if (!Number.isFinite(parsed)) return false;
  return nowMs - parsed > ATTRIBUTION_TTL_MS;
}

function hydrateParsedAttribution(
  parsed: Partial<LandingAttribution> | null,
  nowMs: number = Date.now()
): LandingAttribution | null {
  if (!parsed || typeof parsed !== 'object') return null;
  if (typeof parsed.landingPath !== 'string' || typeof parsed.referrerDomain !== 'string') {
    return null;
  }
  const capturedAt =
    typeof parsed.capturedAt === 'string' && Number.isFinite(Date.parse(parsed.capturedAt))
      ? parsed.capturedAt
      : undefined;
  if (isExpired(capturedAt, nowMs)) {
    return null;
  }
  const fbclid = sanitizeAttributionParam(parsed.fbclid, 120);
  const gclid = sanitizeAttributionParam(parsed.gclid, 120);
  const utmSource = sanitizeAttributionParam(parsed.utmSource, 80);
  const utmMedium = sanitizeAttributionParam(parsed.utmMedium, 80);
  const utmCampaign = sanitizeAttributionLabel(parsed.utmCampaign, 120);
  const utmContent = sanitizeAttributionLabel(parsed.utmContent, 120);
  const utmTerm = sanitizeAttributionLabel(parsed.utmTerm, 120);
  const inAppBrowser = normalizeInAppBrowserSignature(parsed.inAppBrowser);
  return {
    landingPath: sanitizeLandingPath(parsed.landingPath),
    referrerDomain:
      parsed.referrerDomain === 'direct'
        ? 'direct'
        : extractReferrerDomain(parsed.referrerDomain),
    ...(fbclid ? {fbclid} : {}),
    ...(gclid ? {gclid} : {}),
    ...(utmSource ? {utmSource} : {}),
    ...(utmMedium ? {utmMedium} : {}),
    ...(utmCampaign ? {utmCampaign} : {}),
    ...(utmContent ? {utmContent} : {}),
    ...(utmTerm ? {utmTerm} : {}),
    ...(inAppBrowser ? {inAppBrowser} : {}),
    ...(capturedAt ? {capturedAt} : {}),
  };
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') return null;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    if (part.slice(0, eqIdx).trim() === name) {
      return part.slice(eqIdx + 1).trim();
    }
  }
  return null;
}

function writeFirstPartyCookie(name: string, serializedJson: string): void {
  if (typeof document === 'undefined') return;
  try {
    const encoded = encodeURIComponent(serializedJson);
    if (encoded.length > 3500) return;
    const isHttps =
      typeof window !== 'undefined' && window.location?.protocol === 'https:';
    const host =
      typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname.toLowerCase()
        : '';
    const domainAttr =
      host === 'divyantar.com' || host.endsWith('.divyantar.com')
        ? '; Domain=.divyantar.com'
        : '';
    const secureAttr = isHttps ? '; Secure' : '';
    document.cookie = `${name}=${encoded}; Max-Age=${ATTRIBUTION_TTL_SECONDS}; Path=/; SameSite=Lax${domainAttr}${secureAttr}`;
  } catch {
    // Ignore cookie restrictions in sandboxed environments
  }
}

function clearFirstPartyCookie(name: string): void {
  if (typeof document === 'undefined') return;
  try {
    document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax`;
    const host =
      typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname.toLowerCase()
        : '';
    if (host === 'divyantar.com' || host.endsWith('.divyantar.com')) {
      document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax; Domain=.divyantar.com`;
    }
  } catch {
    // Ignore
  }
}

function readStoredBySlot(
  cookieName: string,
  storageKey: string,
  nowMs: number = Date.now()
): LandingAttribution | null {
  if (typeof window === 'undefined') return null;

  // 1. Prefer first-party cookie (survives WebView/sessionStorage resets & www->apex redirects)
  const rawCookie = readCookie(cookieName);
  if (rawCookie) {
    try {
      const decoded = decodeURIComponent(rawCookie);
      const parsed = JSON.parse(decoded) as Partial<LandingAttribution> | null;
      const clean = hydrateParsedAttribution(parsed, nowMs);
      if (clean) {
        // Mirror back into localStorage so both stay in sync
        try {
          window.localStorage?.setItem(storageKey, JSON.stringify(clean));
        } catch {
          // ignore
        }
        return clean;
      }
    } catch {
      // Fall through to localStorage
    }
  }

  // 2. Fallback to localStorage (then legacy sessionStorage)
  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      const raw = storage?.getItem(storageKey);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<LandingAttribution> | null;
      const clean = hydrateParsedAttribution(parsed, nowMs);
      if (clean) {
        // Mirror back to first-party cookie so server & subdomains see it too
        writeFirstPartyCookie(cookieName, JSON.stringify(clean));
        return clean;
      }
    } catch {
      // ignore storage errors
    }
  }
  return null;
}

function persistToSlot(cookieName: string, storageKey: string, attr: LandingAttribution): void {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(attr);
  writeFirstPartyCookie(cookieName, serialized);
  try {
    window.localStorage?.setItem(storageKey, serialized);
  } catch {
    // Private mode / unavailable localStorage
  }
  try {
    window.sessionStorage?.setItem(storageKey, serialized);
  } catch {
    // Private mode / unavailable sessionStorage
  }
}

function hasExternalOrCampaignTouch(attr: LandingAttribution): boolean {
  return Boolean(
    attr.utmSource ||
      attr.utmMedium ||
      attr.utmCampaign ||
      attr.utmContent ||
      attr.utmTerm ||
      attr.fbclid ||
      attr.gclid ||
      attr.inAppBrowser ||
      (attr.referrerDomain && attr.referrerDomain !== 'direct')
  );
}

function buildCurrentTouch(
  explicitPathname?: string,
  explicitReferrer?: string,
  explicitSearch?: string,
  explicitUserAgent?: string,
  nowMs: number = Date.now()
): LandingAttribution {
  const rawPath =
    explicitPathname ??
    (typeof window !== 'undefined' && window.location ? window.location.pathname : '/');
  const rawReferrer =
    explicitReferrer ?? (typeof document !== 'undefined' ? document.referrer : '');
  const currentHost =
    typeof window !== 'undefined' && window.location ? window.location.hostname : '';
  const rawSearch =
    explicitSearch ??
    (typeof explicitPathname === 'string' && explicitPathname.includes('?')
      ? explicitPathname.slice(explicitPathname.indexOf('?'))
      : typeof window !== 'undefined' && window.location
        ? window.location.search
        : '');
  const rawUa =
    explicitUserAgent ??
    (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
      ? navigator.userAgent
      : '');

  const campaign = extractCampaignAttributionFromSearch(rawSearch);
  const inAppBrowser = detectInAppBrowserFromUserAgent(rawUa);

  return {
    landingPath: sanitizeLandingPath(rawPath),
    referrerDomain: extractReferrerDomain(rawReferrer, currentHost),
    ...campaign,
    ...(inAppBrowser ? {inAppBrowser} : {}),
    capturedAt: new Date(nowMs).toISOString(),
  };
}

/**
 * Captures and persists the visitor's first-touch attribution in a 90-day first-party cookie
 * AND localStorage without overwriting an existing unexpired first touch.
 * Separately records last-touch whenever a new campaign/referrer/in-app signal arrives.
 */
export function captureLandingAttribution(
  explicitPathname?: string,
  explicitReferrer?: string,
  explicitSearch?: string,
  explicitUserAgent?: string,
  nowMs: number = Date.now()
): LandingAttribution {
  const currentTouch = buildCurrentTouch(
    explicitPathname,
    explicitReferrer,
    explicitSearch,
    explicitUserAgent,
    nowMs
  );

  // 1. First-touch: strictly write-once for 90 days (never overwrite)
  let firstTouch =
    inMemoryFirstTouch && !isExpired(inMemoryFirstTouch.capturedAt, nowMs)
      ? inMemoryFirstTouch
      : readStoredBySlot(FIRST_TOUCH_COOKIE_NAME, LANDING_ATTRIBUTION_STORAGE_KEY, nowMs);

  if (!firstTouch) {
    firstTouch = currentTouch;
    inMemoryFirstTouch = firstTouch;
    persistToSlot(FIRST_TOUCH_COOKIE_NAME, LANDING_ATTRIBUTION_STORAGE_KEY, firstTouch);
  } else {
    inMemoryFirstTouch = firstTouch;
  }

  // 2. Last-touch: update whenever no last-touch exists OR current view has a fresh external/campaign signal
  const existingLast =
    inMemoryLastTouch && !isExpired(inMemoryLastTouch.capturedAt, nowMs)
      ? inMemoryLastTouch
      : readStoredBySlot(LAST_TOUCH_COOKIE_NAME, LAST_TOUCH_ATTRIBUTION_STORAGE_KEY, nowMs);

  if (!existingLast || hasExternalOrCampaignTouch(currentTouch)) {
    inMemoryLastTouch = currentTouch;
    persistToSlot(LAST_TOUCH_COOKIE_NAME, LAST_TOUCH_ATTRIBUTION_STORAGE_KEY, currentTouch);
  } else {
    inMemoryLastTouch = existingLast;
  }

  return firstTouch;
}

export function getLandingAttribution(): LandingAttribution {
  if (inMemoryFirstTouch && !isExpired(inMemoryFirstTouch.capturedAt)) {
    return inMemoryFirstTouch;
  }
  const stored = readStoredBySlot(FIRST_TOUCH_COOKIE_NAME, LANDING_ATTRIBUTION_STORAGE_KEY);
  if (stored) {
    inMemoryFirstTouch = stored;
    return stored;
  }
  return captureLandingAttribution();
}

export function getLastTouchAttribution(): LandingAttribution {
  if (inMemoryLastTouch && !isExpired(inMemoryLastTouch.capturedAt)) {
    return inMemoryLastTouch;
  }
  const stored = readStoredBySlot(LAST_TOUCH_COOKIE_NAME, LAST_TOUCH_ATTRIBUTION_STORAGE_KEY);
  if (stored) {
    inMemoryLastTouch = stored;
    return stored;
  }
  return getLandingAttribution();
}

export function getFirstAndLastTouchAttribution(): {
  firstTouch: LandingAttribution;
  lastTouch: LandingAttribution;
} {
  const firstTouch = getLandingAttribution();
  const lastTouch = getLastTouchAttribution();
  return {firstTouch, lastTouch};
}

export function resetLandingAttributionForTest(): void {
  inMemoryFirstTouch = null;
  inMemoryLastTouch = null;
  clearFirstPartyCookie(FIRST_TOUCH_COOKIE_NAME);
  clearFirstPartyCookie(LAST_TOUCH_COOKIE_NAME);
  if (typeof window !== 'undefined') {
    for (const key of [LANDING_ATTRIBUTION_STORAGE_KEY, LAST_TOUCH_ATTRIBUTION_STORAGE_KEY]) {
      try {
        window.sessionStorage?.removeItem(key);
      } catch {
        // ignore
      }
      try {
        window.localStorage?.removeItem(key);
      } catch {
        // ignore
      }
    }
  }
}
