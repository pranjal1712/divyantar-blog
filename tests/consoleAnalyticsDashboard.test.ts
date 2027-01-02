import http from 'node:http';
import express from 'express';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  detectDeviceType,
  extractNormalizedUserAttribution,
  isBotOrAutomatedTraffic,
  normalizeAcquisitionSource,
  UNKNOWN_ACQUISITION_SOURCE,
} from '../config/sourceAttribution.ts';
import {extractCampaignAttributionFromSearch} from '../src/lib/landingAttribution.ts';
import {createApiRouter} from '../api/index.ts';
import {getAdminDb, resetIsolatedTestDbForTest} from '../api/firebaseAdmin.ts';
import {setConsoleTokenVerifierForTest} from '../api/console/dataAuth.ts';
import {
  ANALYTICS_ROLLUP_COLLECTION,
  ANALYTICS_ROLLUP_SCHEMA_VERSION,
  buildFunnelStepsWithDropOff,
  clearAnalyticsRollupCacheForTest,
  computeDeltaPct,
  countSessionsFromTimestamps,
  generateDeterministicAnalyticsInsights,
  generateStructuredAnalyticsInsights,
  getConsoleAnalyticsDashboard,
  resolveAnalyticsDateRange,
} from '../api/console/analyticsRollup.ts';
import {CONSOLE_NAV_ITEMS} from '../src/components/console/ConsoleLayout.tsx';
import {
  buildWhatsappSummaryText,
  OwnerAnalyticsDashboardView,
} from '../src/components/console/OwnerAnalyticsDashboard.tsx';
import type {
  ConsoleAnalyticsDashboardResponse,
  ConsoleUserDetailResponse,
  ConsoleUsersResponse,
} from '../src/types/consoleData.ts';

process.env.DIVTARA_TEST_DB = 'memory';

let server: http.Server;
let baseUrl = '';

async function apiReq(
  urlPath: string,
  options: {token?: string; method?: string; body?: unknown} = {}
): Promise<{status: number; text: string; json: unknown}> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return {status: res.status, text, json};
}

describe('Acquisition source normalization & gclid capture', () => {
  it('normalizes every channel cleanly and labels missing data as Unknown (before tracking)', () => {
    expect(normalizeAcquisitionSource(null)).toBe(UNKNOWN_ACQUISITION_SOURCE);
    expect(normalizeAcquisitionSource({})).toBe(UNKNOWN_ACQUISITION_SOURCE);

    expect(normalizeAcquisitionSource({utmSource: 'instagram'})).toBe('Instagram');
    expect(normalizeAcquisitionSource({utmSource: 'ig', fbclid: 'fb_123'})).toBe('Instagram');
    expect(normalizeAcquisitionSource({referrerDomain: 'l.instagram.com'})).toBe('Instagram');

    expect(normalizeAcquisitionSource({fbclid: 'IwAR_abc'})).toBe('Facebook/Meta ads');
    expect(
      normalizeAcquisitionSource({utmSource: 'facebook', utmMedium: 'cpc'})
    ).toBe('Facebook/Meta ads');
    expect(normalizeAcquisitionSource({utmSource: 'meta'})).toBe('Facebook/Meta ads');
    expect(normalizeAcquisitionSource({referrerDomain: 'm.facebook.com'})).toBe(
      'Facebook/Meta ads'
    );

    expect(normalizeAcquisitionSource({gclid: 'CjwKCAiA'})).toBe('Google ads');
    expect(
      normalizeAcquisitionSource({utmSource: 'google', utmMedium: 'cpc'})
    ).toBe('Google ads');

    expect(
      normalizeAcquisitionSource({utmSource: 'google', utmMedium: 'organic'})
    ).toBe('Google organic');
    expect(normalizeAcquisitionSource({referrerDomain: 'google.co.in'})).toBe('Google organic');

    expect(normalizeAcquisitionSource({utmSource: 'whatsapp'})).toBe('WhatsApp');
    expect(normalizeAcquisitionSource({referrerDomain: 'wa.me'})).toBe('WhatsApp');

    expect(
      normalizeAcquisitionSource({landingPath: '/pricing', referrerDomain: 'direct'})
    ).toBe('Direct');

    expect(
      normalizeAcquisitionSource({landingPath: '/', referrerDomain: 'quora.com'})
    ).toBe('Other (quora.com)');
    expect(
      normalizeAcquisitionSource({landingPath: '/', referrerDomain: 'youtube.com'})
    ).toBe('Other (youtube.com)');

    expect(
      normalizeAcquisitionSource({utmSource: 'newsletter_july', landingPath: '/'})
    ).toBe('Other');

    expect(extractNormalizedUserAttribution(null)).toEqual({
      source: 'Unknown (before tracking)',
      campaign: '—',
      adName: '—',
      landingPage: '—',
      isPaid: false,
    });
  });

  it('captures gclid alongside fbclid and UTMs from URL search params', () => {
    const parsed = extractCampaignAttributionFromSearch(
      '?gclid=GCLID_999&utm_source=google&utm_medium=cpc&utm_campaign=career_timing'
    );
    expect(parsed.gclid).toBe('GCLID_999');
    expect(parsed.utmSource).toBe('google');
    expect(parsed.utmMedium).toBe('cpc');
    expect(parsed.utmCampaign).toBe('career_timing');
  });
});

describe('IST date range, funnel math, delta % & deterministic insights', () => {
  it('computes IST ranges and equal-length previous periods accurately', () => {
    // 2026-12-20 12:00 UTC -> 2026-12-20 17:30 IST
    const now = new Date('2026-12-20T12:00:00.000Z');
    const today = resolveAnalyticsDateRange({preset: 'today', now});
    expect(today.fromIst).toBe('2026-12-20');
    expect(today.toIst).toBe('2026-12-20');
    expect(today.previousFromIst).toBe('2026-12-19');
    expect(today.previousToIst).toBe('2026-12-19');

    const d7 = resolveAnalyticsDateRange({preset: '7d', now});
    expect(d7.fromIst).toBe('2026-12-14');
    expect(d7.toIst).toBe('2026-12-20');
    expect(d7.previousFromIst).toBe('2026-12-07');
    expect(d7.previousToIst).toBe('2026-12-13');
    expect(d7.daysCount).toBe(7);

    const custom = resolveAnalyticsDateRange({
      preset: 'custom',
      from: '2026-12-10',
      to: '2026-12-14',
      now,
    });
    expect(custom.daysCount).toBe(5);
    expect(custom.previousFromIst).toBe('2026-12-05');
    expect(custom.previousToIst).toBe('2026-12-09');
  });

  it('computes delta % and 9-step funnel drop-off % accurately', () => {
    expect(computeDeltaPct(120, 100)).toBe(20);
    expect(computeDeltaPct(80, 100)).toBe(-20);
    expect(computeDeltaPct(0, 0)).toBeNull();
    expect(computeDeltaPct(5, 0)).toBe(100);

    const funnel = buildFunnelStepsWithDropOff({
      landingVisit: 1000,
      questionTyped: 600,
      otpSent: 400,
      loginSuccess: 320,
      birthDetailsSaved: 280,
      firstAnswerShown: 250,
      paywallView: 100,
      checkoutOpen: 30,
      paymentSuccess: 20,
    });
    expect(funnel).toHaveLength(9);
    expect(funnel[0].dropOffPct).toBeNull();
    expect(funnel[1].dropOffPct).toBe(40); // 1000 -> 600
    const checkoutStep = funnel.find((s) => s.key === 'checkoutOpen');
    expect(checkoutStep?.dropOffPct).toBe(70); // 100 -> 30
  });

  it('generates 3-5 deterministic plain-English insight lines flagging source efficiency & biggest funnel leak', () => {
    const funnel = buildFunnelStepsWithDropOff({
      landingVisit: 500,
      questionTyped: 350,
      otpSent: 250,
      loginSuccess: 210,
      birthDetailsSaved: 190,
      firstAnswerShown: 180,
      paywallView: 100,
      checkoutOpen: 30,
      paymentSuccess: 20,
    });
    const insights = generateDeterministicAnalyticsInsights({
      funnel,
      acquisitionBySource: [
        {
          source: 'Instagram',
          visits: 200,
          signups: 40,
          firstAnswers: 35,
          purchases: 2,
          revenueInr: 398,
          conversionPct: 5,
        },
        {
          source: 'Google organic',
          visits: 150,
          signups: 60,
          firstAnswers: 55,
          purchases: 18,
          revenueInr: 7182,
          conversionPct: 30,
        },
      ],
      questionTopics: [
        {key: 'career', label: 'Career & Work', count: 120, pct: 60},
        {key: 'marriage', label: 'Marriage & Love', count: 80, pct: 40},
      ],
      deviceSplit: [
        {key: 'mobile', label: 'Mobile', count: 410, pct: 82},
        {key: 'desktop', label: 'Desktop', count: 90, pct: 18},
      ],
      kpis: {
        newUsers: {current: 100, previous: 80, deltaPct: 25},
        dau: {current: 45, previous: 40, deltaPct: 12.5},
        wau: {current: 140, previous: 120, deltaPct: 16.7},
        mau: {current: 300, previous: 250, deltaPct: 20},
        sessions: {current: 500, previous: 450, deltaPct: 11.1},
        freeQuestions: {current: 150, previous: 120, deltaPct: 25},
        paidQuestions: {current: 50, previous: 40, deltaPct: 25},
        firstAnswersShown: {current: 180, previous: 150, deltaPct: 20},
        freeToPaidConversionPct: {current: 11.1, previous: 10, deltaPct: 11},
        purchases: {current: 20, previous: 15, deltaPct: 33.3},
        netRevenueInr: {current: 7580, previous: 5000, deltaPct: 51.6},
        arpuInr: {current: 75.8, previous: 62.5, deltaPct: 21.3},
        activeSubscriptionsTotal: {current: 6, previous: 4, deltaPct: 50},
        activeSubscriptionsPlus: 4,
        activeSubscriptionsFamily: 2,
        mrrInr: {current: 2394, previous: 1596, deltaPct: 50},
        refundsCount: {current: 0, previous: 0, deltaPct: null},
        refundsInr: {current: 0, previous: 0, deltaPct: null},
        aiCostInr: {current: 420, previous: 350, deltaPct: 20},
        grossMarginInr: {current: 7160, previous: 4650, deltaPct: 54},
        grossMarginPct: {current: 94.5, previous: 93, deltaPct: 1.6},
      },
    });

    expect(insights.length).toBeGreaterThanOrEqual(3);
    expect(insights.length).toBeLessThanOrEqual(5);
    expect(insights.some((l) => l.includes('Instagram brought 40% of signups but 10% of purchases'))).toBe(
      true
    );
    expect(insights.some((l) => l.includes('Paywall view-to-checkout open drop is 70%'))).toBe(true);
  });
});

describe('Analytics Daily Rollups, API Role Gating, Privacy & Users Source', () => {
  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createApiRouter());
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    setConsoleTokenVerifierForTest(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(async () => {
    resetIsolatedTestDbForTest();
    clearAnalyticsRollupCacheForTest();

    setConsoleTokenVerifierForTest(async (authHeader) => {
      const token = (authHeader ?? '').replace(/^Bearer\s+/i, '').trim();
      if (token === 'owner-token') {
        return {uid: 'uid_ankit', email: 'ankit.iitv@gmail.com', emailVerified: true};
      }
      if (token === 'admin2-token') {
        return {uid: 'uid_akanksha', email: 'sharma.akanksha2626@gmail.com', emailVerified: true};
      }
      if (token === 'astro-token') {
        return {uid: 'uid_astro', email: 'thinkastro21@gmail.com', emailVerified: true};
      }
      if (token === 'analyst-token') {
        return {uid: 'uid_analyst', email: 'analyst@divyantar.app', emailVerified: true};
      }
      return null;
    });

    const db = getAdminDb();
    await db.collection('admins').doc('analyst_doc').set({
      email: 'analyst@divyantar.app',
      role: 'analyst',
    });

    const now = new Date();
    const todayIso = now.toISOString();
    const yesterdayIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const twoDaysAgoIso = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const tenDaysAgoIso = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000).toISOString();

    // Seed 3 users: Instagram user, Google ads user, and Legacy user without attribution
    await db.collection('users').doc('u_ig').set({
      uid: 'u_ig',
      name: 'Neha Verma',
      phone: '+919876500111',
      language: 'en',
      birthDate: '1993-04-12',
      birthTime: '09:15',
      birthPlace: 'Delhi',
      gender: 'female',
      createdAt: yesterdayIso,
      lastActiveAt: todayIso,
      attribution: {
        landingPath: '/career-astrology',
        referrerDomain: 'l.instagram.com',
        utmSource: 'instagram',
        utmCampaign: 'ig_career_dec',
      },
    });

    await db.collection('users').doc('u_gads').set({
      uid: 'u_gads',
      name: 'Karan Mehta',
      phone: '+919876500222',
      language: 'hinglish',
      birthDate: '1990-08-22',
      birthTime: '14:30',
      birthPlace: 'Mumbai',
      gender: 'male',
      createdAt: twoDaysAgoIso,
      lastActiveAt: todayIso,
      attribution: {
        landingPath: '/pricing',
        referrerDomain: 'google.com',
        gclid: 'GCLID_TEST_123',
        utmSource: 'google',
        utmMedium: 'cpc',
        utmCampaign: 'search_kundli',
      },
    });

    // Direct user from 10 days ago (with explicit direct attribution) active today -> verifies Week 1 cohort retention!
    await db.collection('users').doc('u_legacy').set({
      uid: 'u_legacy',
      name: 'Suresh Rao',
      phone: '+919876500333',
      language: 'hi',
      birthDate: '1985-11-05',
      birthTime: '06:00',
      birthPlace: 'Bengaluru',
      gender: 'male',
      attribution: {landingPath: '/', referrerDomain: 'direct'},
      createdAt: tenDaysAgoIso,
      lastActiveAt: todayIso,
    });

    // Pre-tracking user created before TRACKING_LIVE_AT_ISO without attribution -> 'Unknown (before tracking)'
    await db.collection('users').doc('u_pretracking').set({
      uid: 'u_pretracking',
      name: 'Meena Joshi',
      phone: '+919876500444',
      language: 'en',
      birthDate: '1988-02-14',
      birthTime: '08:00',
      birthPlace: 'Jaipur',
      gender: 'female',
      createdAt: '2026-03-15T10:00:00.000Z',
      lastActiveAt: '2026-03-15T10:30:00.000Z',
    });

    // Seed asks (with sensitive question text that MUST NEVER appear in analytics dashboard JSON!)
    const SECRET_QUESTION = 'Should I secretly resign from AcmeCorp before March bonus?';
    await db.collection('asks').doc('ask_1').set({
      id: 'ask_1',
      uid: 'u_ig',
      question: SECRET_QUESTION,
      rulesArea: 'career',
      language: 'en',
      isPaid: false,
      costInr: 1.5,
      createdAt: yesterdayIso,
    });
    await db.collection('asks').doc('ask_2').set({
      id: 'ask_2',
      uid: 'u_gads',
      question: 'Secret paid marriage question with personal info',
      rulesArea: 'marriage',
      language: 'hinglish',
      isPaid: true,
      creditUsed: true,
      costInr: 2.5,
      createdAt: todayIso,
    });
    await db.collection('asks').doc('ask_3').set({
      id: 'ask_3',
      uid: 'u_legacy',
      question: 'Medical symptom question',
      rulesArea: 'health',
      language: 'hi',
      safetyIntercepted: true,
      safetyKind: 'medical_symptom',
      createdAt: todayIso,
    });

    // Seed funnel events
    const todayIst = resolveAnalyticsDateRange({preset: 'today', now}).fromIst;
    const yesterdayIst = resolveAnalyticsDateRange({preset: 'today', now}).previousFromIst;
    const events = [
      {
        id: 'ev1',
        event: 'page_visit',
        visitorKey: 'v_1',
        uid: null,
        landingPath: '/career-astrology',
        utmSource: 'instagram',
        deviceType: 'mobile',
        dateIst: yesterdayIst,
        createdAt: yesterdayIso,
      },
      {
        id: 'ev2',
        event: 'hero_submit',
        visitorKey: 'v_1',
        uid: null,
        landingPath: '/career-astrology',
        utmSource: 'instagram',
        deviceType: 'mobile',
        dateIst: yesterdayIst,
        createdAt: yesterdayIso,
      },
      {
        id: 'ev3',
        event: 'otp_sent',
        visitorKey: 'v_1',
        uid: null,
        dateIst: yesterdayIst,
        createdAt: yesterdayIso,
      },
      {
        id: 'ev4',
        event: 'otp_verified',
        visitorKey: 'v_1',
        uid: 'u_ig',
        dateIst: yesterdayIst,
        createdAt: yesterdayIso,
      },
      {
        id: 'ev5',
        event: 'birth_details_done',
        visitorKey: 'v_1',
        uid: 'u_ig',
        dateIst: yesterdayIst,
        createdAt: yesterdayIso,
      },
      {
        id: 'ev6',
        event: 'first_answer_shown',
        visitorKey: 'v_1',
        uid: 'u_ig',
        landingPath: '/career-astrology',
        utmSource: 'instagram',
        dateIst: yesterdayIst,
        createdAt: yesterdayIso,
      },
      {
        id: 'ev7',
        event: 'paywall_view',
        visitorKey: 'v_2',
        uid: 'u_gads',
        landingPath: '/pricing',
        gclid: 'GCLID_TEST_123',
        deviceType: 'desktop',
        dateIst: todayIst,
        createdAt: todayIso,
      },
      {
        id: 'ev8',
        event: 'checkout_started',
        visitorKey: 'v_2',
        uid: 'u_gads',
        dateIst: todayIst,
        createdAt: todayIso,
      },
      {
        id: 'ev9',
        event: 'payment_succeeded',
        visitorKey: 'v_2',
        uid: 'u_gads',
        dateIst: todayIst,
        createdAt: todayIso,
      },
    ];
    for (const ev of events) {
      await db.collection('analyticsEvents').doc(ev.id).set(ev);
    }

    // Seed purchases: pack_3 (₹199), report_yearly (₹399), report_couple (₹499), and 1 refunded pack_1 (₹99)
    await db.collection('purchases').doc('p_pack').set({
      purchaseId: 'p_pack',
      uid: 'u_gads',
      productId: 'pack_3',
      amountInr: 199,
      status: 'paid',
      kind: 'one_time',
      createdAt: todayIso,
      paidAt: todayIso,
      attribution: {gclid: 'GCLID_TEST_123', landingPath: '/pricing'},
    });
    await db.collection('purchases').doc('p_report_yearly').set({
      purchaseId: 'p_report_yearly',
      uid: 'u_gads',
      productId: 'report_yearly',
      amountInr: 399,
      status: 'paid',
      kind: 'one_time',
      createdAt: todayIso,
      paidAt: todayIso,
      attribution: {gclid: 'GCLID_TEST_123', landingPath: '/pricing'},
    });
    await db.collection('purchases').doc('p_report_couple').set({
      purchaseId: 'p_report_couple',
      uid: 'u_ig',
      productId: 'report_couple',
      amountInr: 499,
      status: 'paid',
      kind: 'one_time',
      createdAt: yesterdayIso,
      paidAt: yesterdayIso,
      attribution: {utmSource: 'instagram', landingPath: '/career-astrology'},
    });
    await db.collection('purchases').doc('p_refund').set({
      purchaseId: 'p_refund',
      uid: 'u_ig',
      productId: 'pack_1',
      amountInr: 99,
      status: 'refunded',
      kind: 'one_time',
      createdAt: yesterdayIso,
      paidAt: yesterdayIso,
      refundedAt: todayIso,
    });

    // Seed active subscriptions (1 Plus = ₹299, 1 Family = ₹599 -> MRR ₹898)
    await db.collection('subscriptions').doc('sub_1').set({
      uid: 'u_gads',
      planKey: 'PLUS',
      status: 'active',
      createdAt: twoDaysAgoIso,
    });
    await db.collection('subscriptions').doc('sub_2').set({
      uid: 'u_ig',
      planKey: 'FAMILY',
      status: 'active',
      createdAt: yesterdayIso,
    });

    // Seed aiUsage daily cost
    await db.collection('aiUsage').doc(todayIst).set({
      dateIst: todayIst,
      estimatedCostInr: 42.5,
      totalCalls: 12,
    });
  });

  it('persists daily rollups in analyticsDailyRollups and serves past rolled-up days from cache', async () => {
    const db = getAdminDb();
    const first = await getConsoleAnalyticsDashboard({preset: '7d', db});
    expect(first.rollupsComputed).toBeGreaterThan(0);

    // Check rollup docs were written to analyticsDailyRollups/{dateIst}
    const rollupSnap = await db.collection(ANALYTICS_ROLLUP_COLLECTION).get();
    expect(rollupSnap.docs.length).toBeGreaterThanOrEqual(7);
    const sampleDoc = rollupSnap.docs[0].data() as Record<string, unknown>;
    expect(sampleDoc.schemaVersion).toBe(ANALYTICS_ROLLUP_SCHEMA_VERSION);
    // Ensure rollup docs contain zero raw question text or phones
    const serializedRollups = JSON.stringify(rollupSnap.docs.map((d) => d.data()));
    expect(serializedRollups).not.toContain('AcmeCorp');
    expect(serializedRollups).not.toContain('9876500111');

    // Second read hits memory/Firestore rollups without recomputing completed days
    const second = await getConsoleAnalyticsDashboard({preset: '7d', db});
    expect(second.rollupsCacheHits).toBeGreaterThanOrEqual(7);
    expect(second.rollupsComputed).toBe(0);
  });

  it('enforces owner/admin-only role gating on /api/console/data/analytics and strips all question text', async () => {
    const unauth = await apiReq('/api/console/data/analytics?preset=7d');
    expect(unauth.status).toBe(401);

    const astro = await apiReq('/api/console/data/analytics?preset=7d', {token: 'astro-token'});
    expect(astro.status).toBe(403);

    const analyst = await apiReq('/api/console/data/analytics?preset=7d', {
      token: 'analyst-token',
    });
    expect(analyst.status).toBe(403);

    const owner1 = await apiReq('/api/console/data/analytics?preset=7d', {token: 'owner-token'});
    expect(owner1.status).toBe(200);
    const owner2 = await apiReq('/api/console/data/analytics?preset=7d', {token: 'admin2-token'});
    expect(owner2.status).toBe(200);

    // Privacy check: zero question text or phone numbers anywhere in payload
    expect(owner1.text).not.toContain('AcmeCorp');
    expect(owner1.text).not.toContain('Secret paid marriage question');
    expect(owner1.text).not.toContain('9876500111');
    expect(owner1.text).not.toContain('9876500222');

    const data = owner1.json as ConsoleAnalyticsDashboardResponse;
    expect(data.timezone).toBe('IST');
    expect(data.kpis.newUsers.current).toBe(2);
    expect(data.kpis.freeQuestions.current).toBe(2);
    expect(data.kpis.paidQuestions.current).toBe(1);
    expect(data.kpis.purchases.current).toBe(3);
    expect(data.kpis.refundsCount.current).toBe(1);
    expect(data.kpis.refundsInr.current).toBe(99);
    // Gross paid: 199 + 399 + 499 + 99 (original paid of refunded) = 1196; Refunds: 99 -> Net = 1097
    expect(data.kpis.netRevenueInr.current).toBe(1097);
    expect(data.kpis.activeSubscriptionsPlus).toBe(1);
    expect(data.kpis.activeSubscriptionsFamily).toBe(1);
    expect(data.kpis.mrrInr.current).toBe(898);
    expect(data.kpis.aiCostInr.current).toBeGreaterThan(40);
    expect(data.kpis.grossMarginInr.current).toBeGreaterThan(1000);
    expect(data.reportSales.find((r) => r.key === 'yearly')?.count).toBe(1);
    expect(data.reportSales.find((r) => r.key === 'couple')?.count).toBe(1);
    expect(data.safetyTriggers.find((s) => s.key === 'medical_symptom')?.count).toBe(1);
    expect(data.insights.length).toBeGreaterThanOrEqual(3);
  });

  it('returns acquisition source, campaign, landing page, purchases & revenue on Users list, detail & CSV with phone masking', async () => {
    // Owner sees full phone + source + purchases + revenue
    const ownerRes = await apiReq('/api/console/data/users', {token: 'owner-token'});
    expect(ownerRes.status).toBe(200);
    const ownerUsers = ownerRes.json as ConsoleUsersResponse;
    expect(ownerUsers.items).toHaveLength(4);

    const igUser = ownerUsers.items.find((u) => u.uid === 'u_ig')!;
    expect(igUser.phone).toBe('+919876500111');
    expect(igUser.source).toBe('Instagram');
    expect(igUser.campaign).toBe('ig_career_dec');
    expect(igUser.landingPage).toBe('/career-astrology');
    expect(igUser.purchasesCount).toBe(1);
    expect(igUser.revenueInr).toBe(499);

    const gadsUser = ownerUsers.items.find((u) => u.uid === 'u_gads')!;
    expect(gadsUser.source).toBe('Google ads');
    expect(gadsUser.campaign).toBe('search_kundli');
    expect(gadsUser.purchasesCount).toBe(2);
    expect(gadsUser.revenueInr).toBe(598);

    const postTrackingDirect = ownerUsers.items.find((u) => u.uid === 'u_legacy')!;
    expect(postTrackingDirect.source).toBe('Direct');
    expect(postTrackingDirect.campaign).toBe('—');

    const preTrackingUser = ownerUsers.items.find((u) => u.uid === 'u_pretracking')!;
    expect(preTrackingUser.source).toBe('Unknown (before tracking)');
    expect(preTrackingUser.campaign).toBe('—');

    // Filter by source=Instagram
    const filteredSource = await apiReq('/api/console/data/users?source=Instagram', {
      token: 'owner-token',
    });
    const fsData = filteredSource.json as ConsoleUsersResponse;
    expect(fsData.items.map((u) => u.uid)).toEqual(['u_ig']);

    // Filter by campaign=search_kundli
    const filteredCampaign = await apiReq('/api/console/data/users?campaign=search_kundli', {
      token: 'owner-token',
    });
    const fcData = filteredCampaign.json as ConsoleUsersResponse;
    expect(fcData.items.map((u) => u.uid)).toEqual(['u_gads']);

    // Sort by revenueInr desc
    const sortedRev = await apiReq('/api/console/data/users?sortBy=revenueInr&sortDir=desc', {
      token: 'owner-token',
    });
    const srData = sortedRev.json as ConsoleUsersResponse;
    expect(srData.items[0].uid).toBe('u_gads');
    expect(srData.items[1].uid).toBe('u_ig');

    // Astrologer sees masked phone in Users table, never raw phone
    const astroRes = await apiReq('/api/console/data/users', {token: 'astro-token'});
    expect(astroRes.status).toBe(200);
    const astroUsers = astroRes.json as ConsoleUsersResponse;
    expect(astroUsers.items.find((u) => u.uid === 'u_ig')?.phone).toBe('98•••••111');
    expect(astroRes.text).not.toContain('9876500111');

    // User Detail includes Source, Campaign, Landing page, Purchases, Revenue
    const detailRes = await apiReq('/api/console/data/users/u_gads', {token: 'owner-token'});
    expect(detailRes.status).toBe(200);
    const detail = detailRes.json as ConsoleUserDetailResponse;
    expect(detail.profile.source).toBe('Google ads');
    expect(detail.profile.campaign).toBe('search_kundli');
    expect(detail.profile.landingPage).toBe('/pricing');
    expect(detail.profile.purchasesCount).toBe(2);
    expect(detail.profile.revenueInr).toBe(598);

    // Users CSV export includes Source, Campaign, Landing Page, Purchases, Revenue (INR)
    const csvRes = await apiReq('/api/console/data/export/users', {token: 'owner-token'});
    expect(csvRes.status).toBe(200);
    const headerLine = csvRes.text.split(/\r?\n/)[0];
    expect(headerLine).toContain('Source');
    expect(headerLine).toContain('Campaign');
    expect(headerLine).toContain('Landing Page');
    expect(headerLine).toContain('Purchases');
    expect(headerLine).toContain('Revenue (INR)');
    expect(csvRes.text).toContain('Instagram');
    expect(csvRes.text).toContain('Unknown (before tracking)');
  });

  it('includes a clear Users sidebar link and renders OwnerAnalyticsDashboardView cleanly', async () => {
    const usersNav = CONSOLE_NAV_ITEMS.find((item) => item.key === 'users');
    expect(usersNav).toBeDefined();
    expect(usersNav?.label).toBe('Users');
    expect(usersNav?.href).toBe('/console/users');

    const db = getAdminDb();
    const dashboardData = await getConsoleAnalyticsDashboard({preset: '7d', db});
    const html = renderToStaticMarkup(
      React.createElement(OwnerAnalyticsDashboardView, {
        data: dashboardData,
        preset: '7d',
        customFrom: dashboardData.fromIst,
        customTo: dashboardData.toIst,
      })
    );
    expect(html).toContain('What stands out');
    expect(html).toContain('Avg daily active');
    expect(html).toContain('Exclude internal &amp; test users');
    expect(html).toContain('Copy summary');
    expect(html).toContain('Download CSV');
    expect(html).toContain('Daily new users, sessions');
    expect(html).toContain('Revenue by day');
    expect(html).toContain('Conversion funnel');
    expect(html).toContain('Acquisition by source');
    expect(html).toContain('Top landing pages');
    expect(html).toContain('Question topics');
    expect(html).toContain('Language split');
    expect(html).toContain('Device split');
    expect(html).toContain('Cohort retention');
    expect(html).toContain('Quality &amp; Safety');
    expect(html).toContain('safety-gate triggers');
    expect(html).toContain('Report sales');
    expect(html).toContain('/console/users');
    expect(html).toContain('analytics-section-quality');

    // Single-day range shows clean 'Not enough data yet, needs 7 days' trend empty state
    const todayData = await getConsoleAnalyticsDashboard({preset: 'today', db});
    const todayHtml = renderToStaticMarkup(
      React.createElement(OwnerAnalyticsDashboardView, {
        data: todayData,
        preset: 'today',
        customFrom: todayData.fromIst,
        customTo: todayData.toIst,
      })
    );
    expect(todayHtml).toContain('Not enough data yet, needs 7 days');

    // WhatsApp summary helper produces clean plain text without HTML tags
    const summaryText = buildWhatsappSummaryText(dashboardData);
    expect(summaryText).toContain('Divyantar Analytics');
    expect(summaryText).toContain('Avg daily active:');
    expect(summaryText).toContain('What stands out:');
  });

  it('deduplicates sessions with a 30-min inactivity window, excludes bots/prerenders, and toggles staff/test accounts', async () => {
    const db = getAdminDb();
    const now = new Date();
    const todayIst = resolveAnalyticsDateRange({preset: 'today', now}).fromIst;
    const baseMs = now.getTime() - 2 * 60 * 60 * 1000;

    // Unit test 30-min session deduplication
    expect(countSessionsFromTimestamps([])).toBe(0);
    expect(
      countSessionsFromTimestamps([
        baseMs,
        baseMs + 5 * 60 * 1000,
        baseMs + 29 * 60 * 1000,
      ])
    ).toBe(1);
    expect(
      countSessionsFromTimestamps([
        baseMs,
        baseMs + 10 * 60 * 1000,
        baseMs + 45 * 60 * 1000, // 35 min gap -> new session
      ])
    ).toBe(2);

    // Seed a single real visitor with 3 events within 15 min (pre-login + post-login merged) and 1 event 45 min later -> 2 sessions
    await db.collection('analyticsEvents').doc('sess_1').set({
      event: 'page_visit',
      visitorKey: 'v_real_30m',
      uid: null,
      deviceType: 'tablet',
      dateIst: todayIst,
      createdAt: new Date(baseMs).toISOString(),
    });
    await db.collection('analyticsEvents').doc('sess_2').set({
      event: 'hero_submit',
      visitorKey: 'v_real_30m',
      uid: 'u_ig',
      deviceType: 'tablet',
      dateIst: todayIst,
      createdAt: new Date(baseMs + 10 * 60 * 1000).toISOString(),
    });
    await db.collection('analyticsEvents').doc('sess_3').set({
      event: 'page_visit',
      visitorKey: 'v_real_30m',
      uid: 'u_ig',
      deviceType: 'tablet',
      dateIst: todayIst,
      createdAt: new Date(baseMs + 50 * 60 * 1000).toISOString(),
    });

    // Seed bot/crawler & headless events directly in Firestore -> must be excluded from sessions
    await db.collection('analyticsEvents').doc('bot_1').set({
      event: 'page_visit',
      visitorKey: 'v_googlebot',
      userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      deviceType: 'desktop',
      dateIst: todayIst,
      createdAt: new Date(baseMs).toISOString(),
    });
    await db.collection('analyticsEvents').doc('bot_2').set({
      event: 'page_visit',
      visitorKey: 'v_headless',
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/125.0.0.0',
      deviceType: 'desktop',
      dateIst: todayIst,
      createdAt: new Date(baseMs).toISOString(),
    });

    // Seed an internal staff user (admin email) + a test account with session & purchase
    await db.collection('users').doc('u_staff_owner').set({
      uid: 'u_staff_owner',
      name: 'Owner Test',
      email: 'ankit.iitv@gmail.com',
      phone: '+919999999999',
      createdAt: now.toISOString(),
      lastActiveAt: now.toISOString(),
      attribution: {utmSource: 'direct', landingPath: '/'},
    });
    await db.collection('users').doc('u_qa_test').set({
      uid: 'u_qa_test',
      name: 'QA Bot',
      phone: '+919876543210',
      isTestAccount: true,
      createdAt: now.toISOString(),
      lastActiveAt: now.toISOString(),
      attribution: {utmSource: 'direct', landingPath: '/'},
    });
    await db.collection('analyticsEvents').doc('ev_staff_1').set({
      event: 'page_visit',
      visitorKey: 'v_staff_only',
      uid: 'u_staff_owner',
      deviceType: 'desktop',
      dateIst: todayIst,
      createdAt: now.toISOString(),
    });
    await db.collection('purchases').doc('p_staff_test').set({
      purchaseId: 'p_staff_test',
      uid: 'u_qa_test',
      productId: 'pack_3',
      amountInr: 199,
      status: 'paid',
      kind: 'one_time',
      createdAt: now.toISOString(),
      paidAt: now.toISOString(),
    });

    clearAnalyticsRollupCacheForTest();
    // Default (excludeInternal=true): staff & QA test users + bots excluded
    const cleanRes = await apiReq('/api/console/data/analytics?preset=7d&excludeInternal=true', {
      token: 'owner-token',
    });
    expect(cleanRes.status).toBe(200);
    const cleanData = cleanRes.json as ConsoleAnalyticsDashboardResponse;
    expect(cleanData.excludeInternal).toBe(true);
    expect(cleanData.kpis.newUsers.current).toBe(2); // u_ig + u_gads only
    expect(cleanData.kpis.purchases.current).toBe(3); // excludes p_staff_test
    expect(cleanData.deviceSplit.find((d) => d.key === 'tablet')?.count).toBe(1);

    // With excludeInternal=false: staff & QA test users included (bots STILL excluded)
    const allRes = await apiReq('/api/console/data/analytics?preset=7d&excludeInternal=false', {
      token: 'owner-token',
    });
    expect(allRes.status).toBe(200);
    const allData = allRes.json as ConsoleAnalyticsDashboardResponse;
    expect(allData.excludeInternal).toBe(false);
    expect(allData.kpis.newUsers.current).toBe(4); // + u_staff_owner + u_qa_test
    expect(allData.kpis.purchases.current).toBe(4); // + p_staff_test
    expect(allData.kpis.sessions.current).toBe(cleanData.kpis.sessions.current + 2); // +1 staff event session + 1 QA active session, 0 bots

    // Verify POST /api/analytics/event drops bots/prerenders before writing
    const botPost = await fetch(`${baseUrl}/api/analytics/event`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      },
      body: JSON.stringify({event: 'page_visit', visitorKey: 'v_bot_live_drop'}),
    });
    expect(botPost.status).toBe(200);
    const botPostJson = (await botPost.json()) as {ignored?: string};
    expect(botPostJson.ignored).toBe('bot');
    const allEventsSnap = await db.collection('analyticsEvents').get();
    expect(
      allEventsSnap.docs.some((d) => (d.data() as {visitorKey?: string}).visitorKey === 'v_bot_live_drop')
    ).toBe(false);
  });
});

describe('Device detection, bot filtering, insight filtering & WCAG AA contrast / scroll guarantees', () => {
  it('classifies mobile, tablet, and desktop accurately and detects bots/prerenders', () => {
    expect(
      isBotOrAutomatedTraffic('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')
    ).toBe(true);
    expect(isBotOrAutomatedTraffic('Mozilla/5.0 HeadlessChrome/124.0.0.0 Safari/537.36')).toBe(true);
    expect(isBotOrAutomatedTraffic('Prerender (+https://github.com/prerender/prerender)')).toBe(true);
    expect(isBotOrAutomatedTraffic('Mozilla/5.0', {purpose: 'prefetch'})).toBe(true);
    expect(
      isBotOrAutomatedTraffic(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
      )
    ).toBe(false);

    // Mobile via iPhone UA
    expect(
      detectDeviceType({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
      })
    ).toBe('mobile');
    // Mobile via Chromium Sec-CH-UA-Mobile client hint
    expect(
      detectDeviceType({
        userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/124.0.0.0',
        secChUaMobile: '?1',
      })
    ).toBe('mobile');
    // Tablet via iPad UA
    expect(
      detectDeviceType({
        userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15',
      })
    ).toBe('tablet');
    // Tablet via iPadOS desktop-mode Macintosh + touch points
    expect(
      detectDeviceType({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
        maxTouchPoints: 5,
      })
    ).toBe('tablet');
    // Tablet via Android without Mobile token
    expect(
      detectDeviceType({
        userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
      })
    ).toBe('tablet');
    // Desktop
    expect(
      detectDeviceType({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
        secChUaMobile: '?0',
      })
    ).toBe('desktop');
  });

  it('excludes Unknown (before tracking) from insights unless it is the only acquisition source', () => {
    const emptyFunnel = buildFunnelStepsWithDropOff({
      landingVisit: 100,
      questionTyped: 60,
      otpSent: 40,
      loginSuccess: 30,
      birthDetailsSaved: 25,
      firstAnswerShown: 20,
      paywallView: 10,
      checkoutOpen: 4,
      paymentSuccess: 3,
    });
    const baseKpis = {
      newUsers: {current: 30, previous: 20, deltaPct: 50},
      dau: {current: 8.4, previous: 7, deltaPct: 20},
      wau: {current: 20, previous: 18, deltaPct: 11.1},
      mau: {current: 40, previous: 35, deltaPct: 14.3},
      sessions: {current: 80, previous: 60, deltaPct: 33.3},
      freeQuestions: {current: 25, previous: 20, deltaPct: 25},
      paidQuestions: {current: 10, previous: 8, deltaPct: 25},
      firstAnswersShown: {current: 20, previous: 15, deltaPct: 33.3},
      freeToPaidConversionPct: {current: 15, previous: 10, deltaPct: 50},
      purchases: {current: 3, previous: 2, deltaPct: 50},
      netRevenueInr: {current: 997, previous: 598, deltaPct: 66.7},
      arpuInr: {current: 49.9, previous: 33.2, deltaPct: 50.3},
      activeSubscriptionsTotal: {current: 2, previous: 1, deltaPct: 100},
      activeSubscriptionsPlus: 2,
      activeSubscriptionsFamily: 0,
      mrrInr: {current: 598, previous: 299, deltaPct: 100},
      refundsCount: {current: 0, previous: 0, deltaPct: null},
      refundsInr: {current: 0, previous: 0, deltaPct: null},
      aiCostInr: {current: 50, previous: 40, deltaPct: 25},
      grossMarginInr: {current: 947, previous: 558, deltaPct: 69.7},
      grossMarginPct: {current: 95, previous: 93.3, deltaPct: 1.8},
    };

    // When tracked sources exist alongside Unknown, insights MUST NOT mention Unknown (before tracking)
    const withTracked = generateStructuredAnalyticsInsights({
      funnel: emptyFunnel,
      acquisitionBySource: [
        {
          source: UNKNOWN_ACQUISITION_SOURCE,
          visits: 0,
          signups: 50,
          firstAnswers: 40,
          purchases: 1,
          revenueInr: 199,
          conversionPct: 2,
        },
        {
          source: 'Google organic',
          visits: 60,
          signups: 20,
          firstAnswers: 18,
          purchases: 6,
          revenueInr: 2394,
          conversionPct: 30,
        },
      ],
      questionTopics: [{key: 'career', label: 'Career & Work', count: 20, pct: 100}],
      deviceSplit: [{key: 'mobile', label: 'Mobile', count: 70, pct: 87.5}],
      kpis: baseKpis,
    });
    expect(withTracked.some((item) => item.text.includes(UNKNOWN_ACQUISITION_SOURCE))).toBe(false);
    expect(withTracked.every((item) => Boolean(item.targetSection) && Boolean(item.tone))).toBe(true);

    // When Unknown (before tracking) is the ONLY source, it may appear
    const onlyUnknown = generateStructuredAnalyticsInsights({
      funnel: emptyFunnel,
      acquisitionBySource: [
        {
          source: UNKNOWN_ACQUISITION_SOURCE,
          visits: 0,
          signups: 12,
          firstAnswers: 10,
          purchases: 3,
          revenueInr: 597,
          conversionPct: 25,
        },
      ],
      questionTopics: [],
      deviceSplit: [],
      kpis: baseKpis,
    });
    expect(onlyUnknown.some((item) => item.text.includes(UNKNOWN_ACQUISITION_SOURCE))).toBe(true);
  });

  it('meets WCAG AA contrast on all console heading/label tokens and enforces independent console scrolling', () => {
    const hexToLuminance = (hex: string): number => {
      const clean = hex.replace('#', '');
      const rgb = [0, 2, 4].map((offset) => {
        const s = parseInt(clean.slice(offset, offset + 2), 16) / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    };
    const contrastRatio = (fg: string, bg: string): number => {
      const l1 = hexToLuminance(fg);
      const l2 = hexToLuminance(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const lightSurfaces = ['#FFFFFF', '#FAF6F0', '#F4EFE6'];
    const consoleTextTokens = ['#1B1917', '#3F3932', '#5C5348', '#7A5119', '#156F40', '#B42318'];
    for (const bg of lightSurfaces) {
      for (const fg of consoleTextTokens) {
        expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
      }
    }

    // Verify global CSS wraps dark heading color in @layer base and enforces console scroll + dark ink headings
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toMatch(/@layer base\s*\{\s*h1,\s*h2,\s*h3,\s*\.serif,\s*\.ns-heading/);
    expect(css).toContain('.dv-console-root h1');
    expect(css).toContain('color: #1B1917');
    expect(css).toContain('html.dv-console-page');

    // Verify ConsoleLayout provides an independently scrollable main pane + mobile drawer
    const layoutSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/console/ConsoleLayout.tsx'),
      'utf8'
    );
    expect(layoutSrc).toContain('data-testid="console-main-scroll"');
    expect(layoutSrc).toContain('overflow-y-auto');
    expect(layoutSrc).toContain('h-[100dvh]');
    expect(layoutSrc).toContain('aria-label="Open console navigation"');
  });
});

