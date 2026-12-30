import {Router, type Request, type Response} from 'express';
import type {CallListFilter} from '../../src/types/ops.ts';
import {
  isGuideOrAdminToken,
  verifyBearerToken,
} from '../firebaseAdmin.ts';
import {resolveConsoleActor, verifyConsoleIdToken} from '../console/dataAuth.ts';
import {
  GuideCallEntitlementError,
  cancelCallRequest,
  completeCallRequest,
  createCallRequest,
  deleteUserCallRequests,
  getLatestUserCallRequest,
  listCallRequests,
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

async function authorizeCallsConsole(
  req: Request,
  res: Response
): Promise<{role: string} | null> {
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
      return {role: actor.role};
    }
  }

  // 2) Fallback: App admin/guide custom-claim or ADMIN_PHONES bearer token
  const appDecoded = await verifyBearerToken(authHeader);
  if (appDecoded && isGuideOrAdminToken(appDecoded)) {
    return {role: 'guide_or_admin'};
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
   * Authenticated user's latest Guide Call request.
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
   * POST /api/calls/request
   * Creates callRequests/{id} via Admin SDK with status "requested" (free during beta).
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
        userName: typeof body.userName === 'string' ? body.userName : undefined,
        userPhone:
          typeof decoded.phone_number === 'string'
            ? decoded.phone_number
            : typeof body.userPhone === 'string'
              ? body.userPhone
              : undefined,
        windows: body.windows,
        language: body.language,
        question: body.question,
      });
      res.json({ok: true, ...result});
    } catch (err) {
      if (err instanceof GuideCallEntitlementError) {
        res.status(403).json({error: err.message});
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
      const result = await scheduleCallRequest(req.params.callId, {
        scheduledAt: typeof body.scheduledAt === 'string' ? body.scheduledAt : '',
        meetLink: typeof body.meetLink === 'string' ? body.meetLink : '',
        guideName: typeof body.guideName === 'string' ? body.guideName : '',
      });
      res.json({ok: true, ...result});
    } catch (err) {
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
