import {Router, type Request} from 'express';
import {getAuth} from 'firebase-admin/auth';
import {
  getAdminApp,
  getAdminDb,
  isDevEnvironment,
  markDevAdminUid,
  verifyBearerToken,
} from '../firebaseAdmin.ts';
import {
  CLARITY_PRODUCTS,
  extractHostname,
  getUserEntitlement,
  isTestingOpenReportEnabled,
} from './service.ts';

function getEffectiveHostHeader(req: Request): string {
  const forwarded = req.headers['x-forwarded-host'];
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded;
  if (Array.isArray(forwarded) && forwarded[0]) return forwarded[0];
  return typeof req.headers.host === 'string' ? req.headers.host : '';
}

export function createOrdersRouter(): Router {
  const router = Router();

  /**
   * GET /api/payments/config
   * Phase 1c: Everything is free (no payment model). Returns free mode metadata.
   */
  router.get('/payments/config', (_req, res) => {
    const testingOpenReport = isTestingOpenReportEnabled();
    res.json({
      mode: 'free',
      testingOpenReport,
      testUnlockAvailableOnHost: false,
      products: CLARITY_PRODUCTS,
    });
  });

  /**
   * GET /api/entitlements/me
   * Returns the authenticated user's access entitlement (always free access in Phase 1c).
   */
  router.get('/entitlements/me', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const entitlement = await getUserEntitlement(decoded.uid);
    res.json({entitlement});
  });

  /**
   * POST /api/dev/grant-admin
   * Strictly localhost-only development helper that elevates the signed-in local test user.
   * Disabled completely on preview, staging, and production hosts.
   */
  router.post('/dev/grant-admin', async (req, res) => {
    const host = getEffectiveHostHeader(req);
    const hostname = extractHostname(host);
    const isLocalhost =
      hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
    if (!isDevEnvironment() || !isLocalhost) {
      res.status(403).json({error: 'Dev admin grant is allowed only on localhost.'});
      return;
    }

    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Sign in first before elevating your test account.'});
      return;
    }

    markDevAdminUid(decoded.uid);

    let customClaimsUpdated = false;
    let adminDocCreated = false;
    let iamNote: string | null = null;

    try {
      await getAuth(getAdminApp()).setCustomUserClaims(decoded.uid, {
        role: 'admin',
        admin: true,
      });
      customClaimsUpdated = true;
    } catch (err) {
      iamNote =
        err instanceof Error
          ? err.message
          : 'Firebase Auth Admin IAM not granted in preview; dev session elevation active.';
    }

    try {
      await getAdminDb().collection('admins').doc(decoded.uid).set(
        {
          uid: decoded.uid,
          role: 'owner',
          grantedAt: new Date().toISOString(),
        },
        {merge: true}
      );
      adminDocCreated = true;
    } catch {
      // Non-fatal in preview if Admin Firestore IAM is unavailable
    }

    res.json({
      ok: true,
      uid: decoded.uid,
      customClaimsUpdated,
      adminDocCreated,
      devMemoryAdminActive: true,
      iamNote,
    });
  });

  return router;
}
