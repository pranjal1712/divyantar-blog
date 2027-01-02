import {Router, type Request, type Response} from 'express';
import type {
  ConsoleMeResponse,
  ConsoleRole,
  ConsoleSourceDb,
  ConsoleUserSortField,
} from '../../src/types/consoleData.ts';
import {getFirestoreDatabaseId} from '../firebaseAdmin.ts';
import {
  listConsoleAdmins,
  listRecentAdminAudit,
  recordAdminAudit,
  removeConsoleAdmin,
  resolveConsoleActor,
  upsertConsoleAdmin,
  verifyConsoleIdToken,
  type ConsoleActor,
} from './dataAuth.ts';
import {
  auditStoredAnswersForVerdictConsistency,
  exportConsoleAllExcelCsv,
  exportConsoleQuestionsCsv,
  exportConsoleUsersCsv,
  getConsoleDataOverview,
  getConsoleUserDetail,
  isLegacyDbReachable,
  listConsoleQuestions,
  listConsoleSafetyLog,
  listConsoleUsers,
  submitConsoleAskFeedback,
} from './dataService.ts';
import {getConsoleAnalyticsDashboard} from './analyticsRollup.ts';
import {createRateLimitMiddleware} from '../middleware/rateLimit.ts';
import {
  PrivacyValidationError,
  computePrivacyHash,
  eraseUserByPhone,
  lookupUserForPrivacyErasure,
} from './privacyErase.ts';

function parseBoolQuery(val: unknown): boolean {
  return val === '1' || val === 'true' || val === 'yes';
}

function parseStrQuery(val: unknown): string | undefined {
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined;
}

function parsePageSize(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 50;
  return Math.max(1, Math.min(Math.floor(n), 50));
}

async function requireConsoleActor(
  req: Request,
  res: Response,
  allowedRoles?: ConsoleRole[]
): Promise<ConsoleActor | null> {
  const decoded = await verifyConsoleIdToken(req.headers.authorization);
  if (!decoded) {
    res.status(401).json({error: 'Google sign-in required.'});
    return null;
  }

  const actor = await resolveConsoleActor(decoded);
  if (!actor) {
    res.status(403).json({error: 'No access', email: decoded.email});
    return null;
  }

  if (allowedRoles && !allowedRoles.includes(actor.role)) {
    res.status(403).json({
      error: `This action requires ${allowedRoles.join(' or ')} access.`,
      role: actor.role,
    });
    return null;
  }

  return actor;
}

export function createConsoleDataRouter(): Router {
  const router = Router();

  // 1) Auth & role bootstrap check
  router.get('/console/data/me', async (req, res) => {
    const actor = await requireConsoleActor(req, res);
    if (!actor) return;

    const legacyDbAvailable = await isLegacyDbReachable();
    const payload: ConsoleMeResponse = {
      email: actor.email,
      uid: actor.uid,
      role: actor.role,
      databaseId: getFirestoreDatabaseId(),
      legacyDbAvailable,
      canDownloadCsv: actor.role === 'owner' || actor.role === 'astrologer',
      canDownloadAllExcel: actor.role === 'owner',
      canViewSafetyLog: actor.role === 'owner',
      canManageAccess: actor.role === 'owner',
      canSubmitFeedback: actor.role === 'owner' || actor.role === 'astrologer',
      canEraseUsers: actor.role === 'owner',
    };
    res.json(payload);
  });

  // 2) Overview metrics
  router.get('/console/data/overview', async (req, res) => {
    const actor = await requireConsoleActor(req, res);
    if (!actor) return;

    const includeTestData = parseBoolQuery(req.query.includeTestData);
    const includeBeta1 = parseBoolQuery(req.query.includeBeta1);

    const overview = await getConsoleDataOverview({includeTestData, includeBeta1});
    await recordAdminAudit({
      actor,
      action: 'view_overview',
      filters: {includeTestData, includeBeta1},
    });
    res.json(overview);
  });

  // 2b) Owner-only Analytics Dashboard (aggregates only; zero question text; backed by analyticsDailyRollups)
  router.get('/console/data/analytics', async (req, res) => {
    const actor = await requireConsoleActor(req, res, ['owner']);
    if (!actor) return;

    const preset = parseStrQuery(req.query.preset) ?? '7d';
    const from = parseStrQuery(req.query.from);
    const to = parseStrQuery(req.query.to);
    const forceRefresh = parseBoolQuery(req.query.refresh);
    const includeTestData = parseBoolQuery(req.query.includeTestData);
    const rawExclude = parseStrQuery(req.query.excludeInternal)?.toLowerCase();
    const excludeInternal =
      rawExclude === '0' || rawExclude === 'false' || rawExclude === 'no'
        ? false
        : rawExclude === '1' || rawExclude === 'true' || rawExclude === 'yes'
          ? true
          : !includeTestData;

    try {
      const dashboard = await getConsoleAnalyticsDashboard({
        preset,
        from,
        to,
        forceRefresh,
        excludeInternal,
      });
      await recordAdminAudit({
        actor,
        action: 'view_analytics_dashboard',
        filters: {
          preset,
          from: from ?? null,
          to: to ?? null,
          forceRefresh,
          excludeInternal,
        },
      });
      res.json(dashboard);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load analytics dashboard.',
      });
    }
  });

  router.post('/console/data/analytics/refresh', async (req, res) => {
    const actor = await requireConsoleActor(req, res, ['owner']);
    if (!actor) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      preset?: unknown;
      from?: unknown;
      to?: unknown;
      includeTestData?: unknown;
      excludeInternal?: unknown;
    };
    const preset = parseStrQuery(body.preset) ?? '7d';
    const from = parseStrQuery(body.from);
    const to = parseStrQuery(body.to);
    const excludeInternal =
      typeof body.excludeInternal === 'boolean'
        ? body.excludeInternal
        : body.includeTestData === true
          ? false
          : true;

    try {
      const dashboard = await getConsoleAnalyticsDashboard({
        preset,
        from,
        to,
        forceRefresh: true,
        excludeInternal,
      });
      await recordAdminAudit({
        actor,
        action: 'refresh_analytics_rollups',
        filters: {
          preset,
          from: from ?? null,
          to: to ?? null,
          excludeInternal,
        },
      });
      res.json(dashboard);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to refresh analytics rollups.',
      });
    }
  });

  // 3) Users table (50/page cursor pagination, role masked)
  const ALLOWED_USER_SORT_FIELDS = new Set<ConsoleUserSortField>([
    'signedUpAt',
    'lastActiveAt',
    'source',
    'campaign',
    'questionsCount',
    'purchasesCount',
    'revenueInr',
  ]);
  const parseUserSortBy = (val: unknown): ConsoleUserSortField | undefined => {
    const s = parseStrQuery(val) as ConsoleUserSortField | undefined;
    return s && ALLOWED_USER_SORT_FIELDS.has(s) ? s : undefined;
  };
  const parseSortDir = (val: unknown): 'asc' | 'desc' | undefined => {
    const s = parseStrQuery(val)?.toLowerCase();
    return s === 'asc' || s === 'desc' ? s : undefined;
  };

  router.get('/console/data/users', async (req, res) => {
    const actor = await requireConsoleActor(req, res);
    if (!actor) return;

    const search = parseStrQuery(req.query.search);
    const from = parseStrQuery(req.query.from);
    const to = parseStrQuery(req.query.to);
    const language = parseStrQuery(req.query.language);
    const source = parseStrQuery(req.query.source);
    const campaign = parseStrQuery(req.query.campaign);
    const sortBy = parseUserSortBy(req.query.sortBy);
    const sortDir = parseSortDir(req.query.sortDir);
    const cursor = parseStrQuery(req.query.cursor);
    const pageSize = parsePageSize(req.query.pageSize);
    const includeTestData = parseBoolQuery(req.query.includeTestData);
    const includeBeta1 = parseBoolQuery(req.query.includeBeta1);

    const data = await listConsoleUsers({
      role: actor.role,
      cursor,
      pageSize,
      search,
      from,
      to,
      language,
      source,
      campaign,
      sortBy,
      sortDir,
      includeTestData,
      includeBeta1,
    });

    await recordAdminAudit({
      actor,
      action: 'view_users',
      filters: {
        search: search ?? null,
        from: from ?? null,
        to: to ?? null,
        language: language ?? null,
        source: source ?? null,
        campaign: campaign ?? null,
        sortBy: sortBy ?? null,
        sortDir: sortDir ?? null,
        includeTestData,
        includeBeta1,
      },
      rowCount: data.items.length,
    });
    res.json(data);
  });

  // 4) User detail (profile + family members + chronological Q&A thread, role masked)
  router.get('/console/data/users/:uid', async (req, res) => {
    const actor = await requireConsoleActor(req, res);
    if (!actor) return;

    const uid = String(req.params.uid ?? '').trim();
    const sourceDb: ConsoleSourceDb =
      req.query.sourceDb === 'beta1' ? 'beta1' : 'prod';

    const detail = await getConsoleUserDetail({
      uid,
      role: actor.role,
      sourceDb,
    });

    if (!detail) {
      res.status(404).json({error: 'User not found.'});
      return;
    }

    await recordAdminAudit({
      actor,
      action: 'view_user_detail',
      target: uid,
      filters: {sourceDb},
      rowCount: detail.asks.length,
    });
    res.json(detail);
  });

  // 5) Questions feed (50/page cursor pagination, role masked)
  router.get('/console/data/questions', async (req, res) => {
    const actor = await requireConsoleActor(req, res);
    if (!actor) return;

    const from = parseStrQuery(req.query.from);
    const to = parseStrQuery(req.query.to);
    const area = parseStrQuery(req.query.area);
    const language = parseStrQuery(req.query.language);
    const rating = parseStrQuery(req.query.rating);
    const flaggedOnly = parseBoolQuery(req.query.flaggedOnly);
    const disagreementsOnly = parseBoolQuery(req.query.disagreementsOnly);
    const cursor = parseStrQuery(req.query.cursor);
    const pageSize = parsePageSize(req.query.pageSize);
    const includeTestData = parseBoolQuery(req.query.includeTestData);
    const includeBeta1 = parseBoolQuery(req.query.includeBeta1);

    const data = await listConsoleQuestions({
      role: actor.role,
      cursor,
      pageSize,
      from,
      to,
      area,
      language,
      flaggedOnly,
      disagreementsOnly,
      rating,
      includeTestData,
      includeBeta1,
    });

    await recordAdminAudit({
      actor,
      action: 'view_questions',
      filters: {
        from: from ?? null,
        to: to ?? null,
        area: area ?? null,
        language: language ?? null,
        rating: rating ?? null,
        flaggedOnly,
        disagreementsOnly,
        includeTestData,
        includeBeta1,
      },
      rowCount: data.items.length,
    });
    res.json(data);
  });

  // 5b) Astrologer / owner feedback on matched rules & answer note (analyst -> 403)
  router.post('/console/data/questions/:askId/feedback', async (req, res) => {
    const actor = await requireConsoleActor(req, res, ['owner', 'astrologer']);
    if (!actor) return;

    const askId = decodeURIComponent(String(req.params.askId ?? '').trim());
    const body = (req.body ?? {}) as Record<string, unknown>;
    const verdictRaw = typeof body.verdict === 'string' ? body.verdict.trim() : undefined;
    const verdict =
      verdictRaw === 'right' || verdictRaw === 'wrong' || verdictRaw === 'missing_rule'
        ? verdictRaw
        : undefined;

    try {
      const result = await submitConsoleAskFeedback({
        askId,
        actorEmail: actor.email,
        payload: {
          sourceDb: body.sourceDb === 'beta1' ? 'beta1' : 'prod',
          ruleId: typeof body.ruleId === 'string' ? body.ruleId : undefined,
          ruleName: typeof body.ruleName === 'string' ? body.ruleName : undefined,
          ruleSchool: body.ruleSchool === 'KP' ? 'KP' : body.ruleSchool === 'Vedic' ? 'Vedic' : undefined,
          verdict,
          note: typeof body.note === 'string' ? body.note : undefined,
          answerNote: typeof body.answerNote === 'string' ? body.answerNote : undefined,
        },
      });

      await recordAdminAudit({
        actor,
        action: 'rule_feedback',
        target: askId,
        filters: {
          ruleId: typeof body.ruleId === 'string' ? body.ruleId : null,
          verdict: verdict ?? null,
          hasAnswerNote: typeof body.answerNote === 'string' && body.answerNote.trim().length > 0,
          exceptionRuleId: result.exceptionRuleId,
        },
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to save feedback.',
      });
    }
  });

  // 5c) Audit all stored answers for verdict/text consistency (owner & astrologer)
  router.post('/console/data/questions/audit-verdicts', async (req, res) => {
    const actor = await requireConsoleActor(req, res, ['owner', 'astrologer']);
    if (!actor) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const includeTestData = body.includeTestData === true || parseBoolQuery(req.query.includeTestData);
    const includeBeta1 = body.includeBeta1 === true || parseBoolQuery(req.query.includeBeta1);

    try {
      const report = await auditStoredAnswersForVerdictConsistency({
        includeTestData,
        includeBeta1,
      });

      await recordAdminAudit({
        actor,
        action: 'audit_verdict_consistency',
        filters: {includeTestData, includeBeta1},
        rowCount: report.failedCount,
      });

      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to audit stored answers.',
      });
    }
  });

  // 6) Safety log (owner only)
  router.get('/console/data/safety-log', async (req, res) => {
    const actor = await requireConsoleActor(req, res, ['owner']);
    if (!actor) return;

    const cursor = parseStrQuery(req.query.cursor);
    const pageSize = parsePageSize(req.query.pageSize);
    const includeTestData = parseBoolQuery(req.query.includeTestData);
    const includeBeta1 = parseBoolQuery(req.query.includeBeta1);

    const data = await listConsoleSafetyLog({
      cursor,
      pageSize,
      includeTestData,
      includeBeta1,
    });

    await recordAdminAudit({
      actor,
      action: 'view_safety_log',
      filters: {includeTestData, includeBeta1},
      rowCount: data.items.length,
    });
    res.json(data);
  });

  // 7) Access allowlist & latest 50 audit logs (owner only)
  router.get('/console/data/access', async (req, res) => {
    const actor = await requireConsoleActor(req, res, ['owner']);
    if (!actor) return;

    await recordAdminAudit({
      actor,
      action: 'view_access',
    });

    const [admins, auditLogs] = await Promise.all([
      listConsoleAdmins(),
      listRecentAdminAudit(50),
    ]);
    res.json({admins, auditLogs});
  });

  router.post('/console/data/access', async (req, res) => {
    const actor = await requireConsoleActor(req, res, ['owner']);
    if (!actor) return;

    const body = (req.body ?? {}) as {email?: unknown; role?: unknown};
    const email = typeof body.email === 'string' ? body.email : '';
    const role = typeof body.role === 'string' ? (body.role.trim().toLowerCase() as ConsoleRole) : 'analyst';

    try {
      const saved = await upsertConsoleAdmin({
        email,
        role,
        actorEmail: actor.email,
      });
      await recordAdminAudit({
        actor,
        action: 'add_admin',
        target: `${saved.email} (${saved.role})`,
      });
      const [admins, auditLogs] = await Promise.all([
        listConsoleAdmins(),
        listRecentAdminAudit(50),
      ]);
      res.json({saved, admins, auditLogs});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Invalid admin entry.'});
    }
  });

  router.delete('/console/data/access/:id', async (req, res) => {
    const actor = await requireConsoleActor(req, res, ['owner']);
    if (!actor) return;

    const targetId = decodeURIComponent(String(req.params.id ?? '').trim());
    try {
      const removed = await removeConsoleAdmin({
        idOrEmail: targetId,
        actorEmail: actor.email,
      });
      await recordAdminAudit({
        actor,
        action: 'remove_admin',
        target: removed.removedEmail,
      });
      const [admins, auditLogs] = await Promise.all([
        listConsoleAdmins(),
        listRecentAdminAudit(50),
      ]);
      res.json({removed, admins, auditLogs});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Could not remove admin.'});
    }
  });

  // 8) CSV Downloads (owner & astrologer only; analyst -> 403; owner gets Excel UTF-8 BOM all export)
  router.get('/console/data/export/users', async (req, res) => {
    const actor = await requireConsoleActor(req, res, ['owner', 'astrologer']);
    if (!actor) return;

    const search = parseStrQuery(req.query.search);
    const from = parseStrQuery(req.query.from);
    const to = parseStrQuery(req.query.to);
    const language = parseStrQuery(req.query.language);
    const source = parseStrQuery(req.query.source);
    const campaign = parseStrQuery(req.query.campaign);
    const sortBy = parseUserSortBy(req.query.sortBy);
    const sortDir = parseSortDir(req.query.sortDir);
    const includeTestData = parseBoolQuery(req.query.includeTestData);
    const includeBeta1 = parseBoolQuery(req.query.includeBeta1);
    const bom = parseBoolQuery(req.query.bom);

    const {csv, rowCount, filename} = await exportConsoleUsersCsv(
      {
        role: actor.role,
        search,
        from,
        to,
        language,
        source,
        campaign,
        sortBy,
        sortDir,
        includeTestData,
        includeBeta1,
      },
      {bom}
    );

    await recordAdminAudit({
      actor,
      action: 'export_users_csv',
      target: filename,
      filters: {
        search: search ?? null,
        from: from ?? null,
        to: to ?? null,
        language: language ?? null,
        source: source ?? null,
        campaign: campaign ?? null,
        sortBy: sortBy ?? null,
        sortDir: sortDir ?? null,
        includeTestData,
        includeBeta1,
        bom,
      },
      rowCount,
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  });

  router.get('/console/data/export/questions', async (req, res) => {
    const actor = await requireConsoleActor(req, res, ['owner', 'astrologer']);
    if (!actor) return;

    const from = parseStrQuery(req.query.from);
    const to = parseStrQuery(req.query.to);
    const area = parseStrQuery(req.query.area);
    const language = parseStrQuery(req.query.language);
    const rating = parseStrQuery(req.query.rating);
    const flaggedOnly = parseBoolQuery(req.query.flaggedOnly);
    const disagreementsOnly = parseBoolQuery(req.query.disagreementsOnly);
    const includeTestData = parseBoolQuery(req.query.includeTestData);
    const includeBeta1 = parseBoolQuery(req.query.includeBeta1);
    const bom = parseBoolQuery(req.query.bom);

    const {csv, rowCount, filename} = await exportConsoleQuestionsCsv(
      {
        role: actor.role,
        from,
        to,
        area,
        language,
        flaggedOnly,
        disagreementsOnly,
        rating,
        includeTestData,
        includeBeta1,
      },
      {bom}
    );

    await recordAdminAudit({
      actor,
      action: 'export_questions_csv',
      target: filename,
      filters: {
        from: from ?? null,
        to: to ?? null,
        area: area ?? null,
        language: language ?? null,
        rating: rating ?? null,
        flaggedOnly,
        disagreementsOnly,
        includeTestData,
        includeBeta1,
        bom,
      },
      rowCount,
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  });

  router.get('/console/data/export/all', async (req, res) => {
    const actor = await requireConsoleActor(req, res, ['owner']);
    if (!actor) return;

    const includeTestData = parseBoolQuery(req.query.includeTestData);
    const includeBeta1 = parseBoolQuery(req.query.includeBeta1);

    const {csv, rowCount, filename} = await exportConsoleAllExcelCsv({
      includeTestData,
      includeBeta1,
    });

    await recordAdminAudit({
      actor,
      action: 'export_all_excel_csv',
      target: filename,
      filters: {includeTestData, includeBeta1, bom: true},
      rowCount,
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  });

  // 9) Owner-only Privacy Erasure by E.164 phone (rate-limited, double-confirmed, hashed audit log)
  const privacyLookupRateLimit = createRateLimitMiddleware('privacy', {
    maxRequests: 20,
    windowMs: 10 * 60_000,
  });
  const privacyEraseRateLimit = createRateLimitMiddleware('privacy', {
    maxRequests: 5,
    windowMs: 15 * 60_000,
  });

  router.post('/console/data/privacy/lookup', privacyLookupRateLimit, async (req, res) => {
    const actor = await requireConsoleActor(req, res, ['owner']);
    if (!actor) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {phone?: unknown};
    try {
      const preview = await lookupUserForPrivacyErasure(body.phone);
      await recordAdminAudit({
        actor,
        action: 'privacy_lookup_user',
        target: `phone_hash:${computePrivacyHash(preview.phone).slice(0, 16)}`,
      });
      res.json(preview);
    } catch (err) {
      if (err instanceof PrivacyValidationError) {
        res.status(err.status).json({error: err.message, code: err.code});
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to look up user data.',
      });
    }
  });

  router.post('/console/data/privacy/erase', privacyEraseRateLimit, async (req, res) => {
    const actor = await requireConsoleActor(req, res, ['owner']);
    if (!actor) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      phone?: unknown;
      confirmPhone?: unknown;
      confirmText?: unknown;
    };

    try {
      const result = await eraseUserByPhone({
        phone: body.phone,
        confirmPhone: body.confirmPhone,
        confirmText: body.confirmText,
        actor,
      });
      await recordAdminAudit({
        actor,
        action: 'privacy_erase_user',
        target: `audit:${result.auditLogId}`,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof PrivacyValidationError) {
        res.status(err.status).json({error: err.message, code: err.code});
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'User erasure failed unexpectedly.',
      });
    }
  });

  return router;
}
