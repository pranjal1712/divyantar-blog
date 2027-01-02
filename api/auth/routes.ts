import {Router} from 'express';
import firebaseAppletConfig from '../../firebase-applet-config.json' with {type: 'json'};
import {parseAllowedAuthDomains} from '../../config/authDomains.ts';
import {getPublicBaseUrl} from '../config/publicUrl.ts';
import {getAiModelConfig} from '../ai/config.ts';
import {getAvgCostPerQuestionINR, getTodayAskCostSummary} from '../ai/costControl.ts';
import {getLatencySummary, recordLatency} from '../ai/latency.ts';
import {
  ensureAiSelfTestLazy,
  getLastAiSelfTestSnapshot,
  isAiSelfTestFresh,
  triggerAiSelfTestInBackgroundIfStale,
} from '../ai/selfTest.ts';
import {
  getLaunchFlagsSnapshot,
  getPaymentProvider,
  getPaywallMode,
  getRazorpayKeyMode,
  getSmsAllowedCountries,
  isPhoneCountryAllowedForAuthMode,
  isSubscriptionsEnabled,
} from '../config/launchFlags.ts';
import {resolveConsoleActor, verifyConsoleIdToken} from '../console/dataAuth.ts';
import {
  getDecodedTokenPhone,
  grantAdminRoleIfAllowed,
  isAdminToken,
  verifyBearerToken,
} from '../firebaseAdmin.ts';
import {isTestingOpenReportEnabled} from '../orders/service.ts';
import {
  checkPhoneLoginEligibility,
  getStorageHealthSnapshot,
} from '../storageHealth.ts';
import {invalidateServerSessionCachesForUser} from '../console/service.ts';
import {getUserProfileAdmin} from '../onboarding/service.ts';
import {getQaFallbacksCountToday} from '../ask/fallbackMatcher.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {resolveCanonicalUserDocForLogin} from './attributionServer.ts';
import {deriveStablePhoneUid, getAuthMode, performFixedCodeLogin} from './fixedCode.ts';
import {
  checkOtpSendEligibility,
  exchangeFirebasePhoneIdToken,
} from './firebasePhoneService.ts';
import {
  isMsg91Enabled,
  resendMsg91Otp,
  sendMsg91Otp,
  verifyMsg91OtpAndSignIn,
} from './msg91Service.ts';

const APP_VERSION = process.env.npm_package_version || process.env.K_REVISION || '1.0.0';

function resolveHostHeader(req: {
  headers: Record<string, string | string[] | undefined>;
}): string | undefined {
  const fwd = req.headers['x-forwarded-host'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd;
  if (Array.isArray(fwd) && fwd[0]) return fwd[0];
  const host = req.headers.host;
  if (typeof host === 'string' && host.trim()) return host;
  if (Array.isArray(host) && host[0]) return host[0];
  return undefined;
}

function resolveClientIp(req: {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: {remoteAddress?: string};
}): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  if (Array.isArray(xff) && xff[0]) {
    return xff[0].split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

async function isHealthProbeAuthorized(authHeader: string | undefined): Promise<boolean> {
  if (!authHeader || !authHeader.trim()) return false;
  try {
    const consoleDecoded = await verifyConsoleIdToken(authHeader);
    if (consoleDecoded) {
      const actor = await resolveConsoleActor(consoleDecoded);
      if (actor) return true;
    }
  } catch {
    // fall through to bearer admin token check
  }
  try {
    const decoded = await verifyBearerToken(authHeader);
    if (isAdminToken(decoded)) return true;
  } catch {
    // ignore
  }
  return false;
}

export function createAuthAndHealthRouter(): Router {
  const router = Router();

  /**
   * GET /api/health
   * - Default (public uptime check): returns ONLY {ok: true, version}.
   * - Detailed diagnostics (`?probe=1`): strictly admin-only.
   */
  router.get('/health', async (req, res) => {
    const wantProbe = req.query.probe === '1' || req.query.probe === 'true';
    if (!wantProbe) {
      res.json({
        ok: true,
        version: APP_VERSION,
      });
      return;
    }

    const authorized = await isHealthProbeAuthorized(
      typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined
    );
    if (!authorized) {
      res.status(req.headers.authorization ? 403 : 401).json({
        error: 'Admin authentication required for health probe.',
      });
      return;
    }

    const hostHeader = resolveHostHeader(req);
    const force = req.query.fresh === '1' || req.query.fresh === 'true';
    const snapshot = await getStorageHealthSnapshot({force, hostHeader});
    const aiSelfTest = await ensureAiSelfTestLazy({force});
    if (!isAiSelfTestFresh() && process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
      triggerAiSelfTestInBackgroundIfStale();
    }
    const [qaFallbacksToday, avgCostPerQuestionINR] = await Promise.all([
      getQaFallbacksCountToday(),
      getAvgCostPerQuestionINR(100),
    ]);
    res.json({
      ok: true,
      version: APP_VERSION,
      ...snapshot,
      flags: getLaunchFlagsSnapshot(),
      aiModels: {
        ...getAiModelConfig(),
        providerMode: 'gemini-only',
        claudeActive: false,
      },
      aiSelfTest: aiSelfTest ?? getLastAiSelfTestSnapshot(),
      latency: getLatencySummary(),
      avgCostPerQuestionINR,
      askCostToday: getTodayAskCostSummary(),
      qaFallbacksToday,
    });
  });

  /**
   * GET /api/auth/config
   * Returns non-secret auth mode ("fixed_code" | "sms"), paywall mode, payment provider,
   * allowed SMS country codes, and open-report flag.
   * NEVER exposes STATIC_CODE, TESTER_LOGIN_CODE, TESTER_PHONES, or ADMIN_PHONES.
   */
  router.get('/auth/config', (req, res) => {
    const hostHeader = resolveHostHeader(req);
    const allowedAuthDomains = parseAllowedAuthDomains(
      process.env.FIREBASE_AUTH_ALLOWED_DOMAINS || process.env.VITE_FIREBASE_AUTH_ALLOWED_DOMAINS,
      firebaseAppletConfig.authDomain
    );
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      authMode: getAuthMode(undefined, hostHeader),
      testingOpenReport: isTestingOpenReportEnabled(),
      paywallMode: getPaywallMode(),
      paymentProvider: getPaymentProvider(),
      razorpayMode: getRazorpayKeyMode(),
      subscriptionsEnabled: isSubscriptionsEnabled(),
      smsAllowedCountries: getSmsAllowedCountries(),
      allowedAuthDomains,
      msg91Enabled: isMsg91Enabled(),
      publicBaseUrl: getPublicBaseUrl(req) || undefined,
    });
  });

  /**
   * POST /api/auth/otp/check
   * Enforces India-only (per SMS_ALLOWED_COUNTRIES) and OTP send rate limits
   * (max 5/phone/hour, 20/IP/hour). Returns whether to run Firebase Phone OTP
   * or allowlisted reviewer static login (without ever revealing any static code).
   */
  router.post('/auth/otp/check', (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawPhone = typeof body.phone === 'string' ? body.phone : '';
    const result = checkOtpSendEligibility({
      phone: rawPhone,
      clientIp: resolveClientIp(req),
      hostHeader: resolveHostHeader(req),
    });
    if (!result.ok) {
      if (result.retryAfterSec) {
        res.setHeader('Retry-After', String(result.retryAfterSec));
      }
      res.status(result.statusCode).json({
        ok: false,
        code: result.code,
        error: result.error,
        ...(result.retryAfterSec ? {retryAfterSec: result.retryAfterSec} : {}),
      });
      return;
    }
    res.json({
      ok: true,
      flow: result.flow,
      normalizedPhone: result.normalizedPhone,
    });
  });

  /**
   * POST /api/auth/firebase-phone
   * Exchanges a verified Firebase Phone Auth ID token for our canonical session,
   * preserving existing beta user UID & Firestore records by normalized phone number.
   */
  router.post('/auth/firebase-phone', async (req, res) => {
    const t0 = Date.now();
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const idToken = typeof body.idToken === 'string' ? body.idToken : '';
    const visitorKey = typeof body.visitorKey === 'string' ? body.visitorKey : null;
    const result = await exchangeFirebasePhoneIdToken({
      idToken,
      hostHeader: resolveHostHeader(req),
      visitorKey,
      firstTouch: body.firstTouch ?? body.firstTouchAttribution,
      lastTouch: body.lastTouch ?? body.lastTouchAttribution,
      attribution: body.attribution,
      cookieHeader: typeof req.headers.cookie === 'string' ? req.headers.cookie : null,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });
    recordLatency('signin', Date.now() - t0);

    if (!result.ok) {
      res.status(result.statusCode).json({
        ok: false,
        code: result.code,
        error: result.error,
      });
      return;
    }

    res.json({
      ok: true,
      uid: result.uid,
      phone: result.phone,
      normalizedPhone: result.phone,
      preservedExistingUser: result.preservedExistingUser,
      isNewUser: result.isNewUser,
      sessionToken: result.sessionToken,
      ...(result.customToken ? {customToken: result.customToken} : {}),
      isAdmin: result.isAdmin,
      isGuide: result.isGuide,
      testingOpenReport: isTestingOpenReportEnabled(),
    });
  });

  /**
   * POST /api/auth/msg91/send
   * Primary Indian (+91) OTP delivery via MSG91 SendOTP v5 (6 digits, 10-min expiry).
   * Enforces Indian mobile validation, 30s cooldown, hourly/daily phone/IP/device limits,
   * and global daily cap; returns {fallbackToFirebase: true} on MSG91 error/timeout/cap.
   */
  router.post('/auth/msg91/send', async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawPhone = typeof body.phone === 'string' ? body.phone : '';
    const language = typeof body.language === 'string' ? body.language : undefined;
    const headerDeviceId =
      typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'] : undefined;
    const deviceId =
      (typeof body.deviceId === 'string' ? body.deviceId : undefined) ||
      headerDeviceId ||
      (typeof body.visitorKey === 'string' ? body.visitorKey : undefined);

    const result = await sendMsg91Otp({
      phone: rawPhone,
      clientIp: resolveClientIp(req),
      deviceId,
      hostHeader: resolveHostHeader(req),
      language,
    });

    if (!result.ok) {
      if (result.retryAfterSec) {
        res.setHeader('Retry-After', String(result.retryAfterSec));
      }
      res.status(result.statusCode).json({
        ok: false,
        code: result.code,
        error: result.error,
        ...(result.fallbackToFirebase ? {fallbackToFirebase: true} : {}),
        ...(result.fallbackReason ? {fallbackReason: result.fallbackReason} : {}),
        ...(result.retryAfterSec ? {retryAfterSec: result.retryAfterSec} : {}),
        ...(result.normalizedPhone ? {normalizedPhone: result.normalizedPhone} : {}),
      });
      return;
    }

    res.json({
      ok: true,
      flow: result.flow,
      provider: result.provider,
      normalizedPhone: result.normalizedPhone,
      cooldownSec: result.cooldownSec,
    });
  });

  /**
   * POST /api/auth/msg91/resend
   * Resends SMS OTP via MSG91 SendOTP v5 retry (retrytype=text).
   * Enforces 30s cooldown and max 3 resends per number per 15 minutes.
   */
  router.post('/auth/msg91/resend', async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawPhone = typeof body.phone === 'string' ? body.phone : '';
    const language = typeof body.language === 'string' ? body.language : undefined;
    const headerDeviceId =
      typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'] : undefined;
    const deviceId =
      (typeof body.deviceId === 'string' ? body.deviceId : undefined) ||
      headerDeviceId ||
      (typeof body.visitorKey === 'string' ? body.visitorKey : undefined);

    const result = await resendMsg91Otp({
      phone: rawPhone,
      clientIp: resolveClientIp(req),
      deviceId,
      hostHeader: resolveHostHeader(req),
      language,
    });

    if (!result.ok) {
      if (result.retryAfterSec) {
        res.setHeader('Retry-After', String(result.retryAfterSec));
      }
      res.status(result.statusCode).json({
        ok: false,
        code: result.code,
        error: result.error,
        ...(result.fallbackToFirebase ? {fallbackToFirebase: true} : {}),
        ...(result.fallbackReason ? {fallbackReason: result.fallbackReason} : {}),
        ...(result.retryAfterSec ? {retryAfterSec: result.retryAfterSec} : {}),
      });
      return;
    }

    res.json({
      ok: true,
      provider: result.provider,
      normalizedPhone: result.normalizedPhone,
      cooldownSec: result.cooldownSec,
    });
  });

  /**
   * POST /api/auth/msg91/verify
   * Verifies the 6-digit OTP via MSG91, resolves the person's existing canonical Firebase UID
   * (zero duplicate accounts), persists first-touch/last-touch attribution, and returns a
   * Firebase custom token + signed session token.
   */
  router.post('/auth/msg91/verify', async (req, res) => {
    const t0 = Date.now();
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawPhone = typeof body.phone === 'string' ? body.phone : '';
    const rawOtp = typeof body.otp === 'string' ? body.otp : typeof body.code === 'string' ? body.code : '';
    const language = typeof body.language === 'string' ? body.language : undefined;
    const visitorKey = typeof body.visitorKey === 'string' ? body.visitorKey : null;

    const result = await verifyMsg91OtpAndSignIn({
      phone: rawPhone,
      otp: rawOtp,
      hostHeader: resolveHostHeader(req),
      language,
      visitorKey,
      firstTouch: body.firstTouch ?? body.firstTouchAttribution,
      lastTouch: body.lastTouch ?? body.lastTouchAttribution,
      attribution: body.attribution,
      cookieHeader: typeof req.headers.cookie === 'string' ? req.headers.cookie : null,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });

    recordLatency('signin', Date.now() - t0);

    if (!result.ok) {
      if (result.retryAfterSec) {
        res.setHeader('Retry-After', String(result.retryAfterSec));
      }
      res.status(result.statusCode).json({
        ok: false,
        code: result.code,
        error: result.error,
        ...(result.retryAfterSec ? {retryAfterSec: result.retryAfterSec} : {}),
        ...(typeof result.attemptsRemaining === 'number'
          ? {attemptsRemaining: result.attemptsRemaining}
          : {}),
      });
      return;
    }

    res.json({
      ok: true,
      uid: result.uid,
      phone: result.phone,
      normalizedPhone: result.normalizedPhone,
      preservedExistingUser: result.preservedExistingUser,
      isNewUser: result.isNewUser,
      sessionToken: result.sessionToken,
      ...(result.customToken ? {customToken: result.customToken} : {}),
      sessionMode: result.sessionMode,
      isAdmin: result.isAdmin,
      isGuide: result.isGuide,
      provider: result.provider,
      testingOpenReport: isTestingOpenReportEnabled(),
    });
  });

  /**
   * POST /api/auth/fixed-code-login
   * Beta static access code login (default AUTH_MODE="static" / "fixed_code").
   * Verifies any valid phone + 6-digit beta access code (STATIC_CODE, default 123456)
   * with 5-attempt lockout + IP/phone rate limiting and returns a Firebase custom token.
   */
  router.post('/auth/fixed-code-login', async (req, res) => {
    const t0 = Date.now();
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawPhone = typeof body.phone === 'string' ? body.phone : '';
    const rawCode = typeof body.code === 'string' ? body.code : '';
    const hostHeader = resolveHostHeader(req);
    const clientIp = resolveClientIp(req);

    const visitorKey = typeof body.visitorKey === 'string' ? body.visitorKey : null;
    const result = await performFixedCodeLogin({
      phone: rawPhone,
      code: rawCode,
      clientIp,
      hostHeader,
      visitorKey,
      firstTouch: body.firstTouch ?? body.firstTouchAttribution,
      lastTouch: body.lastTouch ?? body.lastTouchAttribution,
      attribution: body.attribution,
      cookieHeader: typeof req.headers.cookie === 'string' ? req.headers.cookie : null,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });

    recordLatency('signin', Date.now() - t0);

    if (!result.ok) {
      if (result.retryAfterSec) {
        res.setHeader('Retry-After', String(result.retryAfterSec));
      }
      res.status(result.statusCode).json({
        ok: false,
        code: result.code,
        error: result.error,
        ...(result.retryAfterSec ? {retryAfterSec: result.retryAfterSec} : {}),
      });
      return;
    }

    res.json({
      ok: true,
      ...(result.customToken ? {customToken: result.customToken} : {}),
      ...(result.sessionToken ? {sessionToken: result.sessionToken} : {}),
      sessionMode: result.sessionMode,
      uid: result.uid,
      normalizedPhone: result.normalizedPhone,
      isNewUser: result.isNewUser,
      isAdmin: result.isAdmin,
      isGuide: result.isGuide,
      testingOpenReport: isTestingOpenReportEnabled(),
    });
  });

  /**
   * POST /api/auth/check-phone
   * Validates phone format, blocks shared test number +919999999999 on published hosts
   * unless listed in ADMIN_PHONES, and enforces SMS_ALLOWED_COUNTRIES in SMS mode.
   */
  router.post('/auth/check-phone', async (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawPhone = typeof body.phone === 'string' ? body.phone : '';
    const hostHeader = resolveHostHeader(req);
    const check = checkPhoneLoginEligibility({
      phone: rawPhone,
      hostHeader,
    });

    if (!check.allowed || !check.normalizedPhone) {
      res.status(check.code === 'shared_test_number_blocked' ? 403 : 400).json({
        allowed: false,
        code: check.code,
        error: check.reason,
        testingOpenReport: isTestingOpenReportEnabled(),
      });
      return;
    }

    const activeAuthMode = getAuthMode(undefined, hostHeader);
    if (
      activeAuthMode === 'sms' &&
      !isPhoneCountryAllowedForAuthMode(check.normalizedPhone, 'sms')
    ) {
      const allowedList = getSmsAllowedCountries().join(', ');
      res.status(400).json({
        allowed: false,
        code: 'country_not_allowed',
        error: `SMS sign-in is currently available only for ${allowedList} numbers.`,
        testingOpenReport: isTestingOpenReportEnabled(),
      });
      return;
    }

    let accountExists = false;
    try {
      const derivedUid = deriveStablePhoneUid(check.normalizedPhone);
      const resolved = await resolveCanonicalUserDocForLogin(getAdminDb(), {
        normalizedPhone: check.normalizedPhone,
        stableUid: derivedUid,
      });
      if (resolved.preservedExistingUser && resolved.existingData) {
        accountExists = Boolean(
          resolved.existingData.onboardingCompleted || resolved.existingData.createdAt
        );
      } else {
        const existing = await getUserProfileAdmin(derivedUid);
        accountExists = Boolean(existing && (existing.onboardingCompleted || existing.createdAt));
      }
    } catch {
      accountExists = false;
    }

    res.json({
      allowed: true,
      normalizedPhone: check.normalizedPhone,
      accountExists,
      testingOpenReport: isTestingOpenReportEnabled(),
    });
  });

  /**
   * POST /api/auth/signout-cleanup
   * Invalidates server-side in-memory caches keyed by uid/phone on sign-out.
   */
  router.post('/auth/signout-cleanup', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.json({ok: true});
      return;
    }
    await invalidateServerSessionCachesForUser(decoded.uid, getDecodedTokenPhone(decoded));
    res.json({ok: true});
  });

  /**
   * POST /api/auth/sync-role
   * Called after Firebase sign-in (SMS OTP or fixed-code custom token).
   */
  router.post('/auth/sync-role', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const hostHeader = resolveHostHeader(req);
    const tokenPhone = getDecodedTokenPhone(decoded);
    if (tokenPhone) {
      const check = checkPhoneLoginEligibility({
        phone: tokenPhone,
        hostHeader,
      });
      if (!check.allowed) {
        res.status(403).json({
          error: check.reason,
          code: check.code,
          blocked: true,
        });
        return;
      }
    }

    const sync = await grantAdminRoleIfAllowed(decoded);
    res.json({
      ok: true,
      ...sync,
      phone: tokenPhone,
      testingOpenReport: isTestingOpenReportEnabled(),
    });
  });

  return router;
}

export const createAuthRouter = createAuthAndHealthRouter;
