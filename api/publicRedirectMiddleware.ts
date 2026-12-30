import type express from 'express';

const STATIC_EXT_RE = /\.[a-z0-9]{1,8}$/i;

function readHeader(req: express.Request, name: string): string {
  const val = req.get(name);
  return (val || '').split(',')[0].trim();
}

/**
 * Enforces:
 * 1. www -> non-www 301 redirect (e.g. www.divyantar.com -> https://divyantar.com)
 * 2. Trailing-slash normalisation via 301 redirect (e.g. /pricing/ -> /pricing, /hi/ -> /hi)
 *
 * Skips /api/* routes, Vite dev internals, static files with extensions, and non-GET/HEAD methods.
 */
export function createCanonicalRedirectMiddleware(): express.RequestHandler {
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return next();
    }

    const reqPath = req.path || '/';
    if (
      reqPath.startsWith('/api/') ||
      reqPath === '/api' ||
      reqPath.startsWith('/@') ||
      reqPath.startsWith('/src/') ||
      reqPath.startsWith('/node_modules/')
    ) {
      return next();
    }

    const queryIndex = req.originalUrl.indexOf('?');
    const querySuffix = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';

    // 1. www -> non-www 301 redirect
    const rawHost = readHeader(req, 'x-forwarded-host') || readHeader(req, 'host');
    if (rawHost && /^www\./i.test(rawHost)) {
      const nonWwwHost = rawHost.replace(/^www\./i, '');
      const normalizedPath =
        reqPath.length > 1 && reqPath.endsWith('/') && !STATIC_EXT_RE.test(reqPath)
          ? reqPath.replace(/\/+$/, '') || '/'
          : reqPath;
      const protoHeader = readHeader(req, 'x-forwarded-proto') || req.protocol || 'https';
      const proto = protoHeader === 'http' && nonWwwHost.startsWith('localhost') ? 'http' : 'https';
      return res.redirect(301, `${proto}://${nonWwwHost}${normalizedPath}${querySuffix}`);
    }

    // 2. Trailing-slash normalisation (preserve root `/`)
    if (reqPath.length > 1 && reqPath.endsWith('/') && !STATIC_EXT_RE.test(reqPath)) {
      const stripped = reqPath.replace(/\/+$/, '') || '/';
      return res.redirect(301, `${stripped}${querySuffix}`);
    }

    return next();
  };
}
