/**
 * Shared acquisition-source normalization, attribution parsing, and device-type classification.
 * Pure, dependency-free module usable on both server and client.
 * Never logs or accepts PII (emails, phone numbers, raw User-Agent strings).
 */

export const UNKNOWN_ACQUISITION_SOURCE = 'Unknown (before tracking)' as const;
export const META_UNTAGGED_CAMPAIGN = 'Meta (campaign not tagged)' as const;

/**
 * Single source of truth for when first-party acquisition tracking went live on divyantar.com
 * (2026-12-31 00:00:00 IST = 2026-12-30T18:30:00.000Z, matching the 31 December 2026 Privacy
 * Policy analytics & Meta Pixel go-live rollout).
 * Users created BEFORE this timestamp with no attribution resolve to
 * 'Unknown (before tracking)' (if real attribution exists, that real source is shown).
 * Users created ON OR AFTER this timestamp follow normal classification
 * ('Direct' only when there is genuinely no referrer or campaign params).
 */
export const TRACKING_LIVE_AT_ISO = '2026-12-30T18:30:00.000Z';

export const FIRST_TOUCH_COOKIE_NAME = 'divyantar_ft_attr_v1';
export const LAST_TOUCH_COOKIE_NAME = 'divyantar_lt_attr_v1';
export const ATTRIBUTION_TTL_DAYS = 90;
export const ATTRIBUTION_TTL_SECONDS = ATTRIBUTION_TTL_DAYS * 24 * 60 * 60;
export const ATTRIBUTION_TTL_MS = ATTRIBUTION_TTL_SECONDS * 1000;

export type DeviceType = 'mobile' | 'tablet' | 'desktop' | 'unknown';
export type InAppBrowserSignature = 'instagram' | 'facebook' | 'whatsapp';

export interface SourceAttributionInput {
  landingPath?: string | null;
  referrerDomain?: string | null;
  fbclid?: string | null;
  gclid?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  inAppBrowser?: InAppBrowserSignature | string | null;
  capturedAt?: string | null;
}

export interface AttributionClassificationOptions {
  createdAt?: string | null;
  trackingLiveAtIso?: string | null;
  userAgent?: string | null;
}

export interface NormalizedUserAttribution {
  source: string;
  campaign: string;
  adName: string;
  landingPage: string;
  isPaid?: boolean;
}

export const STANDARD_SOURCE_OPTIONS: ReadonlyArray<string> = [
  'Instagram',
  'Instagram ads',
  'Facebook/Meta ads',
  'Messenger ads',
  'Audience Network',
  'Google organic',
  'Google ads',
  'WhatsApp',
  'Direct',
  'Other',
  UNKNOWN_ACQUISITION_SOURCE,
];

function cleanStr(val?: string | null): string {
  return typeof val === 'string' ? val.trim() : '';
}

function cleanTokenLower(val?: string | null): string {
  return cleanStr(val).toLowerCase();
}

/**
 * Decodes URL-encoded display strings (`+` or `%20` -> spaces) safely for Meta dynamic
 * campaign/ad names like `Career+Timing%20Video+1`. Never throws on malformed `%`.
 */
export function decodeAttributionDisplayValue(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  const withSpaces = raw.replace(/\+/g, ' ');
  let decoded = withSpaces;
  try {
    decoded = decodeURIComponent(withSpaces);
  } catch {
    // Decode valid %XX sequences while leaving stray '%' characters untouched
    decoded = withSpaces.replace(/%([0-9A-Fa-f]{2})/g, (match, hex) => {
      try {
        return decodeURIComponent(`%${hex}`);
      } catch {
        return match;
      }
    });
  }
  return decoded
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function looksLikePiiToken(value: string): boolean {
  if (/\S+@\S+\.\S+/.test(value)) return true;
  if (/\+?(?:\d[\s-]?){10,}/.test(value)) return true;
  return false;
}

export function sanitizeAttributionToken(raw?: unknown, maxLen = 120): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  // Defensively reject anything resembling an email or phone number
  if (looksLikePiiToken(trimmed)) {
    return undefined;
  }
  const clean = trimmed.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, maxLen);
  return clean || undefined;
}

/**
 * Sanitizes human-readable UTM labels (`utm_campaign`, `utm_content`, `utm_term`),
 * preserving decoded spaces and benign ad-name punctuation while stripping HTML/PII.
 */
export function sanitizeAttributionLabel(raw?: unknown, maxLen = 120): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const decoded = decodeAttributionDisplayValue(raw);
  if (!decoded) return undefined;
  if (looksLikePiiToken(decoded)) {
    return undefined;
  }
  const clean = decoded
    .replace(/[^a-zA-Z0-9 ._\-|/()&:,]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return clean || undefined;
}

export function sanitizeLandingPathValue(rawPath?: unknown): string | undefined {
  if (typeof rawPath !== 'string') return undefined;
  const input = rawPath.trim();
  if (!input) return undefined;
  const withoutQuery = input.split('?')[0].split('#')[0].trim();
  if (!withoutQuery) return '/';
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
  if (!normalized) return '/';
  const withLeadingSlash = normalized.startsWith('/') ? normalized : `/${normalized}`;
  return withLeadingSlash.slice(0, 100);
}

export function cleanReferrerHost(raw?: string | null): string {
  const trimmed = cleanStr(raw).toLowerCase();
  if (!trimmed) return '';
  let host = trimmed;
  if (/^https?:\/\//i.test(host)) {
    try {
      host = new URL(host).hostname.toLowerCase();
    } catch {
      host = host.replace(/^https?:\/\//i, '').split(/[/?#]/)[0] || '';
    }
  } else {
    host = host.split(/[/?#]/)[0] || '';
  }
  host = host.replace(/^www\./, '').replace(/[^a-z0-9.-]/g, '').slice(0, 80);
  if (host === 'divyantar.com' || host === 'divyantar.ai.studio') {
    return 'direct';
  }
  return host;
}

/**
 * Detects an in-app browser signature from a User-Agent string without storing the raw UA.
 * Matches Instagram, Facebook (FBAN, FBAV, FB_IAB), and WhatsApp in-app tokens.
 */
export function detectInAppBrowserFromUserAgent(
  userAgent?: string | null
): InAppBrowserSignature | undefined {
  const ua = cleanStr(userAgent);
  if (!ua) return undefined;
  if (/\bInstagram\b/i.test(ua)) return 'instagram';
  if (/\b(FBAN|FBAV|FB_IAB)\b/i.test(ua)) return 'facebook';
  // Real human WhatsApp in-app browser includes Mozilla/5.0 alongside WhatsApp; avoid matching preview bots
  if (/\bWhatsApp\b/i.test(ua) && /Mozilla\/5\.0/i.test(ua)) return 'whatsapp';
  return undefined;
}

export function normalizeInAppBrowserSignature(
  raw?: unknown,
  fallbackUserAgent?: string | null
): InAppBrowserSignature | undefined {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (lower === 'instagram' || lower === 'ig') return 'instagram';
    if (
      lower === 'facebook' ||
      lower === 'fb' ||
      lower === 'fban' ||
      lower === 'fbav' ||
      lower === 'fb_iab'
    ) {
      return 'facebook';
    }
    if (lower === 'whatsapp' || lower === 'wa') return 'whatsapp';
    const fromRawUa = detectInAppBrowserFromUserAgent(raw);
    if (fromRawUa) return fromRawUa;
  }
  return detectInAppBrowserFromUserAgent(fallbackUserAgent);
}

export function sanitizeAttributionPayload(
  raw: unknown,
  fallbackUserAgent?: string | null
): SourceAttributionInput | null {
  if (!raw || typeof raw !== 'object') {
    const uaSig = detectInAppBrowserFromUserAgent(fallbackUserAgent);
    return uaSig ? {inAppBrowser: uaSig} : null;
  }
  const obj = raw as Record<string, unknown>;
  const landingPath = sanitizeLandingPathValue(obj.landingPath ?? obj.landing_path);
  const rawRef = typeof obj.referrerDomain === 'string'
    ? obj.referrerDomain
    : typeof obj.referrer === 'string'
      ? obj.referrer
      : undefined;
  const cleanedRef = rawRef ? cleanReferrerHost(rawRef) || 'direct' : undefined;
  const fbclid = sanitizeAttributionToken(obj.fbclid, 120);
  const gclid = sanitizeAttributionToken(obj.gclid, 120);
  const utmSource = sanitizeAttributionToken(obj.utmSource ?? obj.utm_source, 80);
  const utmMedium = sanitizeAttributionToken(obj.utmMedium ?? obj.utm_medium, 80);
  const utmCampaign = sanitizeAttributionLabel(obj.utmCampaign ?? obj.utm_campaign, 120);
  const utmContent = sanitizeAttributionLabel(obj.utmContent ?? obj.utm_content, 120);
  const utmTerm = sanitizeAttributionLabel(obj.utmTerm ?? obj.utm_term, 120);
  const inAppBrowser = normalizeInAppBrowserSignature(
    obj.inAppBrowser ?? obj.in_app_browser,
    fallbackUserAgent
  );
  const capturedAtRaw = typeof obj.capturedAt === 'string' ? obj.capturedAt.trim() : '';
  const capturedAt =
    capturedAtRaw && Number.isFinite(Date.parse(capturedAtRaw)) ? capturedAtRaw : undefined;

  const result: SourceAttributionInput = {
    ...(landingPath ? {landingPath} : {}),
    ...(cleanedRef ? {referrerDomain: cleanedRef} : {}),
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

  return hasAttributionData(result) ? result : null;
}

/**
 * Parses a named first-party attribution cookie from a raw HTTP Cookie header string.
 * Safe against malformed encoding or oversized values; never logs or accepts PII.
 */
export function parseAttributionCookieFromHeader(
  cookieHeader: string | undefined | null,
  cookieName: string = FIRST_TOUCH_COOKIE_NAME,
  fallbackUserAgent?: string | null
): SourceAttributionInput | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name !== cookieName) continue;
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!rawVal || rawVal.length > 4096) return null;
    try {
      const decoded = decodeURIComponent(rawVal);
      const parsed = JSON.parse(decoded) as unknown;
      const sanitized = sanitizeAttributionPayload(parsed, fallbackUserAgent);
      if (sanitized?.capturedAt) {
        const ageMs = Date.now() - Date.parse(sanitized.capturedAt);
        if (Number.isFinite(ageMs) && ageMs > ATTRIBUTION_TTL_MS) {
          return null;
        }
      }
      return sanitized;
    } catch {
      return null;
    }
  }
  return null;
}

function isPaidMedium(medium: string): boolean {
  if (!medium) return false;
  return /^(cpc|ppc|paid|paid_search|paid_social|ads|ad|display|sem|cpm|retargeting|sponsored|paidsocial)$/i.test(
    medium
  );
}

function isInstagramHost(host: string): boolean {
  return host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am';
}

function isFacebookHost(host: string): boolean {
  return (
    host === 'facebook.com' ||
    host.endsWith('.facebook.com') ||
    host === 'fb.com' ||
    host.endsWith('.fb.com') ||
    host === 'fb.me'
  );
}

function isWhatsAppHost(host: string): boolean {
  return host === 'whatsapp.com' || host.endsWith('.whatsapp.com') || host === 'wa.me';
}

function isGoogleHost(host: string): boolean {
  return (
    host === 'google.com' ||
    host === 'google.co.in' ||
    host.endsWith('.google.com') ||
    host.endsWith('.google.co.in') ||
    /^google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host) ||
    /^[a-z0-9-]+\.google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host)
  );
}

/**
 * Returns true if the input has at least one real attribution signal.
 */
export function hasAttributionData(input?: SourceAttributionInput | null): boolean {
  if (!input || typeof input !== 'object') return false;
  return Boolean(
    cleanStr(input.utmSource) ||
      cleanStr(input.utmMedium) ||
      cleanStr(input.utmCampaign) ||
      cleanStr(input.utmContent) ||
      cleanStr(input.utmTerm) ||
      cleanStr(input.fbclid) ||
      cleanStr(input.gclid) ||
      cleanStr(input.referrerDomain) ||
      cleanStr(input.landingPath) ||
      normalizeInAppBrowserSignature(input.inAppBrowser)
  );
}

/**
 * Returns true when a user creation timestamp is strictly before attribution tracking went live.
 */
export function isCreatedBeforeTrackingLive(
  createdAt?: string | null,
  trackingLiveAtIso: string = TRACKING_LIVE_AT_ISO
): boolean {
  const raw = cleanStr(createdAt);
  if (!raw) return true;
  const createdMs = Date.parse(raw);
  const cutoffMs = Date.parse(trackingLiveAtIso);
  if (!Number.isFinite(createdMs) || !Number.isFinite(cutoffMs)) return true;
  return createdMs < cutoffMs;
}

/**
 * Scores attribution richness for read-side phone deduplication so that when a person
 * has multiple historical user records, the console displays the most informative source.
 */
export function scoreAttributionRichness(input?: SourceAttributionInput | null): number {
  if (!input || !hasAttributionData(input)) return 0;
  let score = 0;
  if (cleanStr(input.utmCampaign)) score += 40;
  if (cleanStr(input.utmSource)) score += 30;
  if (cleanStr(input.fbclid) || cleanStr(input.gclid)) score += 25;
  if (cleanStr(input.utmMedium)) score += 10;
  if (cleanStr(input.utmContent) || cleanStr(input.utmTerm)) score += 5;
  if (normalizeInAppBrowserSignature(input.inAppBrowser)) score += 20;
  const refHost = cleanReferrerHost(input.referrerDomain);
  if (refHost && refHost !== 'direct') score += 15;
  if (cleanStr(input.landingPath)) score += 5;
  if (refHost === 'direct') score += 1;
  return score;
}

/**
 * Picks the best attribution across multiple records for the same person and backfills
 * missing secondary fields (like landingPath or campaign) from siblings without losing
 * the winning source signal.
 */
export function pickBestAttribution(
  candidates: Array<SourceAttributionInput | null | undefined>
): SourceAttributionInput | null {
  const valid = candidates.filter((c): c is SourceAttributionInput => Boolean(c && hasAttributionData(c)));
  if (valid.length === 0) return null;

  const sorted = [...valid].sort((a, b) => scoreAttributionRichness(b) - scoreAttributionRichness(a));
  const best: SourceAttributionInput = {...sorted[0]};
  for (let i = 1; i < sorted.length; i++) {
    const alt = sorted[i];
    if (!best.landingPath && alt.landingPath) best.landingPath = alt.landingPath;
    if (!best.utmCampaign && alt.utmCampaign) best.utmCampaign = alt.utmCampaign;
    if (!best.utmContent && alt.utmContent) best.utmContent = alt.utmContent;
    if (!best.utmTerm && alt.utmTerm) best.utmTerm = alt.utmTerm;
    if (!best.inAppBrowser && alt.inAppBrowser) best.inAppBrowser = alt.inAppBrowser;
    if ((!best.referrerDomain || best.referrerDomain === 'direct') && alt.referrerDomain && alt.referrerDomain !== 'direct') {
      best.referrerDomain = alt.referrerDomain;
    }
    if (!best.fbclid && alt.fbclid) best.fbclid = alt.fbclid;
    if (!best.gclid && alt.gclid) best.gclid = alt.gclid;
  }
  return best;
}

/**
 * Normalizes raw UTM / click-ID / in-app browser / referrer data into a clean acquisition source label
 * following strict precedence:
 * 1. utm params (utm_source / utm_medium)
 * 2. fbclid or Instagram/Facebook in-app browser UA (Instagram, FBAN, FBAV, FB_IAB) or FB/IG referrer
 *    -> 'Instagram' or 'Facebook/Meta ads' (paid when utm_medium is paid/cpc or fbclid is present)
 * 3. gclid -> 'Google ads'
 * 4. WhatsApp -> 'WhatsApp'
 * 5. google referrer -> 'Google organic'
 * 6. other referrer -> 'Other (<domain>)'
 * 7. nothing -> 'Direct'
 * 'Unknown (before tracking)' is returned ONLY when there is no attribution AND the user
 * was created before tracking went live (or has no post-tracking creation timestamp).
 */
export function normalizeAcquisitionSource(
  input?: SourceAttributionInput | null,
  options?: AttributionClassificationOptions
): string {
  const inApp = normalizeInAppBrowserSignature(input?.inAppBrowser, options?.userAgent);

  if (!hasAttributionData(input) && !inApp) {
    const cutoff = options?.trackingLiveAtIso || TRACKING_LIVE_AT_ISO;
    const createdAt = options?.createdAt;
    if (createdAt && !isCreatedBeforeTrackingLive(createdAt, cutoff)) {
      return 'Direct';
    }
    return UNKNOWN_ACQUISITION_SOURCE;
  }

  const utmSource = cleanTokenLower(input?.utmSource);
  const utmMedium = cleanTokenLower(input?.utmMedium);
  const fbclid = cleanStr(input?.fbclid);
  const gclid = cleanStr(input?.gclid);
  const refHost = cleanReferrerHost(input?.referrerDomain);
  const isPaid = Boolean(fbclid) || Boolean(gclid) || isPaidMedium(utmMedium);

  // 1. UTM params (highest precedence)
  if (utmSource) {
    // Google ads via UTM
    if (
      (utmSource === 'google' ||
        utmSource === 'adwords' ||
        utmSource === 'google_ads' ||
        utmSource === 'googleads') &&
      (utmSource === 'adwords' ||
        utmSource === 'google_ads' ||
        utmSource === 'googleads' ||
        isPaidMedium(utmMedium) ||
        Boolean(gclid))
    ) {
      return 'Google ads';
    }
    if (utmSource === 'google') {
      return 'Google organic';
    }

    // Instagram via UTM: paid medium -> 'Instagram ads', distinct from organic 'Instagram'
    if (utmSource === 'ig_ads' || utmSource === 'instagram_ads') {
      return 'Instagram ads';
    }
    if (utmSource === 'ig' || utmSource === 'instagram' || utmSource === 'insta') {
      return isPaidMedium(utmMedium) ? 'Instagram ads' : 'Instagram';
    }

    // Messenger ads via Meta placement UTM (`msg` / `messenger`)
    if (
      utmSource === 'msg' ||
      utmSource === 'messenger' ||
      utmSource === 'fb_msg' ||
      utmSource === 'messenger_ads'
    ) {
      return 'Messenger ads';
    }

    // Audience Network via Meta placement UTM (`an` / `audience_network`)
    if (
      utmSource === 'an' ||
      utmSource === 'audience_network' ||
      utmSource === 'audiencenetwork'
    ) {
      return 'Audience Network';
    }

    // Facebook / Meta ads via UTM (case-insensitive)
    if (
      utmSource === 'fb' ||
      utmSource === 'facebook' ||
      utmSource === 'meta' ||
      utmSource === 'fb_ads' ||
      utmSource === 'meta_ads' ||
      utmSource === 'facebook_ads' ||
      utmSource === 'paid_social'
    ) {
      return 'Facebook/Meta ads';
    }

    // WhatsApp via UTM
    if (utmSource === 'whatsapp' || utmSource === 'wa' || utmSource === 'whatsapp_share') {
      return 'WhatsApp';
    }

    // Explicit direct UTM
    if (utmSource === 'direct' || utmSource === '(direct)') {
      return 'Direct';
    }

    // Domain-like utm_source (e.g. utm_source=quora.com)
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(utmSource)) {
      return `Other (${utmSource.replace(/^www\./, '')})`;
    }

    // Referral medium with an external referrer host
    if (utmMedium === 'referral' && refHost && refHost !== 'direct') {
      return `Other (${refHost})`;
    }

    return 'Other';
  }

  // 2. fbclid or Instagram/Facebook in-app browser UA (Instagram, FBAN, FBAV, FB_IAB) or FB/IG referrer
  if (inApp === 'instagram' || isInstagramHost(refHost)) {
    return 'Instagram';
  }
  if (fbclid || inApp === 'facebook' || isFacebookHost(refHost)) {
    return 'Facebook/Meta ads';
  }

  // 3. gclid -> Google ads
  if (gclid) {
    return 'Google ads';
  }

  // 4. WhatsApp (in-app browser or referrer)
  if (inApp === 'whatsapp' || isWhatsAppHost(refHost)) {
    return 'WhatsApp';
  }

  // 5. Google referrer -> Google organic
  if (isGoogleHost(refHost)) {
    return isPaid ? 'Google ads' : 'Google organic';
  }

  // 6. Other external referrer -> Other (<domain>)
  if (refHost && refHost !== 'direct') {
    return `Other (${refHost})`;
  }

  // 7. Nothing external -> Direct
  return 'Direct';
}

export function extractNormalizedUserAttribution(
  input?: SourceAttributionInput | null,
  options?: AttributionClassificationOptions
): NormalizedUserAttribution {
  const source = normalizeAcquisitionSource(input, options);
  const utmCampaign = decodeAttributionDisplayValue(input?.utmCampaign);
  const utmContent = decodeAttributionDisplayValue(input?.utmContent);
  const fbclid = cleanStr(input?.fbclid);
  const gclid = cleanStr(input?.gclid);
  const utmMedium = cleanTokenLower(input?.utmMedium);
  const isPaid = Boolean(fbclid) || Boolean(gclid) || isPaidMedium(utmMedium);

  if (source === UNKNOWN_ACQUISITION_SOURCE) {
    return {
      source: UNKNOWN_ACQUISITION_SOURCE,
      campaign: '—',
      adName: '—',
      landingPage: '—',
      isPaid: false,
    };
  }

  const campaign = utmCampaign || (fbclid ? META_UNTAGGED_CAMPAIGN : '—');
  const adName = utmContent || '—';
  const landingPage = cleanStr(input?.landingPath) || '—';
  return {source, campaign, adName, landingPage, isPaid};
}

const BOT_OR_AUTOMATED_UA_RE =
  /\b(bot|crawler|spider|slurp|mediapartners|adsbot|googlebot|bingbot|yandex|baiduspider|duckduckbot|applebot|semrush|ahrefs|mj12bot|dotbot|petalbot|bytespider|gptbot|claudebot|ccbot|facebookexternalhit|facebot|twitterbot|slackbot|linkedinbot|telegrambot|discordbot|pinterest|headlesschrome|headless|playwright|puppeteer|phantomjs|selenium|webdriver|lighthouse|chrome-lighthouse|pagespeed|prerender|rendertron|jsdom|happy-dom|gtmetrix|pingdom|uptime|statuscake|datadog|newrelic|curl|wget|python-requests|httpclient|go-http-client|java\/|okhttp|axios|node-fetch|undici|scrapy|postmanruntime)\b/i;

const WHATSAPP_PREVIEW_BOT_RE = /^WhatsApp\/\d/i;

const TABLET_UA_RE =
  /iPad|Tablet|PlayBook|Silk|Kindle|KFAPWI|KFTHWI|KFOT|SM-T\d|GT-P\d|Tab\s|Nexus\s?(7|9|10)|Lenovo\s?Tab|Mi\s?Pad/i;

const MOBILE_UA_RE =
  /iPhone|iPod|Windows Phone|IEMobile|Opera Mini|BlackBerry|BB10|webOS|Mobile\b|Mobi\b|CriOS.*Mobile|FxiOS/i;

/**
 * Returns true when the User-Agent or request headers indicate a bot, crawler,
 * headless browser, synthetic monitor, or prerenderer that should never inflate
 * human session counts or skew device ratios.
 */
export function isBotOrAutomatedTraffic(
  userAgent?: string | null,
  headers?: Record<string, string | string[] | undefined>
): boolean {
  const ua = cleanStr(userAgent);
  if (ua && (BOT_OR_AUTOMATED_UA_RE.test(ua) || WHATSAPP_PREVIEW_BOT_RE.test(ua))) {
    return true;
  }
  if (headers) {
    const readHeader = (key: string): string => {
      const val = headers[key] ?? headers[key.toLowerCase()];
      if (Array.isArray(val)) return String(val[0] ?? '').trim().toLowerCase();
      return typeof val === 'string' ? val.trim().toLowerCase() : '';
    };
    const purpose = readHeader('sec-purpose') || readHeader('purpose') || readHeader('x-purpose');
    if (purpose.includes('prefetch') || purpose.includes('prerender') || purpose.includes('preview')) {
      return true;
    }
    if (readHeader('x-prerender') === '1' || readHeader('x-prerender') === 'true') {
      return true;
    }
    if (readHeader('x-divyantar-prerender') === '1') {
      return true;
    }
  }
  return false;
}

export interface DeviceDetectionInput {
  userAgent?: string | null;
  secChUaMobile?: string | null;
  clientDeviceType?: unknown;
  maxTouchPoints?: number | null;
  viewportWidth?: number | null;
}

/**
 * Classifies mobile vs tablet vs desktop cleanly without storing raw User-Agent strings.
 * Checks client-provided deviceType, tablet tokens (iPad / Android tablets / iPadOS touch Macs),
 * Client Hints (`Sec-CH-UA-Mobile`), and standard User-Agent signals.
 */
export function detectDeviceType(input: DeviceDetectionInput): DeviceType {
  if (
    input.clientDeviceType === 'mobile' ||
    input.clientDeviceType === 'tablet' ||
    input.clientDeviceType === 'desktop'
  ) {
    return input.clientDeviceType;
  }

  const ua = cleanStr(input.userAgent);
  const chMobile = cleanStr(input.secChUaMobile);
  const touchPoints =
    typeof input.maxTouchPoints === 'number' && Number.isFinite(input.maxTouchPoints)
      ? input.maxTouchPoints
      : 0;
  const width =
    typeof input.viewportWidth === 'number' && Number.isFinite(input.viewportWidth)
      ? input.viewportWidth
      : null;

  const isChMobileTrue = chMobile === '?1' || chMobile === 'true' || chMobile === '1';
  if (ua) {
    if (TABLET_UA_RE.test(ua)) {
      return 'tablet';
    }
    if (/Android/i.test(ua) && !/Mobile/i.test(ua) && !isChMobileTrue) {
      return 'tablet';
    }
    if (/Macintosh/i.test(ua) && touchPoints > 1) {
      return 'tablet';
    }
  }

  if (chMobile === '?1' || chMobile === 'true' || chMobile === '1') {
    if (width !== null && width >= 768 && width <= 1180 && touchPoints > 1) {
      return 'tablet';
    }
    return 'mobile';
  }

  if (ua && (MOBILE_UA_RE.test(ua) || (/Android/i.test(ua) && /Mobile/i.test(ua)))) {
    return 'mobile';
  }

  if (chMobile === '?0' || chMobile === 'false' || chMobile === '0') {
    return 'desktop';
  }
  if (ua && /Windows|Macintosh|Mac OS X|Linux|X11|CrOS/i.test(ua)) {
    return 'desktop';
  }

  return 'unknown';
}

export function detectDeviceTypeFromUserAgent(userAgent?: string | null): DeviceType {
  return detectDeviceType({userAgent});
}

export function normalizeDeviceType(
  raw?: unknown,
  userAgent?: string | null,
  secChUaMobile?: string | null
): DeviceType {
  return detectDeviceType({
    clientDeviceType: raw,
    userAgent,
    secChUaMobile,
  });
}

export function detectClientDeviceType(): DeviceType {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = typeof navigator.userAgent === 'string' ? navigator.userAgent : '';
  const uaData = (navigator as Navigator & {userAgentData?: {mobile?: boolean}}).userAgentData;
  const maxTouchPoints =
    typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;
  const viewportWidth =
    typeof window !== 'undefined' && typeof window.innerWidth === 'number'
      ? window.innerWidth
      : null;

  const secChUaMobile =
    typeof uaData?.mobile === 'boolean' ? (uaData.mobile ? '?1' : '?0') : null;

  return detectDeviceType({
    userAgent: ua,
    secChUaMobile,
    maxTouchPoints,
    viewportWidth,
  });
}
