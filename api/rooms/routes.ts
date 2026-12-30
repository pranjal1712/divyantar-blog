import {Router} from 'express';
import type {PillarKey} from '../../src/types/compass.ts';
import type {
  CareerPipelineStage,
  DecisionCheckInOutcome,
  DecisionFeelingOutcome,
  MoneyDecisionType,
  OfferCompareRowInput,
  V2MeasureEventType,
} from '../../src/types/rooms.ts';
import {resolveUserChart} from '../chart/resolveUserChart.ts';
import {isPillarKey} from '../compass/pillars.ts';
import {getIstDateString} from '../daily/ist.ts';
import {verifyBearerToken} from '../firebaseAdmin.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {getUserProfileAdmin} from '../onboarding/service.ts';
import {getOrRebuildPersonalContext} from '../personalContext/service.ts';
import {FirestorePersistenceError} from '../storageHealth.ts';
import {
  acceptTodayMove,
  addCareerPipelineItem,
  buildReportSamplePreview,
  buildRoomsBundle,
  buildSundayReviewSummary,
  buildTentativeJournalPattern,
  evaluateCareerOfferCompare,
  evaluateMoneyDecisionCheck,
  listSavedDecisions,
  listUserOpenLoops,
  lockCareerCandidateDate,
  logV2MeasureEvent,
  rankCareerCandidateDates,
  recordDailyMoveOutcome,
  recordDecisionCheckIn,
  saveCashRunway,
  saveDecisionToJournal,
  sortBrainDumpAndSaveLoops,
  updateCareerPipelineStage,
  updateOpenLoop,
} from './service.ts';

const VALID_MONEY_DECISION_TYPES = new Set<MoneyDecisionType>([
  'lend',
  'sign_deal',
  'big_purchase',
  'switch_work',
  'invest_learn_only',
]);

const VALID_PIPELINE_STAGES = new Set<CareerPipelineStage>([
  'applied',
  'talking',
  'offer',
  'closed',
]);

const VALID_DECISION_OUTCOMES = new Set<DecisionCheckInOutcome>([
  'as_planned',
  'better',
  'worse',
  'not_yet',
]);

const VALID_DECISION_FEELINGS = new Set<DecisionFeelingOutcome>(['lighter', 'heavier']);

const VALID_MEASURE_TYPES = new Set<V2MeasureEventType>([
  'loop_created',
  'loop_settled',
  'decision_logged',
  'decision_checkin',
  'tool_opened',
  'brain_dump_sorted',
  'move_accepted',
  'move_checked_in',
]);

function cleanString(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

function toFiniteNumber(raw: unknown, fallback = 0): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function sendRoomsError(
  res: import('express').Response,
  err: unknown,
  fallbackMessage: string
): void {
  if (err instanceof FirestorePersistenceError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      storageMode: 'memory',
    });
    return;
  }
  const message = err instanceof Error ? err.message : fallbackMessage;
  res.status(500).json({error: message});
}

export function createRoomsRouter(): Router {
  const router = Router();

  /**
   * GET /api/rooms/bundle
   * Single unified Product v2 payload: Today 24h ring, 7-day strip, 14-day Money strip,
   * 90-day Disha heat-map, open loops, Sunday review summary, Today's Move,
   * Money Runway, Decision Journal, Career Pipeline, Career Locks, and context prompts.
   */
  router.get('/rooms/bundle', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    try {
      const now = new Date();
      const dateIst = getIstDateString(now);
      const profile = await getUserProfileAdmin(decoded.uid).catch(() => null);
      const personalCtx = await getOrRebuildPersonalContext(decoded.uid).catch(() => null);
      const rawArea = typeof req.query.area === 'string' ? req.query.area : undefined;
      const area: PillarKey = isPillarKey(rawArea)
        ? rawArea
        : isPillarKey(profile?.activeHomeTab)
          ? profile.activeHomeTab
          : isPillarKey(profile?.primaryFocus)
            ? profile.primaryFocus
            : 'dharma';
      const language = normalizeLanguage(
        typeof req.query.language === 'string' ? req.query.language : profile?.language
      );
      const chart = await resolveUserChart({uid: decoded.uid, dateIst, profile});

      const bundle = await buildRoomsBundle({
        uid: decoded.uid,
        area,
        language,
        chart,
        personalContext: personalCtx,
        now,
      });

      res.json(bundle);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load rooms bundle.';
      res.status(500).json({error: message});
    }
  });

  /**
   * POST /api/rooms/brain-dump
   * "Tell me everything" — safety gate has ALREADY run before this handler.
   * Claude (non-astro) splits text into worries, extracts dates, sorts into 4 piles, saves open loops.
   */
  router.post('/rooms/brain-dump', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawText = cleanString(body.rawText ?? body.text, 2400);
    if (rawText.length < 3) {
      res.status(400).json({error: 'Please write or speak at least a few words first.'});
      return;
    }

    try {
      const now = new Date();
      const dateIst = getIstDateString(now);
      const profile = await getUserProfileAdmin(decoded.uid).catch(() => null);
      const area: PillarKey = isPillarKey(body.area)
        ? body.area
        : isPillarKey(profile?.activeHomeTab)
          ? profile.activeHomeTab
          : 'dharma';
      const language = normalizeLanguage(body.language ?? profile?.language);
      const chart = await resolveUserChart({uid: decoded.uid, dateIst, profile}).catch(() => null);

      const result = await sortBrainDumpAndSaveLoops({
        uid: decoded.uid,
        rawText,
        defaultArea: area,
        language,
        chart,
        now,
      });

      res.json(result);
    } catch (err) {
      sendRoomsError(res, err, 'Unable to sort right now.');
    }
  });

  /**
   * PATCH /api/rooms/open-loops/:loopId
   * Actions: 'settle' (with optional whatHelped), 'halve_redate' (+7d & smaller step),
   * 'toggle_alert' (alertEnabled), 'park'.
   */
  router.patch('/rooms/open-loops/:loopId', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const loopId = cleanString(req.params.loopId, 64);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const action = cleanString(body.action, 24);
    if (
      action !== 'settle' &&
      action !== 'halve_redate' &&
      action !== 'toggle_alert' &&
      action !== 'park' &&
      action !== 'set_due_date'
    ) {
      res.status(400).json({error: 'Unknown loop action.'});
      return;
    }

    const rawDueDate =
      body.dueDate === null
        ? null
        : typeof body.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate.trim())
          ? body.dueDate.trim()
          : undefined;

    try {
      const updated = await updateOpenLoop({
        uid: decoded.uid,
        loopId,
        action,
        settledReason: cleanString(body.settledReason ?? body.whatHelped, 240) || undefined,
        alertEnabled: typeof body.alertEnabled === 'boolean' ? body.alertEnabled : undefined,
        dueDate: rawDueDate,
        now: new Date(),
      });
      if (!updated) {
        res.status(404).json({error: 'Open loop not found.'});
        return;
      }
      const loops = await listUserOpenLoops(decoded.uid);
      res.json({
        ok: true,
        loop: updated,
        openLoops: loops,
        sundayReview: buildSundayReviewSummary(loops),
      });
    } catch (err) {
      sendRoomsError(res, err, 'Unable to update open loop.');
    }
  });

  /**
   * POST /api/rooms/daily-move
   * Accept Today's Move ("I'll do this") — persists for next-morning 1-tap check-in.
   */
  router.post('/rooms/daily-move', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const text = cleanString(body.text, 240);
    if (!text) {
      res.status(400).json({error: 'Move text is required.'});
      return;
    }
    const area: PillarKey = isPillarKey(body.area) ? body.area : 'dharma';
    const linkedLoopId = cleanString(body.linkedLoopId, 64) || null;

    try {
      const record = await acceptTodayMove({
        uid: decoded.uid,
        area,
        text,
        loopId: linkedLoopId,
        now: new Date(),
      });
      res.json({ok: true, move: record});
    } catch (err) {
      sendRoomsError(res, err, 'Unable to save today move.');
    }
  });

  /**
   * POST /api/rooms/daily-move/:moveId/outcome
   * Next-morning 1-tap response to "How did it go?" (done / partly / not_yet).
   */
  router.post('/rooms/daily-move/:moveId/outcome', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const moveId = cleanString(req.params.moveId, 64);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const outcome = cleanString(body.outcome, 24);
    if (outcome !== 'done' && outcome !== 'partly' && outcome !== 'not_yet') {
      res.status(400).json({error: 'Outcome must be done, partly, or not_yet.'});
      return;
    }

    try {
      const record = await recordDailyMoveOutcome({
        uid: decoded.uid,
        moveId,
        outcome,
        now: new Date(),
      });
      if (!record) {
        res.status(404).json({error: 'Daily move not found.'});
        return;
      }
      res.json({ok: true, move: record});
    } catch (err) {
      sendRoomsError(res, err, 'Unable to save outcome.');
    }
  });

  /**
   * POST /api/rooms/money/runway
   * M5 Cash Runway (plain math, zero astrology): savings + monthly spend -> months meter.
   */
  router.post('/rooms/money/runway', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const savingsInr = Math.max(0, toFiniteNumber(body.savingsInr, -1));
    const monthlySpendInr = Math.max(0, toFiniteNumber(body.monthlySpendInr, -1));
    if (monthlySpendInr <= 0) {
      res.status(400).json({error: 'Please enter a monthly spend greater than zero.'});
      return;
    }

    try {
      const runway = await saveCashRunway({
        uid: decoded.uid,
        savingsInr,
        monthlySpendInr,
        now: new Date(),
      });
      res.json({ok: true, runway});
    } catch (err) {
      sendRoomsError(res, err, 'Unable to save cash runway.');
    }
  });

  /**
   * POST /api/rooms/money/decision-check
   * M2 + M3 Money Decision Check:
   * Strict provider split: Claude = non-astro fact-check flags + safer version;
   * Engine + Gemini = timing strip wording ONLY.
   */
  router.post('/rooms/money/decision-check', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawDecisionType = cleanString(body.decisionType, 32);
    const decisionType = (
      rawDecisionType === 'invest_learn' ? 'invest_learn_only' : rawDecisionType
    ) as MoneyDecisionType;
    if (!VALID_MONEY_DECISION_TYPES.has(decisionType)) {
      res.status(400).json({error: 'Please pick a valid decision type.'});
      return;
    }

    const now = new Date();
    const dateIst = getIstDateString(now);
    const decideByDate =
      cleanString(body.decideByDate, 16) || dateIst;
    const amountInr = Math.max(0, toFiniteNumber(body.amountInr, 0));

    try {
      const profile = await getUserProfileAdmin(decoded.uid).catch(() => null);
      const language = normalizeLanguage(body.language ?? profile?.language);
      const chart = await resolveUserChart({uid: decoded.uid, dateIst, profile});

      const verdict = await evaluateMoneyDecisionCheck({
        uid: decoded.uid,
        input: {
          decisionType,
          title: cleanString(body.title, 160),
          amountInr,
          decideByDate,
          canLoseFully: Boolean(body.canLoseFully),
          hasWrittenNote: Boolean(body.hasWrittenNote ?? body.writtenNote),
          note: cleanString(body.note ?? body.notes, 400) || undefined,
          language,
        },
        chart,
        now,
      });

      res.json({ok: true, verdict});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to check decision right now.';
      res.status(500).json({error: message});
    }
  });

  /**
   * POST /api/rooms/decisions
   * Save a Money decision or Career Offer decision to the Decision Journal.
   */
  router.post('/rooms/decisions', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const title = cleanString(body.title, 180);
    if (!title) {
      res.status(400).json({error: 'Decision title is required.'});
      return;
    }

    const area: 'artha' | 'dharma' = body.area === 'dharma' ? 'dharma' : 'artha';
    const verdictChipRaw = cleanString(body.verdictChip, 24);
    const verdictChip =
      verdictChipRaw === 'Go' || verdictChipRaw === 'go'
        ? 'Go'
        : verdictChipRaw === 'Prepare first' || verdictChipRaw === 'prepare_first'
          ? 'Prepare first'
          : 'Wait & prepare';

    try {
      const result = await saveDecisionToJournal({
        uid: decoded.uid,
        area,
        kind: area === 'dharma' ? 'career_offer' : 'money_check',
        decisionType: cleanString(body.decisionType, 32) || 'sign_deal',
        title,
        amountInr:
          body.amountInr !== undefined && body.amountInr !== null
            ? Math.max(0, toFiniteNumber(body.amountInr, 0))
            : null,
        decideByDate: cleanString(body.decideByDate, 16) || getIstDateString(new Date()),
        verdictChip,
        inWindow: Boolean(body.inWindow ?? body.inGoodWindow),
        saferVersion: cleanString(body.saferVersion, 260),
        timingLabel: cleanString(body.timingLabel ?? body.timingLine, 260),
        factCheckFlags: Array.isArray(body.factCheckFlags)
          ? body.factCheckFlags.map((f) => cleanString(f, 160)).filter(Boolean)
          : [],
        remindOnDate:
          /^\d{4}-\d{2}-\d{2}$/.test(cleanString(body.remindOnDate, 16))
            ? cleanString(body.remindOnDate, 16)
            : null,
        now: new Date(),
      });
      const allDecisions = await listSavedDecisions(decoded.uid);
      res.json({
        ok: true,
        decision: result,
        journal: {
          decisions: allDecisions,
          tentativePattern: buildTentativeJournalPattern(allDecisions),
        },
      });
    } catch (err) {
      sendRoomsError(res, err, 'Unable to save decision.');
    }
  });

  /**
   * POST /api/rooms/decisions/:decisionId/checkin
   * M6/M7 1-tap day-after check-in (as_planned/better/worse/not_yet + lighter/heavier).
   */
  router.post('/rooms/decisions/:decisionId/checkin', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const decisionId = cleanString(req.params.decisionId, 64);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const outcome = cleanString(body.outcome, 24) as DecisionCheckInOutcome;
    const rawFeeling = cleanString(body.feeling, 24);
    const feeling: DecisionFeelingOutcome = rawFeeling === 'heavier' ? 'heavier' : 'lighter';
    if (!VALID_DECISION_OUTCOMES.has(outcome)) {
      res.status(400).json({error: 'Invalid decision check-in outcome.'});
      return;
    }
    if (!VALID_DECISION_FEELINGS.has(feeling)) {
      res.status(400).json({error: 'Invalid decision check-in feeling.'});
      return;
    }

    try {
      const updated = await recordDecisionCheckIn({
        uid: decoded.uid,
        decisionId,
        outcome,
        feeling,
        now: new Date(),
      });
      if (!updated) {
        res.status(404).json({error: 'Saved decision not found.'});
        return;
      }
      const allDecisions = await listSavedDecisions(decoded.uid);
      res.json({
        ok: true,
        decision: updated,
        journal: {
          decisions: allDecisions,
          tentativePattern: buildTentativeJournalPattern(allDecisions),
        },
      });
    } catch (err) {
      sendRoomsError(res, err, 'Unable to record check-in.');
    }
  });

  /**
   * POST /api/rooms/career/day-ranker
   * K4 Career Day Ranker: 2-4 candidate dates -> Best / Fine / Avoid with Engine/Gemini 1-line reason.
   */
  router.post('/rooms/career/day-ranker', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawDates = Array.isArray(body.candidateDates) ? body.candidateDates : [];
    const candidateDates = rawDates
      .map((d) => cleanString(d, 16))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .slice(0, 4);

    if (candidateDates.length < 2) {
      res.status(400).json({error: 'Please choose 2 to 4 candidate dates.'});
      return;
    }

    try {
      const now = new Date();
      const dateIst = getIstDateString(now);
      const profile = await getUserProfileAdmin(decoded.uid).catch(() => null);
      const language = normalizeLanguage(body.language ?? profile?.language);
      const chart = await resolveUserChart({uid: decoded.uid, dateIst, profile});

      const rankedRes = await rankCareerCandidateDates({
        uid: decoded.uid,
        dates: candidateDates,
        chart,
        language,
        now,
      });

      res.json({ok: true, ranked: rankedRes.ranked, astroModel: rankedRes.astroModel});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to rank dates right now.';
      res.status(500).json({error: message});
    }
  });

  /**
   * POST /api/rooms/career/lock-date
   * Lock a ranked career date — schedules reminders 2 nights before + morning of.
   */
  router.post('/rooms/career/lock-date', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const dateIst = cleanString(body.dateIst ?? body.dateIso, 16);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIst)) {
      res.status(400).json({error: 'Please provide a valid date (YYYY-MM-DD).'});
      return;
    }

    try {
      const locked = await lockCareerCandidateDate({
        uid: decoded.uid,
        label: cleanString(body.label ?? body.title, 140) || 'Important work date',
        dateIst,
        bestSlot: cleanString(body.bestSlot ?? body.slotLabel, 64) || '10:00–11:30 AM',
        now: new Date(),
      });
      res.json({ok: true, lock: locked});
    } catch (err) {
      sendRoomsError(res, err, 'Unable to lock date.');
    }
  });

  /**
   * POST /api/rooms/career/offer-compare
   * K6 Offer Compare: structured comparison table + regret test + Engine/Gemini HR call timing chip.
   */
  router.post('/rooms/career/offer-compare', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawOffers = Array.isArray(body.offers) ? body.offers : [];
    const offers: OfferCompareRowInput[] = rawOffers
      .slice(0, 3)
      .map((item, idx) => {
        const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        return {
          id: cleanString(o.id, 32) || `opt_${idx + 1}`,
          label: cleanString(o.label ?? o.name, 80) || `Option ${idx + 1}`,
          pay: cleanString(o.pay, 48) || '—',
          growth: String(o.growth ?? '3').slice(0, 40),
          commute: String(o.commute ?? '3').slice(0, 40),
          manager: String(o.manager ?? '3').slice(0, 40),
        };
      });

    if (offers.length < 2) {
      res.status(400).json({error: 'Please enter at least 2 options to compare.'});
      return;
    }

    try {
      const now = new Date();
      const dateIst = getIstDateString(now);
      const profile = await getUserProfileAdmin(decoded.uid).catch(() => null);
      const language = normalizeLanguage(body.language ?? profile?.language);
      const chart = await resolveUserChart({uid: decoded.uid, dateIst, profile});

      const result = await evaluateCareerOfferCompare({
        uid: decoded.uid,
        offers,
        chart,
        language,
        now,
      });

      res.json({ok: true, result});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to compare offers.';
      res.status(500).json({error: message});
    }
  });

  /**
   * POST /api/rooms/career/pipeline
   * K5 Job/Application Pipeline: add application -> automatically sets day-6 follow-up reminder.
   */
  router.post('/rooms/career/pipeline', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const company = cleanString(body.company, 100);
    const role = cleanString(body.role ?? body.roleTitle, 120);
    if (!company && !role) {
      res.status(400).json({error: 'Please enter a company or role.'});
      return;
    }
    const stageRaw = cleanString(body.stage, 24) as CareerPipelineStage;
    const stage: CareerPipelineStage = VALID_PIPELINE_STAGES.has(stageRaw) ? stageRaw : 'applied';

    try {
      const item = await addCareerPipelineItem({
        uid: decoded.uid,
        company: company || 'Role',
        role: role || company,
        stage,
        note: cleanString(body.note ?? body.notes, 240) || undefined,
        now: new Date(),
      });
      res.json({ok: true, item});
    } catch (err) {
      sendRoomsError(res, err, 'Unable to add pipeline item.');
    }
  });

  /**
   * PATCH /api/rooms/career/pipeline/:itemId
   * Update stage on a pipeline item (applied / talking / offer / closed).
   */
  router.patch('/rooms/career/pipeline/:itemId', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const itemId = cleanString(req.params.itemId, 64);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const stage = cleanString(body.stage, 24) as CareerPipelineStage;
    if (!VALID_PIPELINE_STAGES.has(stage)) {
      res.status(400).json({error: 'Invalid pipeline stage.'});
      return;
    }

    try {
      const item = await updateCareerPipelineStage({
        uid: decoded.uid,
        itemId,
        stage,
        now: new Date(),
      });
      if (!item) {
        res.status(404).json({error: 'Pipeline item not found.'});
        return;
      }
      res.json({ok: true, item});
    } catch (err) {
      sendRoomsError(res, err, 'Unable to update pipeline item.');
    }
  });

  /**
   * GET /api/rooms/report-preview
   * ₹499 Report page: icon grid of what's inside + ONE real unlocked sample section
   * computed directly from the user's chart. Zero testimonials, zero fake strikethrough prices.
   */
  router.get('/rooms/report-preview', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    try {
      const now = new Date();
      const dateIst = getIstDateString(now);
      const profile = await getUserProfileAdmin(decoded.uid).catch(() => null);
      const area: PillarKey = isPillarKey(req.query.area)
        ? req.query.area
        : isPillarKey(profile?.activeHomeTab)
          ? profile.activeHomeTab
          : 'dharma';
      const language = normalizeLanguage(
        typeof req.query.language === 'string' ? req.query.language : profile?.language
      );
      const chart = await resolveUserChart({uid: decoded.uid, dateIst, profile});

      const preview = await buildReportSamplePreview({
        uid: decoded.uid,
        area,
        language,
        chart,
        now,
      });

      res.json(preview);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load report preview.';
      res.status(500).json({error: message});
    }
  });

  /**
   * POST /api/rooms/measure
   * Lightweight measure event (tool_opened, room_opened) for Admin Console Insights.
   */
  router.post('/rooms/measure', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawEvent = cleanString(body.eventType ?? body.event, 32);
    const eventType = (rawEvent === 'room_opened' ? 'tool_opened' : rawEvent) as V2MeasureEventType;
    if (!VALID_MEASURE_TYPES.has(eventType)) {
      res.status(400).json({error: 'Unknown measure event type.'});
      return;
    }

    try {
      await logV2MeasureEvent({
        uid: decoded.uid,
        event: eventType,
        area: isPillarKey(body.area) ? body.area : 'dharma',
        toolKey: cleanString(body.toolKey, 48) || undefined,
        now: new Date(),
      });
      res.json({ok: true});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to log measure.';
      res.status(500).json({error: message});
    }
  });

  return router;
}
