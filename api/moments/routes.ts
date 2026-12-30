import {Router} from 'express';
import {getIstDateString} from '../daily/ist.ts';
import {verifyBearerToken} from '../firebaseAdmin.ts';
import {
  createTodayMoment,
  deleteUserMoments,
  listRecentMoments,
  listTodayMoments,
  updateMomentOutcome,
} from './service.ts';

export function createMomentsRouter(): Router {
  const router = Router();

  /**
   * GET /api/moments/today
   * Returns today's saved moments (plus any unrated moments from today for follow-up).
   */
  router.get('/moments/today', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({ok: false, code: 'AUTH_REQUIRED', error: 'Please sign in first.'});
      return;
    }

    try {
      const dateIst =
        typeof req.query.dateIst === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.dateIst)
          ? req.query.dateIst
          : getIstDateString();
      const [moments, recent] = await Promise.all([
        listTodayMoments(decoded.uid, dateIst),
        listRecentMoments(decoded.uid, 8),
      ]);
      res.json({ok: true, dateIst, moments, recent});
    } catch (err) {
      res.status(500).json({
        ok: false,
        code: 'MOMENTS_READ_FAILED',
        error: err instanceof Error ? err.message : 'Could not load today’s moments.',
      });
    }
  });

  /**
   * POST /api/moments
   * Generates Gemini-only astro timing + Claude-only 3 practical bullets for "What's happening today?"
   * and saves it as moments/{id}.
   */
  router.post('/moments', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({ok: false, code: 'AUTH_REQUIRED', error: 'Please sign in first.'});
      return;
    }

    try {
      const result = await createTodayMoment({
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
        code: 'MOMENT_CREATE_FAILED',
        error: err instanceof Error ? err.message : 'Could not prepare timing for today’s event.',
      });
    }
  });

  /**
   * POST /api/moments/:id/outcome
   * Records 1-tap follow-up outcome ("went_well" | "okay" | "not_great") on a saved moment.
   */
  router.post('/moments/:id/outcome', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({ok: false, code: 'AUTH_REQUIRED', error: 'Please sign in first.'});
      return;
    }

    const momentId = String(req.params.id ?? '').trim();
    if (!momentId || momentId.length > 100) {
      res.status(400).json({ok: false, code: 'INVALID_ID', error: 'Invalid moment ID.'});
      return;
    }

    try {
      const result = await updateMomentOutcome({
        uid: decoded.uid,
        momentId,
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
        code: 'MOMENT_OUTCOME_FAILED',
        error: err instanceof Error ? err.message : 'Could not save your follow-up.',
      });
    }
  });

  /**
   * DELETE /api/moments
   * DPDP cleanup endpoint for the authenticated user's moments.
   */
  router.delete('/moments', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({ok: false, code: 'AUTH_REQUIRED', error: 'Please sign in first.'});
      return;
    }
    try {
      const deleted = await deleteUserMoments(decoded.uid);
      res.json({ok: true, deleted});
    } catch (err) {
      res.status(500).json({
        ok: false,
        code: 'MOMENTS_DELETE_FAILED',
        error: err instanceof Error ? err.message : 'Could not delete moments.',
      });
    }
  });

  return router;
}
