import {Router} from 'express';
import {
  ASTRO_RULE_AREAS,
  ASTRO_RULE_SYSTEMS,
  type AstroRule,
  type AstroRuleArea,
  type AstroRuleCondition,
  type AstroRulePolarity,
  type AstroRuleSource,
  type AstroRuleStatus,
  type AstroRuleSystem,
  type RulesMode,
} from '../../src/types/astroRules.ts';
import {listAllAsks} from '../ask/service.ts';
import {
  isDevEnvironment,
  isGuideOrAdminToken,
  verifyBearerToken,
} from '../firebaseAdmin.ts';
import {evaluateCondition, evaluateRulesForChart} from './evaluator.ts';
import {
  buildWeeklyRandomSpotCheckSample,
  runNightlyAreaEval,
} from './qualityGate.ts';
import {
  getAstroRuleById,
  getRuleVersionHistory,
  getRulesCacheVersion,
  listAllAreaGateStates,
  listAstroRules,
  listExceptionQueueRules,
  saveAstroRule,
  setAreaGateMode,
} from './store.ts';
import {
  QA_BENCHMARK_CHART_SPECS,
  backtestRuleOnQaCharts,
  detectRuleDedupeAndConflicts,
  getQaBenchmarkCharts,
  runAdminRuleSeedingJob,
  validateConditionSchema,
  validateRuleSchema,
} from './validator.ts';

function isRuleArea(v: unknown): v is AstroRuleArea {
  return typeof v === 'string' && (ASTRO_RULE_AREAS as readonly string[]).includes(v);
}

function isRuleSystem(v: unknown): v is AstroRuleSystem {
  return typeof v === 'string' && (ASTRO_RULE_SYSTEMS as readonly string[]).includes(v);
}

export function createRulesRouter(): Router {
  const router = Router();

  const requireAstrologerOrAdmin = async (
    req: import('express').Request,
    res: import('express').Response
  ): Promise<{actor: string} | null> => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!isGuideOrAdminToken(decoded) && !isDevEnvironment()) {
      res.status(403).json({error: 'Astrologer or admin role required.'});
      return null;
    }
    const actor = decoded?.email || decoded?.uid || 'dev-astrologer';
    return {actor};
  };

  /**
   * GET /api/rules/studio
   * Default Rules Studio landing payload: Exception Queue ONLY + summary + area gates + QA chart list.
   */
  router.get('/rules/studio', async (req, res) => {
    const authCtx = await requireAstrologerOrAdmin(req, res);
    if (!authCtx) return;

    const [allRules, exceptionQueue, areaGates] = await Promise.all([
      listAstroRules(),
      listExceptionQueueRules(),
      listAllAreaGateStates(),
    ]);

    const summary = {
      total: allRules.length,
      active: allRules.filter((r) => r.status === 'active').length,
      needsReview: allRules.filter((r) => r.status === 'needs_review').length,
      off: allRules.filter((r) => r.status === 'off').length,
      astrologerAuthored: allRules.filter((r) => r.source === 'astrologer').length,
      autoTuned: allRules.filter((r) => r.source === 'auto-tuned').length,
      vedicCount: allRules.filter((r) => r.system === 'vedic').length,
      kpCount: allRules.filter((r) => r.system === 'kp').length,
      cacheVersion: getRulesCacheVersion(),
    };

    res.json({
      summary,
      exceptionQueue,
      areaGates,
      qaCharts: QA_BENCHMARK_CHART_SPECS.map((c) => ({
        id: c.id,
        label: c.label,
        birthDate: c.input.birthDate,
        birthTime: c.input.birthTime,
        placeName: c.placeName,
      })),
    });
  });

  /**
   * GET /api/rules
   * Search & filter all rules by system, area, status, source, q.
   */
  router.get('/rules', async (req, res) => {
    const authCtx = await requireAstrologerOrAdmin(req, res);
    if (!authCtx) return;

    const system = isRuleSystem(req.query.system) ? req.query.system : undefined;
    const area = isRuleArea(req.query.area) ? req.query.area : undefined;
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : '';
    const status = (['candidate', 'active', 'needs_review', 'off'].includes(rawStatus)
      ? rawStatus
      : undefined) as AstroRuleStatus | undefined;
    const rawSource = typeof req.query.source === 'string' ? req.query.source : '';
    const source = (['gemini-seed', 'astrologer', 'auto-tuned'].includes(rawSource)
      ? rawSource
      : undefined) as AstroRuleSource | undefined;
    const search = typeof req.query.q === 'string' ? req.query.q : undefined;

    const rules = await listAstroRules({system, area, status, source, search});
    rules.sort((a, b) => {
      if (a.source === 'astrologer' && b.source !== 'astrologer') return -1;
      if (b.source === 'astrologer' && a.source !== 'astrologer') return 1;
      return b.weight - a.weight || a.id.localeCompare(b.id);
    });
    res.json({rules, total: rules.length});
  });

  /**
   * POST /api/rules
   * Create a new astrologer-authored structured rule (outranks auto rules).
   */
  router.post('/rules', async (req, res) => {
    const authCtx = await requireAstrologerOrAdmin(req, res);
    if (!authCtx) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const system = body.system;
    const area = body.area;
    if (!isRuleSystem(system) || !isRuleArea(area)) {
      res.status(400).json({error: 'Valid system ("vedic"|"kp") and area are required.'});
      return;
    }
    const id =
      typeof body.id === 'string' && body.id.trim()
        ? body.id.trim()
        : `${system}_${area.replace('-', '_')}_astro_${Date.now()}`;
    const candidate: AstroRule = {
      id,
      system,
      area,
      condition: (body.condition ?? {}) as AstroRuleCondition,
      effect: {
        hinglish: String((body.effect as Record<string, unknown>)?.hinglish ?? '').trim(),
        en: String((body.effect as Record<string, unknown>)?.en ?? '').trim(),
      },
      polarity: (body.polarity ?? 'positive') as AstroRulePolarity,
      weight: Number(body.weight ?? 4),
      timingHint: String(body.timingHint ?? 'Activates in relevant Dasha/Antardasha.').trim(),
      classicalBasis: String(body.classicalBasis ?? 'Astrologer Classical Principle').trim(),
      source: 'astrologer',
      confidence: Number(body.confidence ?? 0.95),
      status: (body.status ?? 'active') as AstroRuleStatus,
      version: 1,
      updatedBy: authCtx.actor,
      updatedAt: new Date().toISOString(),
      reviewReason: null,
      conflictWithIds: [],
    };

    const schema = validateRuleSchema(candidate);
    if (!schema.valid) {
      res.status(400).json({error: schema.errors.join(' '), errors: schema.errors});
      return;
    }

    const existing = await listAstroRules({system, area});
    const dedupe = detectRuleDedupeAndConflicts(candidate, existing);
    const backtest = backtestRuleOnQaCharts(candidate.condition);
    const saved = await saveAstroRule(
      {
        ...candidate,
        backtestFireRate: backtest.fireRate,
        conflictWithIds: dedupe.conflictIds,
      },
      {
        changedBy: authCtx.actor,
        changeNote: 'Created in Rules Studio by astrologer',
      }
    );
    res.status(201).json({rule: saved, backtest, dedupe});
  });

  /**
   * PUT /api/rules/:id
   * Edit/activate/turn off an existing rule; marks source: 'astrologer' on content edits, saves version history.
   */
  router.put('/rules/:id', async (req, res) => {
    const authCtx = await requireAstrologerOrAdmin(req, res);
    if (!authCtx) return;

    const existing = await getAstroRuleById(req.params.id);
    if (!existing) {
      res.status(404).json({error: 'Rule not found.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const nextStatus = (
      typeof body.status === 'string' &&
      ['candidate', 'active', 'needs_review', 'off'].includes(body.status)
        ? body.status
        : existing.status
    ) as AstroRuleStatus;

    const updated: AstroRule = {
      ...existing,
      condition: (body.condition !== undefined ? body.condition : existing.condition) as AstroRuleCondition,
      effect:
        body.effect && typeof body.effect === 'object'
          ? {
              hinglish: String((body.effect as Record<string, unknown>).hinglish ?? existing.effect.hinglish).trim(),
              en: String((body.effect as Record<string, unknown>).en ?? existing.effect.en).trim(),
            }
          : existing.effect,
      polarity: (
        typeof body.polarity === 'string' && ['positive', 'mixed', 'caution'].includes(body.polarity)
          ? body.polarity
          : existing.polarity
      ) as AstroRulePolarity,
      weight: typeof body.weight === 'number' ? body.weight : existing.weight,
      timingHint: typeof body.timingHint === 'string' ? body.timingHint.trim() : existing.timingHint,
      classicalBasis:
        typeof body.classicalBasis === 'string' ? body.classicalBasis.trim() : existing.classicalBasis,
      confidence: typeof body.confidence === 'number' ? body.confidence : existing.confidence,
      status: nextStatus,
      source: 'astrologer',
      reviewReason: nextStatus === 'active' ? null : existing.reviewReason ?? null,
      conflictWithIds: nextStatus === 'active' ? [] : existing.conflictWithIds ?? [],
    };

    const schema = validateRuleSchema(updated);
    if (!schema.valid) {
      res.status(400).json({error: schema.errors.join(' '), errors: schema.errors});
      return;
    }

    const backtest = backtestRuleOnQaCharts(updated.condition);
    const saved = await saveAstroRule(
      {
        ...updated,
        backtestFireRate: backtest.fireRate,
      },
      {
        changedBy: authCtx.actor,
        changeNote:
          typeof body.changeNote === 'string' && body.changeNote.trim()
            ? body.changeNote.trim().slice(0, 160)
            : `Updated in Rules Studio (status=${nextStatus})`,
      }
    );
    res.json({rule: saved, backtest});
  });

  /**
   * GET /api/rules/:id/versions
   * Returns saved version history snapshots for a rule.
   */
  router.get('/rules/:id/versions', async (req, res) => {
    const authCtx = await requireAstrologerOrAdmin(req, res);
    if (!authCtx) return;

    const versions = await getRuleVersionHistory(req.params.id);
    res.json({ruleId: req.params.id, versions});
  });

  /**
   * POST /api/rules/test-chart
   * Evaluates all active rules for an area (or a single draft condition) on one of the 12 qa_ charts.
   */
  router.post('/rules/test-chart', async (req, res) => {
    const authCtx = await requireAstrologerOrAdmin(req, res);
    if (!authCtx) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const chartId = typeof body.chartId === 'string' ? body.chartId : 'qa_chart_01';
    const area: AstroRuleArea = isRuleArea(body.area) ? body.area : 'career';
    const charts = getQaBenchmarkCharts();
    const target = charts.find((c) => c.id === chartId) ?? charts[0];

    let draftConditionResult: {matched: boolean; evidence: string[]; backtestFireRate: number} | null = null;
    if (body.draftCondition && typeof body.draftCondition === 'object') {
      const check = validateConditionSchema(body.draftCondition);
      if (!check.valid) {
        res.status(400).json({error: check.errors.join(' '), errors: check.errors});
        return;
      }
      const single = evaluateCondition(body.draftCondition as AstroRuleCondition, target.chart);
      const bt = backtestRuleOnQaCharts(body.draftCondition as AstroRuleCondition, charts);
      draftConditionResult = {
        matched: single.matched,
        evidence: single.evidence,
        backtestFireRate: bt.fireRate,
      };
    }

    const evaluation = evaluateRulesForChart(target.chart, area);
    res.json({
      chart: {
        id: target.id,
        label: target.label,
        ascendant: target.chart.ascendant.sign,
        moonSign: target.chart.planets.Moon.sign,
        moonNakshatra: target.chart.planets.Moon.nakshatra.name,
        dasha: `${target.chart.dasha.currentMahadasha.lord} / ${target.chart.dasha.currentAntardasha.lord}`,
        kpDasha: target.chart.kp
          ? `${target.chart.kp.kpDasha.currentMahadasha.lord} / ${target.chart.kp.kpDasha.currentAntardasha.lord}`
          : null,
      },
      evaluation,
      draftConditionResult,
    });
  });

  /**
   * POST /api/rules/gates/:area
   * Admin override for area RULES_MODE ("shadow" | "hybrid") and manualOverride pin.
   */
  router.post('/rules/gates/:area', async (req, res) => {
    const authCtx = await requireAstrologerOrAdmin(req, res);
    if (!authCtx) return;

    const area = req.params.area;
    if (!isRuleArea(area)) {
      res.status(400).json({error: 'Invalid life area.'});
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const mode: RulesMode = body.mode === 'hybrid' ? 'hybrid' : 'shadow';
    const manualOverride = body.manualOverride !== false;
    const gate = await setAreaGateMode({
      area,
      mode,
      manualOverride,
      updatedBy: authCtx.actor,
    });
    res.json({gate});
  });

  /**
   * POST /api/rules/seed
   * Triggers admin background seeding + 4-stage auto-validation for a system + area.
   */
  router.post('/rules/seed', async (req, res) => {
    const authCtx = await requireAstrologerOrAdmin(req, res);
    if (!authCtx) return;

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    if (!isRuleSystem(body.system) || !isRuleArea(body.area)) {
      res.status(400).json({error: 'Valid system ("vedic"|"kp") and area are required.'});
      return;
    }
    const count = typeof body.count === 'number' ? Math.max(1, Math.min(10, body.count)) : 5;
    try {
      const result = await runAdminRuleSeedingJob({
        system: body.system,
        area: body.area,
        count,
        triggeredBy: authCtx.actor,
      });
      res.json({ok: true, result});
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Rule seeding job failed.',
      });
    }
  });

  /**
   * POST /api/rules/nightly-eval/:area
   * Runs the blind A/B quality gate evaluation for one area across fixed qa_ questions.
   */
  router.post('/rules/nightly-eval/:area', async (req, res) => {
    const authCtx = await requireAstrologerOrAdmin(req, res);
    if (!authCtx) return;

    const area = req.params.area;
    if (!isRuleArea(area)) {
      res.status(400).json({error: 'Invalid life area.'});
      return;
    }
    const outcome = await runNightlyAreaEval({area});
    res.json({ok: true, ...outcome});
  });

  /**
   * GET /api/rules/spot-check
   * Weekly sample of 10 random recent Ask answers for astrologer spot-check.
   */
  router.get('/rules/spot-check', async (req, res) => {
    const authCtx = await requireAstrologerOrAdmin(req, res);
    if (!authCtx) return;

    const asks = await listAllAsks();
    const samples = buildWeeklyRandomSpotCheckSample(asks, 10);
    res.json({samples, totalPool: asks.length});
  });

  return router;
}
