import {getLaunchFlag, getLaunchTestOverride, LAUNCH_DEFAULTS} from './launchDefaults.ts';

/**
 * Resolves the canonical public base URL for links, sitemaps, robots.txt, and OG tags.
 * PUBLIC_BASE_URL is a code-controlled non-secret flag in `api/config/launchDefaults.ts`
 * and ignores `process.env.PUBLIC_BASE_URL` so stale secret-store entries cannot corrupt links.
 */

export interface RequestLikeForBaseUrl {
  protocol?: string;
  headers?: Record<string, string | string[] | undefined>;
  get?: (name: string) => string | undefined;
}

function sanitizeBaseUrl(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed === 'MY_APP_URL') return '';
  if (!/^https?:\/\/[a-z0-9.-]+(:\d+)?(\/.*)?$/i.test(trimmed)) return '';
  return trimmed.replace(/\/+$/, '');
}

function readHeaderValue(
  req: RequestLikeForBaseUrl | undefined,
  name: string
): string {
  if (!req) return '';
  if (typeof req.get === 'function') {
    const val = req.get(name);
    if (val) return val;
  }
  const headers = req.headers;
  if (!headers) return '';
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(direct)) return direct[0] || '';
  return direct || '';
}

export function getPublicBaseUrl(
  req?: RequestLikeForBaseUrl,
  explicitEnv?: Record<string, string | undefined>
): string {
  // Explicit non-process env object passed directly in isolated unit tests (e.g. testing host fallback)
  const useExplicitHostFallback =
    explicitEnv !== undefined && explicitEnv !== process.env && explicitEnv.PUBLIC_BASE_URL === '';

  if (!useExplicitHostFallback) {
    const testOverride = getLaunchTestOverride('PUBLIC_BASE_URL');
    if (testOverride !== undefined) {
      const cleaned = sanitizeBaseUrl(testOverride);
      if (cleaned) return cleaned;
    } else {
      const fromDefault = sanitizeBaseUrl(getLaunchFlag('PUBLIC_BASE_URL'));
      if (fromDefault) return fromDefault;
    }
  }

  const rawHost = (
    readHeaderValue(req, 'x-forwarded-host') ||
    readHeaderValue(req, 'host')
  )
    .split(',')[0]
    .trim();

  if (rawHost && /^[a-z0-9.-]+(:\d+)?$/i.test(rawHost)) {
    const rawProto = (
      readHeaderValue(req, 'x-forwarded-proto') ||
      req?.protocol ||
      (rawHost.startsWith('localhost') || rawHost.startsWith('127.0.0.1') ? 'http' : 'https')
    )
      .split(',')[0]
      .trim()
      .toLowerCase();
    const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : 'https';
    return `${proto}://${rawHost}`;
  }

  return sanitizeBaseUrl(LAUNCH_DEFAULTS.PUBLIC_BASE_URL);
}
