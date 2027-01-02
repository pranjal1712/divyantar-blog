import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  CALL_ALERT_FROM_ADDRESS,
  buildCallAlertEmailContent,
  setCallNotificationFetchForTests,
} from '../api/calls/notifications.ts';
import {createCallRequest, resetCallsMemoryForTest} from '../api/calls/service.ts';
import {
  LAUNCH_DEFAULTS,
  resetLaunchFlagOverridesForTest,
  setLaunchFlagOverridesForTest,
} from '../api/config/launchDefaults.ts';
import {
  getCallAlertEmails,
  getConsoleAdminEmails,
  getConsoleAstrologerEmails,
} from '../api/config/launchFlags.ts';
import {setConsoleTokenVerifierForTest} from '../api/console/dataAuth.ts';
import {getAdminDb, resetIsolatedTestDbForTest} from '../api/firebaseAdmin.ts';
import {createApiRouter} from '../api/index.ts';
import type {CallRequestRecord} from '../src/types/ops.ts';

process.env.DIVTARA_TEST_DB = 'memory';

const ROOT = process.cwd();
const EXPECTED_ALERT_EMAILS = [
  'thinkastro21@gmail.com',
  'sharma.akanksha2626@gmail.com',
  'ankit.iitv@gmail.com',
];

let server: http.Server;
let baseUrl = '';

async function httpJson(
  urlPath: string,
  options: {token?: string; method?: string; body?: unknown} = {}
): Promise<{status: number; json: Record<string, unknown>}> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = {raw: text};
  }
  return {status: res.status, json};
}

describe('Astrologer call alert emails & console admin access', () => {
  const origEnv: Record<string, string | undefined> = {};
  const envKeys = [
    'RESEND_API_KEY',
    'CALL_ALERT_EMAILS',
    'CONSOLE_ADMIN_EMAILS',
    'CONSOLE_ASTROLOGER_EMAILS',
    'PUBLIC_BASE_URL',
    'APP_URL',
    'APP_PUBLIC_URL',
  ];

  beforeAll(async () => {
    for (const k of envKeys) origEnv[k] = process.env[k];

    const app = express();
    app.use('/api', createApiRouter());
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    setConsoleTokenVerifierForTest(null);
    setCallNotificationFetchForTests(null);
    for (const k of envKeys) {
      if (origEnv[k] === undefined) delete process.env[k];
      else process.env[k] = origEnv[k];
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    resetIsolatedTestDbForTest();
    resetCallsMemoryForTest();
    setCallNotificationFetchForTests(null);
    delete process.env.RESEND_API_KEY;
    delete process.env.CALL_ALERT_EMAILS;
    delete process.env.CONSOLE_ADMIN_EMAILS;
    delete process.env.CONSOLE_ASTROLOGER_EMAILS;
    delete process.env.PUBLIC_BASE_URL;
    delete process.env.APP_URL;
    delete process.env.APP_PUBLIC_URL;
  });

  afterEach(() => {
    resetLaunchFlagOverridesForTest();
    vi.restoreAllMocks();
  });

  it('defaults CALL_ALERT_EMAILS and console role emails in committed config (ignores process.env)', () => {
    expect(LAUNCH_DEFAULTS.CALL_ALERT_EMAILS).toBe(
      'thinkastro21@gmail.com,sharma.akanksha2626@gmail.com,ankit.iitv@gmail.com'
    );
    expect(getCallAlertEmails()).toEqual(EXPECTED_ALERT_EMAILS);
    expect(getConsoleAdminEmails()).toEqual([
      'ankit.iitv@gmail.com',
      'sharma.akanksha2626@gmail.com',
    ]);
    expect(getConsoleAstrologerEmails()).toEqual(['thinkastro21@gmail.com']);

    // Stale process.env.CALL_ALERT_EMAILS is ignored; only code-controlled defaults apply
    process.env.CALL_ALERT_EMAILS = 'ignored@example.com';
    expect(getCallAlertEmails()).toEqual(EXPECTED_ALERT_EMAILS);

    setLaunchFlagOverridesForTest({
      CALL_ALERT_EMAILS: 'custom1@divyantar.com, custom2@divyantar.com',
    });
    expect(getCallAlertEmails()).toEqual(['custom1@divyantar.com', 'custom2@divyantar.com']);
  });

  it('builds complete email content with IST windows, console link, and HTML escaping', () => {
    const record: CallRequestRecord = {
      id: 'call_test_123',
      uid: 'u_test_1',
      packId: null,
      userName: 'Aarav <script>alert(1)</script>',
      userPhone: '+919876543210',
      windows: [
        {date: '2027-01-10', slot: 'Morning'},
        {date: '2027-01-11', slot: 'Evening'},
      ],
      language: 'Hinglish',
      question: 'Should I switch roles in Q1 & relocate?',
      status: 'requested',
      scheduledAt: null,
      meetLink: null,
      guideName: null,
      nextStep: null,
      cancelReason: null,
      createdAt: '2026-12-23T10:30:00.000Z',
      updatedAt: '2026-12-23T10:30:00.000Z',
    };

    const content = buildCallAlertEmailContent(record);
    expect(content.consoleUrl).toBe('https://divyantar.com/console/calls?callId=call_test_123');
    expect(content.text).toContain('Aarav <script>alert(1)</script>');
    expect(content.text).toContain('+919876543210');
    expect(content.text).toContain('Hinglish');
    expect(content.text).toContain('Morning IST');
    expect(content.text).toContain('Evening IST');
    expect(content.text).toContain('Should I switch roles in Q1 & relocate?');
    expect(content.text).toContain('https://divyantar.com/console/calls?callId=call_test_123');

    // HTML escapes user-supplied tags
    expect(content.html).not.toContain('<script>');
    expect(content.html).toContain('&lt;script&gt;');
    expect(content.html).toContain('https://divyantar.com/console/calls?callId=call_test_123');
  });

  async function seedEntitledCall(uid: string): Promise<void> {
    await getAdminDb().collection('entitlements').doc(uid).set({
      uid,
      clarityPackUnlocked: true,
      guideCallIncluded: true,
      product: 'clarity_pack_call',
      mode: 'LIVE',
      activeOrderId: `ord_${uid}`,
      unlockedAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-01T00:00:00.000Z',
    });
  }

  it('writes Firestore `mail` doc (Trigger Email format) when RESEND_API_KEY is not set', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    await seedEntitledCall('u_call_mail_1');

    const {callRequest} = await createCallRequest({
      uid: 'u_call_mail_1',
      userName: 'Neha Verma',
      userPhone: '+919811112222',
      windows: [
        {date: '2027-01-15', slot: 'Morning'},
        {date: '2027-01-16', slot: 'Afternoon'},
      ],
      language: 'English',
      question: 'Career direction for the coming year',
      birthDetails: {
        name: 'Neha Verma',
        dob: '1994-06-15',
        tob: '10:30',
        timeUnknown: false,
        pob: 'Jaipur, Rajasthan',
        gender: 'female',
      },
    });

    const db = getAdminDb();
    const mailSnap = await db.collection('mail').doc(`call_alert_${callRequest.id}`).get();
    expect(mailSnap.exists).toBe(true);

    const mailData = mailSnap.data() as {
      to: string[];
      message: {subject: string; text: string; html: string};
    };
    expect(mailData.to).toEqual(EXPECTED_ALERT_EMAILS);
    expect(mailData.message.subject).toContain('Neha Verma');
    expect(mailData.message.subject).toContain('English');
    expect(mailData.message.text).toContain('+919811112222');
    expect(mailData.message.text).toContain('Career direction for the coming year');
    expect(mailData.message.text).toContain(
      `https://divyantar.com/console/calls?callId=${callRequest.id}`
    );
    expect(mailData.message.html).toContain('Neha Verma');

    const logLines = infoSpy.mock.calls.map((c) => String(c[0]));
    expect(logLines.some((l) => l.includes('[calls][alert_email]') && l.includes('firestore_mail'))).toBe(
      true
    );
  });

  it('sends via Resend API when RESEND_API_KEY is present and never logs the secret key', async () => {
    const fakeSecret = 're_test_super_secret_key_never_log';
    process.env.RESEND_API_KEY = fakeSecret;

    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};
    let capturedPayload: Record<string, unknown> = {};

    setCallNotificationFetchForTests((async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedPayload = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(JSON.stringify({id: 'email_123'}), {
        status: 200,
        headers: {'Content-Type': 'application/json'},
      });
    }) as typeof fetch);

    await seedEntitledCall('u_call_resend_1');
    const {callRequest} = await createCallRequest({
      uid: 'u_call_resend_1',
      userName: 'Rohan Mehta',
      userPhone: '+919822223333',
      windows: [
        {date: '2027-01-18', slot: 'Evening'},
        {date: '2027-01-19', slot: 'Morning'},
      ],
      language: 'Hindi',
      question: 'Marriage timing in 2027',
      birthDetails: {
        name: 'Rohan Mehta',
        dob: '1993-02-11',
        tob: '06:45',
        timeUnknown: false,
        pob: 'Ahmedabad, Gujarat',
        gender: 'male',
      },
    });

    expect(capturedUrl).toBe('https://api.resend.com/emails');
    expect(capturedHeaders.Authorization).toBe(`Bearer ${fakeSecret}`);
    expect(capturedPayload.from).toBe(CALL_ALERT_FROM_ADDRESS);
    expect(capturedPayload.to).toEqual(EXPECTED_ALERT_EMAILS);
    expect(String(capturedPayload.subject)).toContain('Rohan Mehta');
    expect(String(capturedPayload.text)).toContain(
      `https://divyantar.com/console/calls?callId=${callRequest.id}`
    );

    // Must not also write a duplicate mail doc when Resend handled it
    const db = getAdminDb();
    const mailSnap = await db.collection('mail').doc(`call_alert_${callRequest.id}`).get();
    expect(mailSnap.exists).toBe(false);

    // Logs path `resend` and NEVER leaks the secret value
    const allLogs = [...infoSpy.mock.calls, ...warnSpy.mock.calls].map((c) => String(c[0]));
    expect(allLogs.some((l) => l.includes('[calls][alert_email]') && l.includes('"path":"resend"'))).toBe(
      true
    );
    expect(allLogs.some((l) => l.includes(fakeSecret))).toBe(false);
  });

  it('never blocks booking if Resend fails (HTTP 500 or thrown network error)', async () => {
    process.env.RESEND_API_KEY = 're_test_failing_key';
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    // 1. HTTP 500 from Resend
    setCallNotificationFetchForTests((async () => {
      return new Response(JSON.stringify({message: 'upstream down'}), {status: 500});
    }) as typeof fetch);

    await seedEntitledCall('u_call_fail_500');
    const first = await createCallRequest({
      uid: 'u_call_fail_500',
      userName: 'Priya',
      userPhone: '+919833334444',
      windows: [
        {date: '2027-01-20', slot: 'Morning'},
        {date: '2027-01-21', slot: 'Evening'},
      ],
      language: 'English',
      question: 'Business launch timing',
      birthDetails: {
        name: 'Priya',
        dob: '1991-11-28',
        tob: '',
        timeUnknown: true,
        pob: 'Bengaluru, Karnataka',
      },
    });
    expect(first.callRequest.status).toBe('requested');

    const db = getAdminDb();
    const saved1 = await db.collection('callRequests').doc(first.callRequest.id).get();
    expect(saved1.exists).toBe(true);

    // 2. Network exception from Resend
    setCallNotificationFetchForTests((async () => {
      throw new Error('ECONNRESET');
    }) as typeof fetch);

    await seedEntitledCall('u_call_fail_net');
    const second = await createCallRequest({
      uid: 'u_call_fail_net',
      userName: 'Kabir',
      userPhone: '+919844445555',
      windows: [
        {date: '2027-01-22', slot: 'Afternoon'},
        {date: '2027-01-23', slot: 'Evening'},
      ],
      language: 'Hinglish',
      question: 'Job change question',
      birthDetails: {
        name: 'Kabir',
        dob: '1995-07-09',
        tob: '14:20',
        timeUnknown: false,
        pob: 'Pune, Maharashtra',
      },
    });
    expect(second.callRequest.status).toBe('requested');
    const saved2 = await db.collection('callRequests').doc(second.callRequest.id).get();
    expect(saved2.exists).toBe(true);
  });

  it('grants /api/console/calls access to configured owners & astrologer via admins collection, and rejects strangers', async () => {
    setConsoleTokenVerifierForTest(async (authHeader) => {
      const token = (authHeader ?? '').replace(/^Bearer\s+/i, '').trim();
      if (token === 'tok_akanksha') {
        return {uid: 'uid_akanksha', email: 'sharma.akanksha2626@gmail.com', emailVerified: true};
      }
      if (token === 'tok_ankit') {
        return {uid: 'uid_ankit', email: 'ankit.iitv@gmail.com', emailVerified: true};
      }
      if (token === 'tok_thinkastro') {
        return {uid: 'uid_thinkastro', email: 'thinkastro21@gmail.com', emailVerified: true};
      }
      if (token === 'tok_stranger') {
        return {uid: 'uid_stranger', email: 'random.stranger@example.com', emailVerified: true};
      }
      return null;
    });

    // Seed one call request so GET /api/console/calls returns data
    await seedEntitledCall('u_console_seed');
    await createCallRequest({
      uid: 'u_console_seed',
      userName: 'Meera',
      userPhone: '+919855556666',
      windows: [
        {date: '2027-02-01', slot: 'Morning'},
        {date: '2027-02-02', slot: 'Evening'},
      ],
      language: 'English',
      question: 'Timing for relocating abroad',
      birthDetails: {
        name: 'Meera',
        dob: '1992-04-03',
        tob: '08:10',
        timeUnknown: false,
        pob: 'Chennai, Tamil Nadu',
      },
    });

    // 1. Akanksha -> owner, allowed + provisioned in `admins` collection
    const akRes = await httpJson('/api/console/calls?filter=all', {token: 'tok_akanksha'});
    expect(akRes.status).toBe(200);
    expect(Array.isArray(akRes.json.calls)).toBe(true);

    // Verify role via /api/console/data/me
    const akMe = await httpJson('/api/console/data/me', {token: 'tok_akanksha'});
    expect(akMe.status).toBe(200);
    expect((akMe.json.actor as {role?: string} | undefined)?.role ?? akMe.json.role).toBe('owner');

    // 2. Ankit -> owner, allowed
    const ankitRes = await httpJson('/api/console/calls?filter=all', {token: 'tok_ankit'});
    expect(ankitRes.status).toBe(200);
    const ankitMe = await httpJson('/api/console/data/me', {token: 'tok_ankit'});
    expect(ankitMe.status).toBe(200);
    expect((ankitMe.json.actor as {role?: string} | undefined)?.role ?? ankitMe.json.role).toBe(
      'owner'
    );

    // 3. thinkastro21 -> astrologer, allowed on /api/console/calls
    const astroRes = await httpJson('/api/console/calls?filter=all', {token: 'tok_thinkastro'});
    expect(astroRes.status).toBe(200);
    const astroMe = await httpJson('/api/console/data/me', {token: 'tok_thinkastro'});
    expect(astroMe.status).toBe(200);
    expect((astroMe.json.actor as {role?: string} | undefined)?.role ?? astroMe.json.role).toBe(
      'astrologer'
    );

    // 4. Random stranger -> rejected with 403
    const strangerRes = await httpJson('/api/console/calls?filter=all', {token: 'tok_stranger'});
    expect(strangerRes.status).toBe(403);

    // 5. All 3 authorized users were provisioned into the Firestore `admins` collection (no hardcoded auth bypass)
    const db = getAdminDb();
    const adminsSnap = await db.collection('admins').get();
    const adminEmails = adminsSnap.docs.map((d) => String(d.data().email ?? '').toLowerCase());
    expect(adminEmails).toContain('sharma.akanksha2626@gmail.com');
    expect(adminEmails).toContain('ankit.iitv@gmail.com');
    expect(adminEmails).toContain('thinkastro21@gmail.com');
    expect(adminEmails).not.toContain('random.stranger@example.com');
  });

  it('locks down Firestore `mail` collection from client read/write in firestore.rules', () => {
    const rules = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
    expect(rules).toMatch(/match\s+\/mail\/\{mailId\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/);
  });
});
