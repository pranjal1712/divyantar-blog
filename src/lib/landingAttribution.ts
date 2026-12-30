/**
 * First-touch landing & campaign attribution (zero PII).
 * Captures the visitor's initial landing path (stripped of ?query and #hash so
 * question text never leaks), external referrer domain, and optional campaign
 * parameters (`fbclid`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`)
 * once at first touch. Attached to internal funnel events and Razorpay orders —
 * NEVER forwarded to Meta Pixel or Meta CAPI.
 */

export const LANDING_ATTRIBUTION_STORAGE_KEY = 'divyantar_landing_attr_v1';

export interface LandingAttribution {
  landingPath: string;
  referrerDomain: string;
  fbclid?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
}

let inMemoryAttribution: LandingAttribution | null = null;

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
): Pick<LandingAttribution, 'fbclid' | 'utmSource' | 'utmMedium' | 'utmCampaign' | 'utmContent'> {
  if (!rawSearch || typeof rawSearch !== 'string') return {};
  const qIndex = rawSearch.indexOf('?');
  const queryPart = qIndex >= 0 ? rawSearch.slice(qIndex + 1).split('#')[0] : rawSearch.split('#')[0];
  if (!queryPart) return {};
  try {
    const params = new URLSearchParams(queryPart);
    const fbclid = sanitizeAttributionParam(params.get('fbclid'), 120);
    const utmSource = sanitizeAttributionParam(params.get('utm_source'), 80);
    const utmMedium = sanitizeAttributionParam(params.get('utm_medium'), 80);
    const utmCampaign = sanitizeAttributionParam(params.get('utm_campaign'), 100);
    const utmContent = sanitizeAttributionParam(params.get('utm_content'), 100);
    return {
      ...(fbclid ? {fbclid} : {}),
      ...(utmSource ? {utmSource} : {}),
      ...(utmMedium ? {utmMedium} : {}),
      ...(utmCampaign ? {utmCampaign} : {}),
      ...(utmContent ? {utmContent} : {}),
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

function hydrateParsedAttribution(parsed: Partial<LandingAttribution> | null): LandingAttribution | null {
  if (!parsed || typeof parsed !== 'object') return null;
  if (typeof parsed.landingPath !== 'string' || typeof parsed.referrerDomain !== 'string') {
    return null;
  }
  const fbclid = sanitizeAttributionParam(parsed.fbclid, 120);
  const utmSource = sanitizeAttributionParam(parsed.utmSource, 80);
  const utmMedium = sanitizeAttributionParam(parsed.utmMedium, 80);
  const utmCampaign = sanitizeAttributionParam(parsed.utmCampaign, 100);
  const utmContent = sanitizeAttributionParam(parsed.utmContent, 100);
  return {
    landingPath: sanitizeLandingPath(parsed.landingPath),
    referrerDomain:
      parsed.referrerDomain === 'direct'
        ? 'direct'
        : extractReferrerDomain(parsed.referrerDomain),
    ...(fbclid ? {fbclid} : {}),
    ...(utmSource ? {utmSource} : {}),
    ...(utmMedium ? {utmMedium} : {}),
    ...(utmCampaign ? {utmCampaign} : {}),
    ...(utmContent ? {utmContent} : {}),
  };
}

function readStoredAttribution(): LandingAttribution | null {
  if (inMemoryAttribution) return inMemoryAttribution;
  if (typeof window === 'undefined') return null;
  for (const storage of [window.sessionStorage, window.localStorage]) {
    try {
      const raw = storage?.getItem(LANDING_ATTRIBUTION_STORAGE_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<LandingAttribution> | null;
      const clean = hydrateParsedAttribution(parsed);
      if (clean) {
        inMemoryAttribution = clean;
        return clean;
      }
    } catch {
      // ignore storage errors
    }
  }
  return null;
}

function persistAttribution(attr: LandingAttribution): void {
  inMemoryAttribution = attr;
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(attr);
  try {
    window.sessionStorage?.setItem(LANDING_ATTRIBUTION_STORAGE_KEY, serialized);
  } catch {
    // Private mode / unavailable sessionStorage
  }
  try {
    window.localStorage?.setItem(LANDING_ATTRIBUTION_STORAGE_KEY, serialized);
  } catch {
    // Private mode / unavailable localStorage
  }
}

/**
 * Captures and persists the visitor's first-touch landing path, referrer domain,
 * and optional campaign attribution (`fbclid`, `utm_source`, `utm_medium`,
 * `utm_campaign`, `utm_content`). Subsequent calls return the original first-touch
 * attribution without overwriting it.
 */
export function captureLandingAttribution(
  explicitPathname?: string,
  explicitReferrer?: string,
  explicitSearch?: string
): LandingAttribution {
  const existing = readStoredAttribution();
  if (existing) return existing;

  const rawPath =
    explicitPathname ??
    (typeof window !== 'undefined' && window.location ? window.location.pathname : '/');
  const rawReferrer =
    explicitReferrer ??
    (typeof document !== 'undefined' ? document.referrer : '');
  const currentHost =
    typeof window !== 'undefined' && window.location ? window.location.hostname : '';
  const rawSearch =
    explicitSearch ??
    (typeof explicitPathname === 'string' && explicitPathname.includes('?')
      ? explicitPathname.slice(explicitPathname.indexOf('?'))
      : typeof window !== 'undefined' && window.location
        ? window.location.search
        : '');

  const campaign = extractCampaignAttributionFromSearch(rawSearch);
  const captured: LandingAttribution = {
    landingPath: sanitizeLandingPath(rawPath),
    referrerDomain: extractReferrerDomain(rawReferrer, currentHost),
    ...campaign,
  };
  persistAttribution(captured);
  return captured;
}

export function getLandingAttribution(): LandingAttribution {
  return readStoredAttribution() ?? captureLandingAttribution();
}

export function resetLandingAttributionForTest(): void {
  inMemoryAttribution = null;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage?.removeItem(LANDING_ATTRIBUTION_STORAGE_KEY);
    } catch {
      // ignore
    }
    try {
      window.localStorage?.removeItem(LANDING_ATTRIBUTION_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}
