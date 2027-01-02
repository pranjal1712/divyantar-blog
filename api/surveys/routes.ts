import {Router} from 'express';
import {
  detectDeviceType,
  detectInAppBrowserFromUserAgent,
  isBotOrAutomatedTraffic,
  normalizeInAppBrowserSignature,
} from '../../config/sourceAttribution.ts';
import type {AnalyticsEventName} from '../../src/types/insights.ts';
import {extractRequestAttribution} from '../auth/attributionServer.ts';
import {verifyBearerToken} from '../firebaseAdmin.ts';
import {
  getSurveyEligibility,
  recordFunnelEvent,
  snoozeExitSurvey,
  submitExitSurvey,
} from './service.ts';

export function createSurveysRouter(): Router {
  const router = Router();

  /**
   * GET /api/surveys/eligibility
   * Checks whether the authenticated tester should be prompted with the exit survey
   * (on Day 3 OR after 5 asks, not yet submitted, and not snoozed within the last 7 days).
   */
  router.get('/surveys/eligibility', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const signupIso = typeof req.query.signupAt === 'string' ? req.query.signupAt : null;
    try {
      const eligibility = await getSurveyEligibility(decoded.uid, signupIso);
      res.json(eligibility);
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Unable to check survey eligibility.'});
    }
  });

  /**
   * POST /api/surveys/snooze
   * Persists a 7-day snooze server-side when the user taps "Later".
   */
  router.post('/surveys/snooze', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    try {
      const snooze = await snoozeExitSurvey(decoded.uid);
      res.json({ok: true, ...snooze});
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Unable to snooze survey.'});
    }
  });

  /**
   * POST /api/surveys
   * Submits the 2-tap exit survey (NPS 0-10 + optional one-line comment; legacy fields still accepted).
   */
  router.post('/surveys', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    try {
      const triggerReason =
        body.triggerReason === 'day_3' || body.triggerReason === 'five_asks'
          ? body.triggerReason
          : 'manual';
      const survey = await submitExitSurvey({
        uid: decoded.uid,
        nps: Number(body.nps),
        decisionUsefulness:
          body.decisionUsefulness !== undefined && body.decisionUsefulness !== null
            ? Number(body.decisionUsefulness)
            : undefined,
        wouldPay499:
          body.wouldPay499 === 'yes' || body.wouldPay499 === 'maybe' || body.wouldPay499 === 'no'
            ? body.wouldPay499
            : undefined,
        comment: typeof body.comment === 'string' ? body.comment : undefined,
        mostAccurate: typeof body.mostAccurate === 'string' ? body.mostAccurate : '',
        whatFeltOff: typeof body.whatFeltOff === 'string' ? body.whatFeltOff : '',
        whatsMissing: typeof body.whatsMissing === 'string' ? body.whatsMissing : '',
        triggerReason,
      });
      res.json({ok: true, survey});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Unable to save survey.'});
    }
  });

  /**
   * POST /api/analytics/event
   * Records zero-PII funnel events (link_opened, report_viewed) and zero-PII client failure
   * diagnostics (onboarding_save_failed, client_error with errorCode) for /console/insights.
   */
  router.post('/analytics/event', async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const event = body.event;
    const ALLOWED_ANALYTICS_EVENTS = new Set([
      'page_visit',
      'link_opened',
      'first_reading_shown',
      'report_viewed',
      'onboarding_save_failed',
      'client_error',
      'otp_sent',
      'otp_verified',
      'paywall_view',
      'checkout_started',
      'payment_succeeded',
      'payment_failed',
      'ask_submitted',
      'ask_failed',
      'hero_view',
      'hero_input_focus',
      'chip_tap',
      'hero_submit',
      'birth_details_done',
      'first_answer_shown',
      'call_whatsapp_handoff_click',
      'booking_view',
      'details_done',
      'checkout_open',
      'payment_success',
      'pre_booking_whatsapp',
      'post_booking_whatsapp',
    ]);
    if (typeof event !== 'string' || !ALLOWED_ANALYTICS_EVENTS.has(event)) {
      res.status(400).json({error: 'Unsupported analytics event.'});
      return;
    }
    const visitorKey =
      typeof body.visitorKey === 'string' && body.visitorKey.trim()
        ? body.visitorKey.trim()
        : 'anon';
    const rawLandingPath =
      typeof body.landingPath === 'string' ? body.landingPath.split('?')[0].split('#')[0].trim() : '';
    const landingPath = rawLandingPath
      ? (() => {
          const cleaned = rawLandingPath
            .replace(/\/{2,}/g, '/')
            .replace(/[^a-zA-Z0-9/_-]/g, '')
            .replace(/\/+$/, '');
          if (!cleaned) return '/';
          return (cleaned.startsWith('/') ? cleaned : `/${cleaned}`).slice(0, 100);
        })()
      : null;
    const rawReferrerDomain =
      typeof body.referrerDomain === 'string' ? body.referrerDomain.trim() : '';
    const referrerDomain = rawReferrerDomain
      ? (() => {
          let host = rawReferrerDomain.toLowerCase();
          if (/^https?:\/\//i.test(host)) {
            try {
              host = new URL(host).hostname.toLowerCase();
            } catch {
              host = host.replace(/^https?:\/\//i, '').split(/[/?#]/)[0] || '';
            }
          } else {
            host = host.split(/[/?#]/)[0] || '';
          }
          host = host.replace(/^www\./, '').replace(/[^a-z0-9.-]/g, '').slice(0, 80);
          return host || 'direct';
        })()
      : null;
    const errorCode =
      typeof body.errorCode === 'string' && body.errorCode.trim()
        ? body.errorCode
            .trim()
            .replace(/[^a-zA-Z0-9_.:/-]/g, '_')
            .slice(0, 64)
        : null;
    const screen =
      typeof body.screen === 'string' && body.screen.trim()
        ? body.screen
            .trim()
            .replace(/[^a-zA-Z0-9_-]/g, '')
            .slice(0, 40)
        : null;
    const httpStatus =
      typeof body.httpStatus === 'number' &&
      Number.isInteger(body.httpStatus) &&
      body.httpStatus >= 100 &&
      body.httpStatus <= 599
        ? body.httpStatus
        : null;
    const timeToFirstReadingMs =
      typeof body.timeToFirstReadingMs === 'number' &&
      Number.isFinite(body.timeToFirstReadingMs) &&
      body.timeToFirstReadingMs >= 0
        ? Math.min(3_600_000, Math.round(body.timeToFirstReadingMs))
        : null;
    const sanitizeAttrToken = (raw: unknown, maxLen: number): string | null => {
      if (typeof raw !== 'string') return null;
      const trimmed = raw.trim();
      if (!trimmed) return null;
      if (/\S+@\S+\.\S+/.test(trimmed) || /\+?\d[\d\s-]{8,}/.test(trimmed)) return null;
      const clean = trimmed.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, maxLen);
      return clean || null;
    };
    const fbclid = sanitizeAttrToken(body.fbclid, 120);
    const gclid = sanitizeAttrToken(body.gclid, 120);
    const utmSource = sanitizeAttrToken(body.utmSource ?? body.utm_source, 80);
    const utmMedium = sanitizeAttrToken(body.utmMedium ?? body.utm_medium, 80);
    const utmCampaign = sanitizeAttrToken(body.utmCampaign ?? body.utm_campaign, 100);
    const utmContent = sanitizeAttrToken(body.utmContent ?? body.utm_content, 100);
    const utmTerm = sanitizeAttrToken(body.utmTerm ?? body.utm_term, 100);
    const uaHeader = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
    const secChUaMobile =
      typeof req.headers['sec-ch-ua-mobile'] === 'string'
        ? req.headers['sec-ch-ua-mobile']
        : null;
    if (isBotOrAutomatedTraffic(uaHeader, req.headers)) {
      res.json({ok: true, ignored: 'bot'});
      return;
    }
    const cookieAttr = extractRequestAttribution({
      body: null,
      headers: req.headers,
    }).firstTouch;
    const inAppBrowser =
      normalizeInAppBrowserSignature(body.inAppBrowser ?? body.in_app_browser, uaHeader) ??
      cookieAttr?.inAppBrowser ??
      detectInAppBrowserFromUserAgent(uaHeader) ??
      null;
    const deviceType = detectDeviceType({
      clientDeviceType: body.deviceType,
      userAgent: uaHeader,
      secChUaMobile,
    });
    const decoded = await verifyBearerToken(req.headers.authorization);
    try {
      const record = await recordFunnelEvent({
        event: event as AnalyticsEventName,
        visitorKey,
        uid: decoded?.uid ?? null,
        landingPath: landingPath ?? cookieAttr?.landingPath ?? null,
        referrerDomain: referrerDomain ?? cookieAttr?.referrerDomain ?? null,
        fbclid: fbclid ?? cookieAttr?.fbclid ?? null,
        gclid: gclid ?? cookieAttr?.gclid ?? null,
        utmSource: utmSource ?? cookieAttr?.utmSource ?? null,
        utmMedium: utmMedium ?? cookieAttr?.utmMedium ?? null,
        utmCampaign: utmCampaign ?? cookieAttr?.utmCampaign ?? null,
        utmContent: utmContent ?? cookieAttr?.utmContent ?? null,
        utmTerm: utmTerm ?? cookieAttr?.utmTerm ?? null,
        inAppBrowser,
        deviceType,
        errorCode,
        screen,
        httpStatus,
        timeToFirstReadingMs,
      });
      res.json({ok: true, id: record.id});
    } catch {
      res.json({ok: true});
    }
  });

  return router;
}
