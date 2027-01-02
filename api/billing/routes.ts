import {Router, type Request} from 'express';
import {z} from 'zod';
import type {BillingItemKey} from '../../src/types/v2BuildB.ts';
import {resolveUserBillingContext} from '../config/launchFlags.ts';
import {resolveConsoleActor, verifyConsoleIdToken} from '../console/dataAuth.ts';
import {
  getDecodedTokenPhone,
  isAdminToken,
  verifyBearerToken,
} from '../firebaseAdmin.ts';
import {createRateLimitMiddleware} from '../middleware/rateLimit.ts';
import {recordAnalyticsEvent} from '../surveys/service.ts';
import {
  RazorpayHttpError,
  createRazorpayOrderForUser,
  getUserPurchaseById,
  listUserPurchases,
  processRazorpayWebhook,
  runRazorpaySelfTest,
  verifyRazorpayPaymentForUser,
} from './razorpayService.ts';
import {
  cancelRazorpaySubscriptionForUser,
  createRazorpaySubscriptionForUser,
  getUserCurrentSubscription,
  updateFamilySubscriptionAddonForUser,
  verifyRazorpaySubscriptionForUser,
} from './razorpaySubscriptions.ts';
import {
  getBillingCatalogForUser,
  purchaseBillingItemSimulated,
} from './service.ts';

const billingItemKeySchema = z.enum([
  'pack_1',
  'pack_3',
  'pack_10',
  'sub_plus',
  'sub_family',
  'addon_extra_member',
  'report_yearly',
  'report_couple',
  'session_astrologer',
]);

const orderAttributionSchema = z
  .object({
    landingPath: z.string().trim().max(160).optional(),
    referrerDomain: z.string().trim().max(120).optional(),
    fbclid: z.string().trim().max(140).optional(),
    utmSource: z.string().trim().max(100).optional(),
    utmMedium: z.string().trim().max(100).optional(),
    utmCampaign: z.string().trim().max(120).optional(),
    utmContent: z.string().trim().max(120).optional(),
  })
  .optional();

const callBirthDetailsSchema = z.object({
  name: z.string().trim().min(2).max(80),
  dob: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  tob: z.string().trim().max(32).optional().default(''),
  timeUnknown: z.boolean().optional().default(false),
  pob: z.string().trim().min(2).max(120),
  gender: z.enum(['female', 'male', 'non_binary', 'prefer_not_to_say', '']).optional(),
});

const callBookingDraftSchema = z
  .object({
    windows: z
      .array(
        z.object({
          date: z.string().trim().min(8).max(20),
          slot: z.enum(['Morning', 'Afternoon', 'Evening']),
        })
      )
      .min(2)
      .max(3),
    language: z.enum(['English', 'Hindi', 'Hinglish', 'Marathi']),
    question: z.string().trim().min(3).max(300),
    topic: z.string().trim().max(60).nullable().optional(),
    birthDetails: callBirthDetailsSchema,
    userName: z.string().trim().max(80).optional(),
    packId: z.string().trim().max(80).nullable().optional(),
  })
  .optional();

const razorpayOrderBodySchema = z.object({
  productId: z.string().trim().min(1).max(60),
  personId: z.string().trim().max(80).optional(),
  partnerId: z.string().trim().max(80).optional(),
  callBookingDraft: callBookingDraftSchema,
  attribution: orderAttributionSchema,
});

const razorpayVerifyBodySchema = z.object({
  razorpay_order_id: z.string().trim().min(1).max(120),
  razorpay_payment_id: z.string().trim().min(1).max(120),
  razorpay_signature: z.string().trim().min(1).max(256),
});

const razorpaySubscriptionCreateBodySchema = z.object({
  planKey: z.enum(['PLUS', 'FAMILY']),
  extraMembers: z.number().int().min(0).max(3).optional(),
  attribution: orderAttributionSchema,
});

const razorpaySubscriptionVerifyBodySchema = z.object({
  razorpay_subscription_id: z.string().trim().min(1).max(120),
  razorpay_payment_id: z.string().trim().min(1).max(120),
  razorpay_signature: z.string().trim().min(1).max(256),
});

const razorpaySubscriptionCancelBodySchema = z.object({
  subscriptionDocId: z.string().trim().min(1).max(120).optional(),
});

const razorpaySubscriptionAddonBodySchema = z.object({
  extraMembers: z.number().int().min(1).max(3),
});

async function isBillingAdminAuthorized(authHeader: string | undefined): Promise<boolean> {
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

export function createBillingRouter(): Router {
  const router = Router();
  const billingRateLimit = createRateLimitMiddleware('billing');

  /**
   * GET /api/billing/razorpay/selftest (Admin-only)
   * Probes Razorpay GET /v1/orders?count=1 using configured server credentials
   * and returns strictly non-secret diagnostics.
   */
  router.get('/billing/razorpay/selftest', async (req, res) => {
    const authHeader =
      typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
    if (!authHeader || !authHeader.trim()) {
      res.status(401).json({error: 'Admin authentication required.'});
      return;
    }
    const authorized = await isBillingAdminAuthorized(authHeader);
    if (!authorized) {
      res.status(403).json({error: 'Admin access required.'});
      return;
    }
    try {
      const result = await runRazorpaySelfTest();
      res.json(result);
    } catch {
      res.status(500).json({error: 'Unable to run Razorpay self-test right now.'});
    }
  });

  router.get('/billing/catalog', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    try {
      const decodedPhone = getDecodedTokenPhone(decoded);
      const ctx = resolveUserBillingContext({
        phone: decodedPhone,
        isAdmin: isAdminToken(decoded),
      });
      const catalog = await getBillingCatalogForUser(decoded.uid, new Date(), decodedPhone);
      const subscriptions = ctx.subscriptionsEnabled ? catalog.subscriptions : [];
      const items = [
        ...catalog.packs,
        ...subscriptions,
        ...catalog.reportsAndSessions,
      ];
      res.json({
        ...catalog,
        subscriptions,
        items,
        paywallMode: ctx.effectivePaywallMode,
        paymentProvider: ctx.paymentProvider,
        razorpayMode: ctx.razorpayMode,
        useRazorpayCheckout: ctx.useRazorpayCheckout,
        showTestModeBadge: ctx.showTestModeBadge,
        subscriptionsEnabled: ctx.subscriptionsEnabled,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load plans right now.',
      });
    }
  });

  router.post('/billing/purchase', async (req, res) => {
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
      void recordAnalyticsEvent({
        event: 'payment_failed',
        visitorKey: decoded.uid,
        uid: decoded.uid,
        screen: 'plans',
        errorCode: 'simulated_blocked_live',
      }).catch(() => {});
      res.status(403).json({
        error:
          ctx.paymentProvider === 'razorpay'
            ? 'Direct simulated unlocks are disabled. Please complete Razorpay checkout.'
            : 'Simulated unlocks are disabled in live mode. Payment checkout is required.',
        code: 'SIMULATED_PURCHASE_DISABLED_IN_LIVE',
      });
      return;
    }
    const parsed = z.object({itemKey: billingItemKeySchema}).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Please choose a valid plan or pack.'});
      return;
    }
    try {
      const result = await purchaseBillingItemSimulated({
        uid: decoded.uid,
        itemKey: parsed.data.itemKey as BillingItemKey,
      });
      void recordAnalyticsEvent({
        event: 'payment_succeeded',
        visitorKey: decoded.uid,
        uid: decoded.uid,
        screen: parsed.data.itemKey,
      }).catch(() => {});
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to activate plan.';
      void recordAnalyticsEvent({
        event: 'payment_failed',
        visitorKey: decoded.uid,
        uid: decoded.uid,
        screen: parsed.data.itemKey,
        errorCode: 'billing_purchase_failed',
      }).catch(() => {});
      res.status(400).json({error: msg});
    }
  });

  /**
   * POST /api/billing/razorpay/order
   * Server-authoritative one-time Razorpay order creation.
   * Client sends ONLY productId (plus optional personId/partnerId) — amount is strictly looked up on server.
   */
  router.post('/billing/razorpay/order', billingRateLimit, async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const parsed = razorpayOrderBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Please select a valid item to purchase.'});
      return;
    }
    try {
      const result = await createRazorpayOrderForUser({
        uid: decoded.uid,
        phone: getDecodedTokenPhone(decoded),
        isAdmin: isAdminToken(decoded),
        productId: parsed.data.productId,
        personId: parsed.data.personId,
        partnerId: parsed.data.partnerId,
        callBookingDraft: parsed.data.callBookingDraft,
        attribution: parsed.data.attribution,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof RazorpayHttpError) {
        res.status(err.statusCode).json({error: err.message, code: err.code});
        return;
      }
      res.status(500).json({
        error: 'Unable to start payment right now. Please try again.',
      });
    }
  });

  /**
   * POST /api/billing/razorpay/verify
   * Verifies Razorpay Checkout signature + fetches payment from Razorpay REST API + grants entitlement atomically.
   */
  router.post('/billing/razorpay/verify', billingRateLimit, async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const parsed = razorpayVerifyBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Missing payment verification details.'});
      return;
    }
    try {
      const result = await verifyRazorpayPaymentForUser({
        uid: decoded.uid,
        razorpay_order_id: parsed.data.razorpay_order_id,
        razorpay_payment_id: parsed.data.razorpay_payment_id,
        razorpay_signature: parsed.data.razorpay_signature,
        clientUserAgent:
          typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      });
      void recordAnalyticsEvent({
        event: 'payment_succeeded',
        visitorKey: decoded.uid,
        uid: decoded.uid,
        screen: result.purchase.productId,
        landingPath: result.purchase.attribution?.landingPath ?? null,
        referrerDomain: result.purchase.attribution?.referrerDomain ?? null,
        fbclid: result.purchase.attribution?.fbclid ?? null,
        utmSource: result.purchase.attribution?.utmSource ?? null,
        utmMedium: result.purchase.attribution?.utmMedium ?? null,
        utmCampaign: result.purchase.attribution?.utmCampaign ?? null,
        utmContent: result.purchase.attribution?.utmContent ?? null,
      }).catch(() => {});
      res.json(result);
    } catch (err) {
      void recordAnalyticsEvent({
        event: 'payment_failed',
        visitorKey: decoded.uid,
        uid: decoded.uid,
        screen: 'razorpay_verify',
        errorCode: err instanceof RazorpayHttpError ? err.code : 'verify_error',
      }).catch(() => {});
      if (err instanceof RazorpayHttpError) {
        res.status(err.statusCode).json({error: err.message, code: err.code});
        return;
      }
      res.status(500).json({
        error: 'Unable to verify payment right now.',
      });
    }
  });

  /**
   * GET /api/billing/subscription
   * Returns the authenticated user's active/latest subscription and expiry-synced billing state.
   */
  router.get('/billing/subscription', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    try {
      const result = await getUserCurrentSubscription(decoded.uid);
      res.json(result);
    } catch {
      res.status(500).json({error: 'Unable to load subscription details right now.'});
    }
  });

  /**
   * POST /api/billing/razorpay/subscription
   * Creates a Razorpay Subscription with anniversary billing (NEVER sets start_at).
   */
  router.post('/billing/razorpay/subscription', billingRateLimit, async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const parsed = razorpaySubscriptionCreateBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({error: 'Please select a valid subscription plan.'});
      return;
    }
    try {
      const created = await createRazorpaySubscriptionForUser({
        uid: decoded.uid,
        phone: getDecodedTokenPhone(decoded),
        isAdmin: isAdminToken(decoded),
        planKey: parsed.data.planKey,
        extraMembers: parsed.data.extraMembers ?? 0,
        attribution: parsed.data.attribution,
      });
      res.json(created);
    } catch (err) {
      if (err instanceof RazorpayHttpError) {
        res.status(err.statusCode).json({error: err.message, code: err.code});
        return;
      }
      res.status(500).json({
        error: 'Unable to start subscription right now. Please try again.',
      });
    }
  });

  /**
   * POST /api/billing/razorpay/subscription/verify
   * Verifies Razorpay subscription checkout callback signature + activates benefits idempotently.
   */
  router.post('/billing/razorpay/subscription/verify', billingRateLimit, async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const parsed = razorpaySubscriptionVerifyBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({error: 'Missing subscription verification details.'});
      return;
    }
    try {
      const verified = await verifyRazorpaySubscriptionForUser({
        uid: decoded.uid,
        razorpaySubscriptionId: parsed.data.razorpay_subscription_id,
        razorpayPaymentId: parsed.data.razorpay_payment_id,
        razorpaySignature: parsed.data.razorpay_signature,
        clientUserAgent:
          typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      });
      void recordAnalyticsEvent({
        event: 'payment_succeeded',
        visitorKey: decoded.uid,
        uid: decoded.uid,
        screen: verified.subscription.planKey === 'FAMILY' ? 'sub_family' : 'sub_plus',
      }).catch(() => {});
      res.json(verified);
    } catch (err) {
      void recordAnalyticsEvent({
        event: 'payment_failed',
        visitorKey: decoded.uid,
        uid: decoded.uid,
        screen: 'razorpay_subscription_verify',
        errorCode: err instanceof RazorpayHttpError ? err.code : 'sub_verify_error',
      }).catch(() => {});
      if (err instanceof RazorpayHttpError) {
        res.status(err.statusCode).json({error: err.message, code: err.code});
        return;
      }
      res.status(500).json({
        error: 'Unable to verify subscription right now.',
      });
    }
  });

  /**
   * POST /api/billing/razorpay/subscription/cancel
   * Cancels the active subscription at the end of the current paid cycle (cancel_at_cycle_end: 1).
   */
  router.post('/billing/razorpay/subscription/cancel', billingRateLimit, async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const parsed = razorpaySubscriptionCancelBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid cancellation request.'});
      return;
    }
    try {
      const cancelled = await cancelRazorpaySubscriptionForUser({
        uid: decoded.uid,
        subscriptionDocId: parsed.data.subscriptionDocId,
      });
      res.json(cancelled);
    } catch (err) {
      if (err instanceof RazorpayHttpError) {
        res.status(err.statusCode).json({error: err.message, code: err.code});
        return;
      }
      res.status(500).json({
        error: 'Unable to cancel subscription right now. Please try again.',
      });
    }
  });

  /**
   * POST /api/billing/razorpay/subscription/addon
   * Adds extra family member slots (+₹99/mo per member, max 3 extra = 6 total) on an active Family plan.
   */
  router.post('/billing/razorpay/subscription/addon', billingRateLimit, async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const parsed = razorpaySubscriptionAddonBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({error: 'Extra family members must be between 1 and 3.'});
      return;
    }
    try {
      const updated = await updateFamilySubscriptionAddonForUser({
        uid: decoded.uid,
        extraMembers: parsed.data.extraMembers,
      });
      res.json(updated);
    } catch (err) {
      if (err instanceof RazorpayHttpError) {
        res.status(err.statusCode).json({error: err.message, code: err.code});
        return;
      }
      res.status(500).json({
        error: 'Unable to add extra family member right now.',
      });
    }
  });

  /**
   * POST /api/billing/razorpay/webhook
   * Unauthenticated Razorpay server-to-server webhook verified via HMAC-SHA256 on raw request body.
   */
  router.post('/billing/razorpay/webhook', async (req, res) => {
    const reqWithRaw = req as Request & {rawBody?: Buffer};
    const rawBody: Buffer | string =
      reqWithRaw.rawBody ??
      (Buffer.isBuffer(req.body)
        ? req.body
        : typeof req.body === 'string'
          ? req.body
          : JSON.stringify(req.body ?? {}));

    const signature = req.header('x-razorpay-signature');
    const eventIdHeader = req.header('x-razorpay-event-id');

    try {
      const result = await processRazorpayWebhook({
        rawBody,
        signature,
        eventIdHeader,
      });
      res.status(200).json(result);
    } catch (err) {
      if (err instanceof RazorpayHttpError) {
        res.status(err.statusCode).json({error: err.message, code: err.code});
        return;
      }
      res.status(500).json({error: 'Webhook processing error.'});
    }
  });

  /**
   * GET /api/billing/purchases
   * Returns authenticated user's purchase history for the You tab.
   */
  router.get('/billing/purchases', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    try {
      const purchases = await listUserPurchases(decoded.uid);
      res.json({purchases});
    } catch {
      res.status(500).json({error: 'Unable to load purchase history right now.'});
    }
  });

  /**
   * GET /api/billing/purchases/:purchaseId
   * Polled by client up to 60s when payment verification is pending webhook confirmation.
   */
  router.get('/billing/purchases/:purchaseId', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    try {
      const purchase = await getUserPurchaseById(decoded.uid, req.params.purchaseId);
      if (!purchase) {
        res.status(404).json({error: 'Purchase not found.'});
        return;
      }
      res.json({purchase});
    } catch {
      res.status(500).json({error: 'Unable to check payment status right now.'});
    }
  });

  return router;
}
