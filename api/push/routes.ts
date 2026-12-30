import {Router} from 'express';
import {verifyBearerToken} from '../firebaseAdmin.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {getLatestUserCallRequest} from '../calls/service.ts';
import {getDailyStatus} from '../daily/service.ts';
import {listUserWeeklyCheckIns} from '../personalContext/service.ts';
import {
  buildInAppReminders,
  deleteUserFcmTokens,
  getPushClientConfig,
  getUserNotificationPreferences,
  isWithinIstQuietHours,
  recordPushOpen,
  runPushQueueJob,
  saveUserFcmToken,
  saveUserNotificationPreferences,
  sendDailyNotePushJob,
  verifyJobSecret,
} from './service.ts';

export function createPushRouter(): Router {
  const router = Router();

  /**
   * GET /api/push/config
   * Returns whether FCM Web Push is enabled (true only when FCM_VAPID_KEY is set)
   * plus quiet-hours metadata.
   */
  router.get('/push/config', (_req, res) => {
    res.json({
      ...getPushClientConfig(),
      quietHoursIst: '21:00–08:00',
      inQuietHoursNow: isWithinIstQuietHours(),
    });
  });

  /**
   * GET /api/push/preferences
   * Returns per-type notification toggles and check-in day for the authenticated user.
   */
  router.get('/push/preferences', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const preferences = await getUserNotificationPreferences(decoded.uid);
    res.json({
      preferences,
      quietHoursIst: '21:00–08:00',
      inQuietHoursNow: isWithinIstQuietHours(),
    });
  });

  /**
   * PATCH /api/push/preferences
   * Updates per-type notification toggles and preferred weekly check-in day (0=Sun..6=Sat IST).
   */
  router.patch('/push/preferences', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawDay = body.checkInDayOfWeek !== undefined ? Number(body.checkInDayOfWeek) : undefined;
    const checkInDayOfWeek =
      rawDay !== undefined && Number.isInteger(rawDay) && rawDay >= 0 && rawDay <= 6
        ? rawDay
        : undefined;

    const result = await saveUserNotificationPreferences(decoded.uid, {
      dailyNote: typeof body.dailyNote === 'boolean' ? body.dailyNote : undefined,
      weeklyCheckIn: typeof body.weeklyCheckIn === 'boolean' ? body.weeklyCheckIn : undefined,
      guideCallUpdates:
        typeof body.guideCallUpdates === 'boolean' ? body.guideCallUpdates : undefined,
      windowOpeningAlerts:
        typeof body.windowOpeningAlerts === 'boolean' ? body.windowOpeningAlerts : undefined,
      trackRecordFollowUp:
        typeof body.trackRecordFollowUp === 'boolean' ? body.trackRecordFollowUp : undefined,
      checkInDayOfWeek,
    });
    res.json({ok: true, ...result});
  });

  /**
   * POST /api/push/open
   * Logs when an authenticated user opens the app from a push deep-link (?n=<logId>).
   */
  router.post('/push/open', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const notificationId =
      typeof body.notificationId === 'string' ? body.notificationId.trim() : '';
    if (!notificationId) {
      res.status(400).json({error: 'notificationId is required.'});
      return;
    }
    const result = await recordPushOpen(decoded.uid, notificationId);
    res.json({ok: true, ...result});
  });

  /**
   * GET /api/push/reminders
   * Returns calm in-app reminder banners as fallback when browser push is not enabled.
   */
  router.get('/push/reminders', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }
    const [prefs, daily, checkIns, latestCall] = await Promise.all([
      getUserNotificationPreferences(decoded.uid),
      getDailyStatus(decoded.uid).catch(() => null),
      listUserWeeklyCheckIns(decoded.uid).catch(() => []),
      getLatestUserCallRequest(decoded.uid).catch(() => null),
    ]);

    const latestCheckIn = checkIns[0] ?? null;
    const daysSinceLast = latestCheckIn
      ? Math.floor((Date.now() - Date.parse(latestCheckIn.createdAt)) / (24 * 60 * 60 * 1000))
      : null;
    const weeklyCheckInDue = daysSinceLast === null || daysSinceLast >= 6;
    const weeklyCheckInOverdue = daysSinceLast !== null && daysSinceLast >= 10;

    let scheduledCallSummary: string | null = null;
    if (latestCall?.status === 'scheduled' && latestCall.scheduledAt) {
      scheduledCallSummary = `Your 20-min call with ${latestCall.guideName || 'your Divyantar guide'} is confirmed.`;
    } else if (latestCall?.status === 'confirming') {
      scheduledCallSummary = 'Your guide is confirming a slot for your 20-minute call.';
    }

    const reminders = buildInAppReminders({
      prefs,
      todayNoteRead: Boolean(daily?.todayNote?.readAt),
      weeklyCheckInDue,
      weeklyCheckInOverdue,
      scheduledCallSummary,
    });
    res.json({reminders, preferences: prefs});
  });

  /**
   * POST /api/push/tokens
   * Saves the authenticated user's FCM token to users/{uid}/fcmTokens/{tokenId}.
   */
  router.post('/push/tokens', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const token = typeof body.token === 'string' ? body.token : '';
    const userAgent =
      typeof body.userAgent === 'string'
        ? body.userAgent
        : typeof req.headers['user-agent'] === 'string'
          ? req.headers['user-agent']
          : '';

    const language = normalizeLanguage(body.language);

    try {
      const result = await saveUserFcmToken(decoded.uid, token, userAgent, language);
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to save notification token.',
      });
    }
  });

  /**
   * DELETE /api/push/tokens
   * Removes the authenticated user's FCM tokens, pushLogs, and notification prefs during "Delete my data".
   */
  router.delete('/push/tokens', async (req, res) => {
    const decoded = await verifyBearerToken(req.headers.authorization);
    if (!decoded) {
      res.status(401).json({error: 'Authentication required.'});
      return;
    }

    await deleteUserFcmTokens(decoded.uid);
    res.json({ok: true});
  });

  // =========================================================================
  // Scheduled Jobs protected by X-Job-Secret header (process.env.JOB_SECRET)
  // =========================================================================

  /**
   * POST /api/jobs/daily-push
   * Runs at 8:00 AM IST via Cloud Scheduler. Respects 9 PM–8 AM IST quiet hours,
   * user toggles, and shared max 2 pushes/user/day cap.
   */
  router.post('/jobs/daily-push', async (req, res) => {
    const check = verifyJobSecret(req.headers['x-job-secret']);
    if (!check.ok) {
      res.status(check.statusCode).json({error: check.error});
      return;
    }

    const result = await sendDailyNotePushJob();
    res.json({ok: true, ...result});
  });

  /**
   * Shared handler for ONE Push-Only reminder job:
   * - POST /api/jobs/push-queue (canonical)
   * - POST /api/jobs/wa-queue (alias — WhatsApp remains disabled; runs push-queue)
   */
  const handlePushQueueRequest = async (
    req: Parameters<Router['post']>[1] extends (a: infer Req, ...rest: never[]) => unknown ? Req : never,
    res: Parameters<Router['post']>[1] extends (a: never, b: infer Res, ...rest: never[]) => unknown ? Res : never
  ) => {
    const check = verifyJobSecret(req.headers['x-job-secret']);
    if (!check.ok) {
      res.status(check.statusCode).json({error: check.error});
      return;
    }
    const result = await runPushQueueJob();
    res.json({ok: true, ...result});
  };

  router.post('/jobs/push-queue', handlePushQueueRequest);
  router.post('/jobs/wa-queue', handlePushQueueRequest);

  return router;
}
