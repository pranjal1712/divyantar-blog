import {Router} from 'express';
import {z} from 'zod';
import {resolveUserBillingContext} from '../config/launchFlags.ts';
import {
  getDecodedTokenPhone,
  isAdminToken,
  verifyBearerToken,
} from '../firebaseAdmin.ts';
import {
  getPricingConfigForUser,
  recordPricingEvent,
  unlockPlanSimulated,
} from './service.ts';

const placementSchema = z.enum(['ask_quota_3', 'disha_week_2', 'detailed_report', 'guide_call']);
const planKeySchema = z.enum(['disha_plus', 'guide_plan', 'guide_call']);
const eventSchema = z.enum(['paywall_view', 'plan_selected', 'unlock_click', 'dismiss']);
const pillarSchema = z.enum(['dharma', 'artha', 'kama', 'moksha', 'swasthya']).nullable().optional();

const pricingEventPayloadSchema = z.object({
  event: eventSchema,
  placement: placementSchema,
  planKey: planKeySchema,
  priceVariant: z.string().trim().max(24).optional(),
  priceInr: z.number().min(0).max(100000).optional(),
  cohort: z.string().trim().max(60).optional(),
  pillar: pillarSchema,
  timeToDecisionMs: z.number().min(0).max(3_600_000).nullable().optional(),
});

const pricingUnlockPayloadSchema = z.object({
  placement: placementSchema,
  planKey: planKeySchema,
  priceVariant: z.string().trim().max(24).optional(),
  priceInr: z.number().min(0).max(100000).optional(),
  cohort: z.string().trim().max(60).optional(),
  pillar: pillarSchema,
  timeToDecisionMs: z.number().min(0).max(3_600_000).nullable().optional(),
});

export function createPricingRouter(): Router {
  const router = Router();

  /**
   * GET /api/pricing/config
   * Returns config-driven plans from Firestore `pricing` collection (editable in /admin/content)
   * plus the signed-in user's simulated test unlocks. Never charges real money.
   */
  router.get('/pricing/config', async (req, res) => {
    try {
      const decoded = await verifyBearerToken(req.headers.authorization);
      const cohort = typeof req.query.cohort === 'string' ? req.query.cohort : undefined;
      const variant = typeof req.query.variant === 'string' ? req.query.variant : undefined;
      const config = await getPricingConfigForUser({
        uid: decoded?.uid ?? null,
        cohort,
        explicitVariant: variant,
      });
      res.json(config);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load pricing test config.',
      });
    }
  });

  /**
   * POST /api/pricing/event
   * Logs paywall_view, plan_selected, unlock_click, or dismiss with cohort, pillar,
   * priceVariant, priceInr, and timeToDecisionMs for Console Insights.
   */
  router.post('/pricing/event', async (req, res) => {
    const parsed = pricingEventPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid pricing event payload.',
      });
      return;
    }
    try {
      const decoded = await verifyBearerToken(req.headers.authorization);
      const result = await recordPricingEvent({
        uid: decoded?.uid ?? null,
        ...parsed.data,
      });
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to record pricing test event.',
      });
    }
  });

  /**
   * POST /api/pricing/unlock
   * Immediately marks a plan unlocked in test mode (no charge, no payment gateway)
   * and logs the unlock_click decision event.
   */
  router.post('/pricing/unlock', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const ctx = resolveUserBillingContext({
      phone: getDecodedTokenPhone(decoded),
      isAdmin: isAdminToken(decoded),
    });
    if (ctx.effectivePaywallMode === 'live' || ctx.useRazorpayCheckout) {
      res.status(403).json({
        error: 'Simulated unlocks are disabled when payment checkout is active.',
        code: 'SIMULATED_UNLOCK_DISABLED_IN_LIVE',
      });
      return;
    }
    const parsed = pricingUnlockPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid unlock payload.',
      });
      return;
    }
    try {
      const result = await unlockPlanSimulated({
        uid: decoded.uid,
        ...parsed.data,
        logEvent: true,
      });
      res.json({
        ok: true,
        simulated: true,
        ...result,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to complete simulated test unlock.',
      });
    }
  });

  return router;
}
