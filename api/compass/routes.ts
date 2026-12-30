import {Router} from 'express';
import type {ChartInput} from '../../src/types/chart.ts';
import type {
  CompassStateResponse,
  ConfidenceLevel,
  PastFocusPlanSummary,
  PersonalContextItemKey,
  PillarKey,
  PillarRatingsMap,
  TrackRecordOutcome,
} from '../../src/types/compass.ts';
import {getAnyCachedUserChart} from '../chart/cache.ts';
import {computeDailyGuidance} from '../chart/factsLibrary.ts';
import {getActivePillars, getContentBundle} from '../content/store.ts';
import {getIstDateString} from '../daily/ist.ts';
import {
  getAllDailyPayloadsForUser,
  getOrCreateDailyPayload,
  getTodayEveningCheckIn,
} from '../daily/payloadService.ts';
import {
  completeWindowAction,
  computeDishaProgressState,
  computePillarBalanceScore,
  listUserDishaEvents,
  listUserTrackRecords,
  recordDishaEvent,
  recordTimingTrackRecord,
  summarizeTrackRecords,
  useDishaStreakSkip,
} from '../disha/service.ts';
import {getDecodedTokenPhone, verifyBearerToken} from '../firebaseAdmin.ts';
import {sanitizeIntakeAnswersServer} from '../guidance/guideVoice.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {
  adaptNextPlanWeekAfterCheckIn,
  archiveAndGeneratePlanOnFocusSwitch,
  computeCurrentWeekNumber,
  getOrCreateActiveDishaPlan,
  getOrCreateSecondaryMiniPlan,
  getUserDishaPlanBundle,
  listUserRecaps,
  resolvePlanTrackRecordItem,
  saveWeeklyRecap,
  togglePlanWeekAction,
} from '../plans/service.ts';
import {
  EntitlementRequiredError,
  generateClarityPack,
  listUserPacks,
  sanitizePackForUser,
} from '../packs/service.ts';
import {
  computeWeeklyCheckInDue,
  deletePersonalContextItem,
  editPersonalContextItem,
  exportAllUserDataJson,
  getOrRebuildPersonalContext,
  listUserFocusChanges,
  listUserWeeklyCheckIns,
  recordFocusChange,
  savePillarRating,
  saveWeeklyCheckIn,
} from '../personalContext/service.ts';
import {
  CANONICAL_PILLARS,
  TRUST_LINE,
  getPillarLocalizedName,
  isPillarKey,
  mapPillarToLegacySituation,
  mapSituationToPillar,
} from './pillars.ts';
import {
  evaluatePillarWindows,
  evaluateTodayWindow,
  selectSupportShelfCards,
} from './rulesEngine.ts';
import {getYourSeason} from './seasonService.ts';

const VALID_PERSONAL_CONTEXT_KEYS = new Set<PersonalContextItemKey>([
  'primary_focus',
  'secondary_focus',
  'unsettled_note',
  'pillar_ratings',
  'top_concerns',
  'constraints',
  'goals_90d',
  'preferred_language',
  'wellness_trend',
  'feedback_calibration',
  'recent_questions',
]);

function parseChartInputOptional(raw: unknown): ChartInput | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const birthDate = typeof obj.birthDate === 'string' ? obj.birthDate.trim() : '';
  const lat = Number(obj.lat);
  const lng = Number(obj.lng);
  if (!birthDate || !Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
  const timeConfidence =
    obj.timeConfidence === 'exact' ||
    obj.timeConfidence === 'approximate' ||
    obj.timeConfidence === 'unknown'
      ? obj.timeConfidence
      : 'unknown';
  return {
    birthDate,
    birthTime: typeof obj.birthTime === 'string' ? obj.birthTime : '',
    timeConfidence,
    lat,
    lng,
  };
}

function buildDishaSubRouter(): Router {
  const router = Router();

  /**
   * GET /state
   * Returns the authenticated user's Apni Disha state:
   * 5 pillars, primary/secondary focus, ratings, today's window (with basis line, concrete dates,
   * confidence, deterministic factors, if-then action), at most 1 subtle "Helpful for this phase" card,
   * focus history, past plans, weekly check-in due/overdue status, Disha calm gamification progress,
   * Track Record summary, and window actions.
   */
  router.get('/state', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    try {
      const now = new Date();
      const dateIst = getIstDateString(now);
      const langParam = typeof req.query.language === 'string' ? req.query.language : undefined;

      const [
        {bundle},
        personalContext,
        chart,
        focusHistory,
        checkIns,
        userPacks,
        dishaEvents,
        trackEntries,
      ] = await Promise.all([
        getContentBundle(false),
        getOrRebuildPersonalContext(decoded.uid),
        getAnyCachedUserChart(decoded.uid),
        listUserFocusChanges(decoded.uid),
        listUserWeeklyCheckIns(decoded.uid),
        listUserPacks(decoded.uid),
        listUserDishaEvents(decoded.uid),
        listUserTrackRecords(decoded.uid),
      ]);

      const language = normalizeLanguage(langParam ?? personalContext.preferredLanguage);
      const activePillarRows = getActivePillars(bundle);
      const completedWindowActionIds = dishaEvents
        .filter((e) => e.type === 'window_action_done' && Boolean(e.windowId))
        .map((e) => e.windowId!);

      const pillarWindows = evaluatePillarWindows({
        chart,
        personalContext,
        bundle,
        language,
        now,
        completedWindowActionIds,
      });

      const todayWindow = evaluateTodayWindow({
        chart,
        personalContext,
        pillarWindows,
        dateIst,
        language,
      });

      const todayByPillar: Partial<Record<PillarKey, typeof todayWindow>> = {};
      for (const pKey of ['dharma', 'artha', 'kama', 'moksha', 'swasthya'] as const) {
        todayByPillar[pKey] =
          pKey === personalContext.primaryFocus
            ? todayWindow
            : evaluateTodayWindow({
                chart,
                personalContext,
                pillarWindows,
                dateIst,
                language,
                pillarOverride: pKey,
              });
      }

      // Phase 1c: subtle wellness — at most 1 "Helpful for this phase" card
      const supportShelf = selectSupportShelfCards({
        personalContext,
        pillarWindows,
        bundle,
        language,
        count: 1,
      });

      const windowActions = pillarWindows.map((w) => w.windowActionTask);
      const trackRecord = summarizeTrackRecords(trackEntries);
      const dishaProgress = computeDishaProgressState({
        pillarRatings: personalContext.pillarRatings,
        primaryFocus: personalContext.primaryFocus,
        checkIns,
        focusChanges: focusHistory,
        windowActions,
        trackRecord,
        events: dishaEvents,
        language,
        now,
      });

      const pastPlans: PastFocusPlanSummary[] = userPacks.map((pack, idx) => {
        const pillar = pack.pillar ?? mapSituationToPillar(pack.situation);
        const totalSteps = pack.stepCompletions.length || 5;
        const completedSteps = pack.stepCompletions.filter(Boolean).length;
        return {
          id: pack.id,
          pillar,
          pillarName: getPillarLocalizedName(pillar, language, activePillarRows),
          situation: pack.situation,
          situationLabel: pack.situationLabel,
          headline: pack.plan.headline,
          status: pack.status,
          completedSteps,
          totalSteps,
          createdAt: pack.createdAt,
          isCurrent: idx === 0 && pillar === personalContext.primaryFocus,
        };
      });

      const weeklyCheckIn = computeWeeklyCheckInDue(checkIns, now);

      const pillars = activePillarRows.map((row) => {
        const canonical = CANONICAL_PILLARS.find((c) => c.key === row.key);
        return {
          key: row.key,
          name_en: row.name_en,
          name_hinglish: row.name_hinglish,
          name_hi: row.name_hi,
          subtitle_en: row.subtitle_en,
          subtitle_hinglish: row.subtitle_hinglish,
          subtitle_hi: row.subtitle_hi,
          description_en: row.description_en,
          description_hinglish: row.description_hinglish,
          description_hi: row.description_hi,
          icon: row.icon,
          color: row.color,
          accentBg: canonical?.accentBg ?? '#F6F1E7',
          isFoundation: row.isFoundation,
          sort_order: row.sort_order,
        };
      });

      const [dailyPayloadsByPillar, eveningCheckInToday] = await Promise.all([
        getAllDailyPayloadsForUser({
          uid: decoded.uid,
          chart,
          personalContext,
          language,
          now,
        }),
        getTodayEveningCheckIn(decoded.uid, dateIst),
      ]);

      // Align todayByPillar and primary todayWindow with the single persisted daily payload per focus
      for (const pKey of ['dharma', 'artha', 'kama', 'moksha', 'swasthya'] as const) {
        const dp = dailyPayloadsByPillar[pKey];
        const existingWin = todayByPillar[pKey];
        if (dp && existingWin) {
          todayByPillar[pKey] = {
            ...existingWin,
            windowDateRange: dp.window.dateRange,
            windowLabel: dp.window.windowLabel,
            strength: dp.window.strength,
            confidence: dp.window.confidence,
            headline: dp.focusAdvice,
            oneAction: dp.calmStep,
          };
        }
      }
      const alignedTodayWindow = todayByPillar[personalContext.primaryFocus] ?? todayWindow;
      const primaryPayload = dailyPayloadsByPillar[personalContext.primaryFocus];
      const baseDailyGuidance = computeDailyGuidance(chart, dateIst, now);
      const dailyGuidance = primaryPayload
        ? {
            ...baseDailyGuidance,
            dateIst: primaryPayload.dateIst,
            dateDisplay: primaryPayload.dateDisplay,
            weekday: primaryPayload.weekday,
            moonSign: primaryPayload.moonSign,
            moonNakshatra: primaryPayload.moonNakshatraAtRender,
            colour: primaryPayload.colour,
            luckyNumber: primaryPayload.luckyNumber,
            bestHour: primaryPayload.bestHour,
            doItem: primaryPayload.doItem,
            avoidItem: primaryPayload.avoidItem,
            whyLine: primaryPayload.whyLine,
          }
        : baseDailyGuidance;

      const response: CompassStateResponse = {
        pillars,
        primaryFocus: personalContext.primaryFocus,
        secondaryFocus: personalContext.secondaryFocus,
        pillarRatings: personalContext.pillarRatings,
        unsettledNote: personalContext.unsettledNote,
        lastUpdatedAt: personalContext.updatedAt,
        todayWindow: alignedTodayWindow,
        dailyGuidance,
        dailyPayloadsByPillar,
        eveningCheckInToday,
        ascendantBoundarySensitive: primaryPayload?.ascendantBoundarySensitive ?? false,
        ascendantBoundaryNote: primaryPayload?.ascendantBoundaryNote ?? null,
        pillarWindows,
        todayByPillar,
        supportShelf,
        focusHistory: focusHistory.slice(0, 12),
        pastPlans,
        weeklyCheckIn,
        personalContextSummary: {
          itemsCount: personalContext.items.length,
          rebuiltAt: personalContext.rebuiltAt,
          citedSignals: personalContext.items.slice(0, 4).map((i) => i.label),
        },
        dishaProgress,
        trackRecord,
        windowActions,
        trustLine: TRUST_LINE,
      };

      res.json(response);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load Apni Disha state.',
      });
    }
  });

  /**
   * POST /ratings
   */
  router.post('/ratings', async (req, res) => {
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
      const ratings = body.ratings as PillarRatingsMap;
      const unsettledNote = typeof body.unsettledNote === 'string' ? body.unsettledNote : '';
      const primaryFocus = isPillarKey(body.primaryFocus) ? body.primaryFocus : undefined;
      const secondaryFocus =
        body.secondaryFocus === null
          ? null
          : isPillarKey(body.secondaryFocus)
            ? body.secondaryFocus
            : undefined;
      const source =
        body.source === 'onboarding' ||
        body.source === 'rerate' ||
        body.source === 'checkin' ||
        body.source === 'focus_switch'
          ? body.source
          : 'rerate';

      const result = await savePillarRating({
        uid: decoded.uid,
        ratings,
        unsettledNote,
        primaryFocus,
        secondaryFocus,
        source,
      });

      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to save pillar ratings.',
      });
    }
  });

  /**
   * POST /focus
   * Switches primary (and optional secondary) focus, logs mindful_focus_switch event,
   * preserves past focus plans, and returns cached/freshly generated 90-day Disha plan.
   */
  router.post('/focus', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;

    if (!isPillarKey(body.toPillar)) {
      res.status(400).json({error: 'toPillar must be one of dharma, artha, kama, moksha, swasthya.'});
      return;
    }

    const toPillar: PillarKey = body.toPillar;
    const secondaryPillar: PillarKey | null =
      isPillarKey(body.secondaryPillar) && body.secondaryPillar !== toPillar
        ? body.secondaryPillar
        : null;
    const reason = typeof body.reason === 'string' ? body.reason : '';
    const contextAnswers = Array.isArray(body.contextAnswers)
      ? body.contextAnswers.map((v) => Number(v)).filter((n) => Number.isInteger(n))
      : undefined;
    const intakeAnswers = sanitizeIntakeAnswersServer(body.intakeAnswers);
    const language = normalizeLanguage(body.language);
    const note = typeof body.note === 'string' ? body.note.slice(0, 200) : '';
    const userName = typeof body.userName === 'string' ? body.userName : undefined;
    const userPhone =
      getDecodedTokenPhone(decoded) ??
      (typeof body.userPhone === 'string' ? body.userPhone : undefined);

    try {
      const existingCtx = await getOrRebuildPersonalContext(decoded.uid);
      const fromPillar = existingCtx.primaryFocus ?? null;

      const focusRes = await recordFocusChange({
        uid: decoded.uid,
        fromPillar,
        toPillar,
        secondaryPillar,
        reason,
        contextAnswers,
        intakeAnswers,
      });

      // Calm gamification: award mindful focus switch event when shifting focus intentionally
      if (fromPillar !== toPillar) {
        await recordDishaEvent({
          uid: decoded.uid,
          type: 'focus_switched_mindfully',
          pillar: toPillar,
          label: `Switched primary focus to ${toPillar}`,
        });
      }

      let chartInput = parseChartInputOptional(body.chartInput);
      if (!chartInput) {
        const cachedChart = await getAnyCachedUserChart(decoded.uid);
        if (cachedChart) {
          chartInput = cachedChart.input;
        }
      }

      let pack = null;
      let packError: string | null = null;
      if (chartInput && body.generatePlan !== false) {
        try {
          const gen = await generateClarityPack({
            uid: decoded.uid,
            userName,
            userPhone,
            chartInput,
            situation: mapPillarToLegacySituation(toPillar),
            pillar: toPillar,
            contextAnswers: contextAnswers ?? [0, 0, 0],
            intakeAnswers,
            note,
            language,
          });
          pack = sanitizePackForUser(gen.pack);
        } catch (err) {
          if (!(err instanceof EntitlementRequiredError)) {
            packError = err instanceof Error ? err.message : 'Unable to prepare focus plan.';
          }
        }
      }

      // Phase 2: archive previous 90-day Disha plan and generate a fresh active plan for new focus
      let dishaPlan = null;
      let dishaPlanWeeks = null;
      let archivedDishaPlans: Awaited<
        ReturnType<typeof archiveAndGeneratePlanOnFocusSwitch>
      >['archivedPlans'] = [];
      if (fromPillar !== toPillar) {
        const switched = await archiveAndGeneratePlanOnFocusSwitch({
          uid: decoded.uid,
          newPillar: toPillar,
          reason: reason || `Switched primary focus to ${toPillar}`,
          personalContext: focusRes.personalContext,
          language,
        });
        dishaPlan = switched.newPlan;
        dishaPlanWeeks = switched.newWeeks;
        archivedDishaPlans = switched.archivedPlans;
      }

      const [{bundle}, userPacks] = await Promise.all([
        getContentBundle(false),
        listUserPacks(decoded.uid),
      ]);
      const activePillarRows = getActivePillars(bundle);
      const pastPlans: PastFocusPlanSummary[] = userPacks.map((p, idx) => {
        const pillar = p.pillar ?? mapSituationToPillar(p.situation);
        const totalSteps = p.stepCompletions.length || 5;
        const completedSteps = p.stepCompletions.filter(Boolean).length;
        return {
          id: p.id,
          pillar,
          pillarName: getPillarLocalizedName(pillar, language, activePillarRows),
          situation: p.situation,
          situationLabel: p.situationLabel,
          headline: p.plan.headline,
          status: p.status,
          completedSteps,
          totalSteps,
          createdAt: p.createdAt,
          isCurrent: idx === 0 && pillar === toPillar,
        };
      });

      res.json({
        ok: true,
        focusChange: focusRes.record,
        personalContext: focusRes.personalContext,
        pack,
        ...(packError ? {packError} : {}),
        pastPlans,
        ...(dishaPlan ? {dishaPlan, dishaPlanWeeks, archivedDishaPlans} : {}),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to switch focus.',
      });
    }
  });

  /**
   * GET /plan
   * Returns the user's active 12-week 90-day Disha plan (Samajh / Kadam / Sthirta),
   * current week, optional secondary 4-week mini-plan (unlocked at Sthir 60+ pts),
   * archived plans from previous focuses, and any due Track Record prompts.
   */
  router.get('/plan', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    try {
      const langParam = typeof req.query.language === 'string' ? req.query.language : undefined;
      const [personalContext, recaps] = await Promise.all([
        getOrRebuildPersonalContext(decoded.uid),
        listUserRecaps(decoded.uid),
      ]);
      // Phase 3: no unlock walls by Disha level
      const secondaryUnlocked = true;

      const effectiveLang = langParam
        ? normalizeLanguage(langParam)
        : personalContext.preferredLanguage;
      const [planBundle, chart] = await Promise.all([
        getUserDishaPlanBundle({
          uid: decoded.uid,
          personalContext,
          secondaryUnlocked,
          language: effectiveLang,
        }),
        getAnyCachedUserChart(decoded.uid),
      ]);

      // Align Disha current week advice with the single persisted daily payload for that focus
      if (planBundle.activePlan && planBundle.activeWeeks.length > 0) {
        const dp = await getOrCreateDailyPayload({
          uid: decoded.uid,
          focus: planBundle.activePlan.pillar,
          chart,
          personalContext,
          language: effectiveLang,
        });
        planBundle.activeWeeks = planBundle.activeWeeks.map((wk) => {
          if (wk.weekNumber !== planBundle.currentWeekNumber) return wk;
          const nextActions =
            wk.actions.length > 0
              ? [{...wk.actions[0], title: dp.calmStep}, ...wk.actions.slice(1)]
              : wk.actions;
          return {
            ...wk,
            goal: dp.focusAdvice,
            windowStrength: dp.window.strength,
            confidence: dp.window.confidence,
            windowLabel: dp.window.windowLabel,
            actions: nextActions,
          };
        });
      }

      res.json({
        ...planBundle,
        latestRecap: recaps[0] ?? null,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load 90-day Disha plan.',
      });
    }
  });

  /**
   * POST /plan/weeks/:weekId/actions/:actionId
   * Marks a week's window action complete/incomplete and updates Disha points.
   */
  router.post('/plan/weeks/:weekId/actions/:actionId', async (req, res) => {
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
      const result = await togglePlanWeekAction({
        uid: decoded.uid,
        weekId: req.params.weekId,
        actionId: req.params.actionId,
        completed: typeof body.completed === 'boolean' ? body.completed : undefined,
      });
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to update week action.',
      });
    }
  });

  /**
   * POST /plan/secondary
   * Creates or returns a lighter 4-week mini-plan for a secondary focus (requires Sthir 60+ pts).
   */
  router.post('/plan/secondary', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    if (!isPillarKey(body.secondaryPillar)) {
      res
        .status(400)
        .json({error: 'secondaryPillar must be one of dharma, artha, kama, moksha, swasthya.'});
      return;
    }

    try {
      const personalContext = await getOrRebuildPersonalContext(decoded.uid);
      const result = await getOrCreateSecondaryMiniPlan({
        uid: decoded.uid,
        secondaryPillar: body.secondaryPillar,
        secondaryUnlocked: true,
        personalContext,
      });
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to create secondary mini-plan.',
      });
    }
  });

  /**
   * POST /checkin
   * Phase 2 weekly check-in loop (~20 sec):
   * - energy (1–5), focusAreaRating (1–5), whatMovedChips[], optional note, and due trackRecordResolutions[].
   * - Updates pillar balance delta, resolves due track record items, adapts next week of 90-din ki Disha plan
   *   (lighten on rating drop >= 2 or energy <= 2; stretch when actions done & rating up),
   *   persists weekly recap to `recaps`, and returns full recap card + updated state.
   */
  router.post('/checkin', async (req, res) => {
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
      const now = new Date();
      const [priorCtx, priorCheckIns] = await Promise.all([
        getOrRebuildPersonalContext(decoded.uid),
        listUserWeeklyCheckIns(decoded.uid),
      ]);
      const balanceBefore = computePillarBalanceScore(priorCtx.pillarRatings);
      const previousFocusRating =
        priorCheckIns[0]?.focusAreaRating ?? priorCtx.pillarRatings[priorCtx.primaryFocus] ?? null;
      const dueBefore = computeWeeklyCheckInDue(priorCheckIns, now);

      const activePlanRes = await getOrCreateActiveDishaPlan({
        uid: decoded.uid,
        personalContext: priorCtx,
        now,
        skipWordingPolish: true,
      });
      const currentWeekNumber = computeCurrentWeekNumber(activePlanRes.plan, now);

      const energyVal = Number(body.energy);
      const focusAreaRatingVal =
        body.focusAreaRating !== undefined && Number.isFinite(Number(body.focusAreaRating))
          ? Number(body.focusAreaRating)
          : undefined;

      const result = await saveWeeklyCheckIn({
        uid: decoded.uid,
        energy: energyVal,
        sleep: body.sleep !== undefined ? Number(body.sleep) : undefined,
        stress: body.stress !== undefined ? Number(body.stress) : undefined,
        mood: body.mood !== undefined ? Number(body.mood) : undefined,
        focusAreaRating: focusAreaRatingVal,
        whatMovedChips: Array.isArray(body.whatMovedChips)
          ? body.whatMovedChips.filter((c): c is string => typeof c === 'string')
          : undefined,
        planWeekNumber: currentWeekNumber,
        onTime: !dueBefore.overdue,
        pillarRatings:
          body.pillarRatings && typeof body.pillarRatings === 'object'
            ? (body.pillarRatings as PillarRatingsMap)
            : undefined,
        note: typeof body.note === 'string' ? body.note : '',
        now,
      });

      const checkInEv = await recordDishaEvent({
        uid: decoded.uid,
        type: 'weekly_checkin',
        weekKey: result.record.weekKey,
        label: `Weekly check-in (${result.record.weekKey})`,
        now,
      });
      let pointsEarned = checkInEv.deduplicated ? 0 : checkInEv.event.points;

      // Resolve any due Track Record items submitted inside the check-in
      let trackItemsResolved = 0;
      const resolutions = Array.isArray(body.trackRecordResolutions)
        ? body.trackRecordResolutions
        : [];
      for (const rawItem of resolutions.slice(0, 5)) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = rawItem as Record<string, unknown>;
        const windowId = typeof item.windowId === 'string' ? item.windowId.trim() : '';
        const outcome = item.outcome as TrackRecordOutcome;
        if (
          !windowId ||
          (outcome !== 'happened' && outcome !== 'partly' && outcome !== 'didnt')
        ) {
          continue;
        }
        const resolved = await resolvePlanTrackRecordItem({
          uid: decoded.uid,
          windowId,
          outcome,
          note: typeof item.note === 'string' ? item.note : '',
          now,
        });
        if (resolved.updatedWeek) {
          trackItemsResolved += 1;
          pointsEarned += resolved.pointsAwarded;
        } else {
          // Fallback for non-plan window track records
          await recordTimingTrackRecord({
            uid: decoded.uid,
            windowId,
            pillar: (isPillarKey(item.pillar) ? item.pillar : result.personalContext.primaryFocus) as PillarKey,
            windowTitle:
              typeof item.windowTitle === 'string' ? item.windowTitle : 'Timing window',
            windowDateRange:
              typeof item.windowDateRange === 'string' ? item.windowDateRange : 'Recent window',
            outcome,
            note: typeof item.note === 'string' ? item.note : '',
            now,
          });
          trackItemsResolved += 1;
          pointsEarned += 10;
        }
      }

      // Adaptation engine for next week
      const effectiveFocusRating =
        result.record.focusAreaRating ??
        result.personalContext.pillarRatings[result.personalContext.primaryFocus] ??
        3;

      const adaptation = await adaptNextPlanWeekAfterCheckIn({
        uid: decoded.uid,
        energy: result.record.energy,
        focusAreaRating: effectiveFocusRating,
        previousFocusRating,
        now,
      });

      const [updatedEvents, updatedCheckIns, updatedTrackEntries, updatedFocusChanges] =
        await Promise.all([
          listUserDishaEvents(decoded.uid),
          listUserWeeklyCheckIns(decoded.uid),
          listUserTrackRecords(decoded.uid),
          listUserFocusChanges(decoded.uid),
        ]);

      const balanceAfter = computePillarBalanceScore(result.personalContext.pillarRatings);
      const balanceDelta = balanceAfter - balanceBefore;
      const trackSummary = summarizeTrackRecords(updatedTrackEntries);
      const dishaProgress = computeDishaProgressState({
        pillarRatings: result.personalContext.pillarRatings,
        primaryFocus: result.personalContext.primaryFocus,
        checkIns: updatedCheckIns,
        focusChanges: updatedFocusChanges,
        windowActions: [],
        trackRecord: trackSummary,
        events: updatedEvents,
        language: result.personalContext.preferredLanguage,
        now,
      });

      const nextWeek = adaptation.adaptedWeek;
      const recapId = `recap_${decoded.uid}_${result.record.weekKey}`;
      const recap = {
        id: recapId,
        uid: decoded.uid,
        weekKey: result.record.weekKey,
        checkInId: result.record.id,
        planId: activePlanRes.plan.id,
        primaryFocus: result.personalContext.primaryFocus,
        primaryFocusLabel: getPillarLocalizedName(
          result.personalContext.primaryFocus,
          result.personalContext.preferredLanguage
        ),
        energy: result.record.energy,
        focusAreaRating: effectiveFocusRating,
        focusRatingDelta:
          previousFocusRating !== null ? effectiveFocusRating - previousFocusRating : null,
        whatMovedChips: result.record.whatMovedChips ?? [],
        pointsEarned,
        streakWeeks: dishaProgress.weeklyStreak.currentWeeks,
        balanceBefore,
        balanceAfter,
        balanceDelta,
        trackItemsResolved,
        adaptationApplied: adaptation.mode,
        adaptationSummary: adaptation.summary,
        nextWeekNumber: nextWeek?.weekNumber ?? null,
        nextWeekGoal: nextWeek?.goal ?? null,
        nextWeekWindow: nextWeek
          ? `${nextWeek.dateRangeLabel} · ${nextWeek.windowLabel}`
          : null,
        createdAt: now.toISOString(),
      };
      await saveWeeklyRecap(recap);

      res.json({
        ok: true,
        ...result,
        recap,
        adaptedNextWeek: adaptation.adaptedWeek,
        adaptationMode: adaptation.mode,
        dishaProgress,
        trackRecord: trackSummary,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to save weekly check-in.',
      });
    }
  });

  /**
   * POST /window-action
   * Marks a timing-window action complete and awards Disha points (calm, deduplicated per windowId).
   */
  router.post('/window-action', async (req, res) => {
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
      const result = await completeWindowAction({
        uid: decoded.uid,
        windowId: typeof body.windowId === 'string' ? body.windowId : '',
        pillar: (isPillarKey(body.pillar) ? body.pillar : 'dharma') as PillarKey,
        title: typeof body.title === 'string' ? body.title : undefined,
      });
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to complete window action.',
      });
    }
  });

  /**
   * POST /track-record
   * Logs user's honest timing verification: Happened / Partly / Didn't.
   */
  router.post('/track-record', async (req, res) => {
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
      const result = await recordTimingTrackRecord({
        uid: decoded.uid,
        windowId: typeof body.windowId === 'string' ? body.windowId : '',
        pillar: (isPillarKey(body.pillar) ? body.pillar : 'dharma') as PillarKey,
        windowTitle: typeof body.windowTitle === 'string' ? body.windowTitle : 'Timing window',
        windowDateRange:
          typeof body.windowDateRange === 'string' ? body.windowDateRange : 'Current window',
        confidence:
          body.confidence === 'High' || body.confidence === 'Medium' || body.confidence === 'Low'
            ? (body.confidence as ConfidenceLevel)
            : 'Medium',
        outcome: body.outcome as TrackRecordOutcome,
        note: typeof body.note === 'string' ? body.note : '',
      });
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to save track-record entry.',
      });
    }
  });

  /**
   * POST /streak-skip
   * Uses the calm 1 free weekly skip so users can pause without losing momentum.
   */
  router.post('/streak-skip', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    try {
      const result = await useDishaStreakSkip(decoded.uid);
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to apply weekly free skip.',
      });
    }
  });

  /**
   * GET /recap
   * Returns the shareable weekly recap card with strictly ZERO birth data.
   */
  router.get('/recap', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    try {
      const now = new Date();
      const [
        {bundle},
        personalContext,
        chart,
        focusHistory,
        checkIns,
        dishaEvents,
        trackEntries,
      ] = await Promise.all([
        getContentBundle(false),
        getOrRebuildPersonalContext(decoded.uid),
        getAnyCachedUserChart(decoded.uid),
        listUserFocusChanges(decoded.uid),
        listUserWeeklyCheckIns(decoded.uid),
        listUserDishaEvents(decoded.uid),
        listUserTrackRecords(decoded.uid),
      ]);

      const completedWindowActionIds = dishaEvents
        .filter((e) => e.type === 'window_action_done' && Boolean(e.windowId))
        .map((e) => e.windowId!);

      const pillarWindows = evaluatePillarWindows({
        chart,
        personalContext,
        bundle,
        now,
        completedWindowActionIds,
      });

      const progress = computeDishaProgressState({
        pillarRatings: personalContext.pillarRatings,
        primaryFocus: personalContext.primaryFocus,
        checkIns,
        focusChanges: focusHistory,
        windowActions: pillarWindows.map((w) => w.windowActionTask),
        trackRecord: summarizeTrackRecords(trackEntries),
        events: dishaEvents,
        language: personalContext.preferredLanguage,
        now,
      });

      res.json({recap: progress.weeklyRecap});
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to build weekly recap.',
      });
    }
  });

  /**
   * GET /season
   */
  router.get('/season', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    try {
      const language =
        typeof req.query.language === 'string' ? normalizeLanguage(req.query.language) : undefined;
      const birthPlaceLabel =
        typeof req.query.birthPlaceLabel === 'string'
          ? req.query.birthPlaceLabel.trim().slice(0, 120)
          : undefined;

      const chartInput = parseChartInputOptional({
        birthDate: req.query.birthDate,
        birthTime: req.query.birthTime,
        timeConfidence: req.query.timeConfidence,
        lat: req.query.lat,
        lng: req.query.lng,
      });

      const season = await getYourSeason({
        uid: decoded.uid,
        chartInput,
        birthPlaceLabel,
        language,
      });
      res.json(season);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load Your Season.',
      });
    }
  });

  /**
   * GET /personal-context
   */
  router.get('/personal-context', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const personalContext = await getOrRebuildPersonalContext(decoded.uid);
    res.json({personalContext});
  });

  /**
   * PATCH /personal-context
   */
  router.patch('/personal-context', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const key = body.key as PersonalContextItemKey;
    const value = typeof body.value === 'string' ? body.value : '';

    if (!VALID_PERSONAL_CONTEXT_KEYS.has(key)) {
      res.status(400).json({error: 'Invalid personal context item key.'});
      return;
    }

    try {
      const personalContext = await editPersonalContextItem(decoded.uid, key, value);
      res.json({ok: true, personalContext});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to update personal context item.',
      });
    }
  });

  /**
   * DELETE /personal-context/:itemKey
   */
  router.delete('/personal-context/:itemKey', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const key = req.params.itemKey as PersonalContextItemKey;
    if (!VALID_PERSONAL_CONTEXT_KEYS.has(key)) {
      res.status(400).json({error: 'Invalid personal context item key.'});
      return;
    }

    try {
      const personalContext = await deletePersonalContextItem(decoded.uid, key);
      res.json({ok: true, personalContext});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to remove personal context item.',
      });
    }
  });

  /**
   * GET /export
   */
  router.get('/export', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const data = await exportAllUserDataJson(decoded.uid);
    const dateStamp = getIstDateString(new Date());
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="divyantar-my-data-${dateStamp}.json"`
    );
    res.send(JSON.stringify(data, null, 2));
  });

  return router;
}

export function createCompassRouter(): Router {
  const router = Router();
  const sub = buildDishaSubRouter();
  // Mount under both /disha (canonical Phase 1c) and /compass (backward compatibility)
  router.use('/disha', sub);
  router.use('/compass', sub);
  return router;
}
