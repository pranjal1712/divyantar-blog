import {Router} from 'express';
import {extractRequestAttribution} from '../auth/attributionServer.ts';
import {getDecodedTokenPhone, verifyBearerToken} from '../firebaseAdmin.ts';
import {isTestingOpenReportEnabled} from '../orders/service.ts';
import {
  changeUserPhoneAdmin,
  computeFirstReading,
  consentSchema,
  getUserProfileAdmin,
  languageSchema,
  saveConsentAdmin,
  saveHomePreferencesAdmin,
  saveLanguageAdmin,
  saveMultiIntakeAdmin,
  saveOnboardingIntakeAdmin,
} from './service.ts';

export function createOnboardingRouter(): Router {
  const router = Router();

  /**
   * GET /api/onboarding/profile
   * Returns the authenticated user's profile via Admin SDK (normalized timestamps).
   */
  router.get('/onboarding/profile', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Please sign in to load your profile.',
      });
      return;
    }

    try {
      const profile = await getUserProfileAdmin(decoded.uid);
      res.json({ok: true, profile});
    } catch (err) {
      res.status(500).json({
        ok: false,
        code: 'PROFILE_READ_FAILED',
        error: err instanceof Error ? err.message : 'Unable to load your profile.',
      });
    }
  });

  /**
   * POST /api/onboarding/consent
   * Records explicit DPDP consent via Admin SDK (never overwrites immutable fields for existing users).
   */
  router.post('/onboarding/consent', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Please sign in with your mobile number first.',
      });
      return;
    }

    const parsed = consentSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues[0]?.message || 'Invalid consent submission.',
      });
      return;
    }

    const tokenPhone = getDecodedTokenPhone(decoded);
    const resolvedPhone = tokenPhone || parsed.data.phone || '';
    if (!resolvedPhone) {
      res.status(400).json({
        ok: false,
        code: 'PHONE_REQUIRED',
        error: 'Verified phone number is missing on your session. Please sign in again.',
      });
      return;
    }

    try {
      const reqAttr = extractRequestAttribution({
        body: req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null,
        headers: req.headers,
      });
      const result = await saveConsentAdmin({
        uid: decoded.uid,
        phoneFromToken: resolvedPhone,
        language: parsed.data.language,
        testingOpenReport: isTestingOpenReportEnabled(),
        firstTouch: reqAttr.firstTouch,
        lastTouch: reqAttr.lastTouch,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        code: 'CONSENT_SAVE_FAILED',
        error: err instanceof Error ? err.message : 'Unable to save consent right now.',
      });
    }
  });

  /**
   * POST /api/onboarding/first-reading
   * Deterministic instant First Reading right after birth details (Moon sign, current life period
   * with end date in plain words, next good timing window this month). Zero LLM latency.
   */
  router.post('/onboarding/first-reading', async (req, res) => {
    try {
      const result = computeFirstReading(req.body ?? {});
      if (!result.ok) {
        res.status(result.statusCode).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        code: 'FIRST_READING_FAILED',
        error: err instanceof Error ? err.message : 'Could not calculate your first reading.',
      });
    }
  });

  /**
   * POST /api/onboarding/intake
   * Saves onboarding profile + deeper intake answers (accepts free-text & past dates)
   * via Firebase Admin SDK with zod validation. Works cleanly for both brand-new users
   * and already-onboarded fixed-code users without hitting client Firestore rule rejections.
   */
  router.post('/onboarding/intake', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Your sign-in session expired. Please sign in again to save your details.',
      });
      return;
    }

    try {
      const reqAttr = extractRequestAttribution({
        body: req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null,
        headers: req.headers,
      });
      const result = await saveOnboardingIntakeAdmin({
        uid: decoded.uid,
        phoneFromToken: getDecodedTokenPhone(decoded),
        input: req.body ?? {},
        markOnboardingCompleted: true,
        firstTouch: reqAttr.firstTouch,
        lastTouch: reqAttr.lastTouch,
      });

      if (!result.ok) {
        res.status(result.statusCode).json(result);
        return;
      }

      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        code: 'ONBOARDING_SAVE_FAILED',
        error: err instanceof Error ? err.message : 'Unable to save your onboarding details.',
      });
    }
  });

  /**
   * POST /api/onboarding/profile
   * Updates an existing user's profile details (Edit profile overlay) via Admin SDK + zod.
   */
  router.post('/onboarding/profile', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Please sign in to save profile changes.',
      });
      return;
    }

    try {
      const result = await saveOnboardingIntakeAdmin({
        uid: decoded.uid,
        phoneFromToken: getDecodedTokenPhone(decoded),
        input: req.body ?? {},
        markOnboardingCompleted: false,
      });

      if (!result.ok) {
        res.status(result.statusCode).json(result);
        return;
      }

      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        code: 'PROFILE_UPDATE_FAILED',
        error: err instanceof Error ? err.message : 'Unable to save profile changes.',
      });
    }
  });

  /**
   * POST /api/onboarding/language
   * Persists the authenticated user's preferred language via Admin SDK.
   */
  router.post('/onboarding/language', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Please sign in to save language preference.',
      });
      return;
    }

    const parsed = languageSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues[0]?.message || 'Unsupported language.',
      });
      return;
    }

    try {
      const result = await saveLanguageAdmin({
        uid: decoded.uid,
        language: parsed.data.language,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        code: 'LANGUAGE_SAVE_FAILED',
        error: err instanceof Error ? err.message : 'Unable to save language preference.',
      });
    }
  });

  /**
   * POST /api/onboarding/change-phone
   * Changes the user's mobile number after verifying OTP (123456 in beta).
   */
  router.post('/onboarding/change-phone', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Please sign in to change your mobile number.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    try {
      const result = await changeUserPhoneAdmin({
        uid: decoded.uid,
        phone: typeof body.phone === 'string' ? body.phone : '',
        code: typeof body.code === 'string' ? body.code : '',
        defaultDialCode:
          typeof body.defaultDialCode === 'string' ? body.defaultDialCode : '+91',
      });
      if (!result.ok) {
        res.status(result.statusCode).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        code: 'PHONE_CHANGE_FAILED',
        error: err instanceof Error ? err.message : 'Unable to change mobile number.',
      });
    }
  });

  /**
   * POST /api/onboarding/home-preferences
   * Persists the selected Home focus tab, coach mark dismissal, and visit timestamps via Admin SDK.
   */
  router.post('/onboarding/home-preferences', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Please sign in to save your home preferences.',
      });
      return;
    }

    try {
      const result = await saveHomePreferencesAdmin({
        uid: decoded.uid,
        input: req.body ?? {},
      });
      if (!result.ok) {
        res.status(result.statusCode).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        code: 'HOME_PREFS_SAVE_FAILED',
        error: err instanceof Error ? err.message : 'Unable to save home preferences.',
      });
    }
  });

  /**
   * POST /api/onboarding/multi-intake
   * Updates multi-select intake arrays (incomeSources, dependents with "Just me" exclusive, biggestWorries).
   */
  router.post('/onboarding/multi-intake', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Please sign in to save your intake details.',
      });
      return;
    }

    try {
      const result = await saveMultiIntakeAdmin({
        uid: decoded.uid,
        input: req.body ?? {},
      });
      if (!result.ok) {
        res.status(result.statusCode).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(500).json({
        ok: false,
        code: 'MULTI_INTAKE_SAVE_FAILED',
        error: err instanceof Error ? err.message : 'Unable to save intake selections.',
      });
    }
  });

  return router;
}
