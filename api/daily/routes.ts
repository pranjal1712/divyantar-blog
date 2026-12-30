import {Router} from 'express';
import type {ChartInput} from '../../src/types/chart.ts';
import {verifyBearerToken} from '../firebaseAdmin.ts';
import {sanitizeIntakeAnswersServer} from '../guidance/guideVoice.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {normalizeSituation} from '../mockData.ts';
import {isPillarKey} from '../compass/pillars.ts';
import {getAnyCachedUserChart} from '../chart/cache.ts';
import {resolveUserChart} from '../chart/resolveUserChart.ts';
import {getUserProfileAdmin} from '../onboarding/service.ts';
import {getOrRebuildPersonalContext, rebuildPersonalContext} from '../personalContext/service.ts';
import {createOpenLoopFromContextChip} from '../rooms/service.ts';
import {FirestorePersistenceError} from '../storageHealth.ts';
import {getIstDateString} from './ist.ts';
import {
  deleteUserDailyPayloadData,
  getOrCreateDailyPayload,
  getTodayEveningCheckIn,
  saveEveningCheckIn,
  type EveningCheckInFeeling,
} from './payloadService.ts';
import {
  deleteUserDailyData,
  getDailyStatus,
  isValidMoodLabel,
  openOrGenerateDailyNote,
  rateDailyNote,
  saveDailyMood,
} from './service.ts';

export function createDailyRouter(): Router {
  const router = Router();

  /**
   * GET /api/daily-note/status
   * Returns today's IST cached note (if opened), today's mood, last 3 moods,
   * real IST streak, Mon-Sun week dots, and Day 7 Timing Check reward state.
   */
  router.get('/daily-note/status', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    try {
      const language = normalizeLanguage(req.query.language);
      const status = await getDailyStatus(decoded.uid, new Date(), language);
      res.json(status);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load daily status.';
      res.status(500).json({error: message});
    }
  });

  /**
   * POST /api/daily-note/open
   * Generates today's IST note once on first open (cached in dailyNotes/{uid}_{yyyy-mm-dd}),
   * marks it read, and returns updated streak & week dots.
   */
  router.post('/daily-note/open', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const situation = normalizeSituation(body.situation);
      const contextAnswers = Array.isArray(body.contextAnswers)
        ? body.contextAnswers.filter((n): n is number => typeof n === 'number' && Number.isInteger(n))
        : undefined;
      const chartInput =
        body.chartInput && typeof body.chartInput === 'object'
          ? (body.chartInput as ChartInput)
          : undefined;
      const intakeAnswers = sanitizeIntakeAnswersServer(body.intakeAnswers);
      const language = normalizeLanguage(body.language);
      const pillar = isPillarKey(body.pillar) ? body.pillar : undefined;

      const result = await openOrGenerateDailyNote({
        uid: decoded.uid,
        situation,
        pillar,
        contextAnswers,
        intakeAnswers,
        chartInput,
        language,
      });

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to open today’s note.';
      res.status(400).json({error: message});
    }
  });

  /**
   * POST /api/daily-note/mood
   * Saves one-tap mood (Calm, Okay, Stretched, Low, Hopeful) into moods/{uid}_{yyyy-mm-dd}.
   */
  router.post('/daily-note/mood', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    if (!isValidMoodLabel(body.mood)) {
      res.status(400).json({
        error: 'Please pick one of: Calm, Okay, Stretched, Low, or Hopeful.',
      });
      return;
    }

    try {
      const result = await saveDailyMood(decoded.uid, body.mood);
      await rebuildPersonalContext(decoded.uid).catch(() => {});
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to save mood.';
      res.status(400).json({error: message});
    }
  });

  /**
   * POST /api/daily-note/rate
   * Allows a user to rate today's daily note (accurate / partly / not_really + optional comment).
   */
  router.post('/daily-note/rate', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const noteId = typeof body.noteId === 'string' ? body.noteId.trim() : '';
    const rating = body.rating;
    const comment = typeof body.comment === 'string' ? body.comment : '';
    if (!noteId) {
      res.status(400).json({error: 'noteId is required.'});
      return;
    }
    if (rating !== 'accurate' && rating !== 'partly' && rating !== 'not_really') {
      res.status(400).json({error: 'rating must be accurate, partly, or not_really.'});
      return;
    }
    try {
      const note = await rateDailyNote(decoded.uid, noteId, rating, comment);
      await rebuildPersonalContext(decoded.uid).catch(() => {});
      res.json({ok: true, note});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Unable to save rating.'});
    }
  });

  /**
   * GET /api/daily/payload
   * Returns the ONE persisted daily payload for uid + focus + IST date + language.
   */
  router.get('/daily/payload', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    try {
      const now = new Date();
      const dateIst = getIstDateString(now);
      const [personalContext, chart, eveningCheckInToday] = await Promise.all([
        getOrRebuildPersonalContext(decoded.uid),
        getAnyCachedUserChart(decoded.uid),
        getTodayEveningCheckIn(decoded.uid, dateIst),
      ]);
      const focus = isPillarKey(req.query.focus) ? req.query.focus : personalContext.primaryFocus;
      const language = normalizeLanguage(
        typeof req.query.language === 'string'
          ? req.query.language
          : personalContext.preferredLanguage
      );
      const payload = await getOrCreateDailyPayload({
        uid: decoded.uid,
        focus,
        chart,
        personalContext,
        language,
        now,
      });
      res.json({payload, eveningCheckInToday});
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load daily payload.',
      });
    }
  });

  /**
   * POST /api/daily/context-chip
   * 1-tap Cold Start Context Card: creates an open loop for the selected area + chip
   * and immediately regenerates today's personalized daily payload for that area.
   */
  router.post('/daily/context-chip', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    if (!isPillarKey(body.area)) {
      res.status(400).json({error: 'Valid area is required.'});
      return;
    }
    const chipKey = typeof body.chipKey === 'string' ? body.chipKey.trim().slice(0, 64) : '';
    if (!chipKey) {
      res.status(400).json({error: 'chipKey is required.'});
      return;
    }
    const customText = typeof body.customText === 'string' ? body.customText.trim().slice(0, 200) : undefined;

    try {
      const now = new Date();
      const dateIst = getIstDateString(now);
      const profile = await getUserProfileAdmin(decoded.uid).catch(() => null);
      const language = normalizeLanguage(body.language ?? profile?.language);

      const loop = await createOpenLoopFromContextChip({
        uid: decoded.uid,
        area: body.area,
        chipKey,
        customText,
        language,
        now,
      });

      const [personalContext, chart] = await Promise.all([
        rebuildPersonalContext(decoded.uid).catch(() => getOrRebuildPersonalContext(decoded.uid)),
        resolveUserChart({uid: decoded.uid, dateIst, profile}),
      ]);

      const payload = await getOrCreateDailyPayload({
        uid: decoded.uid,
        focus: body.area,
        chart,
        personalContext,
        language,
        now,
        forceRegenerate: true,
      });

      res.json({ok: true, loop, payload});
    } catch (err) {
      if (err instanceof FirestorePersistenceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          storageMode: 'memory',
        });
        return;
      }
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save context selection.',
      });
    }
  });

  /**
   * POST /api/daily/evening-checkin
   * Saves the 10-second evening check-in (feeling + optional short note).
   * Persists to Firestore and feeds directly into tomorrow's daily payload/note.
   */
  router.post('/daily/evening-checkin', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawFeeling = typeof body.feeling === 'string' ? body.feeling.trim().toLowerCase() : '';
    if (rawFeeling !== 'lighter' && rawFeeling !== 'steady' && rawFeeling !== 'heavy') {
      res.status(400).json({error: 'feeling must be lighter, steady, or heavy.'});
      return;
    }
    const note = typeof body.note === 'string' ? body.note : '';
    try {
      const result = await saveEveningCheckIn({
        uid: decoded.uid,
        feeling: rawFeeling as EveningCheckInFeeling,
        note,
      });
      res.json({ok: true, checkIn: result.record});
    } catch (err) {
      if (err instanceof FirestorePersistenceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          storageMode: 'memory',
        });
        return;
      }
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to save evening check-in.',
      });
    }
  });

  /**
   * DELETE /api/daily-note
   * Authenticated DPDP cleanup endpoint called during "Delete my data".
   */
  router.delete('/daily-note', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    await Promise.all([
      deleteUserDailyData(decoded.uid),
      deleteUserDailyPayloadData(decoded.uid),
    ]);
    res.json({ok: true});
  });

  return router;
}
