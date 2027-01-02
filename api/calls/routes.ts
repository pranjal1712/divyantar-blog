import {Router, type Request, type Response} from 'express';
import type {CallListFilter} from '../../src/types/ops.ts';
import {
  isAdminToken,
  isGuideOrAdminToken,
  verifyBearerToken,
} from '../firebaseAdmin.ts';
import {
  resolveConsoleActor,
  verifyConsoleIdToken,
  type ConsoleActor,
} from '../console/dataAuth.ts';
import {
  GuideCallEntitlementError,
  GuideCallPaymentRequiredError,
  OwnerOverrideRequiredError,
  UnpaidCallScheduleBlockedError,
  cancelCallRequest,
  completeCallRequest,
  createCallRequest,
  deleteUserCallRequests,
  getCallBookingEligibility,
  getLatestUserCallRequest,
  listCallRequests,
  listUserCallRequests,
  markCallConfirming,
  markCallWhatsappHandoffShown,
  scheduleCallRequest,
} from './service.ts';

const VALID_FILTERS = new Set<CallListFilter>([
  'needs_scheduling',
  'today',
  'upcoming',
  'requested',
  'confirming',
  'scheduled',
  'completed',
  'cancelled',
  'all',
]);

interface CallsConsoleAuthz {
  role: 'owner' | 'astrologer' | 'guide_or_admin';
  isOwner: boolean;
  uid: string;
  email: string;
  actor: ConsoleActor | null;
}

async function authorizeCallsConsole(
  req: Request,
  res: Response
): Promise<CallsConsoleAuthz | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({error: 'Console sign-in required.'});
    return null;
  }

  // 1) Console Google Auth + Firestore admins collection (owner | astrologer)
  const consoleDecoded = await verifyConsoleIdToken(authHeader);
  if (consoleDecoded) {
    const actor = await resolveConsoleActor(consoleDecoded);
    if (actor && (actor.role === 'owner' || actor.role === 'astrologer')) {
      return {
        role: actor.role,
        isOwner: actor.role === 'owner',
        uid: actor.uid,
        email: actor.email,
        actor,
      };
    }
  }

  // 2) Fallback: App admin/guide custom-claim or ADMIN_PHONES bearer token
  const appDecoded = await verifyBearerToken(authHeader);
  if (appDecoded && isGuideOrAdminToken(appDecoded)) {
    const owner = isAdminToken(appDecoded);
    return {
      role: owner ? 'owner' : 'guide_or_admin',
      isOwner: owner,
      uid: appDecoded.uid,
      email: typeof appDecoded.email === 'string' ? appDecoded.email : '',
      actor: null,
    };
  }

  if (!consoleDecoded && !appDecoded) {
    res.status(401).json({error: 'Invalid or expired authentication token.'});
    return null;
  }

  res.status(403).json({error: 'Astrologer, guide, or admin role required.'});
  return null;
}

export function createCallsRouter(): Router {
  const router = Router();

  /**
   * GET /api/calls/latest
   * Authenticated user's latest Astrologer Call request.
   */
  router.get('/calls/latest', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const callRequest = await getLatestUserCallRequest(decoded.uid);
    res.json({callRequest});
  });

  /**
   * GET /api/calls/my
   * Authenticated user's full list of Astrologer Call bookings (for My bookings).
   */
  router.get('/calls/my', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const calls = await listUserCallRequests(decoded.uid);
    res.json({calls});
  });

  /**
   * GET /api/calls/eligibility
   * Returns call booking price, availability, and whether the user holds an unused call entitlement.
   */
  router.get('/calls/eligibility', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const eligibility = await getCallBookingEligibility(decoded.uid);
    res.json(eligibility);
  });

  /**
   * POST /api/calls/request
   * Creates callRequests/{id} via Admin SDK ONLY when backed by either:
   * - a verified paid Razorpay purchase for `session_astrologer`, OR
   * - a valid unused prepaid call entitlement (consumed atomically once).
   * Unpaid callers receive HTTP 402.
   */
  router.post('/calls/request', async (req, res) => {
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
      const result = await createCallRequest({
        uid: decoded.uid,
        packId: typeof body.packId === 'string' ? body.packId : null,
        purchaseId: typeof body.purchaseId === 'string' ? body.purchaseId : null,
        paymentOrderId: typeof body.paymentOrderId === 'string' ? body.paymentOrderId : null,
        userName: typeof body.userName === 'string' ? body.userName : undefined,
        userPhone:
          typeof decoded.phone_number === 'string'
            ? decoded.phone_number
            : typeof body.userPhone === 'string'
              ? body.userPhone
              : undefined,
        birthDetails: body.birthDetails,
        topic: body.topic,
        windows: body.windows,
        language: body.language,
        question: body.question,
      });
      res.json({ok: true, ...result});
    } catch (err) {
      if (err instanceof GuideCallPaymentRequiredError) {
        res.status(402).json({error: err.message, code: err.code});
        return;
      }
      if (err instanceof GuideCallEntitlementError) {
        res.status(403).json({error: err.message, code: err.code});
        return;
      }
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to submit call request.',
      });
    }
  });

  /**
   * POST /api/calls/:id/whatsapp-handoff
   * Records whatsappHandoffShown=true on the owner's call request record.
   */
  router.post('/calls/:id/whatsapp-handoff', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const callId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!callId) {
      res.status(400).json({error: 'Call request ID is required.'});
      return;
    }
    try {
      const result = await markCallWhatsappHandoffShown(callId, decoded.uid);
      res.json({ok: true, ...result});
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update call request.';
      res.status(msg.includes('Not authorized') ? 403 : 404).json({error: msg});
    }
  });

  /**
   * DELETE /api/calls
   * Cleanup helper called during "Delete my data".
   */
  router.delete('/calls', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    await deleteUserCallRequests(decoded.uid);
    res.json({ok: true});
  });

  // =========================================================================
  // Astrologer / Guide / Admin Calls Console API (/api/console/calls*)
  // =========================================================================

  router.get('/console/calls', async (req, res) => {
    const authz = await authorizeCallsConsole(req, res);
    if (!authz) return;

    const rawFilter = typeof req.query.filter === 'string' ? req.query.filter : 'needs_scheduling';
    const filter = VALID_FILTERS.has(rawFilter as CallListFilter)
      ? (rawFilter as CallListFilter)
      : 'needs_scheduling';

    const calls = await listCallRequests(filter);
    res.json({
      calls,
      filter,
      role: authz.role,
      isOwner: authz.isOwner,
    });
  });

  router.post('/console/calls/:callId/confirming', async (req, res) => {
    const authz = await authorizeCallsConsole(req, res);
    if (!authz) return;

    try {
      const result = await markCallConfirming(req.params.callId);
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to mark call confirming.',
      });
    }
  });

  router.post('/console/calls/:callId/schedule', async (req, res) => {
    const authz = await authorizeCallsConsole(req, res);
    if (!authz) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    try {
      const result = await scheduleCallRequest(
        req.params.callId,
        {
          scheduledAt: typeof body.scheduledAt === 'string' ? body.scheduledAt : '',
          meetLink: typeof body.meetLink === 'string' ? body.meetLink : '',
          guideName: typeof body.guideName === 'string' ? body.guideName : '',
          ownerOverride: body.ownerOverride === true,
          overrideReason: typeof body.overrideReason === 'string' ? body.overrideReason : undefined,
        },
        {
          uid: authz.uid,
          email: authz.email,
          role: authz.role,
          isOwner: authz.isOwner,
          consoleActor: authz.actor,
        }
      );
      res.json({ok: true, ...result});
    } catch (err) {
      if (
        err instanceof UnpaidCallScheduleBlockedError ||
        err instanceof OwnerOverrideRequiredError
      ) {
        res.status(403).json({error: err.message, code: err.code});
        return;
      }
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to schedule call.',
      });
    }
  });

  router.post('/console/calls/:callId/complete', async (req, res) => {
    const authz = await authorizeCallsConsole(req, res);
    if (!authz) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    try {
      const result = await completeCallRequest(
        req.params.callId,
        typeof body.nextStep === 'string' ? body.nextStep : ''
      );
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to complete call.',
      });
    }
  });

  router.post('/console/calls/:callId/cancel', async (req, res) => {
    const authz = await authorizeCallsConsole(req, res);
    if (!authz) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    try {
      const result = await cancelCallRequest(
        req.params.callId,
        typeof body.reason === 'string' ? body.reason : undefined
      );
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to cancel call.',
      });
    }
  });

  return router;
}
