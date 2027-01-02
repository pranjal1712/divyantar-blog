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
import {
  VerdictConsistencyBlockedError,
  enforceVerdictConsistencyGuard,
  validateVerdictTextConsistency,
} from '../api/ask/verdictConsistency.ts';
import {validateV3LaunchReadiness} from '../api/ask/v3Builder.ts';
import {auditAskRecordForVerdictConsistency} from '../api/console/dataService.ts';
import {computeLandingPageAttributionByMonth} from '../api/console/insights.ts';
import {evaluateRulesForChart} from '../api/rules/evaluator.ts';
import {getInitialSeedRules} from '../api/rules/seedData.ts';
import {createSurveysRouter} from '../api/surveys/routes.ts';
import {listAllFunnelEvents, resetSurveysMemoryForTest} from '../api/surveys/service.ts';
import {
  buildLlmsTxt,
  buildSitemapXml,
  injectSeoIntoHtml,
  isQuestionGuidePublished,
  PUBLIC_SEO_BY_PATH,
} from '../config/publicSeo.ts';
import {JOB_CHANGE_GUIDE_PAGE} from '../config/questionPages.ts';
import {ABOUT_QA_ITEMS} from '../src/components/screens/PublicAboutPage.tsx';
import {renderPublicPageMarkup} from '../src/entry-server.tsx';
import {
  resetLastTrackedPageViewForTest,
  trackAnalyticsEvent,
  trackPageView,
} from '../src/lib/analytics.ts';
import {buildStartUrlWithQuestion, readLanguageFromUrlSearch} from '../src/lib/funnelDraft.ts';
import {
  captureLandingAttribution,
  extractReferrerDomain,
  getLandingAttribution,
  resetLandingAttributionForTest,
  sanitizeLandingPath,
} from '../src/lib/landingAttribution.ts';
import type {ChartResult, PlanetKey, SignName} from '../src/types/chart.ts';
import type {AskV3Answer} from '../src/types/dailyAsk.ts';
import type {FunnelEventRecord} from '../src/types/insights.ts';

const ROOT = process.cwd();
const RAW_INDEX_HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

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

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

interface SyntheticPlanetPatch {
  house?: number;
  dignity?: 'exalted' | 'own' | 'friendly' | 'neutral' | 'enemy' | 'debilitated';
  retrograde?: boolean;
}

function buildSyntheticChart(overrides: {
  ascSign?: SignName;
  planets?: Partial<Record<PlanetKey, SyntheticPlanetPatch>>;
  currentMahadasha?: PlanetKey;
  currentAntardasha?: PlanetKey;
  kpPlanetSignificators?: Partial<Record<PlanetKey, number[]>>;
  kpCuspSubLords?: Record<number, PlanetKey>;
  sadeSatiActive?: boolean;
}): ChartResult {
  const SIGNS: SignName[] = [
    'Aries',
    'Taurus',
    'Gemini',
    'Cancer',
    'Leo',
    'Virgo',
    'Libra',
    'Scorpio',
    'Sagittarius',
    'Capricorn',
    'Aquarius',
    'Pisces',
  ];
  const LORDS: PlanetKey[] = [
    'Mars',
    'Venus',
    'Mercury',
    'Moon',
    'Sun',
    'Mercury',
    'Venus',
    'Mars',
    'Jupiter',
    'Saturn',
    'Saturn',
    'Jupiter',
  ];
  const ascIndex = Math.max(0, SIGNS.indexOf(overrides.ascSign ?? 'Aries'));

  const defaultPlanet = (
    key: PlanetKey,
    house: number,
    dignity: SyntheticPlanetPatch['dignity'] = 'neutral',
    retrograde = false
  ) => {
    const signIndex = (ascIndex + house - 1) % 12;
    const lon = signIndex * 30 + 14;
    return {
      key,
      planet: key,
      code: key.slice(0, 2),
      tropicalLongitude: (lon + 24.1) % 360,
      siderealLongitude: lon,
      longitude: lon,
      sign: SIGNS[signIndex],
      signIndex,
      degreeInSign: 14,
      degreeFormatted: `14°00'`,
      speedDegPerDay: retrograde ? -0.2 : 0.6,
      house,
      houseConfidence: 'high' as const,
      nakshatra: {name: 'Bharani', index: 1, lord: 'Venus' as PlanetKey, pada: 2, elapsedFraction: 0.4},
      retrograde,
      combust: false,
      dignity,
    };
  };

  const basePlanets = {
    Sun: defaultPlanet('Sun', 8, 'debilitated'),
    Moon: defaultPlanet('Moon', 8, 'debilitated'),
    Mars: defaultPlanet('Mars', 12, 'enemy', true),
    Mercury: defaultPlanet('Mercury', 12, 'debilitated', true),
    Jupiter: defaultPlanet('Jupiter', 6, 'debilitated', true),
    Venus: defaultPlanet('Venus', 6, 'debilitated'),
    Saturn: defaultPlanet('Saturn', 8, 'enemy', true),
    Rahu: defaultPlanet('Rahu', 8, 'enemy', true),
    Ketu: defaultPlanet('Ketu', 12, 'enemy', true),
  };

  for (const [k, patch] of Object.entries(overrides.planets ?? {}) as Array<
    [PlanetKey, SyntheticPlanetPatch]
  >) {
    basePlanets[k] = {
      ...basePlanets[k],
      ...(patch.house !== undefined ? {house: patch.house} : {}),
      ...(patch.dignity !== undefined ? {dignity: patch.dignity} : {}),
      ...(patch.retrograde !== undefined ? {retrograde: patch.retrograde} : {}),
    };
  }

  const houses = Array.from({length: 12}, (_, idx) => {
    const signIndex = (ascIndex + idx) % 12;
    const houseNum = idx + 1;
    const planetsInHouse = (Object.keys(basePlanets) as PlanetKey[]).filter(
      (p) => basePlanets[p].house === houseNum
    );
    return {
      house: houseNum,
      sign: SIGNS[signIndex],
      signIndex,
      lord: LORDS[signIndex],
      cuspLongitude: signIndex * 30,
      planets: planetsInHouse,
    };
  });

  const mdPlanet = overrides.currentMahadasha ?? 'Saturn';
  const adPlanet = overrides.currentAntardasha ?? 'Rahu';

  const kpPlanetSignificators: Record<PlanetKey, number[]> = {
    Sun: [8, 12],
    Moon: [8, 12],
    Mars: [6, 8, 12],
    Mercury: [6, 8, 12],
    Jupiter: [6, 8, 12],
    Venus: [6, 8, 12],
    Saturn: [6, 8, 12],
    Rahu: [6, 8, 12],
    Ketu: [6, 8, 12],
    ...(overrides.kpPlanetSignificators ?? {}),
  };

  const kpCusps = Array.from({length: 12}, (_, idx) => {
    const houseNum = idx + 1;
    const subLord = overrides.kpCuspSubLords?.[houseNum] ?? 'Saturn';
    return {
      house: houseNum,
      longitude: ((ascIndex + idx) % 12) * 30,
      sign: SIGNS[(ascIndex + idx) % 12],
      signLord: LORDS[(ascIndex + idx) % 12],
      starLord: 'Rahu' as PlanetKey,
      subLord,
      signifies: kpPlanetSignificators[subLord] ?? [6, 8, 12],
    };
  });

  return {
    meta: {
      ayanamsaName: 'Lahiri',
      ayanamsaDegrees: 24.1,
      houseSystem: 'WholeSign',
      jd: 2451545,
      utcIso: '1992-07-14T04:30:00.000Z',
      timeUnknown: false,
      birthPlace: {
        city: 'Jaipur',
        country: 'India',
        lat: 26.9124,
        lng: 75.7873,
        timezone: 'Asia/Kolkata',
      },
    },
    ascendant: {
      longitude: ascIndex * 30 + 10,
      sign: SIGNS[ascIndex],
      signIndex: ascIndex,
      degreeInSign: 10,
      lord: LORDS[ascIndex],
      nakshatra: {name: 'Ashwini', index: 0, lord: 'Ketu', pada: 1, elapsedFraction: 0.2},
    },
    planets: basePlanets,
    houses,
    dasha: {
      birthNakshatra: basePlanets.Moon.nakshatra,
      balanceAtBirthYears: 10,
      currentMahadasha: {
        lord: mdPlanet,
        startDate: '2022-01-01',
        endDate: '2035-01-01',
        years: 13,
      },
      currentAntardasha: {
        lord: adPlanet,
        startDate: '2026-01-01',
        endDate: '2028-01-01',
        years: 2,
      },
      mahadashas: [],
    },
    transits: {
      computedAtUtc: '2026-12-27T00:00:00.000Z',
      planets: (Object.keys(basePlanets) as PlanetKey[]).map((p) => ({
        planet: p,
        currentLongitude: basePlanets[p].siderealLongitude,
        currentSign: basePlanets[p].sign,
        currentNatalHouse: basePlanets[p].house,
        houseFromMoon: ((basePlanets[p].house - basePlanets.Moon.house + 12) % 12) + 1,
        retrograde: basePlanets[p].retrograde,
      })),
      sadeSati: {
        active: overrides.sadeSatiActive ?? true,
        phase: overrides.sadeSatiActive === false ? null : 'peak',
        saturnSign: basePlanets.Moon.sign,
        moonSign: basePlanets.Moon.sign,
        summary: 'Peak Saturn transit over natal Moon.',
      },
      saturnHouseFromMoon: 1,
      jupiterHouseFromMoon: 8,
    },
    yogas: [],
    kp: {
      cusps: kpCusps,
      planetSignificators: kpPlanetSignificators,
      houseSignificators: Array.from({length: 12}, (_, idx) => {
        const houseNum = idx + 1;
        const allSignificators = (Object.keys(kpPlanetSignificators) as PlanetKey[]).filter((p) =>
          (kpPlanetSignificators[p] ?? []).includes(houseNum)
        );
        return {
          house: houseNum,
          allSignificators,
          strongSignificators: allSignificators,
        };
      }),
    },
  } as unknown as ChartResult;
}

describe('SEO Plan Alignment (A-G) + Verdict Consistency + Rule Engine Calibration', () => {
  afterEach(() => {
    resetLaunchFlagOverridesForTest();
    resetLastTrackedPageViewForTest();
    resetLandingAttributionForTest();
    resetSurveysMemoryForTest();
    delete (globalThis as {window?: unknown}).window;
    delete (globalThis as {document?: unknown}).document;
  });

  it('A, B, C) Aligns Home, /pricing, /sample, /about titles, descriptions, H1s, About visible Q&As, and Organization Instagram sameAs', () => {
    // Home: exact title, description, H1 with zero inner spans
    expect(PUBLIC_SEO_BY_PATH['/'].title).toBe('Ask Your Kundli a Question, First One Free | Divyantar');
    expect(PUBLIC_SEO_BY_PATH['/'].description).toBe(
      'Ask about career, marriage or money and get clear timing from your Vedic birth chart (kundli). First answer free, in English, Hindi or Hinglish.'
    );
    expect(RAW_INDEX_HTML).toContain(
      '<title>Ask Your Kundli a Question, First One Free | %BRAND_NAME%</title>'
    );

    const homeRender = renderPublicPageMarkup('/');
    const homeH1Match = homeRender.html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    expect(homeH1Match).not.toBeNull();
    expect(homeH1Match![1].trim()).toBe('Know WHEN to act, from your kundli.');
    expect(homeH1Match![1]).not.toContain('<span');

    // /pricing: exact title, description, zero 'upcoming' / 'Coming soon'
    expect(PUBLIC_SEO_BY_PATH['/pricing'].title).toBe(
      'Divyantar Pricing: Questions from ₹99, Reports from ₹399'
    );
    expect(PUBLIC_SEO_BY_PATH['/pricing'].description).toBe(
      'First question free. Question packs from ₹99, yearly report ₹399, couple report ₹499, plus monthly Plus and Family plans.'
    );
    const pricingHtml = renderPublicPageMarkup('/pricing').html;
    expect(pricingHtml).not.toMatch(/upcoming|coming soon/i);

    // /sample: exact title, H1, description
    expect(PUBLIC_SEO_BY_PATH['/sample'].title).toBe(
      'Sample Kundli Reading: See a Full Answer | Divyantar'
    );
    expect(PUBLIC_SEO_BY_PATH['/sample'].description).toBe(
      'Read a full sample kundli answer on switching jobs: the best months, what the chart says and practical steps. Based on a fictional profile.'
    );
    const sampleH1Match = renderPublicPageMarkup('/sample').html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    expect(sampleH1Match?.[1].trim()).toBe('Sample kundli reading: see a full answer');

    // /about: exact title, H1, description + 5 visible uncollapsed H2 Q&As in server HTML
    expect(PUBLIC_SEO_BY_PATH['/about'].title).toBe(
      'About Divyantar: Clear, Practical Vedic Astrology'
    );
    expect(PUBLIC_SEO_BY_PATH['/about'].description).toBe(
      'Divyantar turns your Vedic birth chart into clear timing and practical steps for career, money and relationships. No scare stories. No gemstones to buy.'
    );
    const aboutHtml = renderPublicPageMarkup('/about').html;
    const aboutH1Match = aboutHtml.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    expect(aboutH1Match?.[1].trim()).toBe('Vedic astrology, made clear and practical');
    expect(aboutHtml).toContain('data-testid="about-qa-section"');

    expect(ABOUT_QA_ITEMS).toHaveLength(5);
    expect(ABOUT_QA_ITEMS.map((item) => item.question)).toEqual([
      'What is Divyantar?',
      'Is Divyantar free?',
      'Who writes the answers?',
      'Do I need my exact birth time?',
      'Which languages does it support?',
    ]);
    for (const qa of ABOUT_QA_ITEMS) {
      expect(aboutHtml).toMatch(new RegExp(`<h2\\b[^>]*>${qa.question.replace(/[?]/g, '\\?')}</h2>`));
      expect(aboutHtml).toContain(qa.answer);
    }

    // Check server HTML og: and twitter: tags across all 4 updated routes
    for (const route of ['/', '/pricing', '/sample', '/about'] as const) {
      const seo = PUBLIC_SEO_BY_PATH[route];
      const fullHtml = injectSeoIntoHtml(RAW_INDEX_HTML, route, 'https://divyantar.com');
      expect(fullHtml).toContain(`<title>${seo.title}</title>`);
      expect(fullHtml).toContain(`name="description" content="${seo.description}"`);
      expect(fullHtml).toContain(`property="og:title" content="${seo.title}"`);
      expect(fullHtml).toContain(`property="og:description" content="${seo.description}"`);
      expect(fullHtml).toContain(`name="twitter:title" content="${seo.title}"`);
      expect(fullHtml).toContain(`name="twitter:description" content="${seo.description}"`);
    }

    // C) Organization JSON-LD includes Instagram URL
    const homeFullHtml = injectSeoIntoHtml(RAW_INDEX_HTML, '/', 'https://divyantar.com');
    const org = extractJsonLdNodes(homeFullHtml).find((n) => n['@type'] === 'Organization');
    expect(org?.sameAs).toEqual(['https://www.instagram.com/divyantarofficial/']);
  });

  it('D) Parses ?lang=en|hi|hinglish on /start and builds start URLs with lang parameter', () => {
    expect(readLanguageFromUrlSearch('?lang=en')).toBe('en');
    expect(readLanguageFromUrlSearch('?lang=hi')).toBe('hi');
    expect(readLanguageFromUrlSearch('?lang=hinglish')).toBe('hinglish');
    expect(readLanguageFromUrlSearch('?q=Career&lang=HI')).toBe('hi');
    expect(readLanguageFromUrlSearch('?lang=french')).toBeNull();
    expect(readLanguageFromUrlSearch('')).toBeNull();

    expect(buildStartUrlWithQuestion('When should I change jobs?', 'en')).toBe(
      '/start?q=When+should+I+change+jobs%3F&lang=en'
    );
    expect(buildStartUrlWithQuestion('', 'hi')).toBe('/start?lang=hi');
  });

  it('E) Captures first-touch session landing attribution without query/PII, attaches to GA4 + POST /api/analytics/event, and computes monthly console attribution', async () => {
    const ss = createMemoryStorage();
    const dataLayer: Array<Record<string, unknown>> = [];
    const gtagCalls: unknown[][] = [];

    (globalThis as {window?: unknown}).window = {
      location: {
        pathname: '/career-astrology',
        search: '?q=Should+I+quit+my+job&phone=9876543210',
        hostname: 'divyantar.com',
      },
      sessionStorage: ss,
      dataLayer,
      gtag: (...args: unknown[]) => gtagCalls.push(args),
    };
    (globalThis as {document?: unknown}).document = {
      referrer: 'https://www.google.com/search?q=kundli+career',
      title: 'Career Astrology',
    };

    // Sanitizer strips query strings and normalizes referrers
    expect(sanitizeLandingPath('/career-astrology/?q=secret#top')).toBe('/career-astrology');
    expect(extractReferrerDomain('https://www.google.com/search?q=divyantar', 'divyantar.com')).toBe(
      'google.com'
    );
    expect(extractReferrerDomain('https://divyantar.com/pricing', 'divyantar.com')).toBe('direct');
    expect(extractReferrerDomain('', 'divyantar.com')).toBe('direct');

    // First page view locks landing attribution for the entire 90-day window
    const first = captureLandingAttribution('/career-astrology?q=secret', 'https://www.google.com/search');
    expect(first).toMatchObject({
      landingPath: '/career-astrology',
      referrerDomain: 'google.com',
    });

    // Subsequent page views do NOT overwrite first-touch landing attribution
    const second = captureLandingAttribution('/pricing', 'https://instagram.com/divyantarofficial/');
    expect(second).toMatchObject({
      landingPath: '/career-astrology',
      referrerDomain: 'google.com',
    });
    expect(getLandingAttribution()).toMatchObject({
      landingPath: '/career-astrology',
      referrerDomain: 'google.com',
    });

    // GA4 & dataLayer events automatically include landing_path + referrer_domain with zero PII
    trackPageView('/pricing', 'Pricing');
    trackAnalyticsEvent('start_free_click', {source: 'hero', phone: '+919876543210'});
    const clickEvent = dataLayer.find((e) => e.event === 'start_free_click');
    expect(clickEvent).toMatchObject({
      event: 'start_free_click',
      source: 'hero',
      landing_path: '/career-astrology',
      referrer_domain: 'google.com',
    });
    expect(clickEvent?.phone).toBeUndefined();

    // POST /api/analytics/event sanitizes landingPath (strips query params) and stores attribution
    const app = express();
    app.use(express.json());
    app.use('/api', createSurveysRouter());
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/analytics/event`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          event: 'page_visit',
          visitorId: 'vis_attr_1',
          landingPath: '/job-change-timing-astrology?q=personal+question',
          referrerDomain: 'https://www.google.co.in/search?q=job+change',
        }),
      });
      expect(res.status).toBe(200);
      const events = await listAllFunnelEvents();
      expect(events).toHaveLength(1);
      expect(events[0].landingPath).toBe('/job-change-timing-astrology');
      expect(events[0].referrerDomain).toBe('google.co.in');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // Monthly console attribution aggregation
    const sampleEvents: FunnelEventRecord[] = [
      {
        id: 'e1',
        uid: 'v1',
        visitorKey: 'v1',
        event: 'page_visit',
        landingPath: '/career-astrology',
        referrerDomain: 'google.com',
        dateIst: '2026-12-10',
        createdAt: '2026-12-10T06:00:00.000Z',
      },
      {
        id: 'e2',
        uid: 'v1',
        visitorKey: 'v1',
        event: 'hero_submit',
        landingPath: '/career-astrology',
        referrerDomain: 'google.com',
        dateIst: '2026-12-10',
        createdAt: '2026-12-10T06:02:00.000Z',
      },
      {
        id: 'e3',
        uid: 'v1',
        visitorKey: 'v1',
        event: 'first_answer_shown',
        landingPath: '/career-astrology',
        referrerDomain: 'google.com',
        dateIst: '2026-12-10',
        createdAt: '2026-12-10T06:05:00.000Z',
      },
      {
        id: 'e4',
        uid: 'v2',
        visitorKey: 'v2',
        event: 'page_visit',
        landingPath: '/career-astrology',
        referrerDomain: 'google.com',
        dateIst: '2026-12-12',
        createdAt: '2026-12-12T06:00:00.000Z',
      },
      {
        id: 'e5',
        uid: 'v3',
        visitorKey: 'v3',
        event: 'hero_view',
        landingPath: '/',
        referrerDomain: 'instagram.com',
        dateIst: '2026-12-14',
        createdAt: '2026-12-14T06:00:00.000Z',
      },
    ];
    const monthly = computeLandingPageAttributionByMonth(sampleEvents);
    expect(monthly).toHaveLength(2);
    const careerRow = monthly.find((r) => r.landingPath === '/career-astrology');
    expect(careerRow).toMatchObject({
      month: '2026-12',
      landingPath: '/career-astrology',
      visits: 2,
      questionsStarted: 1,
      firstAnswersShown: 1,
      topReferrer: 'google.com',
    });

    // Console insights screen renders the attribution card
    const consoleInsightsSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/ConsoleInsightsPage.tsx'),
      'utf8'
    );
    expect(consoleInsightsSrc).toContain('console-landing-attribution-card');
    expect(consoleInsightsSrc).toContain('landingAttributionByMonth');
  });

  it('F1-F2) Fails validation on verdict/opening mismatch across English, Hindi, and Hinglish; regenerates once and blocks if still mismatched', async () => {
    // Reproduces ask_2941d1bb53994605: verdict 'Wait' while text opens with 'Go'
    const mismatchCases: Array<{
      label: string;
      verdict: string;
      openingText: string;
      language: 'en' | 'hi' | 'hinglish';
    }> = [
      {
        label: 'EN Wait vs Go',
        verdict: 'Wait',
        openingText: 'Go ahead and apply now — your career momentum is strong.',
        language: 'en',
      },
      {
        label: 'EN Go vs Wait',
        verdict: 'Go',
        openingText: 'Wait until March before signing any offer.',
        language: 'en',
      },
      {
        label: 'EN Mixed vs Go',
        verdict: 'Mixed',
        openingText: 'Go ahead right away without hesitation.',
        language: 'en',
      },
      {
        label: 'EN Go vs Mixed',
        verdict: 'Go',
        openingText: 'Mixed signals right now — prepare first before switching.',
        language: 'en',
      },
      {
        label: 'HI Wait vs आगे बढ़ें',
        verdict: 'Wait',
        openingText: 'आगे बढ़ें — अभी नई नौकरी के लिए आवेदन करने का अच्छा समय है।',
        language: 'hi',
      },
      {
        label: 'HI Go vs अभी रुकें',
        verdict: 'Go',
        openingText: 'अभी रुकें — मार्च तक कोई बड़ा फैसला न लें।',
        language: 'hi',
      },
      {
        label: 'HI Go vs मिला-जुला',
        verdict: 'Go',
        openingText: 'मिला-जुला समय है, पहले पूरी तैयारी करें।',
        language: 'hi',
      },
      {
        label: 'Hinglish Wait vs Aage badhein',
        verdict: 'Wait',
        openingText: 'Aage badhein — abhi switch karna bilkul sahi rahega.',
        language: 'hinglish',
      },
      {
        label: 'Hinglish Go vs Abhi rukein',
        verdict: 'Go',
        openingText: 'Abhi rukein — March tak koi major decision mat lein.',
        language: 'hinglish',
      },
      {
        label: 'Hinglish Wait vs Mixed signals',
        verdict: 'Wait',
        openingText: 'Mixed signals hain — pehle taiyari karein.',
        language: 'hinglish',
      },
    ];

    for (const tc of mismatchCases) {
      const check = validateVerdictTextConsistency(tc);
      expect(check.valid, `${tc.label} MUST FAIL validation`).toBe(false);
      expect(check.reason).toBeTruthy();
    }

    // Aligned cases PASS across English, Hindi, and Hinglish
    const alignedCases: Array<{
      label: string;
      verdict: string;
      openingText: string;
      language: 'en' | 'hi' | 'hinglish';
    }> = [
      {label: 'EN Wait aligned', verdict: 'Wait', openingText: 'Wait — hold off until February.', language: 'en'},
      {label: 'EN Go aligned', verdict: 'Go', openingText: 'Go ahead — Feb–Mar opens cleanly.', language: 'en'},
      {label: 'EN Mixed aligned', verdict: 'Mixed', openingText: 'Mixed — prepare first and compare options.', language: 'en'},
      {label: 'HI Wait aligned', verdict: 'Wait', openingText: 'अभी रुकें — फरवरी के बाद कदम बढ़ाना बेहतर है।', language: 'hi'},
      {label: 'HI Go aligned', verdict: 'Go', openingText: 'आगे बढ़ें — यह समय आपके पक्ष में है।', language: 'hi'},
      {label: 'HI Mixed aligned', verdict: 'Mixed', openingText: 'मिला-जुला समय है — पहले तैयारी करें।', language: 'hi'},
      {label: 'Hinglish Wait aligned', verdict: 'Wait', openingText: 'Abhi rukein — agle mahine tak hold karein.', language: 'hinglish'},
      {label: 'Hinglish Go aligned', verdict: 'Go', openingText: 'Aage badhein — yeh window supportive hai.', language: 'hinglish'},
      {label: 'Hinglish Mixed aligned', verdict: 'Mixed', openingText: 'Mixed signals — soch-samajh kar aage badhein.', language: 'hinglish'},
    ];
    for (const tc of alignedCases) {
      const check = validateVerdictTextConsistency(tc);
      expect(check.valid, `${tc.label} should PASS`).toBe(true);
    }

    // Runtime guard: regenerates once -> succeeds when second draft matches
    let regenCount = 0;
    const recovered = await enforceVerdictConsistencyGuard({
      verdict: 'Wait',
      initialValue: {text: 'Go ahead right now.'},
      getOpeningText: (v) => ({openingText: v.text}),
      regenerateOnce: async () => {
        regenCount += 1;
        return {text: 'Wait — hold off until February before resigning.'};
      },
      language: 'en',
    });
    expect(regenCount).toBe(1);
    expect(recovered.regenerated).toBe(true);
    expect(recovered.finalCheck.valid).toBe(true);

    // Runtime guard: throws VerdictConsistencyBlockedError if mismatch persists after regeneration
    await expect(
      enforceVerdictConsistencyGuard({
        verdict: 'Wait',
        initialValue: {text: 'Go ahead right now.'},
        getOpeningText: (v) => ({openingText: v.text}),
        regenerateOnce: async () => ({text: 'Go ahead — move forward today.'}),
        language: 'en',
      })
    ).rejects.toBeInstanceOf(VerdictConsistencyBlockedError);

    // validateV3LaunchReadiness catches verdictChip='Wait' vs shortAnswer opening 'Go ahead'
    const fakeV3: AskV3Answer = {
      version: 'v3',
      form: 'short',
      shortAnswer: {
        lines: 'Go ahead — switch roles right now without waiting.',
        confidenceChip: 'Moderate',
      },
      realQuestions: [],
      roadAhead: [],
      whatChartSays: {
        factors: [],
        watchOutFactor: {
          technicalLine: 'Saturn transit over Moon',
          plainTranslation: 'Slow moving period',
          whyItMatters: 'Requires patience',
        },
        dasha: {
          mahadasha: 'Saturn',
          antardasha: 'Mercury',
          startDate: 'Jan 2026',
          endDate: 'Dec 2027',
          mahaStartDate: 'Jan 2020',
          mahaEndDate: 'Jan 2039',
          plainMeaning: 'Steady work cycle.',
        },
      },
      practicalSteps: [{chartReason: 'Career house active', action: 'Prepare portfolio'}],
      milestones: [],
      howSure: {
        whatIsApproximate: 'Transit overlap',
        whatAstrologyCannotDecide: 'Specific company offers',
      },
      overallReading: 'Steady focus works best.',
      helpBeMorePrecise: {contextQuestions: [], suggestedNextQuestions: []},
    };
    const evalRes = validateV3LaunchReadiness(fakeV3, {
      chart: buildSyntheticChart({}),
      resolvedTopic: {
        intent: 'general_area',
        area: 'career',
        bucket: 'career',
        topicPhrase: {en: 'career', hi: 'करियर', hinglish: 'career'},
        forProfileId: 'self',
        profileName: 'Tester',
        isMemberTarget: false,
        relation: 'self',
      },
      targetLanguage: 'en',
      allowExactDays: false,
      hasConflict: false,
      timeUnknown: false,
      allowedContextText: '',
      verdictChip: 'Wait',
    });
    expect(evalRes.valid).toBe(false);
    expect(evalRes.categories.contradictions.valid).toBe(false);
  });

  it('F3-F4) Audits stored answers for verdict mismatches and proves rule engine returns Caution/Mixed (not 100% Supportive) for unfavourable charts', () => {
    // Reproduces ask_2941d1bb53994605 stored record with stale validation allPassed: true
    const badRecordAudit = auditAskRecordForVerdictConsistency({
      id: 'ask_2941d1bb53994605',
      sourceDb: 'prod',
      createdAt: '2026-12-20T10:00:00.000Z',
      language: 'en',
      question: 'Should I change my job this month?',
      answer: {
        empathyLine: 'Go — this is a strong window to switch jobs.',
        whatIsHappening: 'Go — this is a strong window to switch jobs.',
        oneThingToDo: 'Prepare resume.',
        whatToWatch: 'Notice period.',
        timingAnswer: 'Next month opens doors.',
        basedOnLine: 'Based on 10th house and Saturn dasha.',
        verdictChip: 'Wait',
        v3: {
          version: 'v3',
          form: 'full',
          shortAnswer: {
            lines: 'Go ahead — move forward with your job switch now.',
            confidenceChip: 'Moderate',
          },
          realQuestions: [],
          roadAhead: [],
          whatChartSays: {
            factors: [],
            watchOutFactor: {
              technicalLine: 'Saturn transit',
              plainTranslation: 'Slow phase',
              whyItMatters: 'Avoid haste',
            },
            dasha: {
              mahadasha: 'Saturn',
              antardasha: 'Rahu',
              startDate: 'Jan 2025',
              endDate: 'Dec 2027',
              mahaStartDate: 'Jan 2020',
              mahaEndDate: 'Jan 2039',
              plainMeaning: 'Active cycle.',
            },
          },
          practicalSteps: [],
          milestones: [],
          howSure: {whatIsApproximate: '', whatAstrologyCannotDecide: ''},
          overallReading: '',
          helpBeMorePrecise: {contextQuestions: [], suggestedNextQuestions: []},
        },
      },
      answerTrace: {
        validation: {allPassed: true, checks: []},
      } as never,
    });
    expect(badRecordAudit.status).toBe('fail');
    expect(badRecordAudit.failure?.id).toBe('ask_2941d1bb53994605');
    expect(badRecordAudit.failure?.storedVerdict).toBe('Wait');
    expect(badRecordAudit.failure?.expectedBucket).toBe('wait');
    expect(badRecordAudit.failure?.actualBucket).toBe('go');
    expect(badRecordAudit.failure?.storedValidationPassed).toBe(true);

    const goodRecordAudit = auditAskRecordForVerdictConsistency({
      id: 'ask_consistent_1',
      sourceDb: 'prod',
      createdAt: '2026-12-20T10:05:00.000Z',
      language: 'en',
      question: 'Should I change my job this month?',
      answer: {
        empathyLine: 'Wait — hold off until the pressure eases in March.',
        whatIsHappening: 'Wait — hold off until the pressure eases in March.',
        oneThingToDo: 'Build savings.',
        whatToWatch: 'Avoid rushing.',
        timingAnswer: 'March 2027 is cleaner.',
        basedOnLine: 'Based on Saturn transit.',
        verdictChip: 'Wait',
      },
    });
    expect(goodRecordAudit.status).toBe('pass');

    // Synthetic unfavourable chart: heavy 6th/8th/12th dusthana & Saturn-Rahu Sade Sati
    const allSeedRules = getInitialSeedRules();
    const unfavourableChart = buildSyntheticChart({
      ascSign: 'Aries',
      currentMahadasha: 'Saturn',
      currentAntardasha: 'Rahu',
      sadeSatiActive: true,
    });

    const careerEval = evaluateRulesForChart(unfavourableChart, 'career', {rules: allSeedRules});
    const moneyEval = evaluateRulesForChart(unfavourableChart, 'money', {rules: allSeedRules});
    const marriageEval = evaluateRulesForChart(unfavourableChart, 'marriage', {rules: allSeedRules});

    expect(careerEval.direction, `career score=${careerEval.score}`).not.toBe('supportive');
    expect(moneyEval.direction, `money score=${moneyEval.score}`).not.toBe('supportive');
    expect(marriageEval.direction, `marriage score=${marriageEval.score}`).not.toBe('supportive');
    expect([careerEval.direction, moneyEval.direction, marriageEval.direction]).toContain('caution');

    // Supportive chart with strong 10th/11th/2nd benefics & Jupiter-Mercury dasha still evaluates supportive
    const supportiveChart = buildSyntheticChart({
      ascSign: 'Virgo',
      currentMahadasha: 'Jupiter',
      currentAntardasha: 'Mercury',
      sadeSatiActive: false,
      planets: {
        Sun: {house: 10, dignity: 'friendly', retrograde: false},
        Moon: {house: 11, dignity: 'exalted', retrograde: false},
        Mars: {house: 10, dignity: 'friendly', retrograde: false},
        Mercury: {house: 1, dignity: 'exalted', retrograde: false},
        Jupiter: {house: 10, dignity: 'own', retrograde: false},
        Venus: {house: 2, dignity: 'own', retrograde: false},
        Saturn: {house: 11, dignity: 'friendly', retrograde: false},
        Rahu: {house: 11, dignity: 'friendly', retrograde: true},
        Ketu: {house: 5, dignity: 'neutral', retrograde: true},
      },
      kpPlanetSignificators: {
        Sun: [2, 6, 10, 11],
        Moon: [2, 6, 10, 11],
        Mars: [2, 6, 10, 11],
        Mercury: [2, 6, 10, 11],
        Jupiter: [2, 6, 10, 11],
        Venus: [2, 6, 10, 11],
        Saturn: [2, 6, 10, 11],
        Rahu: [2, 6, 10, 11],
        Ketu: [2, 10, 11],
      },
      kpCuspSubLords: {10: 'Jupiter', 6: 'Mercury', 2: 'Venus', 11: 'Moon'},
    });
    const supportiveCareerEval = evaluateRulesForChart(supportiveChart, 'career', {
      rules: allSeedRules,
    });
    expect(supportiveCareerEval.direction).toBe('supportive');
  });

  it('G) Prerenders /job-change-timing-astrology with exact SEO/schema/content/classical rules, hidden with noindex until JOB_CHANGE_PAGE_PUBLISHED=true', () => {
    expect(LAUNCH_DEFAULTS.JOB_CHANGE_PAGE_PUBLISHED).toBe('false');
    expect(isQuestionGuidePublished('/job-change-timing-astrology')).toBe(false);

    // HTTP 200 prerendered markup
    const rendered = renderPublicPageMarkup('/job-change-timing-astrology');
    expect(rendered.status).toBe(200);
    expect(rendered.html).toContain('data-testid="question-guide-page-job-change-timing-astrology"');
    expect((rendered.html.match(/<h1\b/gi) ?? []).length).toBe(1);

    // Content checks: houses, dasha, transits, fictional Meera Dec 2026 - Apr 2027, framework, limitations, 3 FAQs, AI disclosure, disclaimer, placeholders
    expect(rendered.html).toContain('10th house');
    expect(rendered.html).toContain('Vimshottari Dasha');
    expect(rendered.html).toContain('Gochara');
    expect(rendered.html).toContain('Meera');
    expect(rendered.html).toContain('Dec 2026');
    expect(rendered.html).toContain('Apr 2027');
    expect(rendered.html).toContain('Switch externally');
    expect(rendered.html).toContain('Wait &amp; prepare');
    expect(rendered.html).toContain('Push for internal promotion');
    expect(rendered.html).toContain('What a kundli cannot tell you');
    expect(JOB_CHANGE_GUIDE_PAGE.faqs).toHaveLength(3);
    expect(rendered.html).toContain('AI disclosure');
    expect(rendered.html).toContain('not medical, legal or financial advice');
    expect(rendered.html).toContain('Brihat Parashara Hora Shastra');
    expect(rendered.html).toContain('Phaladeepika');
    expect(rendered.html).toContain('Checked by &lt;name&gt;');
    expect(rendered.html).toContain('Updated &lt;date&gt;');
    expect(rendered.html).toContain(
      'href="/start?q=When%20should%20I%20change%20jobs%3F&amp;lang=en"'
    );

    // Strictly ZERO KP or Krishnamurti mentions
    expect(rendered.html).not.toMatch(/\bKP\b|Krishnamurti/i);

    // SEO head tags + Article, BreadcrumbList, FAQPage JSON-LD
    const fullHiddenHtml = injectSeoIntoHtml(
      RAW_INDEX_HTML,
      '/job-change-timing-astrology',
      'https://divyantar.com',
      {prerenderedBodyHtml: rendered.html}
    );
    expect(fullHiddenHtml).toContain(
      '<title>Job Change Timing by Kundli: When to Switch | Divyantar</title>'
    );
    expect(JOB_CHANGE_GUIDE_PAGE.seoDescription.length).toBeLessThanOrEqual(155);
    expect(fullHiddenHtml).toContain(
      'rel="canonical" href="https://divyantar.com/job-change-timing-astrology"'
    );
    expect(fullHiddenHtml).toContain('name="robots" content="noindex, nofollow"');

    const schemas = extractJsonLdNodes(fullHiddenHtml);
    expect(schemas.find((s) => s['@type'] === 'Article')).toBeDefined();
    expect(schemas.find((s) => s['@type'] === 'BreadcrumbList')).toBeDefined();
    const faqSchema = schemas.find((s) => s['@type'] === 'FAQPage');
    expect(faqSchema).toBeDefined();
    expect((faqSchema?.mainEntity as unknown[]).length).toBe(3);

    // Excluded from sitemap.xml, llms.txt, Home nav/footer, and /guides hub while unpublished
    expect(buildSitemapXml('https://divyantar.com')).not.toContain('job-change-timing-astrology');
    expect(buildLlmsTxt('https://divyantar.com')).not.toContain('job-change-timing-astrology');
    expect(renderPublicPageMarkup('/').html).not.toContain('job-change-timing-astrology');
    expect(renderPublicPageMarkup('/guides').html).not.toContain('job-change-timing-astrology');

    // Flipping JOB_CHANGE_PAGE_PUBLISHED='true' unlocks indexability, sitemap, and llms.txt
    setLaunchFlagOverridesForTest({JOB_CHANGE_PAGE_PUBLISHED: 'true'});
    expect(isQuestionGuidePublished('/job-change-timing-astrology')).toBe(true);
    const fullPublishedHtml = injectSeoIntoHtml(
      RAW_INDEX_HTML,
      '/job-change-timing-astrology',
      'https://divyantar.com'
    );
    expect(fullPublishedHtml).toContain('name="robots" content="index, follow"');
    expect(buildSitemapXml('https://divyantar.com')).toContain(
      '<loc>https://divyantar.com/job-change-timing-astrology</loc>'
    );
    expect(buildLlmsTxt('https://divyantar.com')).toContain(
      'https://divyantar.com/job-change-timing-astrology'
    );
  });
});
