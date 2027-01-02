import {beforeEach, describe, expect, it} from 'vitest';
import {
  assertCallStatusTransition,
  cancelCallRequest,
  canTransitionCallStatus,
  completeCallRequest,
  createCallRequest,
  filterCallRequestsByPreset,
  GuideCallPaymentRequiredError,
  isValidHttpsMeetLink,
  markCallConfirming,
  resetCallsMemoryForTest,
  scheduleCallRequest,
} from '../api/calls/service';
import {getAdminDb, resetIsolatedTestDbForTest} from '../api/firebaseAdmin';
import {resetOrdersMemoryForTest} from '../api/orders/service';
import {
  getPushClientConfig,
  getUserNotificationPreferences,
  isWithinIstQuietHours,
  resetFcmTokensMemoryForTest,
  saveUserFcmToken,
  saveUserNotificationPreferences,
  verifyJobSecret,
} from '../api/push/service';
import {runWaQueueJob} from '../api/whatsapp/job';
import {
  WHATSAPP_DISABLED,
  buildWaMeUrl,
  isCallReminderDue,
  isCheckInDue,
  listWaQueue,
  markWaQueueSent,
  normalizePhoneForWaMe,
  renderWaTemplate,
  resetWaQueueMemoryForTest,
  skipWaQueueItem,
} from '../api/whatsapp/service';
import {
  buildCallIcs,
  formatIstDateTime,
  isJoinCallEnabled,
  isSafeHttpsUrl,
} from '../src/lib/ics';

async function seedPaidCallEntitlement(uid: string, orderId: string): Promise<void> {
  const db = getAdminDb();
  await db.collection('entitlements').doc(uid).set({
    uid,
    clarityPackUnlocked: true,
    guideCallIncluded: true,
    product: 'clarity_pack_call',
    mode: 'LIVE',
    activeOrderId: orderId,
    unlockedAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  });
}

describe('Guide Call status transitions & paid/entitled call booking', () => {
  beforeEach(() => {
    process.env.DIVTARA_TEST_DB = 'memory';
    resetIsolatedTestDbForTest();
    resetCallsMemoryForTest();
    resetWaQueueMemoryForTest();
    resetOrdersMemoryForTest();
    resetFcmTokensMemoryForTest();
  });

  it('enforces the exact call status transition matrix', () => {
    expect(canTransitionCallStatus('requested', 'confirming')).toBe(true);
    expect(canTransitionCallStatus('requested', 'scheduled')).toBe(true);
    expect(canTransitionCallStatus('requested', 'cancelled')).toBe(true);
    expect(canTransitionCallStatus('requested', 'completed')).toBe(false);

    expect(canTransitionCallStatus('confirming', 'scheduled')).toBe(true);
    expect(canTransitionCallStatus('confirming', 'cancelled')).toBe(true);
    expect(canTransitionCallStatus('confirming', 'completed')).toBe(false);
    expect(canTransitionCallStatus('confirming', 'requested')).toBe(false);

    expect(canTransitionCallStatus('scheduled', 'completed')).toBe(true);
    expect(canTransitionCallStatus('scheduled', 'cancelled')).toBe(true);
    expect(canTransitionCallStatus('scheduled', 'confirming')).toBe(false);

    expect(canTransitionCallStatus('completed', 'scheduled')).toBe(false);
    expect(canTransitionCallStatus('completed', 'cancelled')).toBe(false);
    expect(canTransitionCallStatus('cancelled', 'scheduled')).toBe(false);

    expect(() => assertCallStatusTransition('requested', 'completed')).toThrow(
      /Invalid call status transition/
    );
  });

  it('rejects unpaid users trying to request a guide call without payment or entitlement', async () => {
    await expect(
      createCallRequest({
        uid: 'user_free_call_1',
        userName: 'Meera',
        userPhone: '+919999999999',
        windows: [
          {date: '2026-12-01', slot: 'Morning'},
          {date: '2026-12-02', slot: 'Evening'},
        ],
        language: 'English',
        question: 'Should I take the transfer?',
        birthDetails: {
          name: 'Meera',
          dob: '1994-05-12',
          tob: '07:15',
          timeUnknown: false,
          pob: 'Pune, Maharashtra',
          gender: 'female',
        },
      })
    ).rejects.toBeInstanceOf(GuideCallPaymentRequiredError);
  });

  it('runs requested -> confirming -> scheduled -> completed and never enqueues WhatsApp messages (Push-only)', async () => {
    await seedPaidCallEntitlement('user_call_1', 'ord_call_lifecycle_1');
    const created = await createCallRequest({
      uid: 'user_call_1',
      packId: 'pack_abc123',
      userName: 'Ananya',
      userPhone: '+919876543210',
      windows: [
        {date: '2026-12-05', slot: 'Morning'},
        {date: '2026-12-06', slot: 'Evening'},
      ],
      language: 'Hinglish',
      question: 'Should I ask for a role change before March?',
      birthDetails: {
        name: 'Ananya',
        dob: '1995-03-22',
        tob: '11:20',
        timeUnknown: false,
        pob: 'Mumbai, Maharashtra',
        gender: 'female',
      },
    });
    expect(created.callRequest.status).toBe('requested');

    const confirming = await markCallConfirming(created.callRequest.id);
    expect(confirming.callRequest.status).toBe('confirming');

    // Non-HTTPS meet link must be rejected
    await expect(
      scheduleCallRequest(created.callRequest.id, {
        scheduledAt: '2026-12-05T05:30:00.000Z',
        meetLink: 'http://insecure.example.com/meet',
        guideName: 'Tvisha R.',
      })
    ).rejects.toThrow(/https:\/\//);

    const scheduled = await scheduleCallRequest(created.callRequest.id, {
      scheduledAt: '2026-12-05T05:30:00.000Z', // 11:00 AM IST
      meetLink: 'https://meet.google.com/abc-defg-hij',
      guideName: 'Tvisha R.',
    });
    expect(scheduled.callRequest.status).toBe('scheduled');
    expect(scheduled.callRequest.guideName).toBe('Tvisha R.');

    // Phase 1c: WhatsApp sending is disabled — queue remains empty
    expect(await listWaQueue('pending')).toHaveLength(0);

    // Complete with next step
    const completed = await completeCallRequest(
      created.callRequest.id,
      'Write down your two non-negotiables before Friday’s 1:1.'
    );
    expect(completed.callRequest.status).toBe('completed');
    expect(completed.callRequest.nextStep).toContain('non-negotiables');
    expect(await listWaQueue('pending')).toHaveLength(0);

    // Terminal state cannot be cancelled or rescheduled
    await expect(cancelCallRequest(created.callRequest.id, 'Too late')).rejects.toThrow(
      /Invalid call status transition/
    );
  });

  it('filters calls accurately for needs_scheduling, today, and upcoming in IST', async () => {
    await seedPaidCallEntitlement('user_filter_1', 'ord_filter_1');
    const req1 = await createCallRequest({
      uid: 'user_filter_1',
      userName: 'Rohan',
      userPhone: '+919999999999',
      windows: [
        {date: '2026-12-10', slot: 'Morning'},
        {date: '2026-12-11', slot: 'Afternoon'},
      ],
      language: 'English',
      question: 'Clarifying next role.',
      birthDetails: {
        name: 'Rohan',
        dob: '1992-09-10',
        tob: '08:00',
        timeUnknown: false,
        pob: 'Delhi',
      },
    });

    await seedPaidCallEntitlement('user_filter_2', 'ord_filter_2');
    const req2 = await createCallRequest({
      uid: 'user_filter_2',
      userName: 'Rohan',
      userPhone: '+919999999999',
      windows: [
        {date: '2026-12-10', slot: 'Evening'},
        {date: '2026-12-12', slot: 'Morning'},
      ],
      language: 'English',
      question: 'Follow up.',
      birthDetails: {
        name: 'Rohan',
        dob: '1992-09-10',
        tob: '',
        timeUnknown: true,
        pob: 'Delhi',
      },
    });

    const now = new Date('2026-12-10T06:00:00.000Z'); // 11:30 AM IST on Dec 10
    const schedToday = (
      await scheduleCallRequest(req2.callRequest.id, {
        scheduledAt: '2026-12-10T10:30:00.000Z', // 4:00 PM IST same day
        meetLink: 'https://meet.google.com/xyz-uvwx-yz',
        guideName: 'Tvisha R.',
      })
    ).callRequest;

    const all = [req1.callRequest, schedToday];
    expect(filterCallRequestsByPreset(all, 'needs_scheduling', now).map((c) => c.id)).toEqual([
      req1.callRequest.id,
    ]);
    expect(filterCallRequestsByPreset(all, 'today', now).map((c) => c.id)).toEqual([
      schedToday.id,
    ]);
    expect(filterCallRequestsByPreset(all, 'upcoming', now).map((c) => c.id)).toEqual([
      schedToday.id,
    ]);
  });

  it('validates HTTPS meet links strictly', () => {
    expect(isValidHttpsMeetLink('https://meet.google.com/abc-defg-hij')).toBe(true);
    expect(isValidHttpsMeetLink('http://meet.google.com/abc')).toBe(false);
    expect(isValidHttpsMeetLink('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpsUrl('https://meet.google.com/abc')).toBe(true);
    expect(isSafeHttpsUrl('javascript:alert(1)')).toBe(false);
  });
});

describe('Calendar (.ics) & 10-minute-before Join Call window', () => {
  it('enables Join call strictly from 10 minutes before scheduledAt up to 60 minutes after', () => {
    const scheduledAt = '2026-12-05T10:00:00.000Z';
    const schedMs = Date.parse(scheduledAt);

    expect(isJoinCallEnabled(scheduledAt, schedMs - 11 * 60 * 1000)).toBe(false);
    expect(isJoinCallEnabled(scheduledAt, schedMs - 10 * 60 * 1000)).toBe(true);
    expect(isJoinCallEnabled(scheduledAt, schedMs)).toBe(true);
    expect(isJoinCallEnabled(scheduledAt, schedMs + 30 * 60 * 1000)).toBe(true);
    expect(isJoinCallEnabled(scheduledAt, schedMs + 60 * 60 * 1000)).toBe(true);
    expect(isJoinCallEnabled(scheduledAt, schedMs + 61 * 60 * 1000)).toBe(false);
  });

  it('generates valid VCALENDAR .ics content and IST formatted timestamps', () => {
    const ics = buildCallIcs({
      id: 'call_test_1',
      title: 'Divyantar Guide Call with Tvisha R.',
      description: '20-minute private call.',
      location: 'https://meet.google.com/abc-defg-hij',
      startIso: '2026-12-05T05:30:00.000Z',
      durationMinutes: 20,
    });

    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART:20261205T053000Z');
    expect(ics).toContain('DTEND:20261205T055000Z');
    expect(ics).toContain('SUMMARY:Divyantar Guide Call with Tvisha R.');
    expect(ics).toContain('END:VCALENDAR');

    const istLabel = formatIstDateTime('2026-12-05T05:30:00.000Z');
    expect(istLabel).toContain('IST');
    expect(istLabel).toMatch(/11:00\s*am/i);
  });
});

describe('Phase 1c Push-only: WhatsApp disabled & helpers preserved', () => {
  beforeEach(() => {
    resetCallsMemoryForTest();
    resetWaQueueMemoryForTest();
    resetOrdersMemoryForTest();
  });

  it('keeps WhatsApp sending disabled and returns {disabled: true} from runWaQueueJob', async () => {
    expect(WHATSAPP_DISABLED).toBe(true);
    const res = await runWaQueueJob(new Date('2026-12-05T08:15:00.000Z'));
    expect(res.disabled).toBe(true);
    expect(res.enqueuedCallReminders).toBe(0);
    expect(res.enqueuedDay7CheckIns).toBe(0);
    expect(res.enqueuedDay30CheckIns).toBe(0);

    await expect(markWaQueueSent('wa_1', 'guide_1')).rejects.toThrow(/disabled/i);
    await expect(skipWaQueueItem('wa_1', 'guide_1')).rejects.toThrow(/disabled/i);
  });

  it('keeps pure phone normalization, reminder timing, and check-in timing helpers working', () => {
    expect(normalizePhoneForWaMe('9876543210')).toBe('919876543210');
    expect(normalizePhoneForWaMe('+91 99999-99999')).toBe('919999999999');
    expect(buildWaMeUrl('+91 98765 43210', 'Hi Ananya')).toContain('https://wa.me/919876543210');
    expect(renderWaTemplate('Hi {{name}}', {name: 'Priya'})).toBe('Hi Priya');

    const scheduledAt = '2026-12-05T10:00:00.000Z';
    expect(isCallReminderDue(scheduledAt, new Date('2026-12-05T08:00:00.000Z'))).toBe(true);
    expect(isCallReminderDue(scheduledAt, new Date('2026-12-05T07:55:00.000Z'))).toBe(false);

    const releasedAt = '2026-11-01T04:00:00.000Z';
    expect(isCheckInDue(releasedAt, 7, new Date('2026-11-08T04:00:00.000Z'))).toBe(true);
    expect(isCheckInDue(releasedAt, 30, new Date('2026-12-01T04:00:00.000Z'))).toBe(true);
  });
});

describe('Push job secret, VAPID config, IST quiet hours & per-type preferences', () => {
  beforeEach(() => {
    resetFcmTokensMemoryForTest();
  });

  it('verifies X-Job-Secret strictly and rejects missing/wrong/unconfigured secrets', () => {
    const unconfigured = verifyJobSecret('anything', '');
    expect(unconfigured.ok).toBe(false);
    if (!unconfigured.ok) expect(unconfigured.statusCode).toBe(503);

    const missing = verifyJobSecret(undefined, 'super-secret-job-key');
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.statusCode).toBe(401);

    const wrong = verifyJobSecret('wrong-secret', 'super-secret-job-key');
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.statusCode).toBe(401);

    const valid = verifyJobSecret('super-secret-job-key', 'super-secret-job-key');
    expect(valid.ok).toBe(true);
  });

  it('enforces 9:00 PM – 8:00 AM IST quiet hours accurately', () => {
    // 20:30 IST = 15:00 UTC -> active
    expect(isWithinIstQuietHours(new Date('2026-12-05T15:00:00.000Z'))).toBe(false);
    // 21:00 IST = 15:30 UTC -> quiet
    expect(isWithinIstQuietHours(new Date('2026-12-05T15:30:00.000Z'))).toBe(true);
    // 07:59 IST = 02:29 UTC -> quiet
    expect(isWithinIstQuietHours(new Date('2026-12-05T02:29:00.000Z'))).toBe(true);
    // 08:00 IST = 02:30 UTC -> active
    expect(isWithinIstQuietHours(new Date('2026-12-05T02:30:00.000Z'))).toBe(false);
  });

  it('persists per-type notification preferences with fixed 21:00–08:00 IST quiet hours', async () => {
    const def = await getUserNotificationPreferences('u_prefs_1');
    expect(def.dailyNote).toBe(true);
    expect(def.weeklyCheckIn).toBe(false);
    expect(def.guideCallUpdates).toBe(true);
    expect(def.windowOpeningAlerts).toBe(true);
    expect(def.quietHoursStartIst).toBe('21:00');
    expect(def.quietHoursEndIst).toBe('08:00');

    const {preferences} = await saveUserNotificationPreferences('u_prefs_1', {
      dailyNote: false,
      windowOpeningAlerts: false,
    });
    expect(preferences.dailyNote).toBe(false);
    expect(preferences.weeklyCheckIn).toBe(false);
    expect(preferences.windowOpeningAlerts).toBe(false);
  });

  it('hides push opt-in silently when FCM_VAPID_KEY is missing and enables when set', () => {
    expect(getPushClientConfig('')).toEqual({enabled: false, vapidKey: null});
    expect(getPushClientConfig(undefined)).toEqual({enabled: false, vapidKey: null});
    expect(getPushClientConfig('BEl62iUYgUivxIkv69yViEuiBIa')).toEqual({
      enabled: true,
      vapidKey: 'BEl62iUYgUivxIkv69yViEuiBIa',
    });
  });

  it('stores and validates FCM registration tokens per user', async () => {
    await expect(saveUserFcmToken('u1', 'short')).rejects.toThrow(/Invalid FCM/);

    const saved = await saveUserFcmToken(
      'u1',
      'fcm_token_example_1234567890_abcdefghijk',
      'Chrome/120'
    );
    expect(saved.record.uid).toBe('u1');
    expect(saved.record.id).toHaveLength(32);
  });
});
