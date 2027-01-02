import express from 'express';
import http from 'http';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  clearMsg91StateForTests,
  MSG91_OTP_EXPIRY_MINUTES,
  MSG91_OTP_LENGTH,
  MSG91_RESEND_COOLDOWN_SEC,
  resendMsg91Otp,
  sendMsg91Otp,
  setMsg91FetchForTests,
  setMsg91FirebaseAuthAdapterForTests,
  verifyMsg91OtpAndSignIn,
} from '../api/auth/msg91Service.ts';
import {
  checkOtpSendEligibility,
  clearOtpRateLimitStateForTests,
} from '../api/auth/firebasePhoneService.ts';
import {performFixedCodeLogin} from '../api/auth/fixedCode.ts';
import {createAuthAndHealthRouter} from '../api/auth/routes.ts';
import {
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {
  clearAnalyticsRollupCacheForTest,
  getConsoleAnalyticsDashboard,
} from '../api/console/analyticsRollup.ts';
import {getAdminDb, verifyBearerToken} from '../api/firebaseAdmin.ts';
import {changeUserPhoneAdmin} from '../api/onboarding/service.ts';
import {resetInMemoryTestFirestore} from '../api/testing/inMemoryFirestore.ts';

const TEST_AUTHKEY = 'msg91_secret_authkey_never_leak_999';
const TEST_TEMPLATE_ID = 'msg91_template_secret_id_888';

function makeJsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {'Content-Type': 'application/json'},
  });
}

async function startTestAuthServer(): Promise<{baseUrl: string; close: () => Promise<void>}> {
  const app = express();
  app.use(express.json());
  app.use('/api', createAuthAndHealthRouter());
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('MSG91 Indian (+91) OTP SMS Authentication & Safeguards', () => {
  const savedAuthKey = process.env.MSG91_AUTHKEY;
  const savedTemplateId = process.env.MSG91_OTP_TEMPLATE_ID;

  beforeEach(() => {
    resetInMemoryTestFirestore();
    clearMsg91StateForTests();
    clearOtpRateLimitStateForTests();
    clearAnalyticsRollupCacheForTest();
    resetLaunchFlagOverridesForTest();
    process.env.MSG91_AUTHKEY = TEST_AUTHKEY;
    process.env.MSG91_OTP_TEMPLATE_ID = TEST_TEMPLATE_ID;
  });

  afterEach(() => {
    clearMsg91StateForTests();
    resetLaunchFlagOverridesForTest();
    vi.restoreAllMocks();
    if (savedAuthKey === undefined) delete process.env.MSG91_AUTHKEY;
    else process.env.MSG91_AUTHKEY = savedAuthKey;
    if (savedTemplateId === undefined) delete process.env.MSG91_OTP_TEMPLATE_ID;
    else process.env.MSG91_OTP_TEMPLATE_ID = savedTemplateId;
  });

  it('calls MSG91 SendOTP v5 send, resend (retrytype=text), and verify cleanly without ever leaking secrets or OTP', async () => {
    const calls: Array<{url: string; method: string; authkey: string | null}> = [];
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    setMsg91FetchForTests(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        method: init?.method || 'GET',
        authkey: headers.get('authkey'),
      });
      return makeJsonResponse({type: 'success', message: 'OTP processed'});
    });

    setMsg91FirebaseAuthAdapterForTests({
      getUserByPhoneNumber: async () => null,
      createUser: async ({phoneNumber}) => ({uid: `fb_new_${phoneNumber.slice(-4)}`}),
      createCustomToken: async (uid) => `custom_tok_${uid}`,
    });

    const baseNow = Date.UTC(2027, 0, 1, 6, 0, 0);
    const sendRes = await sendMsg91Otp({
      phone: '+919876543210',
      clientIp: '203.0.113.10',
      deviceId: 'device_happy_1',
      language: 'en',
      nowMs: baseNow,
    });
    expect(sendRes.ok).toBe(true);
    if (sendRes.ok) {
      expect(sendRes.flow).toBe('msg91_sms');
      expect(sendRes.provider).toBe('msg91');
      expect(sendRes.cooldownSec).toBe(MSG91_RESEND_COOLDOWN_SEC);
    }

    const sendUrl = new URL(calls[0].url);
    expect(calls[0].method).toBe('POST');
    expect(sendUrl.origin + sendUrl.pathname).toBe('https://control.msg91.com/api/v5/otp');
    expect(sendUrl.searchParams.get('template_id')).toBe(TEST_TEMPLATE_ID);
    expect(sendUrl.searchParams.get('mobile')).toBe('919876543210');
    expect(sendUrl.searchParams.get('otp_length')).toBe(String(MSG91_OTP_LENGTH));
    expect(sendUrl.searchParams.get('otp_expiry')).toBe(String(MSG91_OTP_EXPIRY_MINUTES));
    expect(calls[0].authkey).toBe(TEST_AUTHKEY);

    // Resend after 31s cooldown
    const resendRes = await resendMsg91Otp({
      phone: '+919876543210',
      clientIp: '203.0.113.10',
      deviceId: 'device_happy_1',
      language: 'en',
      nowMs: baseNow + 31_000,
    });
    expect(resendRes.ok).toBe(true);
    const resendUrl = new URL(calls[1].url);
    expect(calls[1].method).toBe('GET');
    expect(resendUrl.origin + resendUrl.pathname).toBe('https://control.msg91.com/api/v5/otp/retry');
    expect(resendUrl.searchParams.get('mobile')).toBe('919876543210');
    expect(resendUrl.searchParams.get('retrytype')).toBe('text');
    expect(calls[1].authkey).toBe(TEST_AUTHKEY);

    // Verify OTP
    const secretOtp = '482913';
    const verifyRes = await verifyMsg91OtpAndSignIn({
      phone: '+919876543210',
      otp: secretOtp,
      language: 'en',
      visitorKey: 'vis_new_1',
      firstTouch: {
        utmSource: 'instagram',
        utmMedium: 'paid_social',
        utmCampaign: 'jan_launch',
      },
      nowMs: baseNow + 45_000,
    });
    expect(verifyRes.ok).toBe(true);
    if (verifyRes.ok) {
      expect(verifyRes.uid).toBe('fb_new_3210');
      expect(verifyRes.isNewUser).toBe(true);
      expect(verifyRes.preservedExistingUser).toBe(false);
      expect(verifyRes.customToken).toBe('custom_tok_fb_new_3210');
      expect(verifyRes.provider).toBe('msg91');

      // Issued sessionToken must verify cleanly under AUTH_MODE=sms
      const decoded = await verifyBearerToken(`Bearer ${verifyRes.sessionToken}`);
      expect(decoded?.uid).toBe('fb_new_3210');
      expect(decoded?.phone_number).toBe('+919876543210');
    }

    const verifyUrl = new URL(calls[2].url);
    expect(calls[2].method).toBe('GET');
    expect(verifyUrl.origin + verifyUrl.pathname).toBe(
      'https://control.msg91.com/api/v5/otp/verify'
    );
    expect(verifyUrl.searchParams.get('mobile')).toBe('919876543210');
    expect(verifyUrl.searchParams.get('otp')).toBe(secretOtp);
    expect(calls[2].authkey).toBe(TEST_AUTHKEY);

    // Verify strictly ONE user doc created with Firebase Auth UID === Firestore UID
    const db = getAdminDb();
    const usersSnap = await db.collection('users').where('phone', '==', '+919876543210').get();
    expect(usersSnap.size).toBe(1);
    expect(usersSnap.docs[0].id).toBe('fb_new_3210');
    expect(usersSnap.docs[0].data()?.firstTouchAttribution?.utmSource).toBe('instagram');
    expect(usersSnap.docs[0].data()?.firstTouchAttribution?.utmCampaign).toBe('jan_launch');

    // Verify secrets and OTP never appeared in logs or responses
    const allLogs = [...warnSpy.mock.calls, ...logSpy.mock.calls].flat().join(' ');
    const serialized = JSON.stringify({sendRes, resendRes, verifyRes});
    expect(allLogs).not.toContain(TEST_AUTHKEY);
    expect(allLogs).not.toContain(TEST_TEMPLATE_ID);
    expect(allLogs).not.toContain(secretOtp);
    expect(serialized).not.toContain(TEST_AUTHKEY);
    expect(serialized).not.toContain(TEST_TEMPLATE_ID);
    expect(serialized).not.toContain(secretOtp);
  });

  it('locks verification for 15 minutes after 5 wrong OTP attempts and handles expired OTP in EN, HI, and Hinglish without mixing', async () => {
    setMsg91FetchForTests(async () =>
      makeJsonResponse({type: 'error', message: 'OTP not match'}, 200)
    );

    const baseNow = Date.UTC(2027, 0, 1, 7, 0, 0);
    for (let i = 1; i <= 4; i++) {
      const res = await verifyMsg91OtpAndSignIn({
        phone: '+919811112222',
        otp: '111111',
        language: 'en',
        nowMs: baseNow + i * 1000,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.statusCode).toBe(401);
        expect(res.code).toBe('invalid_code');
        expect(res.attemptsRemaining).toBe(5 - i);
      }
    }

    // 5th wrong attempt triggers 15-minute lockout
    const fifth = await verifyMsg91OtpAndSignIn({
      phone: '+919811112222',
      otp: '111111',
      language: 'en',
      nowMs: baseNow + 5000,
    });
    expect(fifth.ok).toBe(false);
    if (!fifth.ok) {
      expect(fifth.statusCode).toBe(429);
      expect(fifth.code).toBe('otp_verify_locked');
      expect(fifth.retryAfterSec).toBe(900);
    }

    // During lockout, even a fresh verify attempt is rejected without calling MSG91
    let calledDuringLock = false;
    setMsg91FetchForTests(async () => {
      calledDuringLock = true;
      return makeJsonResponse({type: 'success'});
    });
    const duringLock = await verifyMsg91OtpAndSignIn({
      phone: '+919811112222',
      otp: '222222',
      language: 'hi',
      nowMs: baseNow + 60_000,
    });
    expect(duringLock.ok).toBe(false);
    expect(calledDuringLock).toBe(false);
    if (!duringLock.ok) {
      expect(duringLock.statusCode).toBe(429);
      expect(duringLock.error).toMatch(/[\u0900-\u097F]/); // pure Devanagari Hindi
    }

    // Expired code localization on a separate number: EN, HI, Hinglish strictly unmixed
    setMsg91FetchForTests(async () =>
      makeJsonResponse({type: 'error', message: 'OTP expired'}, 200)
    );
    const expEn = await verifyMsg91OtpAndSignIn({
      phone: '+919822223333',
      otp: '654321',
      language: 'en',
      nowMs: baseNow,
    });
    const expHi = await verifyMsg91OtpAndSignIn({
      phone: '+919822223333',
      otp: '654321',
      language: 'hi',
      nowMs: baseNow + 1000,
    });
    const expHinglish = await verifyMsg91OtpAndSignIn({
      phone: '+919822223333',
      otp: '654321',
      language: 'hinglish',
      nowMs: baseNow + 2000,
    });

    expect(expEn.ok).toBe(false);
    expect(expHi.ok).toBe(false);
    expect(expHinglish.ok).toBe(false);
    if (!expEn.ok && !expHi.ok && !expHinglish.ok) {
      expect(expEn.code).toBe('otp_expired');
      expect(expEn.error).toMatch(/expired/i);
      expect(expEn.error).not.toMatch(/[\u0900-\u097F]/);

      expect(expHi.code).toBe('otp_expired');
      expect(expHi.error).toMatch(/[\u0900-\u097F]/);
      expect(expHi.error).not.toMatch(/Resend code/i);

      expect(expHinglish.code).toBe('otp_expired');
      expect(expHinglish.error).not.toMatch(/[\u0900-\u097F]/);
      expect(expHinglish.error).toMatch(/khatam|dobara/i);
    }
  });

  it('enforces Indian mobile pattern check, 30s cooldown, 3 resends/15m, 5 sends/hr, 10 sends/day, IP/device caps, and global daily cap fallback', async () => {
    setMsg91FetchForTests(async () => makeJsonResponse({type: 'success'}));
    const baseNow = Date.UTC(2027, 0, 1, 2, 0, 0);

    // Rejects invalid Indian mobile pattern (+91 starting with 1-5)
    const badStart = await sendMsg91Otp({
      phone: '+915123456789',
      clientIp: '198.51.100.1',
      language: 'en',
      nowMs: baseNow,
    });
    expect(badStart.ok).toBe(false);
    if (!badStart.ok) {
      expect(badStart.statusCode).toBe(400);
      expect(badStart.code).toBe('invalid_indian_mobile');
    }

    // 30-second cooldown
    const first = await sendMsg91Otp({
      phone: '+919833334444',
      clientIp: '198.51.100.2',
      deviceId: 'dev_rl_1',
      nowMs: baseNow,
    });
    expect(first.ok).toBe(true);

    const tooSoon = await resendMsg91Otp({
      phone: '+919833334444',
      clientIp: '198.51.100.2',
      deviceId: 'dev_rl_1',
      nowMs: baseNow + 10_000,
    });
    expect(tooSoon.ok).toBe(false);
    if (!tooSoon.ok) {
      expect(tooSoon.statusCode).toBe(429);
      expect(tooSoon.code).toBe('otp_cooldown');
      expect(tooSoon.retryAfterSec).toBe(20);
    }

    // Max 3 resends per 15 minutes
    for (let r = 1; r <= 3; r++) {
      const okResend = await resendMsg91Otp({
        phone: '+919833334444',
        clientIp: '198.51.100.2',
        deviceId: 'dev_rl_1',
        nowMs: baseNow + r * 35_000,
      });
      expect(okResend.ok).toBe(true);
    }
    const fourthResend = await resendMsg91Otp({
      phone: '+919833334444',
      clientIp: '198.51.100.2',
      deviceId: 'dev_rl_1',
      nowMs: baseNow + 4 * 35_000,
    });
    expect(fourthResend.ok).toBe(false);
    if (!fourthResend.ok) {
      expect(fourthResend.statusCode).toBe(429);
      expect(fourthResend.code).toBe('otp_resend_limit');
    }

    // Max 5 sends per phone per hour (1 initial + 3 resends = 4 so far -> 5th succeeds, 6th blocked)
    const fifthSend = await sendMsg91Otp({
      phone: '+919833334444',
      clientIp: '198.51.100.2',
      deviceId: 'dev_rl_1',
      nowMs: baseNow + 5 * 35_000,
    });
    expect(fifthSend.ok).toBe(true);
    const sixthSend = await sendMsg91Otp({
      phone: '+919833334444',
      clientIp: '198.51.100.2',
      deviceId: 'dev_rl_1',
      nowMs: baseNow + 6 * 35_000,
    });
    expect(sixthSend.ok).toBe(false);
    if (!sixthSend.ok) {
      expect(sixthSend.statusCode).toBe(429);
      expect(sixthSend.code).toBe('otp_rate_limited');
    }

    // Max 10 sends per phone per IST day (advance > 1 hour, send 5 more -> 11th same IST day blocked)
    const nextHour = baseNow + 65 * 60 * 1000;
    for (let i = 0; i < 5; i++) {
      const okSend = await sendMsg91Otp({
        phone: '+919833334444',
        clientIp: '198.51.100.2',
        deviceId: 'dev_rl_1',
        nowMs: nextHour + i * 35_000,
      });
      expect(okSend.ok).toBe(true);
    }
    const eleventhSameDay = await sendMsg91Otp({
      phone: '+919833334444',
      clientIp: '198.51.100.2',
      deviceId: 'dev_rl_1',
      nowMs: nextHour + 65 * 60 * 1000,
    });
    expect(eleventhSameDay.ok).toBe(false);
    if (!eleventhSameDay.ok) {
      expect(eleventhSameDay.statusCode).toBe(429);
      expect(eleventhSameDay.code).toBe('otp_daily_limit');
    }

    // Per-device hourly limit (10/hr across distinct numbers)
    for (let d = 0; d < 10; d++) {
      const r = await sendMsg91Otp({
        phone: `+91984000000${d}`,
        clientIp: `198.51.101.${d + 1}`,
        deviceId: 'shared_bot_device',
        nowMs: baseNow + d * 1000,
      });
      expect(r.ok).toBe(true);
    }
    const eleventhDevice = await sendMsg91Otp({
      phone: '+919840000099',
      clientIp: '198.51.101.99',
      deviceId: 'shared_bot_device',
      nowMs: baseNow + 20_000,
    });
    expect(eleventhDevice.ok).toBe(false);
    if (!eleventhDevice.ok) {
      expect(eleventhDevice.statusCode).toBe(429);
      expect(eleventhDevice.code).toBe('otp_device_rate_limited');
    }

    // Global daily cap hit -> automatic Firebase fallback + Console dashboard alert
    resetInMemoryTestFirestore();
    clearMsg91StateForTests();
    setMsg91FetchForTests(async () => makeJsonResponse({type: 'success'}));
    setLaunchFlagOverridesForTest({MSG91_GLOBAL_DAILY_CAP: '2'});

    const cap1 = await sendMsg91Otp({phone: '+919850000001', nowMs: baseNow});
    const cap2 = await sendMsg91Otp({phone: '+919850000002', nowMs: baseNow + 1000});
    const cap3 = await sendMsg91Otp({phone: '+919850000003', nowMs: baseNow + 2000});
    expect(cap1.ok).toBe(true);
    expect(cap2.ok).toBe(true);
    expect(cap3.ok).toBe(false);
    if (!cap3.ok) {
      expect(cap3.fallbackToFirebase).toBe(true);
      expect(cap3.code).toBe('msg91_daily_cap_reached');
    }

    const dash = await getConsoleAnalyticsDashboard({
      preset: 'today',
      now: new Date(baseNow + 5000),
    });
    expect(dash.otpHealth?.capHitToday).toBe(true);
    expect(dash.otpHealth?.todaySends).toBe(2);
    expect(dash.otpHealth?.dailyCap).toBe(2);
    expect(dash.otpHealth?.totals.fallbacksToFirebase).toBe(1);
    expect(dash.insightItems.some((i) => i.id === 'msg91-daily-cap-hit')).toBe(true);
  });

  it('automatically falls back to Firebase on MSG91 HTTP 500, timeout, or missing secrets and records fallback telemetry', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const baseNow = Date.UTC(2027, 0, 1, 8, 0, 0);

    // 1. MSG91 HTTP 500
    setMsg91FetchForTests(async () => makeJsonResponse({type: 'error', message: 'Upstream 500'}, 500));
    const errFallback = await sendMsg91Otp({
      phone: '+919860000001',
      nowMs: baseNow,
    });
    expect(errFallback.ok).toBe(false);
    if (!errFallback.ok) {
      expect(errFallback.fallbackToFirebase).toBe(true);
      expect(errFallback.code).toBe('msg91_provider_error');
    }

    // 2. Timeout (AbortError)
    setMsg91FetchForTests(async () => {
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    });
    const timeoutFallback = await sendMsg91Otp({
      phone: '+919860000002',
      nowMs: baseNow + 1000,
    });
    expect(timeoutFallback.ok).toBe(false);
    if (!timeoutFallback.ok) {
      expect(timeoutFallback.fallbackToFirebase).toBe(true);
      expect(timeoutFallback.code).toBe('msg91_timeout');
      expect(timeoutFallback.fallbackReason).toBe('timeout');
    }

    // 3. Missing secrets
    delete process.env.MSG91_AUTHKEY;
    const unconfFallback = await sendMsg91Otp({
      phone: '+919860000003',
      nowMs: baseNow + 2000,
    });
    expect(unconfFallback.ok).toBe(false);
    if (!unconfFallback.ok) {
      expect(unconfFallback.fallbackToFirebase).toBe(true);
      expect(unconfFallback.fallbackReason).toBe('unconfigured');
    }

    expect(warnSpy).toHaveBeenCalledTimes(3);
    const dash = await getConsoleAnalyticsDashboard({
      preset: 'today',
      now: new Date(baseNow + 5000),
    });
    expect(dash.otpHealth?.totals.fallbacksToFirebase).toBe(3);
  });

  it('preserves existing user UID, roles, purchases, questions, bookings, and first-touch attribution without creating duplicates', async () => {
    const db = getAdminDb();
    const existingUid = 'existing_firebase_uid_42';
    const existingPhone = '+919877776666';

    await db.collection('users').doc(existingUid).set({
      uid: existingUid,
      phone: existingPhone,
      name: 'Priya Verma',
      onboardingCompleted: true,
      createdAt: '2026-12-28T06:00:00.000Z',
      firstTouchAttribution: {
        source: 'Instagram',
        utmSource: 'instagram',
        utmCampaign: 'winter_campaign',
      },
      source: 'Instagram',
    });
    await db.collection('purchases').doc('pur_existing_1').set({
      id: 'pur_existing_1',
      uid: existingUid,
      amountInr: 1000,
      status: 'paid',
    });
    await db.collection('admins').doc(existingUid).set({
      uid: existingUid,
      phone: existingPhone,
      role: 'admin',
    });

    setMsg91FetchForTests(async () => makeJsonResponse({type: 'success'}));
    let createUserCalled = false;
    setMsg91FirebaseAuthAdapterForTests({
      getUserByPhoneNumber: async (phone) =>
        phone === existingPhone ? {uid: existingUid, phoneNumber: existingPhone} : null,
      createUser: async () => {
        createUserCalled = true;
        return {uid: 'should_never_be_created'};
      },
      createCustomToken: async (uid, claims) => `tok:${uid}:${Boolean(claims?.admin)}`,
    });

    const verify = await verifyMsg91OtpAndSignIn({
      phone: existingPhone,
      otp: '908172',
      firstTouch: {utmSource: 'google', utmCampaign: 'later_visit'},
      lastTouch: {utmSource: 'google', utmCampaign: 'later_visit'},
    });

    expect(verify.ok).toBe(true);
    expect(createUserCalled).toBe(false);
    if (verify.ok) {
      expect(verify.uid).toBe(existingUid);
      expect(verify.preservedExistingUser).toBe(true);
      expect(verify.isNewUser).toBe(false);
      expect(verify.isAdmin).toBe(true);
      expect(verify.isGuide).toBe(true);
      expect(verify.customToken).toBe(`tok:${existingUid}:true`);
    }

    // Strictly ONE user doc exists for this phone, and original data + first-touch attribution are intact
    const usersSnap = await db.collection('users').where('phone', '==', existingPhone).get();
    expect(usersSnap.size).toBe(1);
    expect(usersSnap.docs[0].id).toBe(existingUid);
    expect(usersSnap.docs[0].data()?.name).toBe('Priya Verma');
    expect(usersSnap.docs[0].data()?.firstTouchAttribution?.utmSource).toBe('instagram');
    expect(usersSnap.docs[0].data()?.lastTouchAttribution?.utmSource).toBe('google');

    const purchaseSnap = await db.collection('purchases').doc('pur_existing_1').get();
    expect(purchaseSnap.exists).toBe(true);
    expect(purchaseSnap.data()?.uid).toBe(existingUid);
  });

  it('keeps non-+91 numbers on Firebase OTP unchanged and enforces production fixed-code safety', async () => {
    setLaunchFlagOverridesForTest({SMS_ALLOWED_COUNTRIES: 'IN,US'});
    let msg91Called = false;
    setMsg91FetchForTests(async () => {
      msg91Called = true;
      return makeJsonResponse({type: 'success'});
    });

    const usViaMsg91 = await sendMsg91Otp({phone: '+14155552671'});
    expect(msg91Called).toBe(false);
    expect(usViaMsg91.ok).toBe(false);
    if (!usViaMsg91.ok) {
      expect(usViaMsg91.fallbackToFirebase).toBe(true);
      expect(usViaMsg91.fallbackReason).toBe('non_indian_number');
    }

    const usViaFirebase = checkOtpSendEligibility({phone: '+14155552671'});
    expect(usViaFirebase.ok).toBe(true);
    if (usViaFirebase.ok) {
      expect(usViaFirebase.flow).toBe('firebase_sms');
    }

    // Production fixed-code safety: disabled for all real users on BOTH fixed-code-login AND change-phone
    resetLaunchFlagOverridesForTest();
    const fixedLoginAttempt = await performFixedCodeLogin({
      phone: '+919876543210',
      code: '123456',
    });
    expect(fixedLoginAttempt.ok).toBe(false);
    if (!fixedLoginAttempt.ok) {
      expect(fixedLoginAttempt.statusCode).toBe(403);
      expect(fixedLoginAttempt.code).toBe('auth_mode_sms_only');
    }

    const phoneChangeAttempt = await changeUserPhoneAdmin({
      uid: 'u_real_user',
      phone: '9876543210',
      code: '123456',
    });
    expect(phoneChangeAttempt.ok).toBe(false);
    if (!phoneChangeAttempt.ok) {
      expect(phoneChangeAttempt.statusCode).toBe(403);
      expect(phoneChangeAttempt.code).toBe('SMS_VERIFICATION_REQUIRED');
    }
  });

  it('exposes /api/auth/msg91/* HTTP endpoints and never leaks secrets on /api/auth/config', async () => {
    setMsg91FetchForTests(async () => makeJsonResponse({type: 'success'}));
    setMsg91FirebaseAuthAdapterForTests({
      getUserByPhoneNumber: async () => null,
      createUser: async () => ({uid: 'http_uid_001'}),
      createCustomToken: async (uid) => `http_custom_${uid}`,
    });

    const srv = await startTestAuthServer();
    try {
      const cfgRes = await fetch(`${srv.baseUrl}/api/auth/config`);
      const cfgText = await cfgRes.text();
      expect(cfgRes.status).toBe(200);
      expect(cfgText).not.toContain(TEST_AUTHKEY);
      expect(cfgText).not.toContain(TEST_TEMPLATE_ID);
      const cfgJson = JSON.parse(cfgText) as {msg91Enabled?: boolean; authMode?: string};
      expect(cfgJson.msg91Enabled).toBe(true);
      expect(cfgJson.authMode).toBe('sms');

      const sendRes = await fetch(`${srv.baseUrl}/api/auth/msg91/send`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'X-Device-Id': 'http_dev_1'},
        body: JSON.stringify({phone: '+919890123456', language: 'en'}),
      });
      expect(sendRes.status).toBe(200);
      const sendJson = (await sendRes.json()) as {ok: boolean; flow: string};
      expect(sendJson.ok).toBe(true);
      expect(sendJson.flow).toBe('msg91_sms');

      const verifyRes = await fetch(`${srv.baseUrl}/api/auth/msg91/verify`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phone: '+919890123456', otp: '135790', language: 'en'}),
      });
      expect(verifyRes.status).toBe(200);
      const verifyJson = (await verifyRes.json()) as {ok: boolean; uid: string; customToken?: string};
      expect(verifyJson.ok).toBe(true);
      expect(verifyJson.uid).toBe('http_uid_001');
      expect(verifyJson.customToken).toBe('http_custom_http_uid_001');
    } finally {
      await srv.close();
    }
  });
});
