import {Router} from 'express';
import {z} from 'zod';
import {isPillarKey} from '../compass/pillars.ts';
import {verifyBearerToken} from '../firebaseAdmin.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {
  getDailyReport,
  getDishaForProfile,
  getHomeStepProgress,
  getMonthlyReport,
  getReportReminders,
  getYearlyReport,
  saveDailyEveningCheckIn,
  saveHomeStepProgress,
  saveReportReminders,
} from './service.ts';

export function createReportsRouter(): Router {
  const router = Router();

  router.get('/reports/daily', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    try {
      const profileId = typeof req.query.profileId === 'string' ? req.query.profileId : 'self';
      const language = normalizeLanguage(req.query.language);
      const report = await getDailyReport({uid: decoded.uid, profileId, language});
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load daily report.',
      });
    }
  });

  router.post('/reports/daily/checkin', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const parsed = z
      .object({
        value: z.enum(['matched', 'not_really']).optional(),
        feeling: z.enum(['matched', 'not_really']).optional(),
        dateIst: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      })
      .refine((d) => Boolean(d.value || d.feeling), {
        message: 'value must be matched or not_really.',
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'value must be matched or not_really.'});
      return;
    }
    try {
      const value = (parsed.data.value ?? parsed.data.feeling)!;
      const result = await saveDailyEveningCheckIn({
        uid: decoded.uid,
        value,
        dateIst: parsed.data.dateIst,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : 'Unable to save check-in.'});
    }
  });

  router.get('/reports/monthly', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    try {
      const profileId = typeof req.query.profileId === 'string' ? req.query.profileId : 'self';
      const monthOffset = req.query.monthOffset === '1' ? 1 : 0;
      const language = normalizeLanguage(req.query.language);
      const report = await getMonthlyReport({
        uid: decoded.uid,
        profileId,
        monthOffset,
        language,
      });
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load monthly report.',
      });
    }
  });

  router.get('/reports/yearly', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    try {
      const profileId = typeof req.query.profileId === 'string' ? req.query.profileId : 'self';
      const yearNum = req.query.year ? Number.parseInt(String(req.query.year), 10) : undefined;
      const language = normalizeLanguage(req.query.language);
      const report = await getYearlyReport({
        uid: decoded.uid,
        profileId,
        year: Number.isFinite(yearNum) ? yearNum : undefined,
        language,
      });
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load yearly report.',
      });
    }
  });

  router.get('/reports/disha', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    try {
      const profileId = typeof req.query.profileId === 'string' ? req.query.profileId : 'self';
      const area = isPillarKey(req.query.area) ? req.query.area : 'kama';
      const language = normalizeLanguage(req.query.language);
      const result = await getDishaForProfile({
        uid: decoded.uid,
        profileId,
        area,
        language,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load Disha timeline.',
      });
    }
  });

  router.get('/reports/reminders', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const reminders = await getReportReminders(decoded.uid);
    res.json(reminders);
  });

  router.post('/reports/reminders', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const parsed = z
      .object({
        dailyMorning: z.boolean().optional(),
        monthlyReview: z.boolean().optional(),
        yearlyShift: z.boolean().optional(),
        eveningCheckIn: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid reminder preferences.'});
      return;
    }
    const updated = await saveReportReminders(decoded.uid, parsed.data);
    res.json(updated);
  });

  router.get('/reports/steps', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const progress = await getHomeStepProgress(decoded.uid);
    res.json({progress});
  });

  router.post('/reports/steps', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const fullSchema = z.object({
      askId: z.string().max(128).nullable().optional(),
      steps: z
        .array(
          z.object({
            index: z.number().int().min(0).max(2),
            text: z.string().max(220),
            done: z.boolean(),
          })
        )
        .max(3),
    });
    const toggleSchema = z.object({
      askId: z.string().max(128).nullable().optional(),
      stepIndex: z.number().int().min(0).max(2),
      done: z.boolean(),
      labels: z.array(z.string().max(220)).max(3).optional(),
    });

    const parsedFull = fullSchema.safeParse(req.body);
    if (parsedFull.success) {
      const progress = await saveHomeStepProgress({
        uid: decoded.uid,
        askId: parsedFull.data.askId ?? null,
        steps: parsedFull.data.steps,
      });
      res.json({ok: true, progress});
      return;
    }

    const parsedToggle = toggleSchema.safeParse(req.body);
    if (!parsedToggle.success) {
      res.status(400).json({error: 'Invalid steps payload.'});
      return;
    }

    const existing = await getHomeStepProgress(decoded.uid);
    const sameAsk = existing && existing.askId === (parsedToggle.data.askId ?? null);
    const baseSteps = [0, 1, 2].map((i) => ({
      index: i,
      text:
        parsedToggle.data.labels?.[i] ||
        (sameAsk ? existing?.steps[i]?.text : '') ||
        '',
      done: sameAsk ? Boolean(existing?.steps[i]?.done) : false,
    }));
    baseSteps[parsedToggle.data.stepIndex] = {
      ...baseSteps[parsedToggle.data.stepIndex],
      done: parsedToggle.data.done,
    };

    const progress = await saveHomeStepProgress({
      uid: decoded.uid,
      askId: parsedToggle.data.askId ?? null,
      steps: baseSteps,
    });
    res.json({ok: true, progress});
  });

  return router;
}
