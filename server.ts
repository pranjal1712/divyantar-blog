import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';
import {getAiModelConfig} from './api/ai/config.ts';
import {getBlogPage} from './api/blog/pages.ts';
import {loadBlogRenderer, renderBlogPage} from './api/blog/render.ts';
import {createBlogPostsRouter, createBlogRefreshMiddleware} from './api/blog/routes.ts';
import {getAskFreeDailyLimit} from './api/ask/service.ts';
import {ensureBetaSessionSecretLoaded} from './api/auth/betaSessionToken.ts';
import {
  formatStartupConfigLogLines,
  getLaunchFlagsSnapshot,
  getPaymentProvider,
  getStartupSecretsStatus,
} from './api/config/launchFlags.ts';
import {getPublicBaseUrl} from './api/config/publicUrl.ts';
import {createApiRouter} from './api/index.ts';
import {startLegacyFirestoreMigrationScheduler} from './api/migration/legacyFirestoreMigration.ts';
import {reportServerError} from './api/observability/errorReporting.ts';
import {isTestingOpenReportEnabled} from './api/orders/service.ts';
import {createCompressionMiddleware} from './api/compressionMiddleware.ts';
import {
  createPublicRobotsHeaderMiddleware,
  createPublicSiteCrawlerRouter,
} from './api/publicSiteRoutes.ts';
import {createCanonicalRedirectMiddleware} from './api/publicRedirectMiddleware.ts';
import {createSecurityHeadersMiddleware} from './api/securityHeadersMiddleware.ts';
import {BRAND_NAME} from './config/brand.ts';
import {
  injectSeoIntoHtml,
  isKnownAppOrStaffRoute,
  isPublicSiteRoute,
  normalizePublicPath,
} from './config/publicSeo.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

interface PrerenderManifest {
  generatedAt: string;
  routes: Record<string, string>;
  notFoundHtml: string;
}

function loadPrerenderManifest(distDir: string): PrerenderManifest | null {
  try {
    const manifestPath = path.join(distDir, 'prerendered.json');
    if (!fs.existsSync(manifestPath)) return null;
    const raw = fs.readFileSync(manifestPath, 'utf8');
    return JSON.parse(raw) as PrerenderManifest;
  } catch {
    return null;
  }
}

function isAssetLikeRequest(reqPath: string): boolean {
  if (
    reqPath.startsWith('/@') ||
    reqPath.startsWith('/src/') ||
    reqPath.startsWith('/node_modules/') ||
    reqPath.startsWith('/assets/')
  ) {
    return true;
  }
  const lastSeg = reqPath.split('/').pop() || '';
  return /\.[a-z0-9]{1,8}$/i.test(lastSeg);
}

async function startServer() {
  const app = express();

  // Test copy only: keep every page out of Google. Never copy this to the live site.
  app.use((_req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });
  const httpServer = http.createServer(app);
  // Security headers (HSTS, CSP, COOP, X-Content-Type-Options, Referrer-Policy, Permissions-Policy)
  app.use(createSecurityHeadersMiddleware());

  // Brotli / gzip compression for HTML, JS, CSS, JSON, XML, SVG, and text responses
  app.use(createCompressionMiddleware());

  app.use(
    express.json({
      limit: '64kb',
      verify: (req, _res, buf) => {
        (req as express.Request & {rawBody?: Buffer}).rawBody = buf;
      },
    })
  );

  // Enforce non-www and trailing-slash normalisation with 301 redirects
  app.use(createCanonicalRedirectMiddleware());

  // Serve favicon cleanly to avoid 404 console errors in preview/browsers
  app.get('/favicon.ico', (_req, res) => {
    res.type('image/svg+xml');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(path.join(__dirname, 'public', 'icon.svg'));
  });

  // X-Robots-Tag HTTP header for non-indexed routes (/rashi/*, /hi/* while INDEX_RASHI_AND_HINDI=false, app, console, 404)
  app.use(createPublicRobotsHeaderMiddleware());

  // Public crawler endpoints (/robots.txt, /sitemap.xml)
  app.use(createPublicSiteCrawlerRouter());

  // Allow Vite dev middleware to serve the shared non-secret module imported by client code
  // (in production builds, Rollup bundles it directly into the client JS).
  const isDevSharedApiModule = (req: express.Request): boolean =>
    process.env.NODE_ENV !== 'production' &&
    req.method === 'GET' &&
    (req.path === '/config/launchDefaults.ts' || req.path === '/config/launchDefaults');

  // Blog tool (needs BLOG_API_KEY). Before the API router, because blog texts are not messages from users.
  app.use('/api/blog-posts', createBlogPostsRouter());

  // API routes
  const apiRouter = createApiRouter();
  app.use('/api', (req, res, next) => {
    if (isDevSharedApiModule(req)) return next();
    return apiRouter(req, res, next);
  });

  // Fallback for unknown /api paths
  app.use('/api', (req, res, next) => {
    if (isDevSharedApiModule(req)) return next();
    res.status(404).json({error: 'Not found'});
  });

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    // Disable Vite HMR WebSocket by default in preview/proxy environments unless explicitly enabled
    const enableHmr = process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: enableHmr ? {server: httpServer} : false,
        ...(enableHmr ? {} : {ws: false, watch: null}),
      },
      appType: 'spa',
    });
    if (!enableHmr) {
      // Serve a WebSocket-free Vite client shim so dev CSS injection works without
      // triggering "Error: WebSocket closed without opened." behind HTTPS proxies.
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(`const sheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return { data: {}, accept: noop, acceptDeps: noop, acceptExports: noop, prune: noop, dispose: noop, decline: noop, invalidate: noop, on: noop, off: noop, send: noop };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    // Serve static files from public/ cleanly before SSR fallback
    app.use(express.static(path.resolve(__dirname, 'public'), {index: false}));

    // Server-side render public pages + inject per-route SEO/analytics, client-only noindex for app/console/admin, real 404 for unknown routes
    app.get('*', async (req, res, next) => {
      if (isAssetLikeRequest(req.path)) {
        return next();
      }
      const accept = String(req.headers.accept || '');
      if (accept && !accept.includes('text/html') && !accept.includes('*/*')) {
        return next();
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const transformed = (
          await vite.transformIndexHtml(req.originalUrl, rawHtml)
        ).replace(
          '</head>',
          () => {
            const devLinks = ['<link rel="stylesheet" href="/src/public.css?direct" />'];
            if (isKnownAppOrStaffRoute(normalizePublicPath(req.path))) {
              devLinks.push('<link rel="stylesheet" href="/src/index.css?direct" />');
            }
            return `${devLinks.join('\n    ')}\n  </head>`;
          }
        );
        const normalized = normalizePublicPath(req.path);
        const baseUrl = getPublicBaseUrl(req);

        const blogPage = getBlogPage(normalized);
        if (blogPage) {
          const blogMod = (await vite.ssrLoadModule('/src/entry-blog-server.tsx')) as {
            renderBlogPageMarkup: (data: unknown) => string;
          };
          const withSeo = injectSeoIntoHtml(transformed, normalized, baseUrl, {
            prerenderedBodyHtml: blogMod.renderBlogPageMarkup(blogPage.data),
            page: blogPage.seo,
            pageData: blogPage.data,
          });
          return res.status(200).set({'Content-Type': 'text/html; charset=utf-8'}).end(withSeo);
        }

        if (isPublicSiteRoute(normalized)) {
          const ssrMod = (await vite.ssrLoadModule('/src/entry-server.tsx')) as {
            renderPublicPageMarkup: (p: string) => {html: string; status: 200 | 404};
          };
          const rendered = ssrMod.renderPublicPageMarkup(normalized);
          const withSeo = injectSeoIntoHtml(transformed, normalized, baseUrl, {
            prerenderedBodyHtml: rendered.html,
          });
          return res.status(200).set({'Content-Type': 'text/html; charset=utf-8'}).end(withSeo);
        }

        if (isKnownAppOrStaffRoute(normalized)) {
          const withSeo = injectSeoIntoHtml(transformed, normalized, baseUrl);
          return res.status(200).set({'Content-Type': 'text/html; charset=utf-8'}).end(withSeo);
        }

        const ssrMod = (await vite.ssrLoadModule('/src/entry-server.tsx')) as {
          renderPublicPageMarkup: (p: string) => {html: string; status: 200 | 404};
        };
        const rendered404 = ssrMod.renderPublicPageMarkup('/__404__');
        const withSeo = injectSeoIntoHtml(transformed, normalized, baseUrl, {
          prerenderedBodyHtml: rendered404.html,
        });
        return res.status(404).set({'Content-Type': 'text/html; charset=utf-8'}).end(withSeo);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const distIndexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
    const prerenderManifest = loadPrerenderManifest(distDir);
    await loadBlogRenderer();

    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const normalizedFile = filePath.replace(/\\/g, '/');
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest' ||
            /^workbox-.*\.js$/.test(base)
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (normalizedFile.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
        },
      })
    );

    app.get('*', (req, res) => {
      const normalized = normalizePublicPath(req.path);
      const baseUrl = getPublicBaseUrl(req);

      const blogPage = getBlogPage(normalized);
      if (blogPage) {
        const withSeo = injectSeoIntoHtml(distIndexHtml, normalized, baseUrl, {
          prerenderedBodyHtml: renderBlogPage(blogPage),
          page: blogPage.seo,
          pageData: blogPage.data,
        });
        return res
          .status(200)
          .set({
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache',
          })
          .end(withSeo);
      }

      if (isPublicSiteRoute(normalized)) {
        const prerenderedBodyHtml = prerenderManifest?.routes?.[normalized];
        const withSeo = injectSeoIntoHtml(distIndexHtml, normalized, baseUrl, {
          prerenderedBodyHtml,
        });
        return res
          .status(200)
          .set({
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache',
          })
          .end(withSeo);
      }

      if (isKnownAppOrStaffRoute(normalized)) {
        const withSeo = injectSeoIntoHtml(distIndexHtml, normalized, baseUrl);
        return res
          .status(200)
          .set({
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache',
          })
          .end(withSeo);
      }

      const withSeo = injectSeoIntoHtml(distIndexHtml, normalized, baseUrl, {
        prerenderedBodyHtml: prerenderManifest?.notFoundHtml,
      });
      return res
        .status(404)
        .set({
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
        })
        .end(withSeo);
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    const secrets = getStartupSecretsStatus();
    const flags = getLaunchFlagsSnapshot();
    const askQuota = getAskFreeDailyLimit();
    const models = getAiModelConfig();
    const configLines = formatStartupConfigLogLines();
    for (const line of configLines) {
      if (line.startsWith('[config] ignoring env ')) {
        console.warn(line);
      } else {
        console.log(line);
      }
    }
    console.log(`gemini key present: ${secrets.geminiKeyConfigured ? 'yes' : 'no'}`);
    console.log(
      `ai models: gemini=${models.geminiModel} (fast=${models.geminiFastModel}) [gemini-only]`
    );
    console.log(
      `launch defaults: auth=${String(flags.authMode)} paywall=${String(flags.paywallMode)} payments=${String(flags.paymentsMode)} provider=${String(flags.paymentProvider)} subscriptions=${String(flags.subscriptionsEnabled)}`
    );
    console.log(`testingOpenReport: ${isTestingOpenReportEnabled() ? 'yes' : 'no'}`);
    console.log(
      `askFreeDailyLimit: ${askQuota.dailyLimit}${askQuota.testingMode ? ' (testing)' : ''}`
    );
    if (getPaymentProvider() === 'razorpay' && !secrets.razorpayConfigured) {
      console.warn(
        `[razorpay][config_missing] ${JSON.stringify({
          checkoutDisabled: true,
          keyMode: secrets.razorpayMode,
          reason: 'RAZORPAY_KEY_ID and/or RAZORPAY_KEY_SECRET not configured',
        })}`
      );
    }
    if (!secrets.jobSecretConfigured) {
      console.warn(
        `[jobs][config_missing] ${JSON.stringify({
          jobsDisabled: true,
          reason: 'JOB_SECRET not configured; /api/jobs/* endpoints disabled',
        })}`
      );
    }
    console.log(`${BRAND_NAME} server listening on http://localhost:${PORT}`);

    if (process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
      void ensureBetaSessionSecretLoaded();
      startLegacyFirestoreMigrationScheduler();
    }
  });
}

process.on('unhandledRejection', (reason) => {
  reportServerError(reason, {route: 'process.unhandledRejection', source: 'server'});
});

process.on('uncaughtException', (err) => {
  reportServerError(err, {route: 'process.uncaughtException', source: 'server'});
});

startServer().catch((err) => {
  reportServerError(err, {route: 'server.start', source: 'server'});
  console.error('Failed to start server:', err);
  process.exit(1);
});
