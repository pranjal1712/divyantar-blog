import {getLaunchFlag} from '../api/config/launchDefaults.ts';
import {BILLING_CATALOG_ITEMS} from '../src/lib/pricingCatalog.ts';
import {BRAND_NAME, LEGAL_ENTITY_NAME, SUPPORT_EMAIL} from './brand.ts';
import {
  ALL_TOPIC_PAGES,
  HOME_FAQS_EN,
  HOME_FAQS_HI,
  PRICING_FAQS,
  RASHI_PAGES,
  TOPIC_PAGE_BY_PATH,
  type FaqItem,
} from './contentPages.ts';
import {
  QUESTION_GUIDE_BY_PATH,
  QUESTION_GUIDE_PAGES,
  type QuestionGuidePath,
} from './questionPages.ts';

export const SEO_LASTMOD_DATE = '2026-12-27';
export const OG_IMAGE_PATH = '/og-image.jpg';
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

export const CORE_PUBLIC_SITE_ROUTES = [
  '/',
  '/about',
  '/pricing',
  '/sample',
  '/rashi',
  '/guides',
  '/terms',
  '/privacy',
  '/refund-policy',
  '/contact',
] as const;

export const RASHI_PUBLIC_ROUTES = RASHI_PAGES.map((r) => r.path);
export const TOPIC_PUBLIC_ROUTES_EN = [
  '/career-astrology',
  '/marriage-timing',
  '/business-timing',
  '/foreign-travel-yoga',
] as const;
export const HINDI_PUBLIC_ROUTES = [
  '/hi',
  '/hi/career-astrology',
  '/hi/marriage-timing',
  '/hi/business-timing',
  '/hi/foreign-travel-yoga',
] as const;

export const QUESTION_GUIDE_ROUTES: readonly QuestionGuidePath[] = QUESTION_GUIDE_PAGES.map(
  (p) => p.path
);

export const PUBLIC_SITE_ROUTES = [
  ...CORE_PUBLIC_SITE_ROUTES,
  ...TOPIC_PUBLIC_ROUTES_EN,
  ...RASHI_PUBLIC_ROUTES,
  ...HINDI_PUBLIC_ROUTES,
] as const;

export const ALL_PRERENDER_ROUTES = [
  ...PUBLIC_SITE_ROUTES,
  ...QUESTION_GUIDE_ROUTES,
] as const;

export type PublicSiteRoute = (typeof ALL_PRERENDER_ROUTES)[number];

export interface PublicPageSeo {
  path: PublicSiteRoute;
  title: string;
  description: string;
  ogType: 'website' | 'article';
  lang: 'en' | 'hi';
  priority: string;
  changefreq: 'weekly' | 'monthly';
  lastmod: string;
  alternates?: {
    en: PublicSiteRoute;
    hi: PublicSiteRoute;
  };
}

const CORE_SEO_BY_PATH: Record<(typeof CORE_PUBLIC_SITE_ROUTES)[number], PublicPageSeo> = {
  '/': {
    path: '/',
    title: 'Ask Your Kundli a Question, First One Free | Divyantar',
    description:
      'Ask about career, marriage or money and get clear timing from your Vedic birth chart (kundli). First answer free, in English, Hindi or Hinglish.',
    ogType: 'website',
    lang: 'en',
    priority: '1.0',
    changefreq: 'weekly',
    lastmod: SEO_LASTMOD_DATE,
    alternates: {en: '/', hi: '/hi'},
  },
  '/about': {
    path: '/about',
    title: 'About Divyantar: Clear, Practical Vedic Astrology',
    description:
      'Divyantar turns your Vedic birth chart into clear timing and practical steps for career, money and relationships. No scare stories. No gemstones to buy.',
    ogType: 'website',
    lang: 'en',
    priority: '0.8',
    changefreq: 'monthly',
    lastmod: SEO_LASTMOD_DATE,
  },
  '/pricing': {
    path: '/pricing',
    title: 'Divyantar Pricing: Questions from ₹99, Reports from ₹399',
    description:
      'First question free. Question packs from ₹99, yearly report ₹399, couple report ₹499, plus monthly Plus and Family plans.',
    ogType: 'website',
    lang: 'en',
    priority: '0.9',
    changefreq: 'weekly',
    lastmod: SEO_LASTMOD_DATE,
  },
  '/sample': {
    path: '/sample',
    title: 'Sample Kundli Reading: See a Full Answer | Divyantar',
    description:
      'Read a full sample kundli answer on switching jobs: the best months, what the chart says and practical steps. Based on a fictional profile.',
    ogType: 'article',
    lang: 'en',
    priority: '0.8',
    changefreq: 'monthly',
    lastmod: SEO_LASTMOD_DATE,
  },
  '/rashi': {
    path: '/rashi',
    title: '12 Vedic Rashis (Zodiac Signs) Guide | Divyantar',
    description:
      'Browse all 12 Vedic Rashis from Mesh to Meena with ruling planets, core traits, and career or marriage timing. Pick your sign or ask free.',
    ogType: 'website',
    lang: 'en',
    priority: '0.85',
    changefreq: 'monthly',
    lastmod: SEO_LASTMOD_DATE,
  },
  '/guides': {
    path: '/guides',
    title: 'Vedic Astrology Timing Guides | Divyantar',
    description:
      'Read Vedic timing guides for job switches, marriage, business launches, and moving abroad in English and Hindi. First question free.',
    ogType: 'website',
    lang: 'en',
    priority: '0.85',
    changefreq: 'monthly',
    lastmod: SEO_LASTMOD_DATE,
  },
  '/terms': {
    path: '/terms',
    title: 'Terms & Conditions | Divyantar',
    description:
      'Divyantar Terms of Service covering guidance scope, 18+ eligibility, INR packs, and monthly renewals. Read before starting your chart.',
    ogType: 'website',
    lang: 'en',
    priority: '0.4',
    changefreq: 'monthly',
    lastmod: SEO_LASTMOD_DATE,
  },
  '/privacy': {
    path: '/privacy',
    title: 'Privacy Policy & DPDP Notice | Divyantar',
    description:
      'How Divyantar encrypts your birth chart data in India, masks analytics, and supports full export or deletion. Read your rights here.',
    ogType: 'website',
    lang: 'en',
    priority: '0.4',
    changefreq: 'monthly',
    lastmod: SEO_LASTMOD_DATE,
  },
  '/refund-policy': {
    path: '/refund-policy',
    title: 'Refund & Cancellation Policy | Divyantar',
    description:
      'Divyantar refund rules: automatic credit restore on failed answers, 2-day unused pack refunds, and anytime cancellation. Contact support.',
    ogType: 'website',
    lang: 'en',
    priority: '0.4',
    changefreq: 'monthly',
    lastmod: SEO_LASTMOD_DATE,
  },
  '/contact': {
    path: '/contact',
    title: 'Contact Divyantar Support | Help & Privacy',
    description:
      'Message Divyantar support by email or WhatsApp for birth chart, account, billing, or DPDP privacy help. Expect a reply within 24 hours.',
    ogType: 'website',
    lang: 'en',
    priority: '0.6',
    changefreq: 'monthly',
    lastmod: SEO_LASTMOD_DATE,
  },
};

/**
 * A public page that is not in PUBLIC_SEO_BY_PATH because it is made from content files (the blog).
 * The server passes it in, so that its text never ends up in the browser bundle of the other pages.
 */
export interface ExtraPublicPage extends Omit<PublicPageSeo, 'path' | 'alternates'> {
  path: string;
  /** Only set when both pages are indexed */
  alternates?: {en: string; hi: string};
  robots: 'index, follow' | 'noindex, follow';
  /** Site-relative 1200x630 JPEG */
  image: string;
  imageAlt: string;
  stylesheet: string;
  structuredData: (baseUrl: string) => Record<string, unknown>;
}

const HI_HOME_SEO: PublicPageSeo = {
  path: '/hi',
  title: 'वैदिक जन्म कुंडली समय और स्पष्ट उत्तर | दिव्यांतर',
  description:
    'अपनी सटीक जन्म कुंडली से करियर, विवाह और व्यापार के अनुकूल महीने और व्यावहारिक कदम जानें। आज ही अपना पहला प्रश्न मुफ़्त पूछें।',
  ogType: 'website',
  lang: 'hi',
  priority: '0.95',
  changefreq: 'weekly',
  lastmod: SEO_LASTMOD_DATE,
  alternates: {en: '/', hi: '/hi'},
};

const RASHI_SEO_ENTRIES: Array<[PublicSiteRoute, PublicPageSeo]> = RASHI_PAGES.map((r) => [
  r.path,
  {
    path: r.path,
    title: r.seoTitle,
    description: r.seoDescription,
    ogType: 'article',
    lang: 'en',
    priority: '0.7',
    changefreq: 'monthly',
    lastmod: SEO_LASTMOD_DATE,
  },
]);

const TOPIC_SEO_ENTRIES: Array<[PublicSiteRoute, PublicPageSeo]> = ALL_TOPIC_PAGES.map((t) => [
  t.path,
  {
    path: t.path,
    title: t.seoTitle,
    description: t.seoDescription,
    ogType: 'article',
    lang: t.lang,
    priority: t.lang === 'en' ? '0.85' : '0.8',
    changefreq: 'monthly',
    lastmod: SEO_LASTMOD_DATE,
    alternates:
      t.lang === 'en'
        ? {en: t.path as PublicSiteRoute, hi: t.alternatePath as PublicSiteRoute}
        : {en: t.alternatePath as PublicSiteRoute, hi: t.path as PublicSiteRoute},
  },
]);

const QUESTION_GUIDE_SEO_ENTRIES: Array<[PublicSiteRoute, PublicPageSeo]> =
  QUESTION_GUIDE_PAGES.map((q) => [
    q.path,
    {
      path: q.path,
      title: q.seoTitle,
      description: q.seoDescription,
      ogType: 'article',
      lang: q.lang,
      priority: '0.85',
      changefreq: 'monthly',
      lastmod: SEO_LASTMOD_DATE,
    },
  ]);

export const PUBLIC_SEO_BY_PATH = {
  ...CORE_SEO_BY_PATH,
  '/hi': HI_HOME_SEO,
  ...(Object.fromEntries(RASHI_SEO_ENTRIES) as Record<string, PublicPageSeo>),
  ...(Object.fromEntries(TOPIC_SEO_ENTRIES) as Record<string, PublicPageSeo>),
  ...(Object.fromEntries(QUESTION_GUIDE_SEO_ENTRIES) as Record<string, PublicPageSeo>),
} as Record<PublicSiteRoute, PublicPageSeo>;

const PUBLIC_ROUTE_SET = new Set<string>(ALL_PRERENDER_ROUTES);

export function isRashiOrHindiRoute(rawPath: string): boolean {
  const normalized = normalizePublicPath(rawPath);
  return (
    normalized === '/rashi' ||
    normalized.startsWith('/rashi/') ||
    normalized === '/hi' ||
    normalized.startsWith('/hi/')
  );
}

export function shouldIndexRashiAndHindi(): boolean {
  return getLaunchFlag('INDEX_RASHI_AND_HINDI') === 'true';
}

export function isQuestionGuidePublished(rawPath: string): boolean {
  const normalized = normalizePublicPath(rawPath);
  const guide = QUESTION_GUIDE_BY_PATH[normalized];
  if (!guide) return true;
  return getLaunchFlag(guide.publishFlagKey) === 'true';
}

export function getRobotsDirectiveForPath(
  rawPath: string
): 'index, follow' | 'noindex, follow' | 'noindex, nofollow' {
  const normalized = normalizePublicPath(rawPath);
  if (!isPublicSiteRoute(normalized)) {
    return 'noindex, nofollow';
  }
  if (!isQuestionGuidePublished(normalized)) {
    return 'noindex, nofollow';
  }
  if (isRashiOrHindiRoute(normalized) && !shouldIndexRashiAndHindi()) {
    return 'noindex, follow';
  }
  return 'index, follow';
}

export function getXRobotsTagHeaderForPath(rawPath: string): string | null {
  const directive = getRobotsDirectiveForPath(rawPath);
  return directive === 'index, follow' ? null : directive;
}

export function getPublishedSitemapRoutes(): PublicSiteRoute[] {
  const indexRashiAndHindi = shouldIndexRashiAndHindi();
  return ALL_PRERENDER_ROUTES.filter((route) => {
    if (!isQuestionGuidePublished(route)) return false;
    if (!indexRashiAndHindi && isRashiOrHindiRoute(route)) return false;
    return true;
  });
}

const CLIENT_ONLY_APP_PATHS = new Set<string>([
  '/app',
  '/start',
  '/login',
  '/disha',
  '/compass',
  '/design-system',
]);

export function normalizePublicPath(rawPath: string): string {
  const clean = (rawPath || '/').split('?')[0].split('#')[0].replace(/\/+$/, '');
  return clean === '' ? '/' : clean;
}

export function isPublicSiteRoute(rawPath: string): rawPath is PublicSiteRoute {
  return PUBLIC_ROUTE_SET.has(normalizePublicPath(rawPath));
}

export function isConsoleOrAdminRoute(rawPath: string): boolean {
  const normalized = normalizePublicPath(rawPath);
  return (
    normalized === '/console' ||
    normalized.startsWith('/console/') ||
    normalized === '/admin' ||
    normalized.startsWith('/admin/')
  );
}

export function isClientOnlyAppRoute(rawPath: string): boolean {
  const normalized = normalizePublicPath(rawPath);
  return CLIENT_ONLY_APP_PATHS.has(normalized) || normalized.startsWith('/app/');
}

export function isKnownAppOrStaffRoute(rawPath: string): boolean {
  return isClientOnlyAppRoute(rawPath) || isConsoleOrAdminRoute(rawPath);
}

export function shouldLoadAnalyticsOnPath(rawPath: string): boolean {
  return !isConsoleOrAdminRoute(rawPath);
}

export function getPublicSeoForPath(rawPath: string): PublicPageSeo {
  const normalized = normalizePublicPath(rawPath);
  if (isPublicSiteRoute(normalized)) {
    return PUBLIC_SEO_BY_PATH[normalized];
  }
  return PUBLIC_SEO_BY_PATH['/'];
}

export function getNonPublicPageMeta(rawPath: string): {
  title: string;
  description: string;
  lang: 'en' | 'hi';
  isNotFound: boolean;
} {
  const normalized = normalizePublicPath(rawPath);
  if (isConsoleOrAdminRoute(normalized)) {
    return {
      title: `Console | ${BRAND_NAME}`,
      description: 'Internal Divyantar operations console.',
      lang: 'en',
      isNotFound: false,
    };
  }
  if (isClientOnlyAppRoute(normalized)) {
    return {
      title: `${BRAND_NAME} App | Your Vedic Timing Dashboard`,
      description: 'Sign in to view your birth chart, 15-day Disha guidance, and saved answers.',
      lang: 'en',
      isNotFound: false,
    };
  }
  return {
    title: `Page Not Found | ${BRAND_NAME}`,
    description:
      'That page could not be found on Divyantar. Read a timing guide or ask your first question free.',
    lang: normalized.startsWith('/hi') ? 'hi' : 'en',
    isNotFound: true,
  };
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Normalises canonical domain to non-www (https://divyantar.com) so canonical links,
 * og:url, hreflang, and sitemap URLs never split equity across www/non-www.
 */
export function normalizeCanonicalBaseUrl(baseUrl: string): string {
  const trimmed = (baseUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return 'https://divyantar.com';
  return trimmed.replace(/^(https?:\/\/)www\./i, '$1');
}

export function buildAbsoluteUrl(baseUrl: string, pathname: string): string {
  const cleanBase = normalizeCanonicalBaseUrl(baseUrl);
  const cleanPath = pathname === '/' ? '/' : `/${pathname.replace(/^\/+/, '').replace(/\/+$/, '')}`;
  return cleanPath === '/' ? `${cleanBase}/` : `${cleanBase}${cleanPath}`;
}

function buildFaqPageSchema(faqs: readonly FaqItem[], pageUrl: string): Record<string, unknown> {
  return {
    '@type': 'FAQPage',
    '@id': `${pageUrl}#faq`,
    mainEntity: faqs.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
  };
}

function buildPricingServiceSchema(baseUrl: string): Record<string, unknown> {
  const cleanBase = normalizeCanonicalBaseUrl(baseUrl);
  const pricingUrl = buildAbsoluteUrl(cleanBase, '/pricing');
  const orgRef = {'@id': `${cleanBase}/#organization`};

  const catalogEntries: Array<{
    id: string;
    name: string;
    description: string;
    priceInr: number;
    billingDuration?: 'P1M';
  }> = [
    {
      id: 'pack-1',
      name: 'Divyantar 1 Question Pack',
      description: BILLING_CATALOG_ITEMS.pack_1.subtitle,
      priceInr: BILLING_CATALOG_ITEMS.pack_1.priceInr,
    },
    {
      id: 'pack-3',
      name: 'Divyantar 3 Questions Pack',
      description: BILLING_CATALOG_ITEMS.pack_3.subtitle,
      priceInr: BILLING_CATALOG_ITEMS.pack_3.priceInr,
    },
    {
      id: 'pack-10',
      name: 'Divyantar 10 Questions Pack',
      description: BILLING_CATALOG_ITEMS.pack_10.subtitle,
      priceInr: BILLING_CATALOG_ITEMS.pack_10.priceInr,
    },
    {
      id: 'report-yearly',
      name: 'Divyantar Yearly Report',
      description: BILLING_CATALOG_ITEMS.report_yearly.subtitle,
      priceInr: BILLING_CATALOG_ITEMS.report_yearly.priceInr,
    },
    {
      id: 'report-couple',
      name: 'Divyantar Couple Report',
      description: BILLING_CATALOG_ITEMS.report_couple.subtitle,
      priceInr: BILLING_CATALOG_ITEMS.report_couple.priceInr,
    },
    {
      id: 'sub-plus',
      name: 'Divyantar Plus Monthly Plan',
      description: BILLING_CATALOG_ITEMS.sub_plus.subtitle,
      priceInr: BILLING_CATALOG_ITEMS.sub_plus.priceInr,
      billingDuration: 'P1M',
    },
    {
      id: 'sub-family',
      name: 'Divyantar Family Monthly Plan',
      description: BILLING_CATALOG_ITEMS.sub_family.subtitle,
      priceInr: BILLING_CATALOG_ITEMS.sub_family.priceInr,
      billingDuration: 'P1M',
    },
  ];

  return {
    '@type': 'Service',
    '@id': `${cleanBase}/#service`,
    name: `${BRAND_NAME} Vedic Astrology Consultations & Reports`,
    serviceType: 'Vedic astrology consultation',
    provider: orgRef,
    areaServed: 'IN',
    url: pricingUrl,
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: `${BRAND_NAME} Question Packs, Reports & Monthly Plans`,
      itemListElement: catalogEntries.map((entry) => ({
        '@type': 'Offer',
        '@id': `${pricingUrl}#${entry.id}`,
        name: entry.name,
        description: entry.description,
        url: pricingUrl,
        price: String(entry.priceInr),
        priceCurrency: 'INR',
        availability: 'https://schema.org/InStock',
        seller: orgRef,
        ...(entry.billingDuration
          ? {
              priceSpecification: {
                '@type': 'UnitPriceSpecification',
                price: String(entry.priceInr),
                priceCurrency: 'INR',
                billingDuration: entry.billingDuration,
              },
            }
          : {}),
      })),
    },
  };
}

function buildBreadcrumbSchema(
  items: Array<{name: string; url: string}>,
  pageUrl: string
): Record<string, unknown> {
  return {
    '@type': 'BreadcrumbList',
    '@id': `${pageUrl}#breadcrumb`,
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export function buildStructuredDataForPath(
  rawPath: string,
  baseUrl: string
): Record<string, unknown> {
  const normalized = normalizePublicPath(rawPath);
  const seo = getPublicSeoForPath(normalized);
  const cleanBase = normalizeCanonicalBaseUrl(baseUrl);
  const canonicalUrl = buildAbsoluteUrl(cleanBase, seo.path);
  const logoUrl = buildAbsoluteUrl(cleanBase, '/pwa-512x512.png');
  const ogImageUrl = buildAbsoluteUrl(cleanBase, OG_IMAGE_PATH);
  const homeUrl = buildAbsoluteUrl(cleanBase, '/');

  const organization: Record<string, unknown> = {
    '@type': 'Organization',
    '@id': `${cleanBase}/#organization`,
    name: BRAND_NAME,
    legalName: LEGAL_ENTITY_NAME,
    url: homeUrl,
    logo: logoUrl,
    email: SUPPORT_EMAIL,
    sameAs: ['https://www.instagram.com/divyantarofficial/'],
  };

  const website: Record<string, unknown> = {
    '@type': 'WebSite',
    '@id': `${cleanBase}/#website`,
    name: BRAND_NAME,
    url: homeUrl,
    inLanguage: shouldIndexRashiAndHindi() ? ['en', 'hi'] : 'en',
    publisher: {'@id': `${cleanBase}/#organization`},
  };

  const webPage: Record<string, unknown> = {
    '@type': 'WebPage',
    '@id': `${canonicalUrl}#webpage`,
    name: seo.title,
    description: seo.description,
    url: canonicalUrl,
    inLanguage: seo.lang,
    isPartOf: {'@id': `${cleanBase}/#website`},
    publisher: {'@id': `${cleanBase}/#organization`},
  };

  const graph: Record<string, unknown>[] = [organization, website, webPage];

  if (seo.path === '/' || seo.path === '/hi') {
    graph.push(
      buildFaqPageSchema(seo.path === '/hi' ? HOME_FAQS_HI : HOME_FAQS_EN, canonicalUrl)
    );
    graph.push(buildPricingServiceSchema(cleanBase));
    if (seo.path === '/hi') {
      graph.push(
        buildBreadcrumbSchema(
          [
            {name: 'Home', url: homeUrl},
            {name: 'हिन्दी (Hindi)', url: canonicalUrl},
          ],
          canonicalUrl
        )
      );
    }
  } else if (seo.path === '/pricing') {
    graph.push(buildFaqPageSchema(PRICING_FAQS, canonicalUrl));
    graph.push(buildPricingServiceSchema(cleanBase));
  } else if (seo.path === '/rashi') {
    graph.push(
      buildBreadcrumbSchema(
        [
          {name: 'Home', url: homeUrl},
          {name: 'Vedic Rashis', url: canonicalUrl},
        ],
        canonicalUrl
      )
    );
  } else if (seo.path === '/guides') {
    graph.push(
      buildBreadcrumbSchema(
        [
          {name: 'Home', url: homeUrl},
          {name: 'Timing Guides', url: canonicalUrl},
        ],
        canonicalUrl
      )
    );
  } else if (seo.path.startsWith('/rashi/')) {
    const rashiEntry = RASHI_PAGES.find((r) => r.path === seo.path);
    graph.push(
      buildBreadcrumbSchema(
        [
          {name: 'Home', url: homeUrl},
          {name: 'Vedic Rashis', url: buildAbsoluteUrl(cleanBase, '/rashi')},
          {
            name: rashiEntry
              ? `${rashiEntry.sanskritName} (${rashiEntry.englishName})`
              : seo.title,
            url: canonicalUrl,
          },
        ],
        canonicalUrl
      )
    );
  } else {
    const topic = TOPIC_PAGE_BY_PATH[seo.path];
    if (topic) {
      const isHi = topic.lang === 'hi';
      graph.push(
        buildBreadcrumbSchema(
          isHi
            ? [
                {name: 'होम', url: buildAbsoluteUrl(cleanBase, '/hi')},
                {name: 'समय गाइड', url: buildAbsoluteUrl(cleanBase, '/guides')},
                {name: topic.eyebrow, url: canonicalUrl},
              ]
            : [
                {name: 'Home', url: homeUrl},
                {name: 'Timing Guides', url: buildAbsoluteUrl(cleanBase, '/guides')},
                {name: topic.eyebrow, url: canonicalUrl},
              ],
          canonicalUrl
        )
      );
      graph.push({
        '@type': 'Article',
        '@id': `${canonicalUrl}#article`,
        headline: topic.h1,
        description: seo.description,
        inLanguage: topic.lang,
        image: ogImageUrl,
        datePublished: '2026-06-01',
        dateModified: seo.lastmod,
        author: {
          '@type': 'Organization',
          name: 'Divyantar Astrology Team',
          url: buildAbsoluteUrl(cleanBase, '/about'),
        },
        publisher: {'@id': `${cleanBase}/#organization`},
        mainEntityOfPage: {'@id': `${canonicalUrl}#webpage`},
      });
      if (topic.faqs.length > 0) {
        graph.push(buildFaqPageSchema(topic.faqs, canonicalUrl));
      }
    } else {
      const qGuide = QUESTION_GUIDE_BY_PATH[seo.path];
      if (qGuide) {
        graph.push(
          buildBreadcrumbSchema(
            [
              {name: 'Home', url: homeUrl},
              {name: qGuide.eyebrow, url: canonicalUrl},
            ],
            canonicalUrl
          )
        );
        graph.push({
          '@type': 'Article',
          '@id': `${canonicalUrl}#article`,
          headline: qGuide.h1,
          description: seo.description,
          inLanguage: qGuide.lang,
          image: ogImageUrl,
          datePublished: SEO_LASTMOD_DATE,
          dateModified: seo.lastmod,
          author: {
            '@type': 'Organization',
            name: 'Divyantar Astrology Team',
            url: buildAbsoluteUrl(cleanBase, '/about'),
          },
          publisher: {'@id': `${cleanBase}/#organization`},
          mainEntityOfPage: {'@id': `${canonicalUrl}#webpage`},
        });
        if (qGuide.faqs.length > 0) {
          graph.push(buildFaqPageSchema(qGuide.faqs, canonicalUrl));
        }
      }
    }
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}

function sanitizeTagId(raw: string): string {
  return raw.trim().replace(/[^A-Za-z0-9_-]/g, '');
}

/**
 * Builds the deferred post-LCP async loader for Google Analytics 4 (G-4R5MW34WQS),
 * Google Tag Manager (GTM-W99R8T5M), and Microsoft Clarity (zzio8tvhfe).
 * Queues initial gtag('config', ...) immediately in dataLayer (zero network blocking)
 * and injects async script tags only after window load + requestIdleCallback or first interaction.
 * Returns empty string for /console and /admin routes.
 */
export function buildAnalyticsHeadSnippet(
  rawPath: string,
  opts?: {
    googleTagId?: string;
    ga4MeasurementId?: string;
    clarityProjectId?: string;
    metaPixelId?: string;
  }
): string {
  if (!shouldLoadAnalyticsOnPath(rawPath)) {
    return '';
  }

  const gtmId = sanitizeTagId(opts?.googleTagId ?? getLaunchFlag('GOOGLE_TAG_ID'));
  const ga4Id = sanitizeTagId(opts?.ga4MeasurementId ?? getLaunchFlag('GA4_MEASUREMENT_ID'));
  const clarityId = sanitizeTagId(opts?.clarityProjectId ?? getLaunchFlag('CLARITY_PROJECT_ID'));
  const metaPixelId = sanitizeTagId(opts?.metaPixelId ?? getLaunchFlag('META_PIXEL_ID')).replace(
    /[^0-9]/g,
    ''
  );
  if (!ga4Id && !gtmId && !clarityId && !metaPixelId) return '';

  const initLines: string[] = [];
  const loadLines: string[] = [];

  if (ga4Id || gtmId) {
    initLines.push(`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=gtag;gtag('js',new Date());`);
  }
  if (ga4Id) {
    initLines.push(`gtag('config','${ga4Id}');window.__dvGa4InitialPath=(location.pathname.replace(/\\/+$/,'')||'/');`);
    loadLines.push(`var s1=d.createElement('script');s1.async=true;s1.src='https://www.googletagmanager.com/gtag/js?id=${ga4Id}';h.appendChild(s1);`);
  }
  if (gtmId) {
    loadLines.push(`window.dataLayer.push({'gtm.start':new Date().getTime(),event:'gtm.js'});var s2=d.createElement('script');s2.async=true;s2.src='https://www.googletagmanager.com/gtm.js?id=${gtmId}';h.appendChild(s2);`);
  }
  if (clarityId) {
    loadLines.push(`window.clarity=window.clarity||function(){(window.clarity.q=window.clarity.q||[]).push(arguments);};var s3=d.createElement('script');s3.async=true;s3.src='https://www.clarity.ms/tag/${clarityId}';h.appendChild(s3);`);
  }
  if (metaPixelId) {
    initLines.push(
      `!function(f){if(f.fbq)return;var n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments);};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];}(window);window.fbq('set','autoConfig',false,'${metaPixelId}');window.fbq('init','${metaPixelId}');window.fbq('track','PageView');window.__dvMetaInitialPath=(location.pathname.replace(/\\/+$/,'')||'/');`
    );
    loadLines.push(
      `var s4=d.createElement('script');s4.async=true;s4.src='https://connect.facebook.net/en_US/fbevents.js';h.appendChild(s4);`
    );
  }

  const deferredRunner = `(function(){var loaded=false;function loadTags(){if(loaded)return;loaded=true;var d=document,h=d.head||d.documentElement;${loadLines.join('')}}function schedule(){if('requestIdleCallback' in window){window.requestIdleCallback(loadTags,{timeout:2200});}else{setTimeout(loadTags,1200);}}if(document.readyState==='complete'){schedule();}else{window.addEventListener('load',schedule,{once:true});}['pointerdown','keydown','scroll'].forEach(function(ev){window.addEventListener(ev,loadTags,{once:true,passive:true});});setTimeout(loadTags,3200);})();`;

  return [
    `<!-- Deferred Post-LCP Analytics: GA4 + GTM + Clarity${metaPixelId ? ' + Meta Pixel' : ''} -->`,
    `<script data-dv-analytics="deferred-loader">${initLines.join('')}${deferredRunner}</script>`,
    `<!-- End Deferred Post-LCP Analytics -->`,
  ].join('\n    ');
}

export function buildAnalyticsNoScriptSnippet(
  rawPath: string,
  opts?: {googleTagId?: string; metaPixelId?: string}
): string {
  if (!shouldLoadAnalyticsOnPath(rawPath)) {
    return '';
  }
  const tags: string[] = [];
  const gtmId = sanitizeTagId(opts?.googleTagId ?? getLaunchFlag('GOOGLE_TAG_ID'));
  if (gtmId) {
    tags.push(
      `<noscript data-dv-analytics="gtm-noscript"><iframe src="https://www.googletagmanager.com/ns.html?id=${gtmId}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>`
    );
  }
  const normalized = normalizePublicPath(rawPath);
  const metaPixelId = sanitizeTagId(opts?.metaPixelId ?? getLaunchFlag('META_PIXEL_ID')).replace(
    /[^0-9]/g,
    ''
  );
  if (metaPixelId && isPublicSiteRoute(normalized)) {
    tags.push(
      `<noscript data-dv-analytics="meta-pixel-noscript"><img height="1" width="1" style="display:none" alt="" src="https://www.facebook.com/tr?id=${metaPixelId}&ev=PageView&noscript=1" /></noscript>`
    );
  }
  return tags.join('\n    ');
}

export interface InjectSeoOptions {
  /** Optional server-rendered / prerendered HTML to place inside <div id="root"> */
  prerenderedBodyHtml?: string;
  /** Optional override for analytics IDs (primarily for tests) */
  googleTagId?: string;
  ga4MeasurementId?: string;
  clarityProjectId?: string;
  metaPixelId?: string;
  /** Page made from content files (the blog), used in place of PUBLIC_SEO_BY_PATH */
  page?: ExtraPublicPage;
  /** Data for the page, read back by the browser from <script id="dv-blog-data"> */
  pageData?: unknown;
}

/**
 * Injects per-page <html lang>, Google Tag / Clarity / Meta Pixel scripts (high in <head>, omitted on
 * /console and /admin), SEO title, meta description, robots, non-www canonical, hreflang,
 * Open Graph (1200x630), Twitter card, JSON-LD structured data, and optional prerendered HTML.
 */
export function injectSeoIntoHtml(
  html: string,
  rawPath: string,
  baseUrl: string,
  options: InjectSeoOptions = {}
): string {
  const normalized = normalizePublicPath(rawPath);
  const page = options.page;
  const isPublic = Boolean(page) || isPublicSiteRoute(normalized);
  const cleanBase = normalizeCanonicalBaseUrl(baseUrl);
  const ogImageUrl = buildAbsoluteUrl(cleanBase, page?.image ?? OG_IMAGE_PATH);
  const ogImageAlt = page?.imageAlt || `${BRAND_NAME}: Vedic birth chart timing`;

  const seo = page ?? (isPublicSiteRoute(normalized) ? PUBLIC_SEO_BY_PATH[normalized] : null);
  const nonPublic = isPublic ? null : getNonPublicPageMeta(normalized);

  const title = seo ? seo.title : nonPublic!.title;
  const description = seo ? seo.description : nonPublic!.description;
  const lang = seo ? seo.lang : nonPublic!.lang;
  const ogType = seo ? seo.ogType : 'website';
  const canonicalUrl = seo ? buildAbsoluteUrl(cleanBase, seo.path) : '';

  let out = html;

  // 1. Set <html lang="...">
  out = out.replace(/<html\b[^>]*>/i, (match) => {
    if (/\blang="/i.test(match)) {
      return match.replace(/\blang="[^"]*"/i, `lang="${lang}"`);
    }
    return match.replace(/^<html/i, `<html lang="${lang}"`);
  });

  // 2. Strip any previously injected analytics / SEO tags cleanly to keep injection idempotent
  out = out.replace(
    /\s*<!-- Deferred Post-LCP Analytics[\s\S]*?<!-- End Deferred Post-LCP Analytics -->/gi,
    ''
  );
  out = out.replace(
    /\s*<!-- Google tag \(gtag\.js\) -->[\s\S]*?<!-- End Google tag \(gtag\.js\) -->/gi,
    ''
  );
  out = out.replace(
    /\s*<!-- Google Tag Manager -->[\s\S]*?<!-- End Google Tag Manager -->/gi,
    ''
  );
  out = out.replace(
    /\s*<!-- Microsoft Clarity -->[\s\S]*?<!-- End Microsoft Clarity -->/gi,
    ''
  );
  out = out.replace(
    /\s*<script[^>]*data-dv-analytics="[^"]*"[^>]*>[\s\S]*?<\/script>/gi,
    ''
  );
  out = out.replace(
    /\s*<noscript[^>]*data-dv-analytics="[^"]*"[^>]*>[\s\S]*?<\/noscript>/gi,
    ''
  );
  out = out.replace(/\s*<meta\s+name="robots"[^>]*>/gi, '');
  out = out.replace(/\s*<link\s+rel="canonical"[^>]*>/gi, '');
  out = out.replace(/\s*<link\s+rel="alternate"\s+hreflang="[^"]*"[^>]*>/gi, '');
  out = out.replace(
    /\s*<meta\s+property="og:(site_name|url|image|image:width|image:height|image:type|image:alt|locale)"[^>]*>/gi,
    ''
  );
  out = out.replace(/\s*<meta\s+name="twitter:(title|description|image|image:alt)"[^>]*>/gi, '');
  out = out.replace(/\s*<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, '');

  // Defer compiled Vite stylesheet on public pages (critical above-the-fold CSS is inlined)
  if (isPublic) {
    out = out.replace(
      /<link\s+rel="stylesheet"([^>]*href="\/assets\/[^"]+\.css"[^>]*)>/gi,
      (_match, attrs: string) =>
        `<link rel="preload" as="style"${attrs} onload="this.onload=null;this.rel='stylesheet'" /><noscript><link rel="stylesheet"${attrs} /></noscript>`
    );
  }

  // 3. Inject deferred post-LCP analytics script (omitted on /console and /admin)
  const analyticsHead = buildAnalyticsHeadSnippet(normalized, {
    googleTagId: options.googleTagId,
    ga4MeasurementId: options.ga4MeasurementId,
    clarityProjectId: options.clarityProjectId,
    metaPixelId: options.metaPixelId,
  });
  if (analyticsHead) {
    if (/<meta\s+charset="[^"]*"\s*\/?>/i.test(out)) {
      out = out.replace(
        /(<meta\s+charset="[^"]*"\s*\/?>)/i,
        `$1\n    ${analyticsHead}`
      );
    } else {
      out = out.replace(/<head>/i, `<head>\n    ${analyticsHead}`);
    }
  }

  // Inject GTM + public Meta Pixel <noscript> right after <body> (omitted on /console and /admin)
  const analyticsNoScript = buildAnalyticsNoScriptSnippet(normalized, {
    googleTagId: options.googleTagId,
    metaPixelId: options.metaPixelId,
  });
  if (analyticsNoScript) {
    out = out.replace(/<body([^>]*)>/i, `<body$1>\n    ${analyticsNoScript}`);
  }

  // 4. Replace title, description, OG title/description/type
  out = out.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtmlText(title)}</title>`);

  if (/<meta\s+name="description"[^>]*>/i.test(out)) {
    out = out.replace(
      /<meta\s+name="description"[^>]*>/i,
      `<meta name="description" content="${escapeHtmlAttr(description)}" />`
    );
  }
  if (/<meta\s+property="og:title"[^>]*>/i.test(out)) {
    out = out.replace(
      /<meta\s+property="og:title"[^>]*>/i,
      `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`
    );
  }
  if (/<meta\s+property="og:description"[^>]*>/i.test(out)) {
    out = out.replace(
      /<meta\s+property="og:description"[^>]*>/i,
      `<meta property="og:description" content="${escapeHtmlAttr(description)}" />`
    );
  }
  if (/<meta\s+property="og:type"[^>]*>/i.test(out)) {
    out = out.replace(
      /<meta\s+property="og:type"[^>]*>/i,
      `<meta property="og:type" content="${escapeHtmlAttr(ogType)}" />`
    );
  }

  // 5. Build per-page head metadata
  const extraHeadTags: string[] = [];

  if (isPublic && seo) {
    const robotsDirective = page?.robots ?? getRobotsDirectiveForPath(seo.path);
    extraHeadTags.push(`<meta name="robots" content="${robotsDirective}" />`);
    extraHeadTags.push(`<meta property="og:site_name" content="${escapeHtmlAttr(BRAND_NAME)}" />`);
    extraHeadTags.push(
      `<meta property="og:locale" content="${seo.lang === 'hi' ? 'hi_IN' : 'en_IN'}" />`
    );
    extraHeadTags.push(`<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`);
    extraHeadTags.push(`<meta property="og:image" content="${escapeHtmlAttr(ogImageUrl)}" />`);
    extraHeadTags.push(`<meta property="og:image:width" content="${OG_IMAGE_WIDTH}" />`);
    extraHeadTags.push(`<meta property="og:image:height" content="${OG_IMAGE_HEIGHT}" />`);
    extraHeadTags.push(`<meta property="og:image:type" content="image/jpeg" />`);
    extraHeadTags.push(
      `<meta property="og:image:alt" content="${escapeHtmlAttr(ogImageAlt)}" />`
    );
    extraHeadTags.push(`<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`);
    extraHeadTags.push(
      `<meta name="twitter:description" content="${escapeHtmlAttr(description)}" />`
    );
    extraHeadTags.push(`<meta name="twitter:image" content="${escapeHtmlAttr(ogImageUrl)}" />`);
    extraHeadTags.push(
      `<meta name="twitter:image:alt" content="${escapeHtmlAttr(ogImageAlt)}" />`
    );
    extraHeadTags.push(`<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`);

    if (seo.alternates && ('robots' in seo || shouldIndexRashiAndHindi())) {
      const enUrl = buildAbsoluteUrl(cleanBase, seo.alternates.en);
      const hiUrl = buildAbsoluteUrl(cleanBase, seo.alternates.hi);
      extraHeadTags.push(`<link rel="alternate" hreflang="en" href="${escapeHtmlAttr(enUrl)}" />`);
      extraHeadTags.push(`<link rel="alternate" hreflang="hi" href="${escapeHtmlAttr(hiUrl)}" />`);
      extraHeadTags.push(
        `<link rel="alternate" hreflang="x-default" href="${escapeHtmlAttr(enUrl)}" />`
      );
    }

    const jsonLd = JSON.stringify(
      page ? page.structuredData(cleanBase) : buildStructuredDataForPath(seo.path, cleanBase)
    ).replace(/</g, '\\u003c');
    extraHeadTags.push(`<script type="application/ld+json">${jsonLd}</script>`);
    if (page) {
      extraHeadTags.push(`<link rel="stylesheet" href="${escapeHtmlAttr(page.stylesheet)}" />`);
    }
    if (options.pageData !== undefined) {
      const json = JSON.stringify(options.pageData).replace(/</g, '\\u003c');
      extraHeadTags.push(`<script type="application/json" id="dv-blog-data">${json}</script>`);
    }
  } else {
    // Client-only app routes (/app, /start, /login), /console, /admin, and 404 pages are noindex
    extraHeadTags.push(`<meta name="robots" content="noindex, nofollow" />`);
    extraHeadTags.push(`<meta property="og:site_name" content="${escapeHtmlAttr(BRAND_NAME)}" />`);
    extraHeadTags.push(`<meta property="og:image" content="${escapeHtmlAttr(ogImageUrl)}" />`);
    extraHeadTags.push(`<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`);
    extraHeadTags.push(
      `<meta name="twitter:description" content="${escapeHtmlAttr(description)}" />`
    );
    extraHeadTags.push(`<meta name="twitter:image" content="${escapeHtmlAttr(ogImageUrl)}" />`);
  }

  out = out.replace(/<\/head>/i, () => `    ${extraHeadTags.join('\n    ')}\n  </head>`);

  // 6. Inject prerendered SSR HTML into <div id="root">...</div> when provided
  if (typeof options.prerenderedBodyHtml === 'string' && options.prerenderedBodyHtml.length > 0) {
    out = out.replace(
      /<div\s+id="root"\s*>[\s\S]*?<\/div>/i,
      () => `<div id="root">${options.prerenderedBodyHtml}</div>`
    );
  }

  return out;
}

const REPUTABLE_AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'PerplexityBot',
  'Google-Extended',
  'Applebot-Extended',
] as const;

export function buildRobotsTxt(baseUrl: string): string {
  const cleanBase = normalizeCanonicalBaseUrl(baseUrl);
  const sitemapUrl = buildAbsoluteUrl(cleanBase, '/sitemap.xml');
  const publicAllowAndPrivateDisallow = [
    'Allow: /',
    'Allow: /about',
    'Allow: /pricing',
    'Allow: /sample',
    'Allow: /rashi',
    'Allow: /rashi/',
    'Allow: /guides',
    'Allow: /terms',
    'Allow: /privacy',
    'Allow: /refund-policy',
    'Allow: /contact',
    'Allow: /career-astrology',
    'Allow: /marriage-timing',
    'Allow: /business-timing',
    'Allow: /foreign-travel-yoga',
    'Allow: /hi',
    'Allow: /hi/',
    'Allow: /llms.txt',
    'Disallow: /app',
    'Disallow: /app/',
    'Disallow: /start',
    'Disallow: /login',
    'Disallow: /console',
    'Disallow: /console/',
    'Disallow: /admin',
    'Disallow: /admin/',
    'Disallow: /api',
    'Disallow: /api/',
  ];

  const aiCrawlerBlocks = REPUTABLE_AI_CRAWLERS.flatMap((agent) => [
    '',
    `User-agent: ${agent}`,
    'Allow: /',
    'Allow: /rashi',
    'Allow: /guides',
    'Allow: /hi',
    'Allow: /llms.txt',
    'Disallow: /app',
    'Disallow: /start',
    'Disallow: /login',
    'Disallow: /console',
    'Disallow: /admin',
    'Disallow: /api',
  ]);

  return [
    'User-agent: *',
    ...publicAllowAndPrivateDisallow,
    ...aiCrawlerBlocks,
    '',
    `Sitemap: ${sitemapUrl}`,
    '',
  ].join('\n');
}

export function buildLlmsTxt(baseUrl: string): string {
  const cleanBase = normalizeCanonicalBaseUrl(baseUrl);
  const formatItem = (route: PublicSiteRoute): string => {
    const seo = PUBLIC_SEO_BY_PATH[route];
    return `- [${seo.title}](${buildAbsoluteUrl(cleanBase, route)}): ${seo.description}`;
  };

  const publishedQuestionGuides = QUESTION_GUIDE_ROUTES.filter((r) => isQuestionGuidePublished(r));

  return [
    `# ${BRAND_NAME}`,
    '',
    `> ${BRAND_NAME} is Vedic astrology that tells you when to act, and what to actually do. Our astrologer comes from three generations of astrologers, and the app is built by people from IIT and ISB. It uses exact Lahiri sidereal birth charts, Vimshottari Dasha, and planetary transits to answer real-life questions on career, marriage, money, business, and foreign travel.`,
    '',
    '## Core Pages',
    ...CORE_PUBLIC_SITE_ROUTES.map(formatItem),
    '',
    '## English Timing Guides',
    ...TOPIC_PUBLIC_ROUTES_EN.map(formatItem),
    ...(publishedQuestionGuides.length > 0 ? publishedQuestionGuides.map(formatItem) : []),
    '',
    '## Hindi Pages & Guides',
    ...HINDI_PUBLIC_ROUTES.map(formatItem),
    '',
    '## 12 Vedic Rashis (Zodiac Signs)',
    ...RASHI_PUBLIC_ROUTES.map(formatItem),
    '',
    '## Support & Methodology',
    `- Methodology: Sidereal Vedic astrology (Lahiri Ayanamsa), Vimshottari Dasha periods, and real planetary transits.`,
    `- Support: ${SUPPORT_EMAIL}`,
    `- Sitemap: ${buildAbsoluteUrl(cleanBase, '/sitemap.xml')}`,
    '',
  ].join('\n');
}

export function buildSitemapXml(
  baseUrl: string,
  extraPages: readonly ExtraPublicPage[] = []
): string {
  const cleanBase = normalizeCanonicalBaseUrl(baseUrl);
  const urls = [...getPublishedSitemapRoutes().map((route) => PUBLIC_SEO_BY_PATH[route]), ...extraPages]
    .map((seo) => {
      const loc = escapeHtmlText(buildAbsoluteUrl(cleanBase, seo.path));
      const lines = [
        '  <url>',
        `    <loc>${loc}</loc>`,
        `    <lastmod>${seo.lastmod}</lastmod>`,
        `    <changefreq>${seo.changefreq}</changefreq>`,
        `    <priority>${seo.priority}</priority>`,
      ];
      if (seo.alternates && ('robots' in seo || shouldIndexRashiAndHindi())) {
        const enLoc = escapeHtmlAttr(buildAbsoluteUrl(cleanBase, seo.alternates.en));
        const hiLoc = escapeHtmlAttr(buildAbsoluteUrl(cleanBase, seo.alternates.hi));
        lines.push(`    <xhtml:link rel="alternate" hreflang="en" href="${enLoc}" />`);
        lines.push(`    <xhtml:link rel="alternate" hreflang="hi" href="${hiLoc}" />`);
        lines.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${enLoc}" />`);
      }
      lines.push('  </url>');
      return lines.join('\n');
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    urls,
    '</urlset>',
    '',
  ].join('\n');
}
