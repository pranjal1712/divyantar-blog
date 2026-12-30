import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {getPublicBaseUrl} from '../api/config/publicUrl.ts';
import {createPublicSiteCrawlerRouter} from '../api/publicSiteRoutes.ts';
import {parseAllowedAuthDomains, resolveFirebaseAuthDomain} from '../config/authDomains.ts';
import {
  buildRobotsTxt,
  buildSitemapXml,
  getPublishedSitemapRoutes,
  injectSeoIntoHtml,
  PUBLIC_SEO_BY_PATH,
  PUBLIC_SITE_ROUTES,
} from '../config/publicSeo.ts';
import App, {shouldShowPublicLanding} from '../src/App.tsx';
import {PlansOverlay} from '../src/components/overlays/PlansOverlay.tsx';
import {getRelativeSampleTimeline} from '../src/components/public/sampleTimeline.ts';
import {PublicLandingPage} from '../src/components/screens/PublicLandingPage.tsx';
import {PublicPricingPage} from '../src/components/screens/PublicPricingPage.tsx';
import {HomeTab} from '../src/components/tabs/HomeTab.tsx';
import {ServicesTab} from '../src/components/tabs/ServicesTab.tsx';
import {BILLING_CATALOG_ITEMS} from '../src/lib/pricingCatalog.ts';
import {AppStoreProvider} from '../src/store/useAppStore.tsx';

const ROOT = path.resolve(process.cwd());

async function requestLocalApp(
  app: express.Express,
  reqPath: string,
  headers: Record<string, string> = {}
): Promise<{status: number; contentType: string; body: string}> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${reqPath}`, {headers});
    const body = await res.text();
    return {
      status: res.status,
      contentType: res.headers.get('content-type') || '',
      body,
    };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function renderPublicRouteHtml(route: (typeof PUBLIC_SITE_ROUTES)[number]): string {
  if (route === '/') {
    return renderToStaticMarkup(React.createElement(PublicLandingPage));
  }
  return renderToStaticMarkup(React.createElement(App, {initialPathname: route}));
}

function extractMainHtml(fullHtml: string): string {
  const match = fullHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  return match ? match[1] : fullHtml;
}

function extractFooterHtml(fullHtml: string): string {
  const match = fullHtml.match(/<footer\b[^>]*>([\s\S]*?)<\/footer>/i);
  return match ? match[1] : '';
}

describe('Public website pages (marketing site + app on one domain)', () => {
  it('renders all 8 public routes without auth, with floating pill nav, quiet footer, single <h1>, alt text, no {{ }}, and no KP mention', () => {
    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    expect(indexHtml).toMatch(/<meta\s+name="viewport"\s+content="[^"]*width=device-width/i);

    for (const route of PUBLIC_SITE_ROUTES) {
      const html = renderPublicRouteHtml(route);

      // Shared floating top nav links + gold Start free CTA
      expect(html, `${route} missing How it works nav link`).toContain('href="/#how-it-works"');
      expect(html, `${route} missing Pricing nav link`).toContain('href="/pricing"');
      expect(html, `${route} missing About nav link`).toContain('href="/about"');
      expect(html, `${route} missing Contact nav link`).toContain('href="/contact"');
      expect(html, `${route} missing Start free button`).toContain('Start free');

      // Quiet footer with one muted company line + policy links
      const footerHtml = extractFooterHtml(html);
      expect(footerHtml, `${route} footer missing quiet company line`).toContain(
        'Divyantar · Operated by JAASN Technologies Pvt. Ltd.'
      );
      expect(footerHtml, `${route} missing Terms footer link`).toContain('href="/terms"');
      expect(footerHtml, `${route} missing Privacy footer link`).toContain('href="/privacy"');
      expect(footerHtml, `${route} missing Refund Policy footer link`).toContain('href="/refund-policy"');

      // Zero template placeholders & zero KP mentions & zero hardcoded preview host
      expect(html, `${route} leaked "{{"`).not.toContain('{{');
      expect(html, `${route} leaked "}}"`).not.toContain('}}');
      expect(html, `${route} must not mention KP`).not.toMatch(/\bKP\b|Krishnamurti/i);
      expect(html, `${route} must not hardcode divyantar.ai.studio`).not.toContain(
        'divyantar.ai.studio'
      );

      // Lighthouse basics: exactly one <h1>
      const h1Matches = html.match(/<h1\b/gi) ?? [];
      expect(h1Matches.length, `${route} should have exactly 1 <h1>`).toBe(1);

      // Brand logo mark: Divyantar gold star in both nav header and footer (not generic /icon.svg)
      expect(html, `${route} should not use generic /icon.svg`).not.toContain('/icon.svg');
      const headerMatch = html.match(/<header\b[^>]*>([\s\S]*?)<\/header>/i);
      const headerHtml = headerMatch ? headerMatch[1] : '';
      expect(headerHtml, `${route} header missing Divyantar gold star logo`).toContain(
        'data-testid="divyantar-star-logo"'
      );
      expect(footerHtml, `${route} footer missing Divyantar gold star logo`).toContain(
        'data-testid="divyantar-star-logo"'
      );
      const starMarks = html.match(/<svg\b[^>]*data-testid="divyantar-star-logo"[^>]*>/gi) ?? [];
      expect(starMarks.length, `${route} should render gold star logo in nav & footer`).toBe(2);
      for (const mark of starMarks) {
        expect(mark, `${route} logo missing role="img"`).toContain('role="img"');
        expect(mark, `${route} logo missing non-empty aria-label`).toMatch(/aria-label="[^"]+"/i);
      }

      // Lighthouse basics: any <img> tag present has a non-empty alt attribute
      const imgTags = html.match(/<img\b[^>]*>/gi) ?? [];
      for (const img of imgTags) {
        expect(img, `${route} image missing non-empty alt: ${img}`).toMatch(/alt="[^"]+"/i);
      }
    }
  });

  it('places the legal company name ONLY in the quiet footer, legal policy bodies, and bottom of Contact (never prominently on About, Landing, Pricing, Sample, Home, You, or Plans)', () => {
    // Non-legal public routes: <main> must NEVER contain JAASN
    const nonLegalPublicRoutes = ['/', '/about', '/pricing', '/sample'] as const;
    for (const route of nonLegalPublicRoutes) {
      const fullHtml = renderPublicRouteHtml(route);
      const mainHtml = extractMainHtml(fullHtml);
      const footerHtml = extractFooterHtml(fullHtml);
      expect(mainHtml, `${route} <main> must not mention JAASN`).not.toMatch(/JAASN/i);
      expect(footerHtml, `${route} <footer> must contain the quiet legal line`).toContain(
        'Operated by JAASN Technologies Pvt. Ltd.'
      );
    }

    // Legal & Contact routes: <main> includes the legal entity where legally needed
    const legalAndContactRoutes = ['/terms', '/privacy', '/refund-policy', '/contact'] as const;
    for (const route of legalAndContactRoutes) {
      const mainHtml = extractMainHtml(renderPublicRouteHtml(route));
      expect(mainHtml, `${route} <main> should include legal entity`).toContain(
        'JAASN Technologies Private Limited'
      );
    }

    // Contact & Privacy Grievance Officer line must NOT repeat company name
    const contactText = extractMainHtml(renderPublicRouteHtml('/contact')).replace(/<[^>]+>/g, '');
    expect(contactText).toContain('Grievance Officer — officialdivyantar@gmail.com');
    expect(contactText).not.toContain('Grievance Officer, JAASN');

    const privacyText = extractMainHtml(renderPublicRouteHtml('/privacy')).replace(/<[^>]+>/g, '');
    expect(privacyText).toContain('Grievance Officer — officialdivyantar@gmail.com');
    expect(privacyText).not.toContain('Grievance Officer, JAASN');

    // In-app screens (HomeTab, You/ServicesTab, PlansOverlay) must NEVER show JAASN
    const appScreens = [
      {name: 'HomeTab', el: React.createElement(HomeTab)},
      {name: 'ServicesTab (You)', el: React.createElement(ServicesTab)},
      {name: 'PlansOverlay', el: React.createElement(PlansOverlay)},
    ];
    for (const screen of appScreens) {
      const html = renderToStaticMarkup(React.createElement(AppStoreProvider, null, screen.el));
      expect(html, `${screen.name} must not mention JAASN`).not.toMatch(/JAASN/i);
    }
  });

  it('shows marketing landing at / for logged-out visitors and keeps app Home for logged-in users', () => {
    expect(
      shouldShowPublicLanding({
        pathname: '/',
        authReady: true,
        uid: null,
        screen: 'welcome',
        enteredAppFlow: false,
      })
    ).toBe(true);

    expect(
      shouldShowPublicLanding({
        pathname: '/',
        authReady: true,
        uid: null,
        screen: 'welcome',
        enteredAppFlow: true,
      })
    ).toBe(false);

    expect(
      shouldShowPublicLanding({
        pathname: '/start',
        authReady: true,
        uid: null,
        screen: 'welcome',
        enteredAppFlow: false,
      })
    ).toBe(false);

    expect(
      shouldShowPublicLanding({
        pathname: '/',
        authReady: true,
        uid: 'uid_existing_user',
        screen: 'app',
        enteredAppFlow: false,
      })
    ).toBe(false);
  });

  it('includes visual-first modern product showcases, phone mockup, 3-step strip, practical steps, 3 price cards, 4 collapsed FAQs, and concise About page', () => {
    const landingBeta = renderToStaticMarkup(
      React.createElement(PublicLandingPage, {initialPaywallMode: 'beta'})
    );
    const nowTimeline = getRelativeSampleTimeline();

    // Hero: mobile-first conversion headline, 1-line sub, embedded question input, 3 quick chips, trust line, small sample link
    expect(landingBeta).toContain('Know WHEN to act, from your kundli.');
    expect(landingBeta).toContain('Your exact birth chart');
    expect(landingBeta).toContain('First answer free.');
    expect(landingBeta).toContain('hero-question-input');
    expect(landingBeta).toContain('Get my free answer');
    expect(landingBeta).toContain('No call. No login to start. Private.');
    expect(landingBeta).toContain('See a sample answer');
    expect(landingBeta).not.toContain('Ask your first question — free');
    expect(landingBeta).not.toContain('Calm, non-fear-based guidance · Private by design');
    expect(landingBeta).toContain('how-different-section');
    expect(landingBeta).toContain('live-sample-answer-card');
    expect(landingBeta).toContain('Best window:');
    expect(landingBeta).toContain(nowTimeline.bestRangeWithYear);
    expect(landingBeta).toContain('Update resume before it');

    // Phone mockup + 4 interactive feature cards + Practical steps checklist
    expect(landingBeta).toContain('app-phone-mockup');
    expect(landingBeta).toContain('feature-year-at-a-glance');
    expect(landingBeta).toContain('feature-decision-calendar');
    expect(landingBeta).toContain('feature-ask-anything');
    expect(landingBeta).toContain('feature-disha-15-days');
    expect(landingBeta).toContain('feature-practical-steps');
    expect(landingBeta).toContain('Update profile this week');

    // Long sample answer block removed from landing page
    expect(landingBeta).not.toContain('sample-answer-preview');

    // 4 FAQs collapsed by default
    const faqSectionMatch = landingBeta.match(/data-testid="landing-faq-list"[\s\S]*?<\/section>/);
    const faqHtml = faqSectionMatch ? faqSectionMatch[0] : '';
    const collapsedBtns = faqHtml.match(/aria-expanded="false"/g) ?? [];
    expect(collapsedBtns.length).toBe(4);

    // 3 clean pricing cards + beta/live mode flags
    expect(landingBeta).toContain('Free start');
    expect(landingBeta).toContain('₹99');
    expect(landingBeta).toContain('₹199');
    expect(landingBeta).toContain('₹499');
    expect(landingBeta).toContain('₹399');
    expect(landingBeta).not.toContain('₹299/mo');
    expect(landingBeta).not.toContain('Launch offer: free during beta');

    const landingLive = renderToStaticMarkup(
      React.createElement(PublicLandingPage, {initialPaywallMode: 'live'})
    );
    expect(landingLive).not.toContain('Launch offer: free during beta');
    expect(landingLive).not.toContain('Coming soon');

    // About page: headline + 3 one-line pillars (no company name in main)
    const aboutMain = extractMainHtml(renderPublicRouteHtml('/about'));
    expect(aboutMain).toContain('ABOUT DIVYANTAR');
    expect(aboutMain).toContain('Vedic astrology, made clear and practical');
    expect(aboutMain).toContain('Rooted in tradition');
    expect(aboutMain).toContain('third-generation Vedic astrologer');
    expect(aboutMain).toContain('Practical by design');
    expect(aboutMain).toContain('IIT, ISB and more');
    expect(aboutMain).toContain('Private and precise');
    expect(aboutMain).toContain('Start free');
    expect(aboutMain).not.toMatch(/JAASN/i);

    // /pricing shows Plus & Family subscriptions + 5 one-time items by default (SUBSCRIPTIONS_ENABLED=true)
    const pricingHtml = renderToStaticMarkup(
      React.createElement(PublicPricingPage, {initialPaywallMode: 'live'})
    );
    expect(pricingHtml).toContain(BILLING_CATALOG_ITEMS.pack_1.title);
    expect(pricingHtml).toContain(BILLING_CATALOG_ITEMS.pack_3.title);
    expect(pricingHtml).toContain(BILLING_CATALOG_ITEMS.pack_10.title);
    expect(pricingHtml).toContain(BILLING_CATALOG_ITEMS.report_yearly.title);
    expect(pricingHtml).toContain(BILLING_CATALOG_ITEMS.report_couple.title);
    expect(pricingHtml).toContain(BILLING_CATALOG_ITEMS.sub_plus.title);
    expect(pricingHtml).toContain(BILLING_CATALOG_ITEMS.sub_family.title);
    expect(pricingHtml).toContain('pricing-subscription-faqs');
    expect(pricingHtml).toContain('href="/refund-policy"');
    expect(pricingHtml).toContain('within 2 days of purchase');
    expect(pricingHtml).toContain('may be rescheduled but not refunded');
    expect(pricingHtml).not.toMatch(/7 days|reschedule or refund/i);

    // Subscriptions hide cleanly when SUBSCRIPTIONS_ENABLED=false
    const pricingWithoutSubs = renderToStaticMarkup(
      React.createElement(PublicPricingPage, {
        initialPaywallMode: 'live',
        initialSubscriptionsEnabled: false,
      })
    );
    expect(pricingWithoutSubs).not.toContain(BILLING_CATALOG_ITEMS.sub_plus.title);
    expect(pricingWithoutSubs).not.toContain(BILLING_CATALOG_ITEMS.sub_family.title);

    // /sample keeps the full answer sections
    const sampleHtml = renderPublicRouteHtml('/sample');
    expect(sampleHtml).toContain('sample-answer-full');
    expect(sampleHtml).toContain('Short answer');
    expect(sampleHtml).toContain('Road ahead (3 phases)');
    expect(sampleHtml).toContain('What the chart says');
    expect(sampleHtml).toContain('Practical steps');
    expect(sampleHtml).toContain('Key milestones');
    expect(sampleHtml).toContain('How sure is this');
  });

  it('derives all public sample months and dates relative to today (never past dates) and keeps them labelled Sample', () => {
    const decTimeline = getRelativeSampleTimeline(new Date(2026, 11, 22));
    expect(decTimeline.months).toHaveLength(12);
    expect(decTimeline.months[0].shortYear).toBe('Dec 2026');
    expect(decTimeline.months[11].shortYear).toBe('Nov 2027');
    expect(decTimeline.calendarMonth.fullYear).toBe('January 2027');
    expect(decTimeline.peakIndex).toBe(3);
    expect(decTimeline.months[decTimeline.peakIndex].shortYear).toBe('Mar 2027');
    expect(decTimeline.bestRangeWithYear).toBe('Feb – Mar 2027');

    const nowTimeline = getRelativeSampleTimeline();
    const landingHtml = renderToStaticMarkup(React.createElement(PublicLandingPage));
    const sampleHtml = renderPublicRouteHtml('/sample');

    // Hero 12-month chart, feature 01, and Decision Calendar match current relative timeline
    expect(landingHtml).toContain(nowTimeline.months[nowTimeline.peakIndex].shortYear);
    expect(landingHtml).toContain(`${nowTimeline.months[nowTimeline.peakIndex].shortYear} · Career`);
    expect(landingHtml).toContain(nowTimeline.calendarMonth.fullYear);
    expect(landingHtml).toContain(nowTimeline.bestRangeFull);
    expect(landingHtml).toContain('Sample');

    // Sample page also uses current relative windows and stays labelled Sample
    expect(sampleHtml).toContain(nowTimeline.bestRangeFull);
    expect(sampleHtml).toContain(nowTimeline.prepRangeWithYear);
    expect(sampleHtml).toContain('Sample');

    // Never show stale hardcoded past 2026 dates when today is past Aug 2026
    const today = new Date();
    if (today.getFullYear() > 2026 || (today.getFullYear() === 2026 && today.getMonth() > 7)) {
      expect(landingHtml).not.toContain('Aug 2026');
      expect(landingHtml).not.toContain('August 2026');
      expect(sampleHtml).not.toContain('Aug 2026');
      expect(sampleHtml).not.toContain('August 2026');
    }
  });

  it('injects server-side per-route SEO meta/OG/JSON-LD and serves /robots.txt + /sitemap.xml using PUBLIC_BASE_URL', async () => {
    const rawHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const seenTitles = new Set<string>();

    for (const route of PUBLIC_SITE_ROUTES) {
      // Even when passed www.divyantar.com, canonical & OG URLs normalize to non-www https://divyantar.com
      const injected = injectSeoIntoHtml(rawHtml, route, 'https://www.divyantar.com');
      const expected = PUBLIC_SEO_BY_PATH[route];
      seenTitles.add(expected.title);

      const expectedTitleHtml = expected.title.replace(/&/g, '&amp;');
      const expectedDescHtml = expected.description.replace(/&/g, '&amp;');

      expect(injected).toContain(`<title>${expectedTitleHtml}</title>`);
      expect(injected).toContain(`name="description" content="${expectedDescHtml}"`);
      expect(injected).toContain(`property="og:title" content="${expectedTitleHtml}"`);
      expect(injected).toContain(
        `property="og:image" content="https://divyantar.com/og-image.jpg"`
      );
      const expectedUrl =
        route === '/' ? 'https://divyantar.com/' : `https://divyantar.com${route}`;
      expect(injected).toContain(`property="og:url" content="${expectedUrl}"`);
      expect(injected).toContain(`rel="canonical" href="${expectedUrl}"`);
      expect(injected).toContain('application/ld+json');
      expect(injected).not.toContain('divyantar.ai.studio');
    }
    expect(seenTitles.size).toBe(PUBLIC_SITE_ROUTES.length);

    const app = express();
    app.use(createPublicSiteCrawlerRouter());

    try {
      setLaunchFlagOverridesForTest({PUBLIC_BASE_URL: 'https://www.divyantar.com/'});
      const robots = await requestLocalApp(app, '/robots.txt');
      expect(robots.status).toBe(200);
      expect(robots.contentType).toContain('text/plain');
      expect(robots.body).toContain('Allow: /');
      expect(robots.body).toContain('Allow: /pricing');
      expect(robots.body).toContain('Disallow: /console');
      expect(robots.body).toContain('Sitemap: https://divyantar.com/sitemap.xml');

      const sitemap = await requestLocalApp(app, '/sitemap.xml');
      expect(sitemap.status).toBe(200);
      expect(sitemap.contentType).toContain('application/xml');
      for (const route of getPublishedSitemapRoutes()) {
        const loc = route === '/' ? 'https://divyantar.com/' : `https://divyantar.com${route}`;
        expect(sitemap.body).toContain(`<loc>${loc}</loc>`);
      }
      expect(sitemap.body).not.toContain('https://divyantar.com/rashi');
      expect(sitemap.body).not.toContain('https://divyantar.com/hi');

      resetLaunchFlagOverridesForTest();
      const hostFallback = getPublicBaseUrl(
        {
          headers: {
            'x-forwarded-proto': 'https',
            'x-forwarded-host': 'divyantar.com',
          },
        },
        {PUBLIC_BASE_URL: ''}
      );
      expect(hostFallback).toBe('https://divyantar.com');
      expect(buildRobotsTxt(hostFallback)).toContain('Sitemap: https://divyantar.com/sitemap.xml');
      expect(buildSitemapXml(hostFallback)).toContain('<loc>https://divyantar.com/about</loc>');
    } finally {
      resetLaunchFlagOverridesForTest();
    }
  });

  it('supports Firebase Auth custom domain configuration for www.divyantar.com and divyantar.com', () => {
    const defaultDomain = 'gen-lang-client-0045890588.firebaseapp.com';

    const allowed = parseAllowedAuthDomains('www.divyantar.com, divyantar.com', defaultDomain);
    expect(allowed).toContain(defaultDomain);
    expect(allowed).toContain('localhost');
    expect(allowed).toContain('www.divyantar.com');
    expect(allowed).toContain('divyantar.com');

    expect(
      resolveFirebaseAuthDomain({
        defaultAuthDomain: defaultDomain,
        explicitAuthDomain: 'www.divyantar.com',
        currentHostname: 'divyantar.com',
      })
    ).toBe('www.divyantar.com');

    expect(
      resolveFirebaseAuthDomain({
        defaultAuthDomain: defaultDomain,
        allowedDomainsRaw: 'www.divyantar.com,divyantar.com',
        currentHostname: 'www.divyantar.com',
      })
    ).toBe('www.divyantar.com');

    expect(
      resolveFirebaseAuthDomain({
        defaultAuthDomain: defaultDomain,
        allowedDomainsRaw: 'www.divyantar.com,divyantar.com',
        currentHostname: 'localhost',
      })
    ).toBe(defaultDomain);
  });
});
