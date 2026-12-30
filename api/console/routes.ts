import {Router, type Request, type Response} from 'express';
import {verifyAccountDeletionReauth} from '../auth/firebasePhoneService.ts';
import {getContentBundle} from '../content/store.ts';
import {getAdminDb, getDecodedTokenPhone, verifyBearerToken} from '../firebaseAdmin.ts';
import {createRateLimitMiddleware} from '../middleware/rateLimit.ts';
import type {CsvExportKind} from '../../src/types/console.ts';
import type {ConsoleRole} from '../../src/types/consoleData.ts';
import {
  listGuideEdits,
  listTrainingExamples,
  promoteTrainingExampleToFewShot,
  updateTrainingExampleOutcome,
} from '../guidance/learningLoop.ts';
import {
  buildFullTestingReportExport,
  generateInsightSummaryReport,
  getTestingInsights,
  listInsightReports,
} from './insights.ts';
import {SAFETY_LAB_CASES, runSafetyLabSuite} from './safetyLab.ts';
import {
  buildConsoleCsvExport,
  bulkDeleteQaAccounts,
  createRefundRequest,
  deleteAllUserAccountData,
  getClientDetail,
  getConsoleCounts,
  getDashboardMetrics,
  listBetaTesters,
  saveGuideNote,
  searchClients,
} from './service.ts';
import {getV2MeasuresAdminSummary} from '../rooms/service.ts';
import {DataSafetyGuardError} from '../safety/dataSafetyGuard.ts';
import {createConsoleDataRouter} from './dataRoutes.ts';
import {
  resolveConsoleActor,
  verifyConsoleIdToken,
  type ConsoleActor,
} from './dataAuth.ts';

const VALID_EXPORT_KINDS = new Set<CsvExportKind>([
  'testers',
  'reportFeedback',
  'asks',
  'askChipClicks',
]);

async function requireConsoleAccess(
  req: Request,
  res: Response,
  allowedRoles: readonly ConsoleRole[] = ['owner', 'astrologer', 'analyst']
): Promise<ConsoleActor | null> {
  const decoded = await verifyConsoleIdToken(req.headers.authorization);
  if (!decoded) {
    res.status(401).json({error: 'Console Google sign-in required.'});
    return null;
  }
  const actor = await resolveConsoleActor(decoded);
  if (!actor) {
    res.status(403).json({error: 'No access. Your email is not in the console admins allowlist.'});
    return null;
  }
  if (!allowedRoles.includes(actor.role)) {
    res.status(403).json({error: 'Your console role does not permit this action.'});
    return null;
  }
  return actor;
}

export function createConsoleRouter(): Router {
  const router = Router();
  router.use(createConsoleDataRouter());

  // =========================================================================
  // DPDP Complete Account Data Deletion (authenticated owner + fresh OTP re-auth)
  // =========================================================================

  const deleteAccountRateLimit = createRateLimitMiddleware('auth');

  router.delete('/account/data', deleteAccountRateLimit, async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    let phone = getDecodedTokenPhone(decoded);
    if (!phone) {
      try {
        const snap = await getAdminDb().collection('users').doc(decoded.uid).get();
        const data = snap.data() as {phone?: unknown} | undefined;
        if (typeof data?.phone === 'string' && data.phone.trim()) {
          phone = data.phone.trim();
        }
      } catch {
        // Non-fatal fallback
      }
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const headerReauthToken =
      typeof req.headers['x-reauth-token'] === 'string' ? req.headers['x-reauth-token'] : null;
    const reauthIdToken =
      typeof body.reauthIdToken === 'string' ? body.reauthIdToken : headerReauthToken;
    const reauthMode = typeof body.reauthMode === 'string' ? body.reauthMode : null;
    const code = typeof body.code === 'string' ? body.code : null;

    const reauth = await verifyAccountDeletionReauth({
      primaryUid: decoded.uid,
      primaryPhone: phone,
      primaryAuthHeader: req.headers.authorization,
      reauthIdToken,
      reauthMode,
      code,
    });
    if (!reauth.ok) {
      res.status(401).json({error: reauth.error, code: reauth.code});
      return;
    }

    const result = await deleteAllUserAccountData(decoded.uid, phone);
    res.json(result);
  });

  // =========================================================================
  // Console Home Counts (/api/console/counts) — consoleAuth + admins allowlist
  // =========================================================================

  router.get('/console/counts', async (req, res) => {
    const actor = await requireConsoleAccess(req, res);
    if (!actor) return;

    const counts = await getConsoleCounts();
    res.json({counts});
  });

  // =========================================================================
  // Clients Directory & Detail (/api/console/clients*) — consoleAuth + admins allowlist
  // =========================================================================

  router.get('/console/clients', async (req, res) => {
    const actor = await requireConsoleAccess(req, res);
    if (!actor) return;

    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const clients = await searchClients(q);
    res.json({clients, total: clients.length});
  });

  router.get('/console/clients/:uid', async (req, res) => {
    const actor = await requireConsoleAccess(req, res);
    if (!actor) return;

    const uid = (req.params.uid ?? '').trim();
    if (!uid) {
      res.status(400).json({error: 'Client uid is required.'});
      return;
    }

    const detail = await getClientDetail(uid);
    if (!detail) {
      res.status(404).json({error: 'Client not found.'});
      return;
    }

    res.json(detail);
  });

  router.put('/console/clients/:uid/notes', async (req, res) => {
    const actor = await requireConsoleAccess(req, res, ['owner', 'astrologer']);
    if (!actor) return;

    const uid = (req.params.uid ?? '').trim();
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const note = typeof body.note === 'string' ? body.note : '';
    if (note.length > 2000) {
      res.status(400).json({error: 'Guide note must be 2000 characters or fewer.'});
      return;
    }

    const result = await saveGuideNote(uid, note, actor.email || actor.uid);
    res.json({ok: true, ...result});
  });

  router.post('/console/clients/:uid/refund-request', async (req, res) => {
    const actor = await requireConsoleAccess(req, res, ['owner']);
    if (!actor) return;

    const uid = (req.params.uid ?? '').trim();
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const orderId = typeof body.orderId === 'string' ? body.orderId : null;
    const reason = typeof body.reason === 'string' ? body.reason : '';

    const result = await createRefundRequest({
      uid,
      orderId,
      reason,
      recordedBy: actor.email || actor.uid,
    });
    res.json({ok: true, ...result});
  });

  // =========================================================================
  // Safety Lab (/api/console/safety*) — consoleAuth + admins allowlist
  // =========================================================================

  router.get('/console/safety', async (req, res) => {
    const actor = await requireConsoleAccess(req, res);
    if (!actor) return;

    res.json({cases: SAFETY_LAB_CASES, total: SAFETY_LAB_CASES.length});
  });

  router.post('/console/safety/run', async (req, res) => {
    const actor = await requireConsoleAccess(req, res, ['owner', 'astrologer']);
    if (!actor) return;

    const report = await runSafetyLabSuite();
    res.json(report);
  });

  // =========================================================================
  // Dashboard Metrics (/api/console/dashboard) — consoleAuth + admins allowlist
  // =========================================================================

  router.get('/console/dashboard', async (req, res) => {
    const actor = await requireConsoleAccess(req, res);
    if (!actor) return;

    const metrics = await getDashboardMetrics(new Date());
    res.json(metrics);
  });

  // =========================================================================
  // Beta Cohort Testers (/api/console/testers) & CSV Exports
  // =========================================================================

  router.get('/console/testers', async (req, res) => {
    const actor = await requireConsoleAccess(req, res);
    if (!actor) return;

    const isAdmin = actor.role === 'owner';
    const result = await listBetaTesters({
      isAdmin,
      cohort: typeof req.query.cohort === 'string' ? req.query.cohort : undefined,
      pillar: typeof req.query.pillar === 'string' ? req.query.pillar : undefined,
      situation: typeof req.query.situation === 'string' ? req.query.situation : undefined,
      language: typeof req.query.language === 'string' ? req.query.language : undefined,
      rating: typeof req.query.rating === 'string' ? req.query.rating : undefined,
    });
    res.json(result);
  });

  router.get('/console/export/:kind', async (req, res) => {
    const actor = await requireConsoleAccess(req, res);
    if (!actor) return;

    const kind = (req.params.kind ?? '').trim() as CsvExportKind;
    if (!VALID_EXPORT_KINDS.has(kind)) {
      res.status(400).json({
        error: 'Unknown export kind. Expected testers, reportFeedback, asks, or askChipClicks.',
      });
      return;
    }

    const isAdmin = actor.role === 'owner';
    const exported = await buildConsoleCsvExport(kind, {isAdmin});
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.send(exported.csv);
  });

  // =========================================================================
  // Learning Loop (/api/console/learning*) — consoleAuth + admins allowlist
  // =========================================================================

  router.get('/console/learning', async (req, res) => {
    const actor = await requireConsoleAccess(req, res);
    if (!actor) return;

    const [trainingExamples, guideEdits, {bundle}] = await Promise.all([
      listTrainingExamples(),
      listGuideEdits(),
      getContentBundle(false),
    ]);

    res.json({
      trainingExamples,
      guideEdits: guideEdits.slice(0, 80),
      fewShotCount: (bundle.guide_examples ?? []).filter((e) => e.status !== 'INACTIVE').length,
    });
  });

  router.post('/console/learning/:exampleId/promote', async (req, res) => {
    const actor = await requireConsoleAccess(req, res, ['owner', 'astrologer']);
    if (!actor) return;

    try {
      const result = await promoteTrainingExampleToFewShot(req.params.exampleId);
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to promote example.',
      });
    }
  });

  router.post('/console/learning/:exampleId/outcome', async (req, res) => {
    const actor = await requireConsoleAccess(req, res, ['owner', 'astrologer']);
    if (!actor) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    try {
      const result = await updateTrainingExampleOutcome(req.params.exampleId, {
        ...(typeof body.day7CheckIn === 'string' || body.day7CheckIn === null
          ? {day7CheckIn: body.day7CheckIn as string | null}
          : {}),
        ...(typeof body.day30CheckIn === 'string' || body.day30CheckIn === null
          ? {day30CheckIn: body.day30CheckIn as string | null}
          : {}),
      });
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to save check-in outcome.',
      });
    }
  });

  // =========================================================================
  // Testing Insights (/api/console/insights*) — consoleAuth + admins allowlist
  // =========================================================================

  const parseInsightsFilters = (src: Record<string, unknown>) => ({
    pillar: (typeof src.pillar === 'string' ? src.pillar : 'all') as
      | 'dharma'
      | 'artha'
      | 'kama'
      | 'moksha'
      | 'swasthya'
      | 'all',
    level: (typeof src.level === 'string' ? src.level : 'all') as
      | 'Shuruaat'
      | 'Sthir'
      | 'Sadhak'
      | 'Margdarshak'
      | 'all',
    cohort: typeof src.cohort === 'string' ? src.cohort : 'all',
    situation: (typeof src.situation === 'string' ? src.situation : 'all') as
      | 'career'
      | 'love'
      | 'money'
      | 'family'
      | 'decision'
      | 'stuck'
      | 'all',
    ageBand: (typeof src.ageBand === 'string' ? src.ageBand : 'all') as
      | '18-24'
      | '25-34'
      | '35-44'
      | '45+'
      | 'all',
    language: (typeof src.language === 'string' ? src.language : 'all') as
      | 'en'
      | 'hinglish'
      | 'hi'
      | 'all',
    birthTimeConfidence: (typeof src.birthTimeConfidence === 'string'
      ? src.birthTimeConfidence
      : 'all') as 'exact' | 'approximate' | 'unknown' | 'all',
    risingSign: typeof src.risingSign === 'string' ? src.risingSign : 'all',
    currentLifePeriod:
      typeof src.currentLifePeriod === 'string' ? src.currentLifePeriod : 'all',
  });

  router.get('/console/insights', async (req, res) => {
    const actor = await requireConsoleAccess(req, res);
    if (!actor) return;

    const filters = parseInsightsFilters(req.query as Record<string, unknown>);
    const {insights} = await getTestingInsights(filters);
    res.json(insights);
  });

  router.get('/console/insights/reports', async (req, res) => {
    const actor = await requireConsoleAccess(req, res);
    if (!actor) return;

    const reports = await listInsightReports();
    res.json({reports});
  });

  router.post('/console/insights/summarise', async (req, res) => {
    const actor = await requireConsoleAccess(req, res, ['owner', 'analyst']);
    if (!actor) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const filters = parseInsightsFilters(body);
    try {
      const report = await generateInsightSummaryReport(filters, actor.email || actor.uid);
      res.json({ok: true, report});
    } catch (err) {
      res.status(429).json({
        error: err instanceof Error ? err.message : 'Unable to summarise feedback right now.',
      });
    }
  });

  router.get('/console/insights/export', async (req, res) => {
    const actor = await requireConsoleAccess(req, res);
    if (!actor) return;

    const filters = parseInsightsFilters(req.query as Record<string, unknown>);
    const format = req.query.format === 'json' ? 'json' : 'csv';
    const exported = await buildFullTestingReportExport(filters, format);
    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.send(exported.body);
  });

  // =========================================================================
  // Product v2 Measures (/api/console/v2-measures) — owner only
  // =========================================================================

  router.get('/console/v2-measures', async (req, res) => {
    const actor = await requireConsoleAccess(req, res, ['owner']);
    if (!actor) return;

    const summary = await getV2MeasuresAdminSummary();
    res.json({summary});
  });

  // =========================================================================
  // QA-Scoped Bulk Cleanup (/api/console/qa-cleanup) — owner only, qa_ UIDs only
  // =========================================================================

  router.delete('/console/qa-cleanup', async (req, res) => {
    const actor = await requireConsoleAccess(req, res, ['owner']);
    if (!actor) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawUids = Array.isArray(body.uids)
      ? body.uids.filter((u): u is string => typeof u === 'string')
      : [];
    try {
      const result = await bulkDeleteQaAccounts(rawUids, {forceEnforce: true});
      res.json(result);
    } catch (err) {
      if (err instanceof DataSafetyGuardError) {
        res.status(403).json({
          error: err.message,
          code: err.code,
          blockedTargets: err.blockedTargets,
        });
        return;
      }
      res.status(500).json({error: 'Failed to clean up QA accounts.'});
    }
  });

  return router;
}
