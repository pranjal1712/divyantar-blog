import {Router} from 'express';
import type {ChartInput} from '../../src/types/chart.ts';
import {
  getDecodedTokenPhone,
  isAdminToken,
  verifyBearerToken,
} from '../firebaseAdmin.ts';
import {sanitizeIntakeAnswersServer} from '../guidance/guideVoice.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {normalizeSituation} from '../mockData.ts';
import {isPillarKey} from '../compass/pillars.ts';
import {rebuildPersonalContext} from '../personalContext/service.ts';
import {deleteUserAskChipClicks, recordAskChipClick} from './chipClicks.ts';
import {
  AskGenerationError,
  MAX_ASK_QUESTION_LENGTH,
  deleteUserAsks,
  getAskState,
  rateAskAnswer,
  savePrecisionContextAnswer,
  submitAskQuestion,
  submitFreeFollowUp,
} from './service.ts';
import {
  deleteUserSuggestedCache,
  getPersonalizedSuggestedQuestions,
} from './suggestedQuestions.ts';
import {recordQaFallbackPick} from './fallbackMatcher.ts';
import {recordFunnelEvent} from '../surveys/service.ts';

export function createAskRouter(): Router {
  const router = Router();

  /**
   * GET /api/ask/state
   * Authenticated endpoint returning today's IST free quota status, benchmarked ask_bank chips
   * (by situation + ageBand from DOB + status, rotating daily), grouped "More questions", and Ask history.
   */
  router.get('/ask/state', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    try {
      const situation = normalizeSituation(req.query.situation);
      const language = normalizeLanguage(req.query.language);
      const dob = typeof req.query.dob === 'string' && req.query.dob.trim() ? req.query.dob.trim() : null;
      const userStatus =
        typeof req.query.userStatus === 'string' && req.query.userStatus.trim()
          ? req.query.userStatus.trim().slice(0, 60)
          : null;
      const contextChips =
        typeof req.query.contextChips === 'string' && req.query.contextChips.trim()
          ? req.query.contextChips
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
              .slice(0, 6)
          : undefined;

      const pillar = isPillarKey(req.query.pillar) ? req.query.pillar : undefined;

      const state = await getAskState(decoded.uid, situation, new Date(), {
        dob,
        userStatus,
        contextChips,
        language,
        pillar,
        phone: getDecodedTokenPhone(decoded),
        isAdmin: isAdminToken(decoded),
        enforceFreePaywall: true,
      });
      res.json(state);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load Ask state.';
      res.status(500).json({error: message});
    }
  });

  /**
   * GET /api/ask/suggested
   * Strictly area-scoped, personalized suggested questions generated via Gemini Fast model
   * and cached per uid + area + dateIst (+ intake/signal hash).
   */
  router.get('/ask/suggested', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const rawArea = req.query.area ?? req.query.pillar;
    const area = isPillarKey(rawArea) ? rawArea : 'dharma';
    const language = normalizeLanguage(req.query.language);

    try {
      const result = await getPersonalizedSuggestedQuestions({
        uid: decoded.uid,
        area,
        language,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not load suggested questions.',
      });
    }
  });

  /**
   * POST /api/ask/chip-click
   * Tracks clicks on suggested Ask chips in `askChipClicks` for `/console/dashboard`.
   */
  router.post('/ask/chip-click', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const chipId = typeof body.chipId === 'string' ? body.chipId : '';
    const chipText = typeof body.chipText === 'string' ? body.chipText : '';
    if (!chipId.trim() || !chipText.trim()) {
      res.status(400).json({error: 'chipId and chipText are required.'});
      return;
    }

    try {
      const situation =
        body.situation === 'all' ? 'all' : normalizeSituation(body.situation);
      const result = await recordAskChipClick({
        uid: decoded.uid,
        chipId,
        chipText,
        topic: typeof body.topic === 'string' ? body.topic : 'other',
        situation,
        ageBand: typeof body.ageBand === 'string' ? body.ageBand : 'all',
        language: normalizeLanguage(body.language),
      });
      res.json({ok: true, ...result});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to record chip click.';
      res.status(400).json({error: message});
    }
  });

  /**
   * POST /api/ask/question
   * Authenticated Step 10 Ask pipeline with language auto-detection & reply-language match.
   */
  router.post('/ask/question', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawQuestion = typeof body.question === 'string' ? body.question.trim() : '';
    if (!rawQuestion) {
      res.status(400).json({error: 'Please write a question first.'});
      return;
    }
    if (rawQuestion.length > MAX_ASK_QUESTION_LENGTH) {
      res.status(400).json({
        error: `Questions can be up to ${MAX_ASK_QUESTION_LENGTH} characters.`,
      });
      return;
    }
    const forProfileId =
      typeof body.forProfileId === 'string' && body.forProfileId.trim()
        ? body.forProfileId.trim().slice(0, 80)
        : '';
    if (!forProfileId) {
      res.status(400).json({error: 'forProfileId is required.', retryable: false});
      return;
    }

    try {
      const situation = normalizeSituation(body.situation);
      const language = normalizeLanguage(body.language);
      const contextAnswers = Array.isArray(body.contextAnswers)
        ? body.contextAnswers.filter((n): n is number => typeof n === 'number' && Number.isInteger(n))
        : undefined;
      const chartInput =
        body.chartInput && typeof body.chartInput === 'object'
          ? (body.chartInput as ChartInput)
          : undefined;
      const partnerChartInput =
        body.partnerChartInput && typeof body.partnerChartInput === 'object'
          ? (body.partnerChartInput as ChartInput)
          : undefined;
      const childChartInput =
        body.childChartInput && typeof body.childChartInput === 'object'
          ? (body.childChartInput as ChartInput)
          : undefined;
      const note = typeof body.note === 'string' ? body.note.slice(0, 120) : undefined;
      const intakeAnswers = sanitizeIntakeAnswersServer(body.intakeAnswers);
      const dob = typeof body.dob === 'string' ? body.dob : chartInput?.birthDate ?? null;
      const userStatus = typeof body.userStatus === 'string' ? body.userStatus : null;

      const inputSource = body.inputSource === 'chip' ? 'chip' : 'typed';
      const pillar = isPillarKey(body.pillar) ? body.pillar : undefined;

      const phone = getDecodedTokenPhone(decoded);
      const isAdmin = isAdminToken(decoded);
      const result = await submitAskQuestion(
        {
          uid: decoded.uid,
          question: rawQuestion,
          situation,
          pillar,
          contextAnswers,
          intakeAnswers,
          chartInput,
          partnerChartInput,
          childChartInput,
          forProfileId,
          note,
          language,
          dob,
          userStatus,
          phone,
          inputSource,
        },
        {enforceFreePaywall: true, phone, isAdmin, enableEngineFallback: true}
      );

      if (result.paywall) {
        res.status(402).json(result);
        return;
      }

      if (result.quotaExceeded || result.capReached) {
        res.status(429).json(result);
        return;
      }

      void recordFunnelEvent({
        event: 'ask_submitted',
        visitorKey: decoded.uid,
        uid: decoded.uid,
      }).catch(() => {});

      // Refresh personalContext in background so Ask response returns immediately
      void rebuildPersonalContext(decoded.uid).catch(() => {});
      res.json(result);
    } catch (err) {
      void recordFunnelEvent({
        event: 'ask_failed',
        visitorKey: decoded.uid,
        uid: decoded.uid,
        errorCode: err instanceof AskGenerationError ? err.code : 'ask_error',
        httpStatus: err instanceof AskGenerationError ? err.statusCode : 400,
      }).catch(() => {});
      if (err instanceof AskGenerationError) {
        res.status(err.statusCode).json({error: err.message, code: err.code, retryable: true});
        return;
      }
      const message = err instanceof Error ? err.message : 'Unable to answer your question right now.';
      res.status(400).json({error: message, retryable: false});
    }
  });

  /**
   * POST /api/ask/question/stream
   * Server-Sent Events (SSE) streaming Ask endpoint so sections appear live as Gemini generates them.
   * Emits `event: chunk` ({sections, model, firstChunkMs}), then `event: done` (SubmitAskResponse)
   * or `event: error` ({error, retryable, quotaExceeded?, capReached?}).
   */
  router.post('/ask/question/stream', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawQuestion = typeof body.question === 'string' ? body.question.trim() : '';
    if (!rawQuestion) {
      res.status(400).json({error: 'Please write a question first.'});
      return;
    }
    if (rawQuestion.length > MAX_ASK_QUESTION_LENGTH) {
      res.status(400).json({
        error: `Questions can be up to ${MAX_ASK_QUESTION_LENGTH} characters.`,
      });
      return;
    }
    const streamForProfileId =
      typeof body.forProfileId === 'string' && body.forProfileId.trim()
        ? body.forProfileId.trim().slice(0, 80)
        : '';
    if (!streamForProfileId) {
      res.status(400).json({error: 'forProfileId is required.', retryable: false});
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    let closed = false;
    req.on('close', () => {
      closed = true;
    });

    const writeEvent = (event: string, data: unknown) => {
      if (closed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const situation = normalizeSituation(body.situation);
      const language = normalizeLanguage(body.language);
      const contextAnswers = Array.isArray(body.contextAnswers)
        ? body.contextAnswers.filter((n): n is number => typeof n === 'number' && Number.isInteger(n))
        : undefined;
      const chartInput =
        body.chartInput && typeof body.chartInput === 'object'
          ? (body.chartInput as ChartInput)
          : undefined;
      const partnerChartInput =
        body.partnerChartInput && typeof body.partnerChartInput === 'object'
          ? (body.partnerChartInput as ChartInput)
          : undefined;
      const childChartInput =
        body.childChartInput && typeof body.childChartInput === 'object'
          ? (body.childChartInput as ChartInput)
          : undefined;
      const note = typeof body.note === 'string' ? body.note.slice(0, 120) : undefined;
      const intakeAnswers = sanitizeIntakeAnswersServer(body.intakeAnswers);
      const dob = typeof body.dob === 'string' ? body.dob : chartInput?.birthDate ?? null;
      const userStatus = typeof body.userStatus === 'string' ? body.userStatus : null;
      const inputSource = body.inputSource === 'chip' ? 'chip' : 'typed';
      const pillar = isPillarKey(body.pillar) ? body.pillar : undefined;
      const forProfileId = streamForProfileId;
      const phone = getDecodedTokenPhone(decoded);

      const result = await submitAskQuestion(
        {
          uid: decoded.uid,
          question: rawQuestion,
          situation,
          pillar,
          contextAnswers,
          intakeAnswers,
          chartInput,
          partnerChartInput,
          childChartInput,
          forProfileId,
          note,
          language,
          dob,
          userStatus,
          phone,
          inputSource,
        },
        {
          enforceFreePaywall: true,
          phone,
          isAdmin: isAdminToken(decoded),
          enableEngineFallback: true,
          onStreamChunk: (chunk) => {
            writeEvent('chunk', chunk);
          },
        }
      );

      if (result.paywall || result.quotaExceeded || result.capReached) {
        writeEvent('done', result);
        if (!res.writableEnded) res.end();
        return;
      }

      void recordFunnelEvent({
        event: 'ask_submitted',
        visitorKey: decoded.uid,
        uid: decoded.uid,
      }).catch(() => {});

      void rebuildPersonalContext(decoded.uid).catch(() => {});
      writeEvent('done', result);
      if (!res.writableEnded) res.end();
    } catch (err) {
      void recordFunnelEvent({
        event: 'ask_failed',
        visitorKey: decoded.uid,
        uid: decoded.uid,
        errorCode: err instanceof AskGenerationError ? err.code : 'ask_stream_error',
        httpStatus: err instanceof AskGenerationError ? err.statusCode : 500,
      }).catch(() => {});
      if (err instanceof AskGenerationError) {
        writeEvent('error', {error: err.message, code: err.code, retryable: true});
      } else {
        const message =
          err instanceof Error ? err.message : 'Unable to answer your question right now.';
        writeEvent('error', {error: message, retryable: false});
      }
      if (!res.writableEnded) res.end();
    }
  });

  /**
   * POST /api/ask/follow-up
   * Free inline follow-up on an existing Ask answer (0 quota, flash-lite maxOutputTokens: 150, skips Claude).
   */
  router.post('/ask/follow-up', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const askId = typeof body.askId === 'string' ? body.askId.trim() : '';
    const followUpQuestion =
      typeof body.followUpQuestion === 'string' ? body.followUpQuestion.trim() : '';
    if (!askId || !followUpQuestion) {
      res.status(400).json({error: 'askId and followUpQuestion are required.'});
      return;
    }

    try {
      const result = await submitFreeFollowUp({
        uid: decoded.uid,
        askId,
        followUpQuestion,
        language: normalizeLanguage(body.language),
      });
      res.json(result);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to answer follow-up right now.';
      res.status(400).json({error: message});
    }
  });

  /**
   * POST /api/ask/context-answer
   * Saves a tap-to-answer v3 Section 8 precision context answer onto the user or family member profile.
   */
  router.post('/ask/context-answer', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const questionId = typeof body.questionId === 'string' ? body.questionId.trim() : '';
    const answer = typeof body.answer === 'string' ? body.answer.trim() : '';
    const profileId =
      typeof body.profileId === 'string' && body.profileId.trim()
        ? body.profileId.trim().slice(0, 80)
        : 'self';
    if (!questionId || !answer) {
      res.status(400).json({error: 'questionId and answer are required.'});
      return;
    }
    try {
      const answers = await savePrecisionContextAnswer({
        uid: decoded.uid,
        profileId,
        questionId,
        answer,
      });
      res.json({ok: true, profileId, answers});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to save context answer.',
      });
    }
  });

  /**
   * POST /api/ask/fallback-pick
   * Records which nearest-question chip (or Rephrase) the user picked after a fallback response.
   */
  router.post('/ask/fallback-pick', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const fallbackId = typeof body.fallbackId === 'string' ? body.fallbackId.trim() : '';
    const pickedQuestion =
      typeof body.pickedQuestion === 'string' ? body.pickedQuestion.trim().slice(0, 240) : '';
    if (!fallbackId || !pickedQuestion) {
      res.status(400).json({error: 'fallbackId and pickedQuestion are required.'});
      return;
    }
    try {
      await recordQaFallbackPick({
        uid: decoded.uid,
        fallbackId,
        pickedQuestion,
      });
      res.json({ok: true});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Unable to record pick.'});
    }
  });

  /**
   * POST /api/ask/:askId/rate
   * Allows a user to rate an Ask answer ("accurate" | "partly" | "not_really") for Reality Score analytics.
   */
  router.post('/ask/:askId/rate', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rating = body.rating;
    const comment = typeof body.comment === 'string' ? body.comment : '';
    if (rating !== 'accurate' && rating !== 'partly' && rating !== 'not_really') {
      res.status(400).json({error: 'rating must be accurate, partly, or not_really.'});
      return;
    }
    try {
      const ask = await rateAskAnswer(decoded.uid, req.params.askId, rating, comment);
      await rebuildPersonalContext(decoded.uid).catch(() => {});
      res.json({ok: true, ask});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Unable to save rating.'});
    }
  });

  /**
   * DELETE /api/ask
   * Authenticated DPDP cleanup endpoint called during "Delete my data".
   */
  router.delete('/ask', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    await Promise.all([
      deleteUserAsks(decoded.uid),
      deleteUserAskChipClicks(decoded.uid),
      deleteUserSuggestedCache(decoded.uid),
    ]);
    res.json({ok: true});
  });

  return router;
}
