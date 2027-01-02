import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';
import {
  LAUNCH_DEFAULTS,
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {createCompressionMiddleware} from '../api/compressionMiddleware.ts';
import {createCanonicalRedirectMiddleware} from '../api/publicRedirectMiddleware.ts';
import {
  createPublicRobotsHeaderMiddleware,
  createPublicSiteCrawlerRouter,
} from '../api/publicSiteRoutes.ts';
import {createSecurityHeadersMiddleware} from '../api/securityHeadersMiddleware.ts';
import {RASHI_PAGES, TOPIC_PAGES_EN, TOPIC_PAGES_HI} from '../config/contentPages.ts';
import {
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemapXml,
  getPublishedSitemapRoutes,
  injectSeoIntoHtml,
  isRashiOrHindiRoute,
  PUBLIC_SEO_BY_PATH,
  PUBLIC_SITE_ROUTES,
  shouldLoadAnalyticsOnPath,
} from '../config/publicSeo.ts';
import {renderPublicPageMarkup} from '../src/entry-server.tsx';
import {
  resetLastTrackedPageViewForTest,
  sanitizeAnalyticsParams,
  trackAnalyticsEvent,
  trackPageView,
} from '../src/lib/analytics.ts';
import {resetLandingAttributionForTest} from '../src/lib/landingAttribution.ts';

const ROOT = process.cwd();
const RAW_INDEX_HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMain(html: string): string {
  const m = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  return m ? m[1] : html;
}

function extractJsonLdNodes(html: string): Array<Record<string, unknown>> {
  const matches = Array.from(
    html.matchAll(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi)
  );
  const nodes: Array<Record<string, unknown>> = [];
  for (const m of matches) {
    const parsed = JSON.parse(m[1]) as Record<string, unknown>;
    if (Array.isArray(parsed['@graph'])) {
      for (const item of parsed['@graph']) {
        if (item && typeof item === 'object') {
          nodes.push(item as Record<string, unknown>);
        }
      }
    } else {
      nodes.push(parsed);
    }
  }
  return nodes;
}

async function requestLocal(
  app: express.Express,
  reqPath: string,
  headers: Record<string, string> = {}
): Promise<{status: number; location: string; body: string; contentType: string}> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${reqPath}`, {
      headers,
      redirect: 'manual',
    });
    const body = await res.text();
    return {
      status: res.status,
      location: res.headers.get('location') || '',
      contentType: res.headers.get('content-type') || '',
      body,
    };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('SEO + Analytics + Prerendering + Content Pages', () => {
  afterEach(() => {
    resetLaunchFlagOverridesForTest();
    resetLastTrackedPageViewForTest();
    resetLandingAttributionForTest();
    delete (globalThis as {window?: unknown}).window;
    delete (globalThis as {document?: unknown}).document;
  });

  it('1) Prerenders all 31 public pages with real visible text, one <h1>, zero Unicode tofu, and footer links to all hub & content pages', () => {
    expect(PUBLIC_SITE_ROUTES).toHaveLength(31);
    expect(RASHI_PAGES).toHaveLength(12);
    expect(TOPIC_PAGES_EN).toHaveLength(4);
    expect(TOPIC_PAGES_HI).toHaveLength(4);

    const unicodeAstroRe = /[\u2609-\u2653\u{1FA90}]/u;

    for (const route of PUBLIC_SITE_ROUTES) {
      const rendered = renderPublicPageMarkup(route);
      expect(rendered.status, `${route} should return 200`).toBe(200);

      const h1s = rendered.html.match(/<h1\b/gi) ?? [];
      expect(h1s.length, `${route} must have exactly one <h1>`).toBe(1);

      const visibleText = stripTags(rendered.html);
      expect(
        visibleText.length,
        `${route} must serve real prerendered text (got ${visibleText.length} chars)`
      ).toBeGreaterThan(450);

      expect(rendered.html, `${route} must not render Unicode astro glyphs`).not.toMatch(
        unicodeAstroRe
      );

      // Injecting into HTML embeds rendered markup directly inside <div id="root">
      const fullHtml = injectSeoIntoHtml(RAW_INDEX_HTML, route, 'https://divyantar.com', {
        prerenderedBodyHtml: rendered.html,
      });
      expect(fullHtml).toContain('<div id="root"><div');
      expect(fullHtml).not.toContain('<div id="root"></div>');
    }

    // Home footer links all 21 new content/Hindi pages
    const homeHtml = renderPublicPageMarkup('/').html;
    const footerMatch = homeHtml.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i);
    const footerHtml = footerMatch ? footerMatch[1] : '';
    for (const r of RASHI_PAGES) {
      expect(footerHtml, `footer missing /rashi/${r.slug}`).toContain(`href="/rashi/${r.slug}"`);
    }
    for (const t of TOPIC_PAGES_EN) {
      expect(footerHtml, `footer missing ${t.path}`).toContain(`href="${t.path}"`);
    }
    expect(footerHtml).toContain('href="/rashi"');
    expect(footerHtml).toContain('href="/guides"');
    expect(footerHtml).toContain('href="/hi"');
    for (const ht of TOPIC_PAGES_HI) {
      expect(footerHtml, `footer missing ${ht.path}`).toContain(`href="${ht.path}"`);
    }
  });

  it('2) Enforces per-page head tags: unique title (<60 chars), unique description (<155 chars), non-www canonical, 1200x630 OG image, twitter card, lang & hreflang', () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();

    for (const route of PUBLIC_SITE_ROUTES) {
      const meta = PUBLIC_SEO_BY_PATH[route];
      expect(meta.title.length, `${route} title "${meta.title}" exceeds 60 chars`).toBeLessThanOrEqual(
        60
      );
      expect(
        meta.description.length,
        `${route} description (${meta.description.length} chars) exceeds 155 chars`
      ).toBeLessThanOrEqual(155);

      titles.add(meta.title);
      descriptions.add(meta.description);

      const html = injectSeoIntoHtml(RAW_INDEX_HTML, route, 'https://www.divyantar.com');
      const expectedCanonical =
        route === '/' ? 'https://divyantar.com/' : `https://divyantar.com${route}`;

      expect(html).toContain(`<link rel="canonical" href="${expectedCanonical}" />`);
      expect(html).toContain('property="og:image" content="https://divyantar.com/og-image.jpg"');
      expect(html).toContain('property="og:image:width" content="1200"');
      expect(html).toContain('property="og:image:height" content="630"');
      expect(html).toContain('name="twitter:card" content="summary_large_image"');

      const expectedLang = route === '/hi' || route.startsWith('/hi/') ? 'hi' : 'en';
      expect(html).toContain(`<html lang="${expectedLang}">`);

      if (meta.alternates) {
        // Default INDEX_RASHI_AND_HINDI=false omits hreflang alternates on both EN and HI pages
        expect(html).not.toContain('rel="alternate" hreflang=');
      }
      if (isRashiOrHindiRoute(route)) {
        expect(html).toContain('<meta name="robots" content="noindex, follow" />');
      } else {
        expect(html).toContain('<meta name="robots" content="index, follow" />');
      }
    }

    // Enabling INDEX_RASHI_AND_HINDI=true restores index,follow and en/hi/x-default hreflang alternates
    setLaunchFlagOverridesForTest({INDEX_RASHI_AND_HINDI: 'true'});
    for (const route of PUBLIC_SITE_ROUTES) {
      const meta = PUBLIC_SEO_BY_PATH[route];
      const html = injectSeoIntoHtml(RAW_INDEX_HTML, route, 'https://www.divyantar.com');
      expect(html).toContain('<meta name="robots" content="index, follow" />');
      if (meta.alternates) {
        expect(html).toContain(
          `rel="alternate" hreflang="en" href="https://divyantar.com${meta.alternates.en === '/' ? '/' : meta.alternates.en}"`
        );
        expect(html).toContain(
          `rel="alternate" hreflang="hi" href="https://divyantar.com${meta.alternates.hi}"`
        );
        expect(html).toContain('rel="alternate" hreflang="x-default"');
      }
    }
    resetLaunchFlagOverridesForTest();

    expect(titles.size).toBe(PUBLIC_SITE_ROUTES.length);
    expect(descriptions.size).toBe(PUBLIC_SITE_ROUTES.length);

    // Verify 1200x630 brand OG image exists in /public
    const ogPath = path.join(ROOT, 'public', 'og-image.jpg');
    expect(fs.existsSync(ogPath)).toBe(true);
    expect(fs.statSync(ogPath).size).toBeGreaterThan(20_000);
  });

  it('3) Emits Organization (with Instagram sameAs), WebSite, FAQPage, and Service + OfferCatalog INR structured data (zero Product markup anywhere)', () => {
    const homeHtml = injectSeoIntoHtml(RAW_INDEX_HTML, '/', 'https://divyantar.com');
    const homeSchemas = extractJsonLdNodes(homeHtml);
    const org = homeSchemas.find((s) => s['@type'] === 'Organization');
    const website = homeSchemas.find((s) => s['@type'] === 'WebSite');
    const homeFaq = homeSchemas.find((s) => s['@type'] === 'FAQPage');
    const homeService = homeSchemas.find((s) => s['@type'] === 'Service');

    expect(org).toBeDefined();
    expect(org?.name).toBe('Divyantar');
    expect(org?.legalName).toBe('JAASN Technologies Private Limited');
    expect(org?.email).toBe('officialdivyantar@gmail.com');
    expect(org?.sameAs).toEqual(['https://www.instagram.com/divyantarofficial/']);
    expect(website).toBeDefined();
    expect(homeFaq).toBeDefined();
    expect(Array.isArray(homeFaq?.mainEntity)).toBe(true);
    expect((homeFaq?.mainEntity as unknown[]).length).toBeGreaterThanOrEqual(4);
    expect(homeService).toBeDefined();

    // Verify ZERO Product JSON-LD markup on ANY public route
    for (const route of PUBLIC_SITE_ROUTES) {
      const routeHtml = injectSeoIntoHtml(RAW_INDEX_HTML, route, 'https://divyantar.com');
      expect(routeHtml, `${route} must never emit Product JSON-LD`).not.toMatch(
        /"@type"\s*:\s*"Product"/
      );
    }

    // Pricing page has Service + OfferCatalog JSON-LD for packs (99/199/499), reports (399/499), and monthly plans (299/599 with P1M)
    const pricingHtml = injectSeoIntoHtml(RAW_INDEX_HTML, '/pricing', 'https://divyantar.com');
    const pricingSchemas = extractJsonLdNodes(pricingHtml);
    const pricingFaq = pricingSchemas.find((s) => s['@type'] === 'FAQPage');
    const products = pricingSchemas.filter((s) => s['@type'] === 'Product');
    const service = pricingSchemas.find((s) => s['@type'] === 'Service');

    expect(pricingFaq).toBeDefined();
    expect(products).toHaveLength(0);
    expect(service).toBeDefined();
    expect(service?.serviceType).toBe('Vedic astrology consultation');
    expect(service?.areaServed).toBe('IN');
    expect(service?.provider).toEqual({'@id': 'https://divyantar.com/#organization'});

    const catalog = service?.hasOfferCatalog as Record<string, unknown> | undefined;
    expect(catalog?.['@type']).toBe('OfferCatalog');
    const offers = (catalog?.itemListElement ?? []) as Array<Record<string, unknown>>;
    expect(offers).toHaveLength(7);

    const byId = new Map<string, Record<string, unknown>>();
    for (const offer of offers) {
      expect(offer['@type']).toBe('Offer');
      expect(offer.priceCurrency).toBe('INR');
      byId.set(String(offer['@id'] ?? ''), offer);
    }

    expect(Number(byId.get('https://divyantar.com/pricing#pack-1')?.price)).toBe(99);
    expect(Number(byId.get('https://divyantar.com/pricing#pack-3')?.price)).toBe(199);
    expect(Number(byId.get('https://divyantar.com/pricing#pack-10')?.price)).toBe(499);
    expect(Number(byId.get('https://divyantar.com/pricing#report-yearly')?.price)).toBe(399);
    expect(Number(byId.get('https://divyantar.com/pricing#report-couple')?.price)).toBe(499);

    for (const [subId, expectedPrice] of [
      ['https://divyantar.com/pricing#sub-plus', 299],
      ['https://divyantar.com/pricing#sub-family', 599],
    ] as const) {
      const subOffer = byId.get(subId);
      expect(Number(subOffer?.price)).toBe(expectedPrice);
      const spec = subOffer?.priceSpecification as Record<string, unknown> | undefined;
      expect(spec?.['@type']).toBe('UnitPriceSpecification');
      expect(spec?.priceCurrency).toBe('INR');
      expect(Number(spec?.price)).toBe(expectedPrice);
      expect(spec?.billingDuration).toBe('P1M');
    }

    // Topic pages emit FAQPage JSON-LD with 3 FAQs each
    for (const t of [...TOPIC_PAGES_EN, ...TOPIC_PAGES_HI]) {
      const topicHtml = injectSeoIntoHtml(RAW_INDEX_HTML, t.path, 'https://divyantar.com');
      const schemas = extractJsonLdNodes(topicHtml);
      const faq = schemas.find((s) => s['@type'] === 'FAQPage');
      expect(faq, `${t.path} missing FAQPage schema`).toBeDefined();
      expect((faq?.mainEntity as unknown[]).length).toBe(3);
    }
  });

  it('4) Topic pages have ~400 words, 3 FAQs, question box, calm tone, and Rashi pages include traits + timing question CTA', () => {
    for (const t of [...TOPIC_PAGES_EN, ...TOPIC_PAGES_HI]) {
      const articleWords = [
        t.h1,
        t.subheadline,
        ...t.sections.flatMap((s) => [s.heading, ...s.paragraphs]),
        ...t.faqs.flatMap((f) => [f.q, f.a]),
      ]
        .join(' ')
        .trim()
        .split(/\s+/).length;
      expect(articleWords, `${t.path} article word count (${articleWords})`).toBeGreaterThanOrEqual(
        350
      );
      expect(t.faqs).toHaveLength(3);

      const rendered = renderPublicPageMarkup(t.path).html;
      const mainHtml = extractMain(rendered);
      expect(mainHtml).toContain('data-clarity-mask="true"');
      expect(mainHtml).toContain('<textarea');
      expect(mainHtml).not.toMatch(/JAASN/i);
      expect(mainHtml).not.toMatch(/\bKP\b|Krishnamurti/i);
    }

    for (const r of RASHI_PAGES) {
      const rendered = renderPublicPageMarkup(`/rashi/${r.slug}`).html;
      const mainHtml = extractMain(rendered);
      expect(mainHtml).toContain(r.sanskritName);
      expect(mainHtml).toContain(r.englishName);
      expect(mainHtml).toContain('data-clarity-mask="true"');
      expect(mainHtml).toContain('<textarea');
      expect(mainHtml).toContain(`data-testid="zodiac-sign-icon-${r.iconKey}"`);
      expect(mainHtml).not.toMatch(/JAASN/i);
    }
  });

  it('5) Serves dynamic sitemap.xml (excluding Rashi & Hindi when INDEX_RASHI_AND_HINDI=false), X-Robots-Tag headers, 301 redirects, and real 404 page', async () => {
    const sitemap = buildSitemapXml('https://divyantar.com');
    expect(sitemap).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
    const expectedIndexedRoutes = getPublishedSitemapRoutes();
    expect(expectedIndexedRoutes).toHaveLength(13);
    for (const route of expectedIndexedRoutes) {
      const loc = route === '/' ? 'https://divyantar.com/' : `https://divyantar.com${route}`;
      expect(sitemap).toContain(`<loc>${loc}</loc>`);
    }
    expect(sitemap).not.toContain('/rashi');
    expect(sitemap).not.toContain('/hi');
    expect(sitemap).not.toContain('hreflang=');

    const app = express();
    app.use(createCanonicalRedirectMiddleware());
    app.use(createPublicRobotsHeaderMiddleware());
    app.use(createPublicSiteCrawlerRouter());
    app.use((req, res) => {
      const rendered = renderPublicPageMarkup(req.path);
      const html = injectSeoIntoHtml(RAW_INDEX_HTML, req.path, 'https://divyantar.com', {
        prerenderedBodyHtml: rendered.html,
      });
      res.status(rendered.status).type('html').send(html);
    });

    // www -> non-www 301
    const wwwRes = await requestLocal(app, '/pricing?ref=nav', {
      'x-forwarded-host': 'www.divyantar.com',
      'x-forwarded-proto': 'https',
    });
    expect(wwwRes.status).toBe(301);
    expect(wwwRes.location).toBe('https://divyantar.com/pricing?ref=nav');

    // www + trailing slash combined 301
    const wwwSlashRes = await requestLocal(app, '/career-astrology/', {
      'x-forwarded-host': 'www.divyantar.com',
      'x-forwarded-proto': 'https',
    });
    expect(wwwSlashRes.status).toBe(301);
    expect(wwwSlashRes.location).toBe('https://divyantar.com/career-astrology');

    // trailing slash 301
    const slashRes = await requestLocal(app, '/pricing/', {
      'x-forwarded-host': 'divyantar.com',
    });
    expect(slashRes.status).toBe(301);
    expect(slashRes.location).toBe('/pricing');

    const hiSlashRes = await requestLocal(app, '/hi/', {
      'x-forwarded-host': 'divyantar.com',
    });
    expect(hiSlashRes.status).toBe(301);
    expect(hiSlashRes.location).toBe('/hi');

    // Real 404 page with HTTP 404 + noindex
    const notFoundRes = await requestLocal(app, '/this-page-does-not-exist', {
      'x-forwarded-host': 'divyantar.com',
    });
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.body).toContain('404 · PAGE NOT FOUND');
    expect(notFoundRes.body).toContain('name="robots" content="noindex, nofollow"');
  });

  it('6) Loads GA4 G-4R5MW34WQS, GTM-W99R8T5M, and Clarity zzio8tvhfe once per page in shell & prerendered pages, blocks all three on /console and /admin, and sets noindex on app/console/admin', () => {
    expect(LAUNCH_DEFAULTS.GOOGLE_TAG_ID).toBe('GTM-W99R8T5M');
    expect(LAUNCH_DEFAULTS.GA4_MEASUREMENT_ID).toBe('G-4R5MW34WQS');
    expect(LAUNCH_DEFAULTS.CLARITY_PROJECT_ID).toBe('zzio8tvhfe');

    // Shell index.html includes GA4, GTM, and Clarity once each (guarded against /console and /admin)
    expect(RAW_INDEX_HTML).toContain('gtag/js?id=G-4R5MW34WQS');
    expect(RAW_INDEX_HTML).toContain("gtag('config','G-4R5MW34WQS')");
    expect(RAW_INDEX_HTML).toContain('GTM-W99R8T5M');
    expect(RAW_INDEX_HTML).toContain('clarity.ms/tag');
    expect(RAW_INDEX_HTML).toContain('zzio8tvhfe');

    const homeHtml = injectSeoIntoHtml(RAW_INDEX_HTML, '/', 'https://divyantar.com');
    const gtmMatches = homeHtml.match(/googletagmanager\.com\/gtm\.js/g) ?? [];
    const ga4SrcMatches = homeHtml.match(/googletagmanager\.com\/gtag\/js\?id=G-4R5MW34WQS/g) ?? [];
    const ga4ConfigMatches = homeHtml.match(/gtag\('config','G-4R5MW34WQS'\)/g) ?? [];
    const clarityMatches = homeHtml.match(/clarity\.ms\/tag/g) ?? [];
    expect(gtmMatches.length).toBe(1);
    expect(ga4SrcMatches.length).toBe(1);
    expect(ga4ConfigMatches.length).toBe(1);
    expect(clarityMatches.length).toBe(1);
    expect(homeHtml).toContain('GTM-W99R8T5M');
    expect(homeHtml).toContain("gtag('js',new Date())");
    expect(homeHtml).toContain('zzio8tvhfe');
    expect(homeHtml).toContain('window.__dvGa4InitialPath');

    // Analytics tags appear near the top of <head>, right after <meta charset>
    const headOpenIdx = homeHtml.indexOf('<head>');
    const ga4Idx = homeHtml.indexOf('G-4R5MW34WQS');
    const gtmIdx = homeHtml.indexOf('GTM-W99R8T5M');
    const stylesheetIdx = homeHtml.indexOf('fonts.googleapis.com');
    expect(ga4Idx).toBeGreaterThan(headOpenIdx);
    expect(ga4Idx).toBeLessThan(stylesheetIdx);
    expect(gtmIdx).toBeGreaterThan(headOpenIdx);
    expect(gtmIdx).toBeLessThan(stylesheetIdx);

    // Every prerendered public route gets GA4, GTM, and Clarity exactly once
    for (const route of PUBLIC_SITE_ROUTES) {
      const pageHtml = injectSeoIntoHtml(RAW_INDEX_HTML, route, 'https://divyantar.com');
      expect((pageHtml.match(/gtag\('config','G-4R5MW34WQS'\)/g) ?? []).length, route).toBe(1);
      expect((pageHtml.match(/googletagmanager\.com\/gtm\.js/g) ?? []).length, route).toBe(1);
      expect((pageHtml.match(/clarity\.ms\/tag/g) ?? []).length, route).toBe(1);
    }

    // App routes stay client-only + noindex, with GA4, GTM, and Clarity enabled
    for (const appPath of ['/app', '/start', '/login']) {
      expect(shouldLoadAnalyticsOnPath(appPath)).toBe(true);
      const appHtml = injectSeoIntoHtml(RAW_INDEX_HTML, appPath, 'https://divyantar.com');
      expect(appHtml).toContain('name="robots" content="noindex, nofollow"');
      expect(appHtml).toContain('G-4R5MW34WQS');
      expect(appHtml).toContain('GTM-W99R8T5M');
      expect(appHtml).toContain('zzio8tvhfe');
    }

    // /console and /admin NEVER load GA4, GTM, or Clarity, and stay noindex
    for (const internalPath of ['/console', '/console/overview', '/admin', '/admin/chart']) {
      expect(shouldLoadAnalyticsOnPath(internalPath)).toBe(false);
      const internalHtml = injectSeoIntoHtml(RAW_INDEX_HTML, internalPath, 'https://divyantar.com');
      expect(internalHtml).toContain('name="robots" content="noindex, nofollow"');
      expect(internalHtml).not.toContain('G-4R5MW34WQS');
      expect(internalHtml).not.toContain('GTM-W99R8T5M');
      expect(internalHtml).not.toContain('googletagmanager.com');
      expect(internalHtml).not.toContain('clarity.ms');
      expect(internalHtml).not.toContain('zzio8tvhfe');
    }
  });

  it('7) Sends funnel events & SPA page_view to GA4 G-4R5MW34WQS with zero PII, guards against double page_views, and suppresses /console & /admin', () => {
    const dataLayer: Array<Record<string, unknown>> = [];
    const gtagCalls: unknown[][] = [];
    (globalThis as {window?: unknown}).window = {
      location: {pathname: '/'},
      dataLayer,
      gtag: (...args: unknown[]) => gtagCalls.push(args),
      __dvGa4InitialPath: '/',
    };
    (globalThis as {document?: unknown}).document = {title: 'Divyantar'};

    // Sanitizer removes phone, name, dob, birth place, email, and question text
    const safe = sanitizeAnalyticsParams({
      phone: '+919876543210',
      name: 'Aarav Sharma',
      dob: '1994-05-12',
      birthPlace: 'Mumbai',
      question: 'When will I get married?',
      raw_value_with_phone: 'Call +91 9876543210',
      raw_email: 'user@example.com',
      plan_key: 'sub_plus',
      value: 299,
      currency: 'INR',
    });
    expect(safe).toEqual({plan_key: 'sub_plus', value: 299, currency: 'INR'});

    // Double page_view guard: initial landing path already tracked by gtag('config','G-4R5MW34WQS') is skipped
    trackPageView('/', 'Divyantar');
    expect(dataLayer.length).toBe(0);
    expect(gtagCalls.length).toBe(0);

    // Funnel events push to dataLayer + gtag targeting G-4R5MW34WQS
    trackAnalyticsEvent('question_typed', {source: 'hero', has_question: true});
    trackAnalyticsEvent('start_free_click', {source: 'hero'});
    trackAnalyticsEvent('otp_sent', {method: 'sms'});
    trackAnalyticsEvent('login_success', {method: 'sms'});
    trackAnalyticsEvent('birth_details_saved', {has_birth_time: true});
    trackAnalyticsEvent('first_answer_shown', {source: 'ask'});
    trackAnalyticsEvent('paywall_view', {source: 'plans_overlay'});
    trackAnalyticsEvent('checkout_open', {item_key: 'pack_3', value: 199, currency: 'INR'});
    trackAnalyticsEvent('payment_success', {item_key: 'pack_3', value: 199, currency: 'INR'});
    trackAnalyticsEvent('subscribe_success', {plan_key: 'sub_plus', value: 299, currency: 'INR'});

    // SPA transition to /pricing fires page_view once; repeated call for /pricing is deduplicated
    trackPageView('/pricing', 'Divyantar Pricing');
    trackPageView('/pricing/', 'Divyantar Pricing');

    expect(dataLayer.map((e) => e.event)).toEqual([
      'question_typed',
      'start_free_click',
      'otp_sent',
      'login_success',
      'birth_details_saved',
      'first_answer_shown',
      'paywall_view',
      'checkout_open',
      'payment_success',
      'subscribe_success',
      'page_view',
    ]);

    // Every gtag('event', ...) call targets GA4 G-4R5MW34WQS
    expect(gtagCalls.length).toBe(11);
    for (const call of gtagCalls) {
      expect(call[0]).toBe('event');
      expect((call[2] as Record<string, unknown>).send_to).toBe('G-4R5MW34WQS');
    }

    expect(dataLayer.find((e) => e.event === 'payment_success')).toMatchObject({
      value: 199,
      currency: 'INR',
    });
    expect(dataLayer.find((e) => e.event === 'subscribe_success')).toMatchObject({
      value: 299,
      currency: 'INR',
    });

    // Suppressed completely on /console and /admin
    const beforeCount = dataLayer.length;
    trackAnalyticsEvent('start_free_click', {source: 'test'}, '/console');
    trackAnalyticsEvent('start_free_click', {source: 'test'}, '/admin');
    trackPageView('/console', 'Console');
    expect(dataLayer.length).toBe(beforeCount);
  });

  it('8) Includes analytics/cookies notice on /privacy, masks birth/phone/OTP/question inputs & answer text for Clarity, preloads hero font, and defers hero canvas/motion until after first paint', () => {
    const privacyHtml = renderPublicPageMarkup('/privacy').html;
    expect(privacyHtml).toContain('Cookies &amp; site analytics');
    expect(privacyHtml).toContain('Google Tag');
    expect(privacyHtml).toContain('masked');

    // Explicit Clarity masking on birth details, phone, OTP, question inputs, and answer text
    const aboutSrc = fs.readFileSync(path.join(ROOT, 'src/components/screens/AboutScreen.tsx'), 'utf8');
    const placeSrc = fs.readFileSync(path.join(ROOT, 'src/components/PlaceAutocomplete.tsx'), 'utf8');
    const phoneSrc = fs.readFileSync(path.join(ROOT, 'src/components/screens/PhoneLoginScreen.tsx'), 'utf8');
    const askSrc = fs.readFileSync(path.join(ROOT, 'src/components/tabs/AskTab.tsx'), 'utf8');
    const firstReadingSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/FirstReadingScreen.tsx'),
      'utf8'
    );
    expect(aboutSrc).toContain('data-clarity-mask="true"');
    expect(placeSrc).toContain('data-clarity-mask="true"');
    expect(phoneSrc).toContain('data-clarity-mask="true"');
    expect(askSrc).toContain('data-testid={`ask-answer-bubble-${record.id}`}\n      data-clarity-mask="true"');
    expect(askSrc).toContain('data-testid="ask-streaming-card"\n                    data-clarity-mask="true"');
    expect(firstReadingSrc).toContain('data-testid="first-reading-moon-card" data-clarity-mask="true"');

    // Font preload in index.html
    expect(RAW_INDEX_HTML).toMatch(/rel="preload"\s+as="style"/);

    // Hero canvas and zodiac instrument pause until after first paint
    const homeHtml = renderPublicPageMarkup('/').html;
    expect(homeHtml).toContain('data-testid="living-sky-canvas"');
    expect(homeHtml).toContain('data-defer-paint="true"');
    expect(homeHtml).toContain('dv-anim-paused');
  });

  it('9) Hardens LCP, render-blocking CSS/fonts, animations, SW config, security headers, compression, hubs, JSON-LD, internal links, llms.txt, robots.txt, IndexNow, and /about E-E-A-T', async () => {
    // Critical CSS inline + max-2-weight non-blocking fonts in index.html
    expect(RAW_INDEX_HTML).toContain('<style data-dv-critical>');
    expect(RAW_INDEX_HTML).toContain('Inter:wght@400;600');
    expect(RAW_INDEX_HTML).toContain('media="print"');

    // Compiled stylesheet link swapped to non-blocking preload + noscript fallback
    const compiledSampleHtml = RAW_INDEX_HTML.replace(
      '</head>',
      '<link rel="stylesheet" crossorigin href="/assets/index-abc123.css">\n</head>'
    );
    const injectedCompiled = injectSeoIntoHtml(compiledSampleHtml, '/', 'https://divyantar.com');
    expect(injectedCompiled).toContain(
      'rel="preload" as="style" crossorigin href="/assets/index-abc123.css"'
    );
    expect(injectedCompiled).toContain('<noscript><link rel="stylesheet"');

    // Hero h1 is static at load (no opacity:0 stagger classes on PublicLandingPage hero)
    const landingSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/PublicLandingPage.tsx'),
      'utf8'
    );
    expect(landingSrc).not.toContain('dv-hero-stagger-');

    // No non-composited background-position / stroke-dashoffset / left keyframes in public.css or index.css
    for (const cssRel of ['src/public.css', 'src/index.css']) {
      const css = fs.readFileSync(path.join(ROOT, cssRel), 'utf8');
      const keyframeBlocks = css.match(/@keyframes\s+[^{]+\{[\s\S]*?\n\}/g) ?? [];
      for (const block of keyframeBlocks) {
        expect(block, `${cssRel} keyframe must not animate background-position`).not.toMatch(
          /background-position\s*:/i
        );
        expect(block, `${cssRel} keyframe must not animate stroke-dashoffset`).not.toMatch(
          /stroke-dashoffset\s*:/i
        );
      }
    }

    // Service worker never caches HTML as navigateFallback and uses NetworkFirst for navigations
    const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain('navigateFallback: null');
    expect(viteCfg).toContain("handler: 'NetworkFirst'");

    // Hub pages (/rashi and /guides) render all links cleanly
    const rashiHubHtml = renderPublicPageMarkup('/rashi').html;
    for (const r of RASHI_PAGES) {
      expect(rashiHubHtml).toContain(`href="/rashi/${r.slug}"`);
    }
    const guidesHubHtml = renderPublicPageMarkup('/guides').html;
    for (const t of [...TOPIC_PAGES_EN, ...TOPIC_PAGES_HI]) {
      expect(guidesHubHtml).toContain(`href="${t.path}"`);
    }

    // BreadcrumbList + Article JSON-LD and internal links block
    const topicHtml = injectSeoIntoHtml(RAW_INDEX_HTML, '/career-astrology', 'https://divyantar.com');
    const topicSchemas = extractJsonLdNodes(topicHtml);
    expect(topicSchemas.find((s) => s['@type'] === 'BreadcrumbList')).toBeDefined();
    const article = topicSchemas.find((s) => s['@type'] === 'Article');
    expect(article).toBeDefined();
    expect((article?.author as Record<string, unknown>)?.name).toBe('Divyantar Astrology Team');
    expect(article?.datePublished).toBeTruthy();
    expect(article?.dateModified).toBeTruthy();

    const rashiHtml = injectSeoIntoHtml(RAW_INDEX_HTML, '/rashi/mesh-aries', 'https://divyantar.com');
    expect(
      extractJsonLdNodes(rashiHtml).find((s) => s['@type'] === 'BreadcrumbList')
    ).toBeDefined();

    for (const contentRoute of ['/rashi/mesh-aries', '/career-astrology', '/hi/career-astrology']) {
      const rendered = renderPublicPageMarkup(contentRoute).html;
      expect(rendered, `${contentRoute} missing internal links section`).toContain(
        'data-testid="content-internal-links"'
      );
    }

    // /about E-E-A-T trust section (no JAASN in <main>)
    const aboutMain = extractMain(renderPublicPageMarkup('/about').html);
    expect(aboutMain).toContain('Lahiri');
    expect(aboutMain).toContain('Vimshottari');
    expect(aboutMain).toContain('third-generation Vedic astrologer');
    expect(aboutMain).toContain('href="/refund-policy"');
    expect(aboutMain).not.toMatch(/JAASN/i);

    // AI crawlers allowed in robots.txt; /llms.txt & IndexNow key file served
    const robots = buildRobotsTxt('https://divyantar.com');
    for (const bot of ['OAI-SearchBot', 'GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) {
      expect(robots).toContain(`User-agent: ${bot}`);
    }
    expect(robots).toContain('Disallow: /api');
    expect(robots).toContain('Disallow: /console');
    expect(robots).toContain('Disallow: /admin');

    const llms = buildLlmsTxt('https://divyantar.com');
    expect(llms).toContain('# Divyantar');
    expect(llms).toContain('https://divyantar.com/rashi');
    expect(llms).toContain('https://divyantar.com/guides');

    // Security headers + Brotli/gzip compression + /llms.txt + IndexNow key route via Express
    const app = express();
    app.use(createSecurityHeadersMiddleware());
    app.use(createCompressionMiddleware());
    app.use(createPublicSiteCrawlerRouter());
    app.get('/test-payload', (_req, res) => {
      res.type('text/plain').send('Divyantar Vedic Astrology '.repeat(120));
    });
    app.get('/test-stream', (_req, res) => {
      res.type('application/javascript');
      const chunk = Buffer.from('const x = "divyantar";\n'.repeat(3000)); // ~69 KB
      let count = 0;
      const push = () => {
        while (count < 4) {
          count++;
          if (!res.write(chunk)) {
            res.once('drain', push);
            return;
          }
        }
        res.end();
      };
      push();
    });
    app.get('/test-sse', (_req, res) => {
      res.setHeader('Content-Type', 'text/event-stream');
      res.write('data: {"ok":true}\n\n');
      res.end();
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    try {
      const llmsRes = await fetch(`http://127.0.0.1:${port}/llms.txt`);
      expect(llmsRes.status).toBe(200);
      expect(await llmsRes.text()).toContain('# Divyantar');
      expect(llmsRes.headers.get('strict-transport-security')).toContain('max-age=31536000');
      expect(llmsRes.headers.get('content-security-policy')).toContain("default-src 'self'");
      expect(llmsRes.headers.get('cross-origin-opener-policy')).toBe('same-origin-allow-popups');
      expect(llmsRes.headers.get('x-content-type-options')).toBe('nosniff');
      expect(llmsRes.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
      expect(llmsRes.headers.get('permissions-policy')).toContain('camera=()');

      const indexNowRes = await fetch(
        `http://127.0.0.1:${port}/${LAUNCH_DEFAULTS.INDEXNOW_KEY}.txt`
      );
      expect(indexNowRes.status).toBe(200);
      expect((await indexNowRes.text()).trim()).toBe(LAUNCH_DEFAULTS.INDEXNOW_KEY);

      const brRes = await fetch(`http://127.0.0.1:${port}/test-payload`, {
        headers: {'accept-encoding': 'br, gzip'},
      });
      expect(brRes.status).toBe(200);
      expect(brRes.headers.get('content-encoding')).toBe('br');

      const streamRes = await fetch(`http://127.0.0.1:${port}/test-stream`, {
        headers: {'accept-encoding': 'br, gzip'},
      });
      expect(streamRes.status).toBe(200);
      expect(streamRes.headers.get('content-encoding')).toBe('br');
      expect((await streamRes.text()).length).toBeGreaterThan(250_000);

      const sseRes = await fetch(`http://127.0.0.1:${port}/test-sse`, {
        headers: {'accept-encoding': 'br, gzip'},
      });
      expect(sseRes.status).toBe(200);
      expect(sseRes.headers.get('content-encoding')).toBeNull();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('10) INDEX_RASHI_AND_HINDI=false sets noindex,follow meta + X-Robots-Tag header on /rashi, 12 /rashi/* and 5 /hi* pages, drops them from sitemap.xml & hreflang, keeps pages live, and flips back cleanly when true', async () => {
    expect(LAUNCH_DEFAULTS.INDEX_RASHI_AND_HINDI).toBe('false');

    const app = express();
    app.use(createPublicRobotsHeaderMiddleware());
    app.use(createPublicSiteCrawlerRouter());
    app.use((req, res) => {
      const rendered = renderPublicPageMarkup(req.path);
      const html = injectSeoIntoHtml(RAW_INDEX_HTML, req.path, 'https://divyantar.com', {
        prerenderedBodyHtml: rendered.html,
      });
      res.status(rendered.status).type('html').send(html);
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    const rashiAndHindiRoutes = [
      '/rashi',
      ...RASHI_PAGES.map((r) => `/rashi/${r.slug}`),
      '/hi',
      ...TOPIC_PAGES_HI.map((t) => t.path),
    ];
    expect(rashiAndHindiRoutes).toHaveLength(18);

    const indexedCoreAndGuideRoutes = [
      '/',
      '/about',
      '/pricing',
      '/sample',
      '/guides',
      '/terms',
      '/privacy',
      '/refund-policy',
      '/contact',
      ...TOPIC_PAGES_EN.map((t) => t.path),
    ];
    expect(indexedCoreAndGuideRoutes).toHaveLength(13);

    try {
      // All 18 Rashi & Hindi pages stay HTTP 200 live with noindex, follow meta + X-Robots-Tag and zero hreflang
      for (const route of rashiAndHindiRoutes) {
        const res = await fetch(`http://127.0.0.1:${port}${route}`);
        const body = await res.text();
        expect(res.status, `${route} should stay live HTTP 200`).toBe(200);
        expect(res.headers.get('x-robots-tag'), `${route} X-Robots-Tag`).toBe('noindex, follow');
        expect(body, `${route} robots meta`).toContain(
          '<meta name="robots" content="noindex, follow" />'
        );
        expect(body, `${route} must drop hreflang links`).not.toMatch(/hreflang=/i);
      }

      // All 13 core + English topic guide pages stay index, follow with no X-Robots-Tag and zero /hi hreflang
      for (const route of indexedCoreAndGuideRoutes) {
        const res = await fetch(`http://127.0.0.1:${port}${route}`);
        const body = await res.text();
        expect(res.status, `${route} should stay HTTP 200`).toBe(200);
        expect(res.headers.get('x-robots-tag'), `${route} must not send X-Robots-Tag`).toBeNull();
        expect(body, `${route} robots meta`).toContain(
          '<meta name="robots" content="index, follow" />'
        );
        expect(body, `${route} must not emit hreflang alternates`).not.toMatch(/hreflang=/i);
      }

      // Sitemap has ONLY the 13 indexed routes and zero /rashi or /hi entries (plus the blog)
      const sitemapOff = await (await fetch(`http://127.0.0.1:${port}/sitemap.xml`)).text();
      for (const route of indexedCoreAndGuideRoutes) {
        const loc = route === '/' ? 'https://divyantar.com/' : `https://divyantar.com${route}`;
        expect(sitemapOff).toContain(`<loc>${loc}</loc>`);
      }
      for (const route of rashiAndHindiRoutes) {
        expect(sitemapOff).not.toContain(`https://divyantar.com${route}<`);
      }
      // Only blog posts have pairs: their Hindi pages are indexed whatever this flag says
      for (const entry of sitemapOff.split('<url>').filter((e) => e.includes('hreflang='))) {
        expect(entry).toMatch(/<loc>https:\/\/divyantar\.com\/blog\/(?:hi\/)?[a-z0-9-]+<\/loc>/);
        expect(entry).not.toContain('<loc>https://divyantar.com/blog/hi</loc>');
      }

      // Flipping INDEX_RASHI_AND_HINDI='true' re-enables indexing, removes X-Robots-Tag, and restores sitemap & hreflang
      setLaunchFlagOverridesForTest({INDEX_RASHI_AND_HINDI: 'true'});

      const rashiOnRes = await fetch(`http://127.0.0.1:${port}/rashi/mesh-aries`);
      const rashiOnBody = await rashiOnRes.text();
      expect(rashiOnRes.status).toBe(200);
      expect(rashiOnRes.headers.get('x-robots-tag')).toBeNull();
      expect(rashiOnBody).toContain('<meta name="robots" content="index, follow" />');

      const hiOnRes = await fetch(`http://127.0.0.1:${port}/hi`);
      const hiOnBody = await hiOnRes.text();
      expect(hiOnRes.status).toBe(200);
      expect(hiOnRes.headers.get('x-robots-tag')).toBeNull();
      expect(hiOnBody).toContain('<meta name="robots" content="index, follow" />');
      expect(hiOnBody).toContain('rel="alternate" hreflang="hi" href="https://divyantar.com/hi"');

      const homeOnBody = await (await fetch(`http://127.0.0.1:${port}/`)).text();
      expect(homeOnBody).toContain('rel="alternate" hreflang="hi" href="https://divyantar.com/hi"');

      const sitemapOn = await (await fetch(`http://127.0.0.1:${port}/sitemap.xml`)).text();
      expect(sitemapOn).toContain('<loc>https://divyantar.com/rashi</loc>');
      expect(sitemapOn).toContain('<loc>https://divyantar.com/rashi/mesh-aries</loc>');
      expect(sitemapOn).toContain('<loc>https://divyantar.com/hi</loc>');
      expect(sitemapOn).toContain('hreflang="hi"');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('14) Homepage, header/footer, and language toggles meet 44px mobile touch-target sizing', () => {
    const homeRendered = renderPublicPageMarkup('/').html;
    // Header mobile CTA and hamburger menu icon button >= 44px
    expect(homeRendered).toMatch(/data-testid="mobile-header-cta"[^>]*min-h-\[44px\]/);
    expect(homeRendered).toMatch(/aria-label="Toggle navigation menu"[^>]*h-11 w-11/);
    // Hero quick chips & secondary sample CTA >= 44px
    expect(homeRendered).toMatch(/data-testid="hero-chip-0"[^>]*min-h-\[44px\]/);
    expect(homeRendered).toMatch(/data-testid="hero-chip-1"[^>]*min-h-\[44px\]/);
    expect(homeRendered).toMatch(/data-testid="hero-chip-2"[^>]*min-h-\[44px\]/);
    expect(homeRendered).toMatch(/data-testid="landing-secondary-cta"[^>]*min-h-\[44px\]/);
    // Sticky mobile bottom CTA >= 44px
    expect(homeRendered).toMatch(/data-testid="sticky-mobile-cta"[\s\S]*?min-h-\[44px\]/);

    // Every footer <a> tag meets min-h-[44px]
    const footerMatch = homeRendered.match(/<footer[\s\S]*?<\/footer>/i);
    expect(footerMatch).not.toBeNull();
    const footerAnchors = footerMatch![0].match(/<a\b[^>]*>/gi) ?? [];
    expect(footerAnchors.length).toBeGreaterThanOrEqual(20);
    for (const anchor of footerAnchors) {
      expect(anchor, `Footer anchor missing min-h-[44px]: ${anchor}`).toContain('min-h-[44px]');
    }

    // Language toggles on Hindi homepage and topic pages meet min-h-[44px]
    const hiRendered = renderPublicPageMarkup('/hi').html;
    expect(hiRendered).toMatch(/<a[^>]*href="\/"[^>]*min-h-\[44px\][^>]*>English<\/a>/);

    const topicRendered = renderPublicPageMarkup('/career-astrology').html;
    expect(topicRendered).toMatch(/data-testid="topic-lang-switch"[^>]*min-h-\[44px\]/);
  });
});
