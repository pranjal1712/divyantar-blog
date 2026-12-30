import {LAUNCH_DEFAULTS} from '../api/config/launchDefaults.ts';
import {
  buildAbsoluteUrl,
  getPublishedSitemapRoutes,
  normalizeCanonicalBaseUrl,
} from '../config/publicSeo.ts';

export const INDEXNOW_ENDPOINTS = [
  'https://api.indexnow.org/indexnow',
  'https://yandex.com/indexnow',
] as const;

export interface IndexNowPayload {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
}

export function buildIndexNowPayload(
  baseUrl: string = LAUNCH_DEFAULTS.PUBLIC_BASE_URL,
  paths: readonly string[] = getPublishedSitemapRoutes(),
  key: string = LAUNCH_DEFAULTS.INDEXNOW_KEY
): IndexNowPayload {
  const cleanBase = normalizeCanonicalBaseUrl(baseUrl);
  const host = new URL(cleanBase).host;
  const keyLocation = buildAbsoluteUrl(cleanBase, `/${key}.txt`);
  const urlList = paths.map((p) =>
    /^https?:\/\//i.test(p) ? p : buildAbsoluteUrl(cleanBase, p)
  );
  return {
    host,
    key,
    keyLocation,
    urlList,
  };
}

export interface IndexNowPingResult {
  endpoint: string;
  ok: boolean;
  status: number;
}

export async function pingIndexNow(
  options?: {
    baseUrl?: string;
    paths?: readonly string[];
    key?: string;
    fetchImpl?: typeof fetch;
  }
): Promise<IndexNowPingResult[]> {
  const payload = buildIndexNowPayload(
    options?.baseUrl,
    options?.paths,
    options?.key
  );
  const fetcher = options?.fetchImpl ?? fetch;
  const results: IndexNowPingResult[] = [];

  for (const endpoint of INDEXNOW_ENDPOINTS) {
    try {
      const res = await fetcher(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json; charset=utf-8'},
        body: JSON.stringify(payload),
      });
      results.push({
        endpoint,
        ok: res.status >= 200 && res.status < 300,
        status: res.status,
      });
    } catch {
      results.push({endpoint, ok: false, status: 0});
    }
  }

  return results;
}

const isDirectCliRun =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.endsWith('pingIndexNow.ts');

if (isDirectCliRun) {
  const customPaths = process.argv.slice(2).filter((arg) => arg.startsWith('/'));
  const targetPaths = customPaths.length > 0 ? customPaths : getPublishedSitemapRoutes();
  void pingIndexNow({paths: targetPaths}).then((results) => {
    for (const r of results) {
      console.log(`[indexnow] ${r.endpoint} -> HTTP ${r.status} (${r.ok ? 'ok' : 'failed'})`);
    }
  });
}
