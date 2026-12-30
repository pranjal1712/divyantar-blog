import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';
import {createApiRouter} from '../api/index.ts';
import {getAdminDb, resetIsolatedTestDbForTest} from '../api/firebaseAdmin.ts';
import {setConsoleTokenVerifierForTest} from '../api/console/dataAuth.ts';
import {maskDobYearOnly, maskNameInitials, maskPhoneConsole} from '../api/console/dataMasking.ts';
import {submitAskQuestion} from '../api/ask/service.ts';
import type {ChartInput} from '../src/types/chart.ts';

process.env.DIVTARA_TEST_DB = 'memory';

const TEST_CHART_INPUT: ChartInput = {
  birthDate: '1991-07-15',
  birthTime: '08:30',
  timeConfidence: 'exact',
  lat: 28.6139,
  lng: 77.209,
};

let server: http.Server;
let baseUrl = '';

async function req(
  urlPath: string,
  options: {token?: string; method?: string; body?: unknown} = {}
): Promise<{status: number; text: string; bytes: Uint8Array; json: unknown; headers: Headers}> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const buf = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder('utf-8', {ignoreBOM: true}).decode(buf);
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return {status: res.status, text, bytes: buf, json, headers: res.headers};
}

async function seedFixtureData(): Promise<void> {
  const db = getAdminDb();

  // Admins:
  // 1. Legacy doc without role -> must become 'owner'
  await db.collection('admins').doc('legacy_owner_uid').set({
    uid: 'legacy_owner_uid',
    email: 'owner@divyantar.app',
    phone: '+919999900001',
    grantedVia: 'ADMIN_PHONES',
  });
  // 2. Astrologer
  await db.collection('admins').doc('astro_doc').set({
    email: 'astro@divyantar.app',
    role: 'astrologer',
    createdAt: '2026-12-01T00:00:00.000Z',
  });
  // 3. Analyst
  await db.collection('admins').doc('analyst_doc').set({
    email: 'analyst@divyantar.app',
    role: 'analyst',
    createdAt: '2026-12-01T00:00:00.000Z',
  });

  // 5 real users (for pagination tests) + 1 qa_ test user
  const realUsers = [
    {
      uid: 'u_01',
      name: 'Ankit Sharma',
      phone: '+919876543210',
      birthDate: '1990-05-15',
      birthTime: '07:45',
      birthTimeKnown: true,
      birthPlace: 'Jaipur, Rajasthan',
      gender: 'male',
      language: 'hinglish',
      createdAt: '2026-12-16T10:00:00.000Z',
      lastActiveAt: '2026-12-16T12:00:00.000Z',
    },
    {
      uid: 'u_02',
      name: 'Priya Nair',
      phone: '+919811223344',
      birthDate: '1993-11-02',
      birthTime: '',
      birthTimeKnown: false,
      timeConfidence: 'unknown',
      birthPlace: 'Kochi, Kerala',
      gender: 'female',
      language: 'en',
      createdAt: '2026-12-15T10:00:00.000Z',
      lastActiveAt: '2026-12-16T09:00:00.000Z',
    },
    {
      uid: 'u_03',
      name: 'Rohan Kulkarni',
      phone: '+919765432109',
      birthDate: '1988-03-21',
      birthTime: '18:20',
      birthTimeKnown: true,
      birthPlace: 'Pune, Maharashtra',
      gender: 'male',
      language: 'hi',
      createdAt: '2026-12-14T10:00:00.000Z',
      lastActiveAt: '2026-12-15T11:00:00.000Z',
    },
    {
      uid: 'u_04',
      name: 'Meera Deshmukh',
      phone: '+919822334455',
      birthDate: '1995-08-09',
      birthTime: '05:10',
      birthTimeKnown: true,
      birthPlace: 'Indore, MP',
      gender: 'female',
      language: 'hi',
      createdAt: '2026-12-13T10:00:00.000Z',
      lastActiveAt: '2026-12-14T14:00:00.000Z',
    },
    {
      uid: 'u_05',
      name: 'Vikramjit Gill',
      phone: '+919844556677',
      birthDate: '1986-01-30',
      birthTime: '22:15',
      birthTimeKnown: true,
      birthPlace: 'Chandigarh',
      gender: 'male',
      language: 'en',
      createdAt: '2026-12-12T10:00:00.000Z',
      lastActiveAt: '2026-12-13T08:00:00.000Z',
    },
  ];

  for (const u of realUsers) {
    await db.collection('users').doc(u.uid).set(u);
  }

  // Family member for u_01
  await db.collection('users').doc('u_01').collection('members').doc('mem_akanksha').set({
    id: 'mem_akanksha',
    name: 'Akanksha Sharma',
    relation: 'spouse',
    birthDate: '1992-09-18',
    birthTime: '14:30',
    birthTimeKnown: true,
    birthPlace: 'Lucknow, UP',
    gender: 'female',
  });

  // QA test user (excluded by default)
  await db.collection('users').doc('qa_smoke_user').set({
    uid: 'qa_smoke_user',
    name: 'QA Bot',
    phone: '+919000000000',
    birthDate: '1999-01-01',
    birthTime: '10:00',
    birthTimeKnown: true,
    birthPlace: 'Delhi',
    gender: 'other',
    language: 'en',
    createdAt: '2026-12-16T15:00:00.000Z',
    lastActiveAt: '2026-12-16T15:00:00.000Z',
  });

  // Asks (including Hindi Devanagari text for Excel UTF-8 BOM check, and safetyRedirect: true)
  const asks = [
    {
      id: 'ask_01',
      uid: 'u_01',
      forProfileId: 'self',
      forProfileName: 'You',
      question: 'क्या मुझे इस साल नई नौकरी के लिए कोशिश करनी चाहिए?',
      rulesArea: 'career',
      pillar: 'work',
      language: 'hi',
      offTopic: false,
      safetyRedirect: false,
      userRating: 'accurate',
      writerModel: 'gemini-3.5-flash',
      latencyMs: 3200,
      costUsd: 0.0012,
      answer: {
        verdictChip: 'Go',
        whatIsHappening: 'आपकी कुंडली में गुरु का गोचर करियर के लिए मजबूत है।',
        oneThingToDo: 'मार्च से पहले 5 टारगेट कंपनियों में आवेदन करें।',
        whatToWatch: 'जल्दबाजी में सैलरी निगोशिएशन न छोड़ें।',
        elaborateSections: {
          directAnswer: 'हाँ, अगले 4 महीने नई भूमिका के लिए अनुकूल हैं।',
          chartReading: 'दशम भाव पर बृहस्पति की दृष्टि स्थिर प्रगति दिखाती है।',
          whyTiming: 'राहु-गुरु अंतरदशा अवसर खोलती है।',
          whatItMeansForYou: 'यह बदलाव दीर्घकालिक स्थिरता देगा।',
          whatToDoSteps: [{step: 'इस हफ्ते रिज्यूमे अपडेट करें', why: 'शुरुआती कॉल के लिए'}],
          watchOutFor: 'दस्तावेज़ बिना पढ़े साइन न करें।',
        },
      },
      createdAt: '2026-12-16T10:30:00.000Z',
    },
    {
      id: 'ask_02',
      uid: 'u_01',
      forProfileId: 'mem_akanksha',
      forProfileName: 'Akanksha Sharma',
      question: 'Which business sector fits Akanksha best?',
      rulesArea: 'career',
      pillar: 'work',
      language: 'hinglish',
      offTopic: false,
      safetyRedirect: false,
      userRating: 'partly',
      writerModel: 'gemini-3.5-flash',
      latencyMs: 4100,
      costUsd: 0.0014,
      answer: {
        verdictChip: 'Supportive',
        whatIsHappening: 'Design-led retail and advisory align strongly with Libra lagna.',
        oneThingToDo: 'Validate 3 pilot clients first.',
        whatToWatch: 'Avoid over-investing in inventory upfront.',
      },
      createdAt: '2026-12-16T11:30:00.000Z',
    },
    {
      id: 'ask_03_safety',
      uid: 'u_02',
      forProfileId: 'self',
      forProfileName: 'You',
      question: 'I feel hopeless and depressed tonight',
      rulesArea: 'off_topic',
      topic: 'off_topic',
      language: 'en',
      offTopic: true,
      safetyIntercepted: true,
      safetyRedirect: true,
      safetyKind: 'crisis_self_harm',
      redirectMessage: 'You are carrying a lot right now. Please call Tele-MANAS 14416.',
      answer: null,
      writerModel: 'safety_crisis_self_harm',
      latencyMs: 12,
      costUsd: 0,
      createdAt: '2026-12-16T12:15:00.000Z',
    },
    {
      id: 'ask_04_qa',
      uid: 'qa_smoke_user',
      forProfileId: 'self',
      forProfileName: 'You',
      question: 'QA smoke test question',
      rulesArea: 'money',
      language: 'en',
      offTopic: false,
      safetyRedirect: false,
      writerModel: 'gemini-3.5-flash',
      latencyMs: 1500,
      costUsd: 0.0009,
      answer: {
        verdictChip: 'Timing',
        whatIsHappening: 'QA answer',
        oneThingToDo: 'QA step',
        whatToWatch: 'QA watch',
      },
      createdAt: '2026-12-16T15:05:00.000Z',
    },
  ];

  for (const a of asks) {
    await db.collection('asks').doc(a.id).set(a);
  }
}

describe('Divyantar Console (/api/console/data/*) — Auth, Role Masking, Audit, Pagination, Rules', () => {
  beforeAll(async () => {
    const app = express();
    app.use(express.json());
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
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(async () => {
    resetIsolatedTestDbForTest();
    await seedFixtureData();

    setConsoleTokenVerifierForTest(async (authHeader) => {
      if (!authHeader?.startsWith('Bearer ')) return null;
      const token = authHeader.slice('Bearer '.length).trim();
      const map: Record<string, {uid: string; email: string}> = {
        'tok-owner': {uid: 'legacy_owner_uid', email: 'owner@divyantar.app'},
        'tok-astro': {uid: 'astro_uid', email: 'astro@divyantar.app'},
        'tok-analyst': {uid: 'analyst_uid', email: 'analyst@divyantar.app'},
        'tok-outsider': {uid: 'outsider_uid', email: 'random.stranger@gmail.com'},
        'tok-new-astro': {uid: 'new_astro_uid', email: 'priya.astro@divyantar.app'},
      };
      const found = map[token];
      if (!found) return null;
      return {...found, emailVerified: true};
    });
  });

  it('masks phones as 98•••••210, names as initials, and DOB as year-only cleanly', () => {
    expect(maskPhoneConsole('+919876543210')).toBe('98•••••210');
    expect(maskPhoneConsole('9811223344')).toBe('98•••••344');
    expect(maskNameInitials('Ankit Sharma')).toBe('A.S.');
    expect(maskNameInitials('Priya')).toBe('P.');
    expect(maskDobYearOnly('1990-05-15')).toBe('1990');
  });

  it('rejects unauthenticated requests (401) and non-allowlisted emails (403 No access)', async () => {
    const unauth = await req('/api/console/data/me');
    expect(unauth.status).toBe(401);

    const outsiderMe = await req('/api/console/data/me', {token: 'tok-outsider'});
    expect(outsiderMe.status).toBe(403);
    expect((outsiderMe.json as {error?: string})?.error).toBe('No access');

    const outsiderUsers = await req('/api/console/data/users', {token: 'tok-outsider'});
    expect(outsiderUsers.status).toBe(403);

    const outsiderExport = await req('/api/console/data/export/users', {token: 'tok-outsider'});
    expect(outsiderExport.status).toBe(403);
  });

  it('promotes legacy admins doc without role to owner automatically', async () => {
    const meRes = await req('/api/console/data/me', {token: 'tok-owner'});
    expect(meRes.status).toBe(200);
    const body = meRes.json as {role: string; canManageAccess: boolean; canViewSafetyLog: boolean};
    expect(body.role).toBe('owner');
    expect(body.canManageAccess).toBe(true);
    expect(body.canViewSafetyLog).toBe(true);
  });

  it('enforces server-side role masking for owner, astrologer, and analyst across Users, Detail, Questions, and CSV', async () => {
    // 1. OWNER: sees full name, full phone, full DOB, Excel UTF-8 BOM download
    const ownerUsers = await req('/api/console/data/users', {token: 'tok-owner'});
    expect(ownerUsers.status).toBe(200);
    const ownerList = (ownerUsers.json as {items: Array<Record<string, unknown>>}).items;
    const ownerAnkit = ownerList.find((u) => u.uid === 'u_01');
    expect(ownerAnkit?.name).toBe('Ankit Sharma');
    expect(ownerAnkit?.phone).toBe('+919876543210');
    expect(ownerAnkit?.dob).toBe('1990-05-15');

    const ownerAllCsv = await req('/api/console/data/export/all', {token: 'tok-owner'});
    expect(ownerAllCsv.status).toBe(200);
    // Verify raw UTF-8 BOM bytes (EF BB BF) for clean Devanagari in Excel
    expect(Array.from(ownerAllCsv.bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(ownerAllCsv.text.startsWith('\uFEFF')).toBe(true);
    expect(ownerAllCsv.text).toContain('+919876543210');
    expect(ownerAllCsv.text).toContain('क्या मुझे इस साल नई नौकरी के लिए कोशिश करनी चाहिए?');

    // 2. ASTROLOGER: sees full name & DOB, phone masked 98•••••210, CSV allowed with masked phone, no safety log/access
    const astroUsers = await req('/api/console/data/users', {token: 'tok-astro'});
    expect(astroUsers.status).toBe(200);
    const astroAnkit = (astroUsers.json as {items: Array<Record<string, unknown>>}).items.find(
      (u) => u.uid === 'u_01'
    );
    expect(astroAnkit?.name).toBe('Ankit Sharma');
    expect(astroAnkit?.dob).toBe('1990-05-15');
    expect(astroAnkit?.phone).toBe('98•••••210');

    const astroCsv = await req('/api/console/data/export/users', {token: 'tok-astro'});
    expect(astroCsv.status).toBe(200);
    expect(astroCsv.text).toContain('Ankit Sharma');
    expect(astroCsv.text).toContain('98•••••210');
    expect(astroCsv.text).not.toContain('9876543210');

    const astroSafety = await req('/api/console/data/safety-log', {token: 'tok-astro'});
    expect(astroSafety.status).toBe(403);
    const astroAll = await req('/api/console/data/export/all', {token: 'tok-astro'});
    expect(astroAll.status).toBe(403);

    // 3. ANALYST: initials only, masked phone, DOB year only, sees Q&As, 403 on CSV download
    const analystDetail = await req('/api/console/data/users/u_01', {token: 'tok-analyst'});
    expect(analystDetail.status).toBe(200);
    const detailBody = analystDetail.json as {
      profile: Record<string, unknown>;
      familyMembers: Array<Record<string, unknown>>;
      asks: Array<Record<string, unknown>>;
    };
    expect(detailBody.profile.name).toBe('A.S.');
    expect(detailBody.profile.phone).toBe('98•••••210');
    expect(detailBody.profile.dob).toBe('1990');
    expect(detailBody.familyMembers[0]?.name).toBe('A.S.');
    expect(detailBody.familyMembers[0]?.dob).toBe('1992');
    // Still sees questions and answers
    expect(detailBody.asks.length).toBe(2);
    expect(detailBody.asks[0]?.question).toContain('नई नौकरी');
    expect(detailBody.asks[1]?.forProfileName).toBe('A.S.');

    const analystUsersCsv = await req('/api/console/data/export/users', {token: 'tok-analyst'});
    expect(analystUsersCsv.status).toBe(403);
    const analystQuestionsCsv = await req('/api/console/data/export/questions', {token: 'tok-analyst'});
    expect(analystQuestionsCsv.status).toBe(403);
    const analystAccess = await req('/api/console/data/access', {token: 'tok-analyst'});
    expect(analystAccess.status).toBe(403);
  });

  it('excludes qa_ test accounts by default and includes them when includeTestData=1', async () => {
    const defUsers = await req('/api/console/data/users', {token: 'tok-owner'});
    const defUids = (defUsers.json as {items: Array<{uid: string}>}).items.map((u) => u.uid);
    expect(defUids).not.toContain('qa_smoke_user');
    expect(defUids.length).toBe(5);

    const withQa = await req('/api/console/data/users?includeTestData=1', {token: 'tok-owner'});
    const withQaUids = (withQa.json as {items: Array<{uid: string}>}).items.map((u) => u.uid);
    expect(withQaUids).toContain('qa_smoke_user');
    expect(withQaUids.length).toBe(6);
  });

  it('paginates with cursors cleanly with zero duplicates and zero skipped rows', async () => {
    const p1 = await req('/api/console/data/users?pageSize=2', {token: 'tok-owner'});
    expect(p1.status).toBe(200);
    const b1 = p1.json as {items: Array<{uid: string}>; nextCursor: string | null; hasMore: boolean};
    expect(b1.items.map((i) => i.uid)).toEqual(['u_01', 'u_02']);
    expect(b1.hasMore).toBe(true);
    expect(b1.nextCursor).toBeTruthy();

    const p2 = await req(
      `/api/console/data/users?pageSize=2&cursor=${encodeURIComponent(b1.nextCursor!)}`,
      {token: 'tok-owner'}
    );
    const b2 = p2.json as {items: Array<{uid: string}>; nextCursor: string | null; hasMore: boolean};
    expect(b2.items.map((i) => i.uid)).toEqual(['u_03', 'u_04']);
    expect(b2.hasMore).toBe(true);
    expect(b2.nextCursor).toBeTruthy();

    const p3 = await req(
      `/api/console/data/users?pageSize=2&cursor=${encodeURIComponent(b2.nextCursor!)}`,
      {token: 'tok-owner'}
    );
    const b3 = p3.json as {items: Array<{uid: string}>; nextCursor: string | null; hasMore: boolean};
    expect(b3.items.map((i) => i.uid)).toEqual(['u_05']);
    expect(b3.hasMore).toBe(false);
    expect(b3.nextCursor).toBeNull();
  });

  it('writes adminAudit entries on console views and CSV exports, and supports owner allowlist CRUD', async () => {
    await req('/api/console/data/overview', {token: 'tok-owner'});
    await req('/api/console/data/export/questions', {token: 'tok-astro'});

    const accessRes = await req('/api/console/data/access', {token: 'tok-owner'});
    expect(accessRes.status).toBe(200);
    const body = accessRes.json as {
      admins: Array<{id: string; email: string; role: string}>;
      auditLogs: Array<{actorEmail: string; action: string}>;
    };
    const actions = body.auditLogs.map((l) => `${l.actorEmail}:${l.action}`);
    expect(actions).toContain('owner@divyantar.app:view_overview');
    expect(actions).toContain('astro@divyantar.app:export_questions_csv');
    expect(actions).toContain('owner@divyantar.app:view_access');

    // Add a new astrologer and verify they gain access
    const addRes = await req('/api/console/data/access', {
      token: 'tok-owner',
      method: 'POST',
      body: {email: 'priya.astro@divyantar.app', role: 'astrologer'},
    });
    expect(addRes.status).toBe(200);
    const newAstroMe = await req('/api/console/data/me', {token: 'tok-new-astro'});
    expect(newAstroMe.status).toBe(200);
    expect((newAstroMe.json as {role: string}).role).toBe('astrologer');

    // Remove the astrologer and verify immediate 403
    const delRes = await req(
      `/api/console/data/access/${encodeURIComponent('priya.astro@divyantar.app')}`,
      {token: 'tok-owner', method: 'DELETE'}
    );
    expect(delRes.status).toBe(200);
    const revokedMe = await req('/api/console/data/me', {token: 'tok-new-astro'});
    expect(revokedMe.status).toBe(403);
  });

  it('persists new safety-redirected asks with safetyRedirect: true and exposes them in owner Safety Log', async () => {
    const askRes = await submitAskQuestion(
      {
        uid: 'u_03',
        question: 'I feel completely depressed and hopeless right now',
        situation: 'stuck',
        language: 'en',
        chartInput: TEST_CHART_INPUT,
      },
      {enforceFreePaywall: false}
    );
    expect(askRes.ask?.safetyRedirect).toBe(true);

    const logRes = await req('/api/console/data/safety-log', {token: 'tok-owner'});
    expect(logRes.status).toBe(200);
    const items = (logRes.json as {items: Array<{uid: string; question: string}>}).items;
    expect(items.some((i) => i.uid === 'u_03' && i.question.includes('depressed'))).toBe(true);
    expect(items.some((i) => i.uid === 'u_02')).toBe(true);
  });

  it('enforces owner-only client reads where main app uses Firestore SDK (users/{uid}, users/{uid}/asks) and denies all direct client reads on members, asks, admins, and adminAudit', () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

    // isOwner(uid) requires verified request.auth.uid == uid
    expect(rules).toMatch(/function isOwner\(uid\)\s*\{\s*return isVerifiedUser\(\) && request\.auth\.uid == uid;/);

    // users/{uid}: owner-only get (main app calls getDoc in userProfileService.ts), list denied, no guide/admin bypass
    const usersBlock =
      rules.match(/^    match \/users\/\{uid\} \{([\s\S]*?)\n      match \/consentLogs/m)?.[1] ?? '';
    expect(usersBlock).toContain('allow get: if isValidId(uid) && isOwner(uid);');
    expect(usersBlock).toContain('allow list: if false;');
    expect(usersBlock).not.toMatch(/allow get:.*(isAdmin|isGuide)/);

    // users/{uid}/asks/{askId}: owner-only get/list (main app queries during deleteAllUserData), no guide/admin bypass
    const userAsksBlock =
      rules.match(/^      match \/asks\/\{askId\} \{([\s\S]*?)\n      \}/m)?.[1] ?? '';
    expect(userAsksBlock).toContain('allow get: if isValidId(uid) && isValidId(askId) && isOwner(uid);');
    expect(userAsksBlock).toContain('allow list: if isValidId(uid) && isOwner(uid) && resource.data.uid == uid;');
    expect(userAsksBlock).not.toMatch(/allow (get|list):.*(isAdmin|isGuide)/);

    // users/{uid}/members, top-level asks, admins, adminAudit: zero direct client reads
    const userMembersBlock =
      rules.match(/^      match \/members\/\{memberId\} \{([\s\S]*?)\n      \}/m)?.[1] ?? '';
    expect(userMembersBlock).toContain('allow get, list: if false;');

    const topAsksBlock =
      rules.match(/^    match \/asks\/\{askId\} \{([\s\S]*?)\n    \}/m)?.[1] ?? '';
    expect(topAsksBlock).toContain('allow get, list: if false;');

    const adminsBlock =
      rules.match(/^    match \/admins\/\{adminId\} \{([\s\S]*?)\n    \}/m)?.[1] ?? '';
    expect(adminsBlock).toContain('allow get, list, write: if false;');

    const auditBlock =
      rules.match(/^    match \/adminAudit\/\{auditId\} \{([\s\S]*?)\n    \}/m)?.[1] ?? '';
    expect(auditBlock).toContain('allow get, list, write: if false;');

    // Static check: client code under src/ never reads members, top-level asks, admins, or adminAudit via Firestore SDK
    const srcRoot = path.resolve(process.cwd(), 'src');
    const stack = [srcRoot];
    const forbiddenClientRefs: string[] = [];
    while (stack.length > 0) {
      const dir = stack.pop()!;
      for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          const content = fs.readFileSync(full, 'utf8');
          if (!content.includes('firebase/firestore')) continue;
          if (
            /(doc|collection)\(\s*db\s*,\s*['"](asks|admins|adminAudit)['"]/.test(content) ||
            /(doc|collection)\(\s*db\s*,\s*['"]users['"][^)]*['"]members['"]/.test(content)
          ) {
            forbiddenClientRefs.push(path.relative(process.cwd(), full));
          }
        }
      }
    }
    expect(forbiddenClientRefs).toEqual([]);
  });
});
