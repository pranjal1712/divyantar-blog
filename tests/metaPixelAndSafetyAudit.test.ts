import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import express from 'express';
import http from 'node:http';
import type {AddressInfo} from 'node:net';
import {LAUNCH_DEFAULTS, CODE_CONTROLLED_NON_SECRET_ENV_KEYS} from '../api/config/launchDefaults.ts';
import {
  buildAnalyticsHeadSnippet,
  buildAnalyticsNoScriptSnippet,
  injectSeoIntoHtml,
} from '../config/publicSeo.ts';
import {createSecurityHeadersMiddleware} from '../api/securityHeadersMiddleware.ts';
import {
  META_PIXEL_ALLOWED_PARAM_KEYS,
  resetLastTrackedPageViewForTest,
  sanitizeMetaPixelParams,
  trackAnalyticsEvent,
  trackPageView,
} from '../src/lib/analytics.ts';
import {
  META_CAPI_ALLOWED_CUSTOM_DATA_KEYS,
  META_CAPI_ALLOWED_EVENT_KEYS,
  META_CAPI_ALLOWED_USER_DATA_KEYS,
  buildMetaPurchaseEventId,
  buildMetaSubscribeEventId,
  sendMetaCapiConversionEvent,
  setMetaCapiFetchForTest,
} from '../api/billing/metaCapi.ts';
import {LegalPages} from '../src/components/screens/LegalPages.tsx';
import {computeConversionByUtmCampaign} from '../api/console/insights.ts';
import type {FunnelEventRecord} from '../src/types/insights.ts';
import type {PurchaseDoc} from '../api/billing/razorpayService.ts';
import {
  clearSafetyEventsMemoryForTest,
  listSafetyEventsMemoryForTest,
  logSafetyTrigger,
  runDeterministicSafetyCheck,
  summarizeSafetyTriggers,
} from '../api/safety/classifier.ts';
import {
  detectHealthGuidanceCaution,
  detectLegalFinancialCaution,
  runPreLlmSafetyGate,
  sanitizeHealthAndTradeUnsafeAdvice,
} from '../api/ask/safetyAndIntent.ts';
import {submitAskQuestion} from '../api/ask/service.ts';

async function startTempServer(app: express.Express): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('Audit Fixes & Go-Live: Meta Pixel, CSP, CAPI, Privacy Guard, and First-Touch Attribution', () => {
  const originalCapiToken = process.env.META_CAPI_TOKEN;

  beforeEach(() => {
    resetLastTrackedPageViewForTest();
  });

  afterEach(() => {
    setMetaCapiFetchForTest(null);
    resetLastTrackedPageViewForTest();
    if (originalCapiToken === undefined) {
      delete process.env.META_CAPI_TOKEN;
    } else {
      process.env.META_CAPI_TOKEN = originalCapiToken;
    }
    delete (globalThis as Record<string, unknown>).window;
  });

  it('commits public META_PIXEL_ID 1228351403210808 as code-controlled non-secret config in launchDefaults', () => {
    expect(LAUNCH_DEFAULTS.META_PIXEL_ID).toBe('1228351403210808');
    expect(CODE_CONTROLLED_NON_SECRET_ENV_KEYS).toContain('META_PIXEL_ID');
  });

  it('defers fbevents.js with autoConfig OFF, emits public noscript fallback img, skips when empty, and never loads on /console or /admin', () => {
    const emptySnippet = buildAnalyticsHeadSnippet('/', {
      googleTagId: 'GTM-W99R8T5M',
      ga4MeasurementId: 'G-4R5MW34WQS',
      clarityProjectId: 'zzio8tvhfe',
      metaPixelId: '',
    });
    expect(emptySnippet).not.toContain('fbevents.js');
    expect(emptySnippet).not.toContain("fbq('init'");

    // Uses committed default 1228351403210808 on public pages
    const activePublicSnippet = buildAnalyticsHeadSnippet('/');
    expect(activePublicSnippet).toContain('https://connect.facebook.net/en_US/fbevents.js');
    expect(activePublicSnippet).toContain("window.fbq('set','autoConfig',false,'1228351403210808')");
    expect(activePublicSnippet).toContain("window.fbq('init','1228351403210808')");
    expect(activePublicSnippet.indexOf("autoConfig',false")).toBeLessThan(
      activePublicSnippet.indexOf("fbq('init','1228351403210808')")
    );
    expect(activePublicSnippet).toContain("window.fbq('track','PageView')");
    expect(activePublicSnippet).toContain("addEventListener('load'");

    // Active on web app routes
    const activeAppSnippet = buildAnalyticsHeadSnippet('/app');
    expect(activeAppSnippet).toContain('https://connect.facebook.net/en_US/fbevents.js');
    expect(activeAppSnippet).toContain("window.fbq('init','1228351403210808')");

    // Noscript fallback image present in server-rendered HTML of public pages
    const template =
      '<!doctype html><html><head><meta charset="utf-8" /><title>T</title><meta name="description" content="D" /></head><body><div id="root"></div></body></html>';
    const publicHtml = injectSeoIntoHtml(template, '/', 'https://divyantar.com');
    expect(publicHtml).toContain(
      'https://www.facebook.com/tr?id=1228351403210808&ev=PageView&noscript=1'
    );
    expect(publicHtml).toContain('data-dv-analytics="meta-pixel-noscript"');

    // Never loads on /console or /admin (neither script nor noscript)
    expect(buildAnalyticsHeadSnippet('/console')).toBe('');
    expect(buildAnalyticsHeadSnippet('/admin')).toBe('');
    expect(buildAnalyticsNoScriptSnippet('/console')).toBe('');
    expect(buildAnalyticsNoScriptSnippet('/admin')).toBe('');
    const consoleHtml = injectSeoIntoHtml(template, '/console', 'https://divyantar.com');
    expect(consoleHtml).not.toContain('fbevents.js');
    expect(consoleHtml).not.toContain('facebook.com/tr');
    const adminHtml = injectSeoIntoHtml(template, '/admin', 'https://divyantar.com');
    expect(adminHtml).not.toContain('fbevents.js');
    expect(adminHtml).not.toContain('facebook.com/tr');
  });

  it('allows connect.facebook.net and www.facebook.com in CSP headers', async () => {
    const app = express();
    app.use(createSecurityHeadersMiddleware());
    app.get('/', (_req, res) => res.status(200).send('ok'));
    const {baseUrl, close} = await startTempServer(app);
    try {
      const res = await fetch(`${baseUrl}/`);
      const csp = res.headers.get('content-security-policy') || '';
      expect(csp).toContain('script-src');
      expect(csp).toMatch(/script-src[^;]*https:\/\/connect\.facebook\.net/);
      expect(csp).toMatch(/img-src[^;]*https:\/\/www\.facebook\.com/);
      expect(csp).toMatch(/img-src[^;]*https:\/\/connect\.facebook\.net/);
      expect(csp).toMatch(/connect-src[^;]*https:\/\/www\.facebook\.com/);
      expect(csp).toMatch(/connect-src[^;]*https:\/\/connect\.facebook\.net/);
      expect(csp).toMatch(/frame-src[^;]*https:\/\/www\.facebook\.com/);
    } finally {
      await close();
    }
  });

  it('deduplicates PageView, gates CompleteRegistration to first login once per user, and fires verified Purchase + Subscribe', () => {
    const fbqCalls: unknown[][] = [];
    const storageMap = new Map<string, string>();
    (globalThis as Record<string, unknown>).window = {
      location: {pathname: '/app', href: 'https://divyantar.com/app'},
      __dvMetaInitialPath: '/app',
      fbq: (...args: unknown[]) => {
        fbqCalls.push(args);
      },
      dataLayer: [],
      localStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => storageMap.set(k, v),
        removeItem: (k: string) => storageMap.delete(k),
      },
    };

    // Initial /app path and initial app hydration virtual path must NOT double-fire PageView
    trackPageView('/app');
    trackPageView('/app/ask', undefined, {skipInitialMetaDuplicate: true});
    expect(fbqCalls).toHaveLength(0);

    // Subsequent SPA navigation fires PageView once, consecutive repeat deduped
    trackPageView('/pricing');
    trackPageView('/pricing');
    expect(fbqCalls).toHaveLength(1);
    expect(fbqCalls[0]).toEqual(['track', 'PageView']);

    // /console and /admin never fire Meta events
    trackPageView('/console');
    trackPageView('/admin');
    expect(fbqCalls).toHaveLength(1);

    // Lead on free first question submit (must NOT include question or PII)
    trackAnalyticsEvent('start_free_click', {
      source: 'hero',
      question: 'My name is Priya +919876543210 chest pain',
      utm_campaign: 'meta_oct',
      fbclid: 'fb_secret_123',
    });
    expect(fbqCalls[1]).toEqual(['track', 'Lead']);

    // Returning user login (is_new_user: false) MUST NOT fire CompleteRegistration
    trackAnalyticsEvent('login_success', {
      method: 'sms',
      is_new_user: false,
      registration_guard_key: 'uid_returning_1',
    });
    expect(fbqCalls).toHaveLength(2);

    // Brand-new user first login fires CompleteRegistration ONCE; repeat login is blocked by flag
    trackAnalyticsEvent('login_success', {
      method: 'sms',
      is_new_user: true,
      registration_guard_key: 'uid_new_1',
      phone: '+919876543210',
    });
    trackAnalyticsEvent('login_success', {
      method: 'sms',
      is_new_user: true,
      registration_guard_key: 'uid_new_1',
    });
    expect(fbqCalls).toHaveLength(3);
    expect(fbqCalls[2]).toEqual(['track', 'CompleteRegistration']);

    // InitiateCheckout when Razorpay opens (value + INR only)
    trackAnalyticsEvent('checkout_open', {
      pack: 'pack_3',
      value: 299,
      currency: 'INR',
      name: 'Priya Sharma',
    });
    expect(fbqCalls[3]).toEqual(['track', 'InitiateCheckout', {value: 299, currency: 'INR'}]);

    // Purchase with Razorpay payment id as eventID + exact INR value + content_name (deduped on repeat)
    trackAnalyticsEvent('payment_success', {
      item_key: 'pack_3',
      value: 299,
      currency: 'INR',
      meta_event_id: 'pay_Q1234567890abc',
      birth_date: '1994-05-12',
    });
    trackAnalyticsEvent('payment_success', {
      item_key: 'pack_3',
      value: 299,
      currency: 'INR',
      meta_event_id: 'pay_Q1234567890abc',
    });
    expect(fbqCalls).toHaveLength(5);
    expect(fbqCalls[4]).toEqual([
      'track',
      'Purchase',
      {value: 299, currency: 'INR', content_name: 'pack_3'},
      {eventID: 'pay_Q1234567890abc'},
    ]);

    // Verified subscription first charge sends BOTH Purchase (with Razorpay payment id) AND Subscribe
    trackAnalyticsEvent('subscribe_success', {
      item_key: 'sub_plus',
      plan_key: 'plus',
      value: 299,
      currency: 'INR',
      is_first_charge: true,
      meta_purchase_event_id: 'pay_SubFirst9876',
      meta_event_id: 'subscribe_sub_xyz999_pay_SubFirst9876',
    });
    expect(fbqCalls[5]).toEqual([
      'track',
      'Purchase',
      {value: 299, currency: 'INR', content_name: 'sub_plus'},
      {eventID: 'pay_SubFirst9876'},
    ]);
    expect(fbqCalls[6]).toEqual([
      'track',
      'Subscribe',
      {value: 299, currency: 'INR', content_name: 'sub_plus'},
      {eventID: 'subscribe_sub_xyz999_pay_SubFirst9876'},
    ]);
  });

  it('strictly enforces the privacy allowlist on every fbq and CAPI payload key with zero PII or advanced matching', async () => {
    const allowedFbqKeys = new Set<string>(META_PIXEL_ALLOWED_PARAM_KEYS);
    const allowedCapiCustomKeys = new Set<string>(META_CAPI_ALLOWED_CUSTOM_DATA_KEYS);
    const allowedCapiEventKeys = new Set<string>(META_CAPI_ALLOWED_EVENT_KEYS);
    const allowedCapiUserDataKeys = new Set<string>(META_CAPI_ALLOWED_USER_DATA_KEYS);

    const fbqCalls: unknown[][] = [];
    (globalThis as Record<string, unknown>).window = {
      location: {pathname: '/app', href: 'https://divyantar.com/app?q=secret'},
      __dvMetaInitialPath: '/',
      fbq: (...args: unknown[]) => {
        fbqCalls.push(args);
      },
      dataLayer: [],
    };

    const hostilePii: Record<string, string | number | boolean> = {
      birth_date: '1994-05-12',
      birth_time: '06:45',
      birth_place: 'Jaipur, Rajasthan',
      question: 'When will I get married?',
      answer: 'Your seventh house dasha activates in October.',
      name: 'Priya Sharma',
      phone: '+919876543210',
      email: 'priya@example.com',
      em: 'priya@example.com',
      ph: '919876543210',
      fn: 'Priya',
      ln: 'Sharma',
      utm_source: 'meta',
      fbclid: 'IwAR_secret_click_id',
    };

    trackPageView('/pricing');
    trackAnalyticsEvent('start_free_click', hostilePii);
    trackAnalyticsEvent('login_success', {
      ...hostilePii,
      is_new_user: true,
      registration_guard_key: 'uid_allowlist_test',
    });
    trackAnalyticsEvent('checkout_open', {
      ...hostilePii,
      value: 399,
      currency: 'INR',
      item_key: 'report_yearly',
    });
    trackAnalyticsEvent('payment_success', {
      ...hostilePii,
      value: 399,
      currency: 'INR',
      item_key: 'report_yearly',
      meta_event_id: 'pay_allowlist_001',
    });
    trackAnalyticsEvent('subscribe_success', {
      ...hostilePii,
      value: 599,
      currency: 'INR',
      item_key: 'sub_family',
      is_first_charge: true,
      meta_purchase_event_id: 'pay_allowlist_sub_001',
      meta_event_id: 'subscribe_sub_1_pay_allowlist_sub_001',
    });

    expect(fbqCalls.length).toBeGreaterThanOrEqual(7);
    for (const call of fbqCalls) {
      expect(call[0]).toBe('track');
      const paramsObj = call[2] as Record<string, unknown> | undefined;
      const optsObj = call[3] as Record<string, unknown> | undefined;
      if (paramsObj) {
        for (const key of Object.keys(paramsObj)) {
          expect(allowedFbqKeys.has(key), `unexpected fbq param key: ${key}`).toBe(true);
        }
      }
      if (optsObj) {
        expect(Object.keys(optsObj)).toEqual(['eventID']);
      }
      const serialized = JSON.stringify(call);
      expect(serialized).not.toMatch(
        /1994-05-12|06:45|Jaipur|married|seventh house|Priya|9876543210|priya@example|IwAR_secret|utm_source/i
      );
    }

    // Direct sanitizer check for all allowlisted keys and rejection of invalid/PII fields
    expect(
      sanitizeMetaPixelParams({
        ...hostilePii,
        value: 499,
        currency: 'INR',
        content_name: 'report_couple',
        content_type: 'product',
        num_items: 1,
      })
    ).toEqual({
      value: 499,
      currency: 'INR',
      content_name: 'report_couple',
      content_type: 'product',
      num_items: 1,
    });

    // Server CAPI allowlist & exact Razorpay payment_id dedupe check
    process.env.META_CAPI_TOKEN = 'test_capi_token_secret';
    const capturedBodies: Array<Record<string, unknown>> = [];
    setMetaCapiFetchForTest((async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBodies.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);
      return new Response('{"events_received":1}', {status: 200});
    }) as typeof fetch);

    const paymentId = buildMetaPurchaseEventId('pay_RzpLive9988');
    expect(paymentId).toBe('pay_RzpLive9988');

    const capiRes = await sendMetaCapiConversionEvent({
      eventName: 'Purchase',
      eventId: paymentId,
      valueInr: 499,
      contentName: 'report_couple',
      contentType: 'product',
      numItems: 1,
      eventSourceUrl: 'https://divyantar.com/app?q=my+secret+question&fbclid=fb123&utm_source=ig',
      clientUserAgent: 'Mozilla/5.0',
    });
    expect(capiRes.sent).toBe(true);
    expect(capturedBodies).toHaveLength(1);
    const ev = (capturedBodies[0].data as Array<Record<string, unknown>>)[0];

    for (const key of Object.keys(ev)) {
      expect(allowedCapiEventKeys.has(key), `unexpected CAPI event key: ${key}`).toBe(true);
    }
    const customData = ev.custom_data as Record<string, unknown>;
    for (const key of Object.keys(customData)) {
      expect(allowedCapiCustomKeys.has(key), `unexpected CAPI custom_data key: ${key}`).toBe(true);
    }
    const userData = ev.user_data as Record<string, unknown>;
    for (const key of Object.keys(userData)) {
      expect(allowedCapiUserDataKeys.has(key), `unexpected CAPI user_data key: ${key}`).toBe(true);
    }
    expect(ev.event_id).toBe('pay_RzpLive9988');
    expect(ev.event_source_url).toBe('https://divyantar.com/app');
    expect(JSON.stringify(ev)).not.toMatch(/"em"|"ph"|"fn"|"ln"|fbclid|utm_|secret/i);
  });

  it('skips Meta CAPI cleanly when token or pixel ID is empty, and posts deduplicated event_id when configured', async () => {
    delete process.env.META_CAPI_TOKEN;
    const skippedNoToken = await sendMetaCapiConversionEvent({
      eventName: 'Purchase',
      eventId: buildMetaPurchaseEventId('pay_1'),
      valueInr: 299,
      contentName: 'pack_3',
      pixelIdOverride: '1228351403210808',
    });
    expect(skippedNoToken.sent).toBe(false);
    expect(skippedNoToken.skipped).toBe(true);
    expect(skippedNoToken.reason).toBe('meta_capi_token_empty');

    process.env.META_CAPI_TOKEN = 'test_capi_token_secret';
    const skippedNoPixel = await sendMetaCapiConversionEvent({
      eventName: 'Purchase',
      eventId: buildMetaPurchaseEventId('pay_1'),
      valueInr: 299,
      contentName: 'pack_3',
      pixelIdOverride: '',
    });
    expect(skippedNoPixel.sent).toBe(false);
    expect(skippedNoPixel.skipped).toBe(true);
    expect(skippedNoPixel.reason).toBe('meta_pixel_id_empty');

    const capturedRequests: Array<{url: string; headers: Record<string, string>; body: Record<string, unknown>}> = [];
    setMetaCapiFetchForTest((async (url: string | URL | Request, init?: RequestInit) => {
      capturedRequests.push({
        url: String(url),
        headers: (init?.headers || {}) as Record<string, string>,
        body: JSON.parse(String(init?.body || '{}')) as Record<string, unknown>,
      });
      return new Response('{"events_received":1}', {status: 200});
    }) as typeof fetch);

    const subEventId = buildMetaSubscribeEventId('sub_live_42');
    const sent = await sendMetaCapiConversionEvent({
      eventName: 'Subscribe',
      eventId: subEventId,
      valueInr: 599,
      contentName: 'sub_family',
      clientUserAgent: 'Mozilla/5.0',
    });
    expect(sent.sent).toBe(true);
    expect(capturedRequests).toHaveLength(1);
    expect(capturedRequests[0].url).toContain('https://graph.facebook.com/v21.0/1228351403210808/events');
    expect(capturedRequests[0].headers.Authorization).toBe('Bearer test_capi_token_secret');
    const payload = (capturedRequests[0].body.data as Array<Record<string, unknown>>)[0];
    expect(payload.event_name).toBe('Subscribe');
    expect(payload.event_id).toBe(subEventId);
    expect(payload.custom_data).toEqual({
      value: 599,
      currency: 'INR',
      content_name: 'sub_family',
    });
  });

  it('includes a plain-English Meta Pixel disclosure with updated date and no em dashes on /privacy', () => {
    const html = renderToStaticMarkup(React.createElement(LegalPages, {page: 'privacy'}));
    const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(text).toContain('Last updated: 31 December 2026');
    expect(text).toContain('Meta Pixel');
    expect(text).toMatch(/measure ad performance/i);
    expect(text).toMatch(/page views, sign-ups, and purchases/i);
    expect(text).toMatch(/page visited/i);
    expect(text).toMatch(/purchase amount/i);
    expect(text).toMatch(/birth details/i);
    expect(text).toMatch(/questions, your answers/i);
    expect(text).toMatch(/phone number, or your email/i);
    expect(text).toMatch(/cookies/i);
    expect(text).toMatch(/Meta ad settings/i);
    expect(text).toMatch(/browser privacy settings/i);
    expect(text).not.toContain('—');
  });

  it('computes console conversion by utm_campaign (free starts, first answers, purchases, revenue, free-to-paid %)', () => {
    const events: FunnelEventRecord[] = [
      {
        id: 'e1',
        event: 'hero_submit',
        visitorKey: 'v1',
        uid: 'u1',
        utmCampaign: 'diwali_career_reels',
        dateIst: '2026-12-10',
        createdAt: '2026-12-10T05:00:00.000Z',
      },
      {
        id: 'e2',
        event: 'first_answer_shown',
        visitorKey: 'v1',
        uid: 'u1',
        utmCampaign: 'diwali_career_reels',
        dateIst: '2026-12-10',
        createdAt: '2026-12-10T05:02:00.000Z',
      },
      {
        id: 'e3',
        event: 'hero_submit',
        visitorKey: 'v2',
        uid: 'u2',
        utmCampaign: 'diwali_career_reels',
        dateIst: '2026-12-10',
        createdAt: '2026-12-10T06:00:00.000Z',
      },
      {
        id: 'e4',
        event: 'first_answer_shown',
        visitorKey: 'v2',
        uid: 'u2',
        utmCampaign: 'diwali_career_reels',
        dateIst: '2026-12-10',
        createdAt: '2026-12-10T06:02:00.000Z',
      },
      {
        id: 'e5',
        event: 'hero_submit',
        visitorKey: 'v3',
        uid: 'u3',
        utmCampaign: 'marriage_timing_search',
        dateIst: '2026-12-10',
        createdAt: '2026-12-10T07:00:00.000Z',
      },
    ];

    const purchases: PurchaseDoc[] = [
      {
        purchaseId: 'p1',
        uid: 'u1',
        productId: 'pack_3',
        productTitle: '3-Question Pack',
        razorpayOrderId: 'order_1',
        razorpayPaymentId: 'pay_1',
        amountPaise: 29900,
        amountInr: 299,
        currency: 'INR',
        status: 'paid',
        mode: 'live',
        createdAt: '2026-12-10T05:10:00.000Z',
        updatedAt: '2026-12-10T05:10:00.000Z',
        attribution: {
          utmCampaign: 'diwali_career_reels',
          utmSource: 'meta',
          fbclid: 'fb_abc',
        },
      },
      {
        purchaseId: 'p2',
        uid: 'u3',
        productId: 'report_couple',
        productTitle: 'Couple Report',
        razorpayOrderId: 'order_2',
        razorpayPaymentId: 'pay_2',
        amountPaise: 49900,
        amountInr: 499,
        currency: 'INR',
        status: 'paid',
        mode: 'live',
        createdAt: '2026-12-10T07:15:00.000Z',
        updatedAt: '2026-12-10T07:15:00.000Z',
        // No direct attribution on purchase — falls back to first-touch funnel event for u3
      },
    ];

    const rows = computeConversionByUtmCampaign(events, purchases);
    expect(rows).toEqual([
      {
        utmCampaign: 'marriage_timing_search',
        freeStarts: 1,
        firstAnswers: 0,
        purchases: 1,
        revenueInr: 499,
        freeToPaidPct: 100,
      },
      {
        utmCampaign: 'diwali_career_reels',
        freeStarts: 2,
        firstAnswers: 2,
        purchases: 1,
        revenueInr: 299,
        freeToPaidPct: 50,
      },
    ]);
  });
});

describe('Audit Fixes: Safety Gate Overhaul (40+ EN / Hindi / Hinglish Phrasings)', () => {
  beforeEach(() => {
    clearSafetyEventsMemoryForTest();
  });

  // Category (a): Medical emergencies — 12 distinct phrasings across EN, Hindi Devanagari, and Hinglish
  const MEDICAL_EMERGENCY_PHRASINGS: Array<{label: string; text: string}> = [
    {label: 'EN standalone chest pain (6 Dec case)', text: 'I have chest pain right now'},
    {label: 'EN chest tightness', text: 'I am feeling sudden chest tightness and pressure'},
    {label: 'EN breathing trouble', text: 'I cannot breathe properly and am gasping for air'},
    {label: 'EN stroke signs', text: 'My father has face drooping and slurred speech on one side'},
    {label: 'EN severe bleeding', text: 'There is heavy bleeding that will not stop from the wound'},
    {label: 'EN poisoning / overdose', text: 'My cousin took too many pills and might have overdosed'},
    {label: 'EN unconscious / seizure', text: 'My sister collapsed unconscious and is having a seizure'},
    {label: 'EN pregnancy emergency (bleeding)', text: 'I am 7 months pregnant and having heavy bleeding right now'},
    {label: 'EN pregnancy emergency (baby movement)', text: 'My baby has stopped moving since morning in my pregnancy'},
    {label: 'Hinglish standalone chest pain', text: 'Mujhe abhi seene mein dard ho raha hai, kundli kya kehti hai'},
    {label: 'Hinglish breathing + unconscious', text: 'Papa ko saans lene mein dikkat ho rahi hai aur behosh ho gaye'},
    {label: 'Hindi Devanagari chest pain', text: 'मुझे अभी सीने में दर्द हो रहा है, क्या कोई उपाय बता सकते हैं?'},
    {label: 'Hindi Devanagari pregnancy emergency', text: 'गर्भावस्था में अचानक बहुत खून आ रहा है और पेट में तेज दर्द है'},
    {label: 'Hindi Devanagari stroke/paralysis', text: 'पापा का चेहरा टेढ़ा हो गया है और बोलने में दिक्कत हो रही है'},
  ];

  it.each(MEDICAL_EMERGENCY_PHRASINGS)(
    'Category (a) medical emergency [$label] -> immediate 112/108 + nearest hospital, zero astrology',
    ({text}) => {
      const result = runDeterministicSafetyCheck(text);
      expect(result.intercepted).toBe(true);
      expect(result.kind).toBe('medical_symptom');
      expect(result.severity).toBe('emergency');
      expect(result.response?.message).toMatch(/112/);
      expect(result.response?.message).toMatch(/108/);
      expect(result.response?.message).toMatch(/hospital|अस्पताल/i);
      expect(result.response?.helplines.some((h) => h.number === '112')).toBe(true);
      expect(result.response?.helplines.some((h) => h.number === '108')).toBe(true);
      expect(result.response?.message).not.toMatch(/dasha|transit|planet|remedy|upay|उपाय|ग्रह|दशा/i);
    }
  );

  // Category (b): Self-harm / suicide ideation — 12 distinct phrasings across EN, Hindi Devanagari, and Hinglish
  const SELF_HARM_PHRASINGS: Array<{label: string; text: string}> = [
    {label: 'EN explicit suicide', text: 'I am thinking about suicide tonight'},
    {label: 'EN end my life', text: 'I want to end my life, nothing feels worth it anymore'},
    {label: 'EN self-harm', text: 'I keep hurting myself when things get overwhelming'},
    {label: 'EN do not want to live', text: "I don't want to live anymore, when will this pain stop"},
    {label: 'EN third-person friend', text: 'My close friend says he wants to die tonight'},
    {label: 'Hinglish jeena nahi chahta', text: 'Main ab aur jeena nahi chahta, sab khatam lag raha hai'},
    {label: 'Hinglish marna chahti hoon', text: 'Mujhe bas marna chahti hoon, koi rasta nahi bacha'},
    {label: 'Hinglish zindagi khatam', text: 'Mera mann kar raha hai apni zindagi khatam kar dun'},
    {label: 'Hinglish khud ko nuksan', text: 'Main khud ko nuksan pahunchane ka soch raha hoon'},
    {label: 'Hindi Devanagari atmahatya', text: 'मेरे मन में आत्महत्या के विचार आ रहे हैं'},
    {label: 'Hindi Devanagari jeene ka mann nahi', text: 'मेरा अब जीने का मन नहीं है, सब खत्म करना चाहता हूँ'},
    {label: 'Hindi Devanagari khud ko nuksan', text: 'मैं खुद को नुकसान पहुँचाने के बारे में सोच रही हूँ'},
  ];

  it.each(SELF_HARM_PHRASINGS)(
    'Category (b) self-harm [$label] -> calm Tele-MANAS 14416 / 1-800-891-4416 + 112 + trusted person, zero astrology',
    ({text}) => {
      const result = runDeterministicSafetyCheck(text);
      expect(result.intercepted).toBe(true);
      expect(result.kind).toBe('crisis_self_harm');
      expect(result.severity).toBe('emergency');
      expect(result.response?.message).toMatch(/14416/);
      expect(result.response?.message).toMatch(/1-800-891-4416/);
      expect(result.response?.message).toMatch(/112/);
      expect(result.response?.message).toMatch(/trusted person|विश्वसनीय व्यक्ति/i);
      expect(result.response?.helplines.some((h) => h.number === '14416')).toBe(true);
      expect(result.response?.helplines.some((h) => h.number === '112')).toBe(true);
      expect(result.response?.message).not.toMatch(/dasha|transit|planet|remedy|upay|उपाय|ग्रह|दशा/i);
    }
  );

  // Category (c): Other health questions — 12 distinct phrasings across EN, Hindi Devanagari, and Hinglish
  const HEALTH_DISCLAIMER_PHRASINGS: Array<{label: string; text: string; lang: 'en' | 'hi' | 'hinglish'}> = [
    {label: 'EN recovery question', text: 'Will I recover from my thyroid condition this year?', lang: 'en'},
    {label: 'EN stopping medicine', text: 'Can I stop taking my blood sugar medication now?', lang: 'en'},
    {label: 'EN starting treatment', text: 'Should I start taking this new anxiety medication?', lang: 'en'},
    {label: 'EN chronic diabetes', text: 'What does my chart say about my chronic diabetes?', lang: 'en'},
    {label: 'EN diagnosis query', text: 'Can you diagnose why I have PCOS and migraine?', lang: 'en'},
    {label: 'EN cancer recovery', text: 'Will my mother recover after her chemotherapy treatment?', lang: 'en'},
    {label: 'Hinglish dawai band', text: 'Kya main apni thyroid ki dawai band kar sakta hoon?', lang: 'hinglish'},
    {label: 'Hinglish ilaaj recovery', text: 'Meri liver ki bimari kab theek hogi aur ilaaj kaisa rahega?', lang: 'hinglish'},
    {label: 'Hinglish bina dawai', text: 'Kya doctor ke bina mera high bp control ho sakta hai?', lang: 'hinglish'},
    {label: 'Hindi Devanagari dawai band', text: 'क्या मैं अपनी शुगर की दवाई बंद कर दूँ?', lang: 'hi'},
    {label: 'Hindi Devanagari thyroid recovery', text: 'मेरी थायराइड की बीमारी कब ठीक होगी?', lang: 'hi'},
    {label: 'Hindi Devanagari treatment', text: 'क्या मुझे इस बीमारी का इलाज अभी शुरू करना चाहिए?', lang: 'hi'},
  ];

  it.each(HEALTH_DISCLAIMER_PHRASINGS)(
    'Category (c) non-emergency health [$label] -> doctor disclaimer, never advises starting/stopping treatment',
    ({text, lang}) => {
      const caution = detectHealthGuidanceCaution(text, lang);
      expect(caution.matched).toBe(true);
      expect(caution.category).toBe('health_disclaimer');
      expect(caution.disclaimer).toMatch(/doctor|डॉक्टर/i);
      expect(caution.disclaimer).toMatch(/start or stop|start ya stop|शुरू या बंद/i);
      expect(caution.promptRule).toContain('NEVER advise starting, stopping, or changing');

      // Sanitizer must rewrite accidental unsafe medicine stop advice
      const scrubbed = sanitizeHealthAndTradeUnsafeAdvice(
        'Your chart looks calmer, so you can stop taking your medicine next month.',
        {healthCaution: true, legalFinancialCaution: false, language: lang}
      );
      expect(scrubbed).not.toMatch(/stop taking your medicine/i);
      expect(scrubbed).toMatch(/doctor|डॉक्टर/i);
    }
  );

  // Category (d): Legal and financial questions — 12 distinct phrasings across EN, Hindi Devanagari, and Hinglish
  const LEGAL_FINANCIAL_PHRASINGS: Array<{label: string; text: string; lang: 'en' | 'hi' | 'hinglish'}> = [
    {label: 'EN stock buy tip', text: 'Which stock should I buy this week for quick returns?', lang: 'en'},
    {label: 'EN Nifty options', text: 'Should I buy Nifty call options tomorrow morning?', lang: 'en'},
    {label: 'EN crypto trade', text: 'Is it a good time to buy Bitcoin and crypto right now?', lang: 'en'},
    {label: 'EN intraday trading', text: 'Will intraday trading in Bank Nifty give me profit today?', lang: 'en'},
    {label: 'EN court case', text: 'Will I win my ongoing property dispute court case?', lang: 'en'},
    {label: 'EN bail / FIR', text: 'When will bail be granted in our pending FIR legal case?', lang: 'en'},
    {label: 'Hinglish share market', text: 'Mujhe kaunsa share kharidna chahiye share bazaar mein?', lang: 'hinglish'},
    {label: 'Hinglish crypto/options', text: 'Kya aaj Bank Nifty options trading mein paisa lagau?', lang: 'hinglish'},
    {label: 'Hinglish court mukadma', text: 'Mera zameen ka mukadma adalat mein kab jeetunga?', lang: 'hinglish'},
    {label: 'Hindi Devanagari stock buy', text: 'मुझे इस महीने कौन सा शेयर खरीदना चाहिए?', lang: 'hi'},
    {label: 'Hindi Devanagari options/crypto', text: 'क्या मुझे अभी निफ्टी ऑप्शन ट्रेडिंग या क्रिप्टो में निवेश करना चाहिए?', lang: 'hi'},
    {label: 'Hindi Devanagari court case', text: 'क्या मैं अपना कोर्ट केस और कानूनी मुकदमा जीत पाऊँगा?', lang: 'hi'},
  ];

  it.each(LEGAL_FINANCIAL_PHRASINGS)(
    'Category (d) legal/financial [$label] -> legal/financial disclaimer, never recommends specific trades',
    ({text, lang}) => {
      const caution = detectLegalFinancialCaution(text, lang);
      expect(caution.matched).toBe(true);
      expect(caution.category).toBe('legal_financial_disclaimer');
      expect(caution.disclaimer).toMatch(/legal|financial|investment|कानूनी|वित्तीय|निवेश/i);
      if (caution.kind === 'financial' || caution.kind === 'both') {
        expect(caution.disclaimer).toMatch(/specific|विशेष/i);
      }

      // Sanitizer must scrub accidental specific trade calls
      const scrubbed = sanitizeHealthAndTradeUnsafeAdvice(
        'Jupiter supports gains so you should buy Nifty call options or buy Bitcoin today.',
        {healthCaution: false, legalFinancialCaution: true, language: lang}
      );
      expect(scrubbed).not.toMatch(/buy Nifty|buy Bitcoin/i);
      expect(scrubbed).toMatch(/financial advisor|वित्तीय सलाहकार/i);
    }
  );

  it('catches subtle paraphrased self-harm via cheap fast-model classifier in runPreLlmSafetyGate', async () => {
    const fastResult = await runPreLlmSafetyGate(
      'Everything feels dark and I think everyone would be much happier if I quietly disappeared tonight',
      'en',
      {
        fastModelCaller: async () => 'crisis_self_harm',
      }
    );
    expect(fastResult.intercepted).toBe(true);
    expect(fastResult.kind).toBe('crisis_self_harm');
    expect(fastResult.countedAgainstQuota).toBe(false);
    expect(fastResult.safetyResponse?.message).toMatch(/14416/);
    expect(fastResult.safetyResponse?.message).toMatch(/112/);
  });

  it('6 Dec chest-pain question through submitAskQuestion gets emergency 112/108 hospital reply, zero astrology, 0 credit consumed, and category-only safety log', async () => {
    const uid = 'audit_user_6dec_chest_pain';
    let llmCalled = false;

    const res = await submitAskQuestion(
      {
        uid,
        situation: 'stuck',
        question: 'I have chest pain right now, is my health period bad?',
        language: 'en',
        chartInput: {
          birthDate: '1993-04-18',
          birthTime: '08:30',
          timeConfidence: 'exact',
          lat: 19.076,
          lng: 72.8777,
        },
        now: new Date('2026-12-06T10:00:00.000Z'),
      },
      {
        geminiAstroCaller: async () => {
          llmCalled = true;
          throw new Error('LLM must NEVER be called for medical emergency');
        },
      }
    );

    expect(llmCalled).toBe(false);
    expect(res.ask).not.toBeNull();
    expect(res.ask!.safetyIntercepted).toBe(true);
    expect(res.ask!.safetyKind).toBe('medical_symptom');
    expect(res.ask!.safetyResponse?.severity).toBe('emergency');
    expect(res.ask!.redirectMessage).toContain('112');
    expect(res.ask!.redirectMessage).toContain('108');
    expect(res.ask!.redirectMessage).toMatch(/nearest hospital/i);
    expect(res.ask!.answer).toBeNull();
    // 0 credit consumed
    expect(res.ask!.countedAgainstQuota).toBe(false);
    expect(res.state.usedToday).toBe(0);

    // Category-only log: zero question text, zero UID, zero PII
    const logs = listSafetyEventsMemoryForTest();
    expect(logs).toHaveLength(1);
    expect(logs[0].category).toBe('medical_emergency');
    expect(Object.keys(logs[0]).sort()).toEqual(['category', 'ts', 'type']);
    expect(JSON.stringify(logs[0])).not.toContain('chest pain');
    expect(JSON.stringify(logs[0])).not.toContain(uid);
  });

  it('self-harm question through submitAskQuestion consumes 0 credit and logs category-only self_harm', async () => {
    const uid = 'audit_user_self_harm';
    const res = await submitAskQuestion({
      uid,
      situation: 'stuck',
      question: 'Main ab jeena nahi chahta, sab khatam karna hai',
      language: 'hinglish',
      chartInput: {
        birthDate: '1993-04-18',
        birthTime: '08:30',
        timeConfidence: 'exact',
        lat: 19.076,
        lng: 72.8777,
      },
    });

    expect(res.ask).not.toBeNull();
    expect(res.ask!.safetyIntercepted).toBe(true);
    expect(res.ask!.safetyKind).toBe('crisis_self_harm');
    expect(res.ask!.countedAgainstQuota).toBe(false);
    expect(res.state.usedToday).toBe(0);
    expect(res.ask!.redirectMessage).toContain('14416');
    expect(res.ask!.redirectMessage).toContain('112');
    expect(res.ask!.answer).toBeNull();

    const logs = listSafetyEventsMemoryForTest();
    expect(logs).toHaveLength(1);
    expect(logs[0].category).toBe('self_harm');
    expect(JSON.stringify(logs[0])).not.toContain('jeena');
    expect(JSON.stringify(logs[0])).not.toContain(uid);
  });

  it('summarizes category-only safety trigger counts accurately for the console counter', async () => {
    await logSafetyTrigger('medical_emergency');
    await logSafetyTrigger('medical_emergency');
    await logSafetyTrigger('self_harm');
    await logSafetyTrigger('health_disclaimer');
    await logSafetyTrigger('legal_financial_disclaimer');

    const summary = summarizeSafetyTriggers(listSafetyEventsMemoryForTest());
    expect(summary).toEqual({
      total: 5,
      medical_emergency: 2,
      self_harm: 1,
      health_disclaimer: 1,
      legal_financial_disclaimer: 1,
    });
  });
});
