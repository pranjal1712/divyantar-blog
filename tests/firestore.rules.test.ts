import fs from 'fs';
import path from 'path';
import {describe, expect, it} from 'vitest';
import {
  buildOnboardingUpdatePayload,
  buildProfileEditPayload,
} from '../src/lib/userProfileService';
import {CONSENT_POLICY_VERSION, validateProfileFields} from '../src/lib/validation';

const rulesPath = path.resolve(__dirname, '../firestore.rules');
const rules = fs.readFileSync(rulesPath, 'utf8');

const OWNER_ALLOWED_UPDATE_KEYS = new Set([
  'name',
  'birthDate',
  'birthTime',
  'timeConfidence',
  'birthPlace',
  'situation',
  'contextAnswers',
  'note',
  'intakeAnswers',
  'primaryFocus',
  'secondaryFocus',
  'pillarRatings',
  'unsettledNote',
  'intakeByPillar',
  'language',
  'onboardingCompleted',
  'updatedAt',
]);

const USER_ALLOWED_KEYS = new Set([
  'uid',
  'phone',
  'name',
  'birthDate',
  'birthTime',
  'timeConfidence',
  'birthPlace',
  'situation',
  'contextAnswers',
  'note',
  'intakeAnswers',
  'primaryFocus',
  'secondaryFocus',
  'pillarRatings',
  'unsettledNote',
  'intakeByPillar',
  'language',
  'cohort',
  'testerSince',
  'consent',
  'onboardingCompleted',
  'createdAt',
  'updatedAt',
]);

interface MockTimestamp {
  __type: 'timestamp';
  millis: number;
}

interface MockAuthContext {
  uid: string;
  token: Record<string, unknown>;
}

const ts = (millis: number): MockTimestamp => ({__type: 'timestamp', millis});

function isTimestamp(v: unknown): v is MockTimestamp {
  return (
    typeof v === 'object' &&
    v !== null &&
    (v as Record<string, unknown>).__type === 'timestamp' &&
    typeof (v as Record<string, unknown>).millis === 'number'
  );
}

function deepEqualFirestoreValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (isTimestamp(a) && isTimestamp(b)) return a.millis === b.millis;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqualFirestoreValue(item, b[i]));
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const aRec = a as Record<string, unknown>;
    const bRec = b as Record<string, unknown>;
    const aKeys = Object.keys(aRec);
    const bKeys = Object.keys(bRec);
    return (
      aKeys.length === bKeys.length &&
      aKeys.every((k) => k in bRec && deepEqualFirestoreValue(aRec[k], bRec[k]))
    );
  }
  return false;
}

/**
 * Strict CEL-faithful evaluator of `/users/{uid}` `allow update` from firestore.rules.
 * Throws if an unguarded property is accessed on a map/token, mirroring Firestore Rules runtime semantics.
 */
function evaluateUsersUpdateRule(params: {
  uid: string;
  auth: MockAuthContext | null;
  existing: Record<string, unknown>;
  mergePayload: Record<string, unknown>;
  requestTime: MockTimestamp;
}): {allowed: boolean; failedCheck: string | null} {
  const {uid, auth, existing, mergePayload, requestTime} = params;

  // Firestore merge update resolves serverTimestamp() sentinels to request.time and merges onto existing
  const incoming: Record<string, unknown> = {...existing};
  for (const [k, v] of Object.entries(mergePayload)) {
    if (v && typeof v === 'object' && '_methodName' in (v as Record<string, unknown>)) {
      incoming[k] = requestTime;
    } else {
      incoming[k] = v;
    }
  }

  const isSignedIn = () => auth !== null;
  const isValidId = (id: string) =>
    typeof id === 'string' &&
    id.length >= 1 &&
    id.length <= 128 &&
    /^[a-zA-Z0-9_\-]+$/.test(id);

  const isVerifiedUser = () => {
    if (!auth) return false;
    const token = auth.token;
    return (
      ('phone_number' in token && token.phone_number !== null) ||
      ('email_verified' in token && token.email_verified === true)
    );
  };

  const isOwner = (targetUid: string) => isVerifiedUser() && auth?.uid === targetUid;

  const isAdmin = () => {
    if (!auth) return false;
    const token = auth.token;
    return (
      ('role' in token && token.role === 'admin') ||
      ('admin' in token && token.admin === true) ||
      ('email' in token &&
        token.email === 'ankit.iitv@gmail.com' &&
        'email_verified' in token &&
        token.email_verified === true)
    );
  };

  const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

  const isValidConsent = (c: unknown): boolean => {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return false;
    const rec = c as Record<string, unknown>;
    const keys = Object.keys(rec);
    const req = ['isOver18', 'acceptedDataUse', 'policyVersion', 'acceptedAt'];
    return (
      req.every((k) => keys.includes(k)) &&
      keys.every((k) => req.includes(k)) &&
      rec.isOver18 === true &&
      rec.acceptedDataUse === true &&
      typeof rec.policyVersion === 'string' &&
      rec.policyVersion.length >= 1 &&
      rec.policyVersion.length <= 20 &&
      isTimestamp(rec.acceptedAt)
    );
  };

  const isUnchangedConsent = (inc: unknown, ex: unknown): boolean => {
    if (!inc || !ex || typeof inc !== 'object' || typeof ex !== 'object') return false;
    const i = inc as Record<string, unknown>;
    const e = ex as Record<string, unknown>;
    return (
      i.isOver18 === e.isOver18 &&
      i.acceptedDataUse === e.acceptedDataUse &&
      i.policyVersion === e.policyVersion &&
      deepEqualFirestoreValue(i.acceptedAt, e.acceptedAt)
    );
  };

  const isValidBirthPlace = (bp: unknown): boolean => {
    if (!bp || typeof bp !== 'object' || Array.isArray(bp)) return false;
    const rec = bp as Record<string, unknown>;
    const keys = Object.keys(rec);
    const req = ['city', 'state', 'country', 'lat', 'lng', 'source'];
    const allowed = ['city', 'state', 'country', 'lat', 'lng', 'timezone', 'source'];
    return (
      req.every((k) => keys.includes(k)) &&
      keys.every((k) => allowed.includes(k)) &&
      typeof rec.city === 'string' &&
      rec.city.length >= 1 &&
      rec.city.length <= 100 &&
      typeof rec.state === 'string' &&
      rec.state.length <= 100 &&
      typeof rec.country === 'string' &&
      rec.country.length >= 1 &&
      rec.country.length <= 60 &&
      isNumber(rec.lat) &&
      rec.lat >= -90 &&
      rec.lat <= 90 &&
      isNumber(rec.lng) &&
      rec.lng >= -180 &&
      rec.lng <= 180 &&
      (!('timezone' in rec) ||
        (typeof rec.timezone === 'string' &&
          rec.timezone.length >= 1 &&
          rec.timezone.length <= 60)) &&
      (rec.source === 'cities' || rec.source === 'google_places' || rec.source === 'nominatim')
    );
  };

  const isValidContextAnswers = (arr: unknown): boolean =>
    Array.isArray(arr) &&
    arr.length === 3 &&
    isNumber(arr[0]) &&
    arr[0] >= 0 &&
    arr[0] <= 10 &&
    isNumber(arr[1]) &&
    arr[1] >= 0 &&
    arr[1] <= 10 &&
    isNumber(arr[2]) &&
    arr[2] >= 0 &&
    arr[2] <= 10;

  const isValidBirthTime = (bt: unknown, confidence: unknown): boolean =>
    (confidence === 'unknown' && bt === null) ||
    ((confidence === 'exact' || confidence === 'approximate') &&
      typeof bt === 'string' &&
      bt.length === 5 &&
      /^[0-2][0-9]:[0-5][0-9]$/.test(bt));

  const isValidIntakeAnswers = (m: unknown): boolean =>
    Boolean(m) && typeof m === 'object' && !Array.isArray(m) && Object.keys(m as object).length <= 12;

  const PILLARS = ['dharma', 'artha', 'kama', 'moksha', 'swasthya'];
  const isPillarKey = (v: unknown): boolean => typeof v === 'string' && PILLARS.includes(v);

  const isValidPillarRatingsMap = (m: unknown): boolean => {
    if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
    const rec = m as Record<string, unknown>;
    const keys = Object.keys(rec);
    return (
      PILLARS.every((k) => keys.includes(k)) &&
      keys.every((k) => PILLARS.includes(k)) &&
      PILLARS.every((k) => isNumber(rec[k]) && (rec[k] as number) >= 1 && (rec[k] as number) <= 5)
    );
  };

  const isValidIntakeByPillar = (m: unknown): boolean => {
    if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
    const keys = Object.keys(m as Record<string, unknown>);
    return keys.length <= 5 && keys.every((k) => PILLARS.includes(k));
  };

  const isValidCompassProfileFields = (data: Record<string, unknown>): boolean =>
    (!('primaryFocus' in data) || isPillarKey(data.primaryFocus)) &&
    (!('secondaryFocus' in data) || data.secondaryFocus === null || isPillarKey(data.secondaryFocus)) &&
    (!('pillarRatings' in data) || isValidPillarRatingsMap(data.pillarRatings)) &&
    (!('unsettledNote' in data) ||
      (typeof data.unsettledNote === 'string' && data.unsettledNote.length <= 200)) &&
    (!('intakeByPillar' in data) || isValidIntakeByPillar(data.intakeByPillar));

  const isValidProfileFields = (data: Record<string, unknown>): boolean => {
    const req = [
      'name',
      'birthDate',
      'birthTime',
      'timeConfidence',
      'birthPlace',
      'situation',
      'contextAnswers',
      'note',
    ];
    return (
      req.every((k) => k in data) &&
      typeof data.name === 'string' &&
      data.name.length >= 1 &&
      data.name.length <= 60 &&
      typeof data.birthDate === 'string' &&
      data.birthDate.length === 10 &&
      /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(data.birthDate) &&
      ['exact', 'approximate', 'unknown'].includes(String(data.timeConfidence)) &&
      isValidBirthTime(data.birthTime, data.timeConfidence) &&
      isValidBirthPlace(data.birthPlace) &&
      ['career', 'love', 'money', 'family', 'decision', 'stuck'].includes(
        String(data.situation)
      ) &&
      isValidContextAnswers(data.contextAnswers) &&
      typeof data.note === 'string' &&
      data.note.length <= 90 &&
      (!('intakeAnswers' in data) || isValidIntakeAnswers(data.intakeAnswers)) &&
      isValidCompassProfileFields(data)
    );
  };

  const isValidOptionalProfileFields = (data: Record<string, unknown>): boolean =>
    (!('name' in data) ||
      (typeof data.name === 'string' && data.name.length >= 1 && data.name.length <= 60)) &&
    (!('birthDate' in data) ||
      (typeof data.birthDate === 'string' &&
        data.birthDate.length === 10 &&
        /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(data.birthDate))) &&
    (!('timeConfidence' in data) ||
      ['exact', 'approximate', 'unknown'].includes(String(data.timeConfidence))) &&
    (!('birthTime' in data) ||
      ('timeConfidence' in data && isValidBirthTime(data.birthTime, data.timeConfidence))) &&
    (!('birthPlace' in data) || isValidBirthPlace(data.birthPlace)) &&
    (!('situation' in data) ||
      ['career', 'love', 'money', 'family', 'decision', 'stuck'].includes(
        String(data.situation)
      )) &&
    (!('contextAnswers' in data) || isValidContextAnswers(data.contextAnswers)) &&
    (!('note' in data) || (typeof data.note === 'string' && data.note.length <= 90)) &&
    (!('intakeAnswers' in data) || isValidIntakeAnswers(data.intakeAnswers)) &&
    isValidCompassProfileFields(data);

  if (!isSignedIn()) return {allowed: false, failedCheck: 'isSignedIn'};
  if (!isValidId(uid)) return {allowed: false, failedCheck: 'isValidId'};

  const keys = Object.keys(incoming);
  const reqBase = ['uid', 'phone', 'consent', 'onboardingCompleted', 'createdAt', 'updatedAt'];
  if (!reqBase.every((k) => keys.includes(k))) {
    return {allowed: false, failedCheck: 'isValidUser.hasAll'};
  }
  if (!keys.every((k) => USER_ALLOWED_KEYS.has(k))) {
    return {allowed: false, failedCheck: 'isValidUser.hasOnly'};
  }
  if (typeof incoming.uid !== 'string' || incoming.uid !== uid) {
    return {allowed: false, failedCheck: 'isValidUser.uid'};
  }
  if (
    typeof incoming.phone !== 'string' ||
    incoming.phone.length < 8 ||
    incoming.phone.length > 20 ||
    !/^\+[0-9]{7,19}$/.test(incoming.phone)
  ) {
    return {allowed: false, failedCheck: 'isValidUser.phone'};
  }
  if ('language' in incoming && !['en', 'hinglish', 'hi'].includes(String(incoming.language))) {
    return {allowed: false, failedCheck: 'isValidUser.language'};
  }
  if (!isValidConsent(incoming.consent)) {
    return {allowed: false, failedCheck: 'isValidUser.consent'};
  }
  if (typeof incoming.onboardingCompleted !== 'boolean') {
    return {allowed: false, failedCheck: 'isValidUser.onboardingCompleted'};
  }
  if (!isTimestamp(incoming.createdAt)) {
    return {allowed: false, failedCheck: 'isValidUser.createdAt'};
  }
  if (!isTimestamp(incoming.updatedAt)) {
    return {allowed: false, failedCheck: 'isValidUser.updatedAt'};
  }
  const validProfile =
    (incoming.onboardingCompleted === true && isValidProfileFields(incoming)) ||
    (incoming.onboardingCompleted === false && isValidOptionalProfileFields(incoming));
  if (!validProfile) {
    return {allowed: false, failedCheck: 'isValidUser.profileFields'};
  }

  if (incoming.uid !== existing.uid) return {allowed: false, failedCheck: 'immutable.uid'};
  if (!deepEqualFirestoreValue(incoming.createdAt, existing.createdAt)) {
    return {allowed: false, failedCheck: 'immutable.createdAt'};
  }
  if (!isUnchangedConsent(incoming.consent, existing.consent)) {
    return {allowed: false, failedCheck: 'immutable.consent'};
  }
  if (!deepEqualFirestoreValue(incoming.updatedAt, requestTime)) {
    return {allowed: false, failedCheck: 'updatedAt==request.time'};
  }

  const allKeys = new Set([...Object.keys(existing), ...Object.keys(incoming)]);
  const affectedKeys: string[] = [];
  for (const k of allKeys) {
    if (!(k in existing) || !(k in incoming) || !deepEqualFirestoreValue(existing[k], incoming[k])) {
      affectedKeys.push(k);
    }
  }

  const ownerAllowed =
    isOwner(uid) &&
    incoming.phone === existing.phone &&
    affectedKeys.every((k) => OWNER_ALLOWED_UPDATE_KEYS.has(k));

  if (ownerAllowed || isAdmin()) {
    return {allowed: true, failedCheck: null};
  }
  return {allowed: false, failedCheck: 'ownerOrAdminGate'};
}

describe('firestore.rules security invariants', () => {
  it('enforces a global default-deny safety net', () => {
    expect(rules).toMatch(
      /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/
    );
  });

  it('guards every optional request.auth.token claim with an `in` check so phone users never hit CEL undefined-property errors', () => {
    expect(rules).toContain(
      "'phone_number' in request.auth.token && request.auth.token.phone_number != null"
    );
    expect(rules).toContain(
      "'email_verified' in request.auth.token && request.auth.token.email_verified == true"
    );
    expect(rules).toContain(
      "'role' in request.auth.token && request.auth.token.role == 'admin'"
    );
    expect(rules).toContain(
      "'admin' in request.auth.token && request.auth.token.admin == true"
    );
    expect(rules).toContain(
      "'role' in request.auth.token && request.auth.token.role == 'guide'"
    );
    expect(rules).toContain(
      "'guide' in request.auth.token && request.auth.token.guide == true"
    );
  });

  it('uses explicit (is int || is float) numeric checks instead of `is number` or strict `is int` on coordinates and contextAnswers', () => {
    expect(rules).toContain('function isNumber(v) {\n      return v is int || v is float;\n    }');
    expect(rules).not.toContain(' is number');
    expect(rules).toContain('isNumber(bp.lat)');
    expect(rules).toContain('isNumber(bp.lng)');
    expect(rules).toContain('isNumber(arr[0])');
    expect(rules).toContain('isNumber(arr[1])');
    expect(rules).toContain('isNumber(arr[2])');
  });

  it('evaluates isOwner(uid) before isAdmin() on users/{uid} updates and keeps immutable fields locked', () => {
    const updateMatch = rules.match(
      /match \/users\/\{uid\}[\s\S]*?allow update:([\s\S]*?);/
    );
    expect(updateMatch).not.toBeNull();
    const updateBody = updateMatch![1];

    expect(updateBody.indexOf('isOwner(uid)')).toBeGreaterThan(-1);
    expect(updateBody.indexOf('isAdmin()')).toBeGreaterThan(
      updateBody.indexOf('isOwner(uid)')
    );
    expect(updateBody).toContain('incoming().uid == existing().uid');
    expect(updateBody).toContain('incoming().createdAt == existing().createdAt');
    expect(updateBody).toContain('isUnchangedConsent(incoming().consent, existing().consent)');
    expect(updateBody).toContain('incoming().updatedAt == request.time');
    expect(updateBody).toContain('incoming().phone == existing().phone');
    expect(updateBody).toContain('incoming().diff(existing()).affectedKeys().hasOnly([');
    for (const key of OWNER_ALLOWED_UPDATE_KEYS) {
      expect(updateBody).toContain(`'${key}'`);
    }
  });

  it('restricts users/{uid} reads and writes to owner, guide, and admin appropriately', () => {
    expect(rules).toMatch(
      /allow get: if isValidId\(uid\) && \(isOwner\(uid\) \|\| isGuide\(\) \|\| isAdmin\(\)\);/
    );
    expect(rules).toMatch(/allow list: if isGuide\(\) \|\| isAdmin\(\);/);
    expect(rules).toMatch(
      /allow delete: if isValidId\(uid\) && \(isOwner\(uid\) \|\| isAdmin\(\)\);/
    );
  });

  it('enforces 18+ DPDP consent and server timestamps on user creation', () => {
    expect(rules).toContain('c.isOver18 == true');
    expect(rules).toContain('c.acceptedDataUse == true');
    expect(rules).toContain('incoming().createdAt == request.time');
    expect(rules).toContain('incoming().updatedAt == request.time');
    expect(rules).toContain('incoming().consent.acceptedAt == request.time');
  });

  it('allows owner deletion across owner-writable user sub-collections for Delete my data', () => {
    for (const sub of ['consentLogs', 'dailyNotes', 'plans', 'fcmTokens']) {
      const subBlockRegex = new RegExp(
        `match /${sub}/\\{[^}]+\\}[\\s\\S]*?allow delete: if isValidId\\(uid\\) && isValidId\\([^)]+\\) && \\(isOwner\\(uid\\) \\|\\| isAdmin\\(\\)\\);`
      );
      expect(rules).toMatch(subBlockRegex);
    }
  });

  it('denies client create/update/delete on users/{uid}/planState, users/{uid}/asks, callRequests, and pricingUnlocks while preserving owner read', () => {
    const planStateBlock = rules.match(/match \/planState\/\{docId\}\s*\{[\s\S]*?\n      \}/);
    expect(planStateBlock).not.toBeNull();
    expect(planStateBlock![0]).toContain('isOwner(uid)');
    expect(planStateBlock![0]).toContain('allow create, update, delete: if false;');

    const asksBlock = rules.match(/match \/asks\/\{askId\}\s*\{[\s\S]*?\n      \}/);
    expect(asksBlock).not.toBeNull();
    expect(asksBlock![0]).toContain('isOwner(uid)');
    expect(asksBlock![0]).toContain('allow create, update, delete: if false;');

    const callBlock = rules.match(/match \/callRequests\/\{requestId\}\s*\{[\s\S]*?\n    \}/);
    expect(callBlock).not.toBeNull();
    expect(callBlock![0]).toContain('isOwner(resource.data.uid)');
    expect(callBlock![0]).toContain('allow create, update, delete: if false;');

    const pricingBlock = rules.match(/match \/pricingUnlocks\/\{unlockId\}\s*\{[\s\S]*?\n    \}/);
    expect(pricingBlock).not.toBeNull();
    expect(pricingBlock![0]).toContain('isOwner(resource.data.uid)');
    expect(pricingBlock![0]).toContain('allow create, update, delete: if false;');
  });

  it('restricts users/{uid}/fcmTokens/{tokenId} to owner-only read/write', () => {
    const fcmBlock = rules.match(/match \/fcmTokens\/\{tokenId\}\s*\{[\s\S]*?\n      \}/);
    expect(fcmBlock).not.toBeNull();
    const body = fcmBlock![0];
    expect(body).toContain('allow get: if isValidId(uid) && isValidId(tokenId) && isOwner(uid);');
    expect(body).toContain('allow list: if isValidId(uid) && isOwner(uid) && resource.data.uid == uid;');
    expect(body).toContain('isValidFcmToken(incoming(), uid, tokenId)');
  });

  it('allows bounded signed-in reads on cities and admin-only writes', () => {
    expect(rules).toContain(
      'allow list: if isSignedIn() && request.query.limit is int && request.query.limit <= 20;'
    );
    expect(rules).toContain(
      'allow create: if isValidId(cityId) && isAdmin() && isValidCity(incoming());'
    );
  });

  it('restricts charts/{uid} to owner/guide/admin get and denies all client writes and list queries', () => {
    const chartsBlock = rules.match(/match \/charts\/\{uid\}\s*\{[\s\S]*?\}/);
    expect(chartsBlock).not.toBeNull();
    expect(chartsBlock![0]).toContain(
      'allow get: if isValidId(uid) && (isOwner(uid) || isGuide() || isAdmin());'
    );
    expect(chartsBlock![0]).toContain('allow list, create, update, delete: if false;');
  });

  it('restricts summaries/{uid} to owner/guide/admin get and denies all client writes and list queries', () => {
    const summariesBlock = rules.match(/match \/summaries\/\{uid\}\s*\{[\s\S]*?\}/);
    expect(summariesBlock).not.toBeNull();
    expect(summariesBlock![0]).toContain(
      'allow get: if isValidId(uid) && (isOwner(uid) || isGuide() || isAdmin());'
    );
    expect(summariesBlock![0]).toContain('allow list, create, update, delete: if false;');
  });

  it('allows owner create and read on feedback/{feedbackId} with validation and server timestamp, and denies updates', () => {
    const fbBlock = rules.match(/match \/feedback\/\{feedbackId\}\s*\{[\s\S]*?\}/);
    expect(fbBlock).not.toBeNull();
    expect(fbBlock![0]).toContain('allow get: if isValidId(feedbackId) && (isOwner(resource.data.uid) || isGuide() || isAdmin());');
    expect(fbBlock![0]).toContain('allow list: if isGuide() || isAdmin();');
    expect(fbBlock![0]).toContain('isOwner(incoming().uid)');
    expect(fbBlock![0]).toContain('isValidFeedback(incoming())');
    expect(fbBlock![0]).toContain('incoming().createdAt == request.time');
    expect(fbBlock![0]).toContain('allow update: if false;');
  });

  it('allows signed-in reads and admin-only writes across all 8 content store collections', () => {
    const contentCols = [
      'situations',
      'context_questions',
      'playbooks',
      'daily_notes',
      'ratings_rules',
      'tarot',
      'ask_chips',
      'fit_lines',
    ];
    for (const col of contentCols) {
      const colBlock = rules.match(new RegExp(`match /${col}/\\{docId\\}\\s*\\{[\\s\\S]*?\\}`));
      expect(colBlock, `missing match block for ${col}`).not.toBeNull();
      expect(colBlock![0]).toContain('allow get: if isValidId(docId) && isSignedIn();');
      expect(colBlock![0]).toContain(
        'allow list: if isSignedIn() && request.query.limit is int && request.query.limit <= 100;'
      );
      expect(colBlock![0]).toContain('allow create, update: if isValidId(docId) && isAdmin()');
      expect(colBlock![0]).toContain('allow delete: if isValidId(docId) && isAdmin();');
    }
  });

  it('restricts orders/{orderId} and entitlements/{uid} to owner/guide/admin reads and denies all client writes', () => {
    const ordersBlock = rules.match(/match \/orders\/\{orderId\}\s*\{[\s\S]*?\}/);
    expect(ordersBlock).not.toBeNull();
    expect(ordersBlock![0]).toContain(
      'allow get: if isValidId(orderId) && (isOwner(resource.data.uid) || isGuide() || isAdmin());'
    );
    expect(ordersBlock![0]).toContain('allow create, update, delete: if false;');

    const entBlock = rules.match(/match \/entitlements\/\{uid\}\s*\{[\s\S]*?\}/);
    expect(entBlock).not.toBeNull();
    expect(entBlock![0]).toContain(
      'allow get: if isValidId(uid) && (isOwner(uid) || isGuide() || isAdmin());'
    );
    expect(entBlock![0]).toContain('allow list, create, update, delete: if false;');
  });

  it('restricts packs/{packId} so owner reads own and only toggles stepCompletions on released packs while guide/admin manages status', () => {
    const packsBlock = rules.match(/match \/packs\/\{packId\}\s*\{[\s\S]*?\n    \}/);
    expect(packsBlock).not.toBeNull();
    const body = packsBlock![0];
    expect(body).toContain(
      'allow get: if isValidId(packId) && (isOwner(resource.data.uid) || isGuide() || isAdmin());'
    );
    expect(body).toContain('allow create, delete: if false;');
    expect(body).toContain("existing().status == 'released'");
    expect(body).toContain("incoming().diff(existing()).affectedKeys().hasOnly(['stepCompletions', 'updatedAt'])");
    expect(body).toContain('isValidStepCompletions(incoming().stepCompletions)');
    expect(body).toContain('(isGuide() || isAdmin())');
    expect(body).toContain('isPackStatus(incoming().status)');
    expect(body).toContain("incoming().status != 'released' || (incoming().releasedBy != null && incoming().releasedAt != null && incoming().checkInDate != null)");
  });

  it('restricts callRequests/{requestId} to owner/guide/admin reads and Admin SDK writes only', () => {
    const callBlock = rules.match(/match \/callRequests\/\{requestId\}\s*\{[\s\S]*?\n    \}/);
    expect(callBlock).not.toBeNull();
    const body = callBlock![0];
    expect(body).toContain(
      'allow get: if isValidId(requestId) && (isOwner(resource.data.uid) || isGuide() || isAdmin());'
    );
    expect(body).toContain('allow create, update, delete: if false;');
  });

  it('restricts waQueue/{queueId} and waTemplates/{docId} exclusively to guide/admin', () => {
    const waQueueBlock = rules.match(/match \/waQueue\/\{queueId\}\s*\{[\s\S]*?\n    \}/);
    expect(waQueueBlock).not.toBeNull();
    expect(waQueueBlock![0]).toContain('allow get: if isValidId(queueId) && (isGuide() || isAdmin());');
    expect(waQueueBlock![0]).toContain('allow list: if isGuide() || isAdmin();');
    expect(waQueueBlock![0]).toContain('isValidWaQueueItem(incoming(), queueId)');

    const waTplBlock = rules.match(/match \/waTemplates\/\{docId\}\s*\{[\s\S]*?\n    \}/);
    expect(waTplBlock).not.toBeNull();
    expect(waTplBlock![0]).toContain('allow get: if isValidId(docId) && (isGuide() || isAdmin());');
    expect(waTplBlock![0]).toContain('allow list: if isGuide() || isAdmin();');
    expect(waTplBlock![0]).toContain('isValidWaTemplateDoc(incoming(), docId)');
  });
});

describe('ContextScreen onboarding update payload against existing Firestore doc', () => {
  const UID = 'HR46ONKQrIRfKJc4cqs6co7F8wm1';
  const CREATED_AT = ts(1776000000000);
  const UPDATE_TIME = ts(1776000120000);

  const EXISTING_CONSENT_DOC: Record<string, unknown> = {
    uid: UID,
    phone: '+919999999999',
    consent: {
      acceptedAt: CREATED_AT,
      acceptedDataUse: true,
      isOver18: true,
      policyVersion: CONSENT_POLICY_VERSION,
    },
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    onboardingCompleted: false,
  };

  const PHONE_AUTH: MockAuthContext = {
    uid: UID,
    token: {
      phone_number: '+919999999999',
      firebase: {sign_in_provider: 'phone'},
    },
  };

  it('allows the exact ContextScreen merge update payload (exact birth time + Indian city) on the existing consent doc', () => {
    const validated = validateProfileFields({
      name: 'Ananya',
      birthDate: '1994-03-14',
      birthTime: '06:20',
      timeConfidence: 'exact',
      birthPlace: {
        city: 'Bengaluru',
        state: 'Karnataka',
        country: 'India',
        lat: 12.9716,
        lng: 77.5946,
        source: 'cities',
      },
      situation: 'career',
      contextAnswers: [0, 2, 0],
      note: 'Moving to Pune next year',
    });
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const payload = buildOnboardingUpdatePayload(validated.data);
    for (const k of Object.keys(payload)) {
      expect(OWNER_ALLOWED_UPDATE_KEYS.has(k)).toBe(true);
    }

    const result = evaluateUsersUpdateRule({
      uid: UID,
      auth: PHONE_AUTH,
      existing: EXISTING_CONSENT_DOC,
      mergePayload: payload as unknown as Record<string, unknown>,
      requestTime: UPDATE_TIME,
    });
    expect(result).toEqual({allowed: true, failedCheck: null});
  });

  it('allows the ContextScreen merge update with unknown birth time (null), empty note, and Nominatim place with empty state', () => {
    const validated = validateProfileFields({
      name: 'Rohan',
      birthDate: '1990-11-05',
      birthTime: null,
      timeConfidence: 'unknown',
      birthPlace: {
        city: 'Singapore',
        state: '',
        country: 'Singapore',
        lat: 1.3521,
        lng: 103.8198,
        source: 'nominatim',
      },
      situation: 'decision',
      contextAnswers: [1, 0, 2],
      note: '',
    });
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const payload = buildOnboardingUpdatePayload(validated.data);
    const result = evaluateUsersUpdateRule({
      uid: UID,
      auth: PHONE_AUTH,
      existing: EXISTING_CONSENT_DOC,
      mergePayload: payload as unknown as Record<string, unknown>,
      requestTime: UPDATE_TIME,
    });
    expect(result).toEqual({allowed: true, failedCheck: null});
  });

  it('allows subsequent profile edits via buildProfileEditPayload without touching immutable fields', () => {
    const validated = validateProfileFields({
      name: 'Ananya Sharma',
      birthDate: '1994-03-14',
      birthTime: '06:30',
      timeConfidence: 'approximate',
      birthPlace: {
        city: 'Pune',
        state: 'Maharashtra',
        country: 'India',
        lat: 18.5204,
        lng: 73.8567,
        source: 'cities',
      },
      situation: 'money',
      contextAnswers: [0, 1, 2],
      note: '',
    });
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const editPayload = buildProfileEditPayload(validated.data);
    expect(Object.keys(editPayload)).not.toContain('onboardingCompleted');

    const result = evaluateUsersUpdateRule({
      uid: UID,
      auth: PHONE_AUTH,
      existing: {
        ...EXISTING_CONSENT_DOC,
        onboardingCompleted: true,
        name: 'Ananya',
      },
      mergePayload: editPayload as unknown as Record<string, unknown>,
      requestTime: UPDATE_TIME,
    });
    expect(result).toEqual({allowed: true, failedCheck: null});
  });

  it('denies tampering with immutable fields (consent, phone, createdAt, uid) or injecting shadow fields', () => {
    const validated = validateProfileFields({
      name: 'Ananya',
      birthDate: '1994-03-14',
      birthTime: '06:20',
      timeConfidence: 'exact',
      birthPlace: {
        city: 'Mumbai',
        state: 'Maharashtra',
        country: 'India',
        lat: 19.076,
        lng: 72.8777,
        source: 'cities',
      },
      situation: 'career',
      contextAnswers: [0, 2, 0],
      note: '',
    });
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const basePayload = buildOnboardingUpdatePayload(validated.data) as unknown as Record<
      string,
      unknown
    >;

    // 1. Tamper consent
    expect(
      evaluateUsersUpdateRule({
        uid: UID,
        auth: PHONE_AUTH,
        existing: EXISTING_CONSENT_DOC,
        mergePayload: {
          ...basePayload,
          consent: {...(EXISTING_CONSENT_DOC.consent as Record<string, unknown>), policyVersion: 'tampered'},
        },
        requestTime: UPDATE_TIME,
      }).allowed
    ).toBe(false);

    // 2. Tamper phone
    expect(
      evaluateUsersUpdateRule({
        uid: UID,
        auth: PHONE_AUTH,
        existing: EXISTING_CONSENT_DOC,
        mergePayload: {...basePayload, phone: '+918888888888'},
        requestTime: UPDATE_TIME,
      }).allowed
    ).toBe(false);

    // 3. Inject shadow admin field
    expect(
      evaluateUsersUpdateRule({
        uid: UID,
        auth: PHONE_AUTH,
        existing: EXISTING_CONSENT_DOC,
        mergePayload: {...basePayload, role: 'admin'},
        requestTime: UPDATE_TIME,
      }).allowed
    ).toBe(false);

    // 4. Forged updatedAt (not request.time)
    expect(
      evaluateUsersUpdateRule({
        uid: UID,
        auth: PHONE_AUTH,
        existing: EXISTING_CONSENT_DOC,
        mergePayload: {...basePayload, updatedAt: CREATED_AT},
        requestTime: UPDATE_TIME,
      }).allowed
    ).toBe(false);

    // 5. Cross-user update attempt
    expect(
      evaluateUsersUpdateRule({
        uid: UID,
        auth: {uid: 'differentUser123', token: {phone_number: '+918888888888'}},
        existing: EXISTING_CONSENT_DOC,
        mergePayload: basePayload,
        requestTime: UPDATE_TIME,
      }).allowed
    ).toBe(false);
  });

  it('enforces owner-read / server-write on dailyNotes & moods and denies direct client reads on asks', () => {
    for (const [col, idParam] of [
      ['dailyNotes', 'noteId'],
      ['moods', 'moodId'],
    ]) {
      const matchRe = new RegExp(
        `^    match /${col}/\\{${idParam}\\} \\{([\\s\\S]*?)\\n    \\}`,
        'm'
      );
      const block = rules.match(matchRe)?.[1] ?? '';
      expect(block).toContain('isOwner(resource.data.uid)');
      expect(block).toContain('allow create, update, delete: if false;');
    }

    const asksBlock =
      rules.match(/^    match \/asks\/\{askId\} \{([\s\S]*?)\n    \}/m)?.[1] ?? '';
    expect(asksBlock).toContain('allow get, list: if false;');
    expect(asksBlock).toContain('allow create, update, delete: if false;');
  });

  it('enforces guide/admin-only access on guideNotes/{uid} and refundRequests/{requestId} (blocking end users)', () => {
    const guideNotesBlock =
      rules.match(/^    match \/guideNotes\/\{uid\} \{([\s\S]*?)\n    \}/m)?.[1] ?? '';
    expect(guideNotesBlock).toContain('isGuide() || isAdmin()');
    expect(guideNotesBlock).toContain('isValidGuideNote(incoming(), uid)');
    expect(guideNotesBlock).not.toContain('isOwner');

    const refundBlock =
      rules.match(/^    match \/refundRequests\/\{requestId\} \{([\s\S]*?)\n    \}/m)?.[1] ?? '';
    expect(refundBlock).toContain('isGuide() || isAdmin()');
    expect(refundBlock).toContain('isValidRefundRequest(incoming(), requestId)');
    expect(refundBlock).toContain('allow update: if false;');
    expect(refundBlock).not.toContain('isOwner');
  });

  it('enforces owner-create and guide/admin-read rules on /reportFeedback/{feedbackId}', () => {
    const rfBlock =
      rules.match(/^    match \/reportFeedback\/\{feedbackId\} \{([\s\S]*?)\n    \}/m)?.[1] ?? '';

    expect(rfBlock).toContain('allow get: if isValidId(feedbackId) && (isGuide() || isAdmin());');
    expect(rfBlock).toContain('allow list: if isGuide() || isAdmin();');
    expect(rfBlock).toContain('isOwner(incoming().uid)');
    expect(rfBlock).toContain('isValidReportFeedback(incoming())');
    expect(rfBlock).toContain('incoming().createdAt == request.time');
    expect(rfBlock).toContain('allow update: if false;');
    expect(rfBlock).toContain('allow delete: if isValidId(feedbackId) && isAdmin();');

    // Verify validator helper checks exact keys, allowed sections/ratings, and 300-char comment cap
    const validatorBlock =
      rules.match(/function isValidReportFeedback\(data\) \{([\s\S]*?)\n    \}/)?.[1] ?? '';
    expect(validatorBlock).toContain(
      "data.keys().hasAll(['uid', 'packId', 'section', 'rating', 'comment', 'createdAt'])"
    );
    expect(validatorBlock).toContain(
      "data.keys().hasOnly(['uid', 'packId', 'section', 'rating', 'comment', 'createdAt'])"
    );
    expect(validatorBlock).toContain('isReportFeedbackSection(data.section)');
    expect(validatorBlock).toContain('isReportFeedbackRating(data.rating)');
    expect(validatorBlock).toContain('data.comment is string && data.comment.size() <= 300');
    expect(validatorBlock).toContain('data.createdAt is timestamp');

    const sectionHelper =
      rules.match(/function isReportFeedbackSection\(v\) \{([\s\S]*?)\n    \}/)?.[1] ?? '';
    for (const s of [
      'chart_in_brief',
      'what_is_happening',
      'option_1',
      'option_2',
      'option_3',
      'seven_day_plan',
    ]) {
      expect(sectionHelper).toContain(`'${s}'`);
    }

    const ratingHelper =
      rules.match(/function isReportFeedbackRating\(v\) \{([\s\S]*?)\n    \}/)?.[1] ?? '';
    for (const r of ['accurate', 'partly', 'not_really']) {
      expect(ratingHelper).toContain(`'${r}'`);
    }
  });

  it('allows owner to save optional intakeAnswers on users/{uid} and blocks non-owners or >12 keys', () => {
    const validated = validateProfileFields({
      name: 'Ananya',
      birthDate: '1994-03-14',
      birthTime: '06:20',
      timeConfidence: 'exact',
      birthPlace: {
        city: 'Bengaluru',
        state: 'Karnataka',
        country: 'India',
        lat: 12.9716,
        lng: 77.5946,
        source: 'cities',
      },
      situation: 'career',
      contextAnswers: [0, 2, 0],
      note: 'Comparing two Bengaluru offers',
      intakeAnswers: {
        current_role_years: 'Lead PM, 8.5 years',
        offer_improves: 'Pay & title',
        notice_period: '60 days',
        income_dependents: 'Parents and home EMI',
        decision_deadline: 'Friday 6 PM',
        biggest_constraint: 'Family',
        outcome_90_days: 'Settled into the right role without family stress',
      },
    });
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const payload = buildOnboardingUpdatePayload(validated.data) as unknown as Record<string, unknown>;
    expect(payload.intakeAnswers).toBeDefined();

    expect(
      evaluateUsersUpdateRule({
        uid: UID,
        auth: PHONE_AUTH,
        existing: EXISTING_CONSENT_DOC,
        mergePayload: payload,
        requestTime: UPDATE_TIME,
      })
    ).toEqual({allowed: true, failedCheck: null});

    // Rejects >12 intake keys
    const oversized: Record<string, string> = {};
    for (let i = 0; i < 15; i++) oversized[`k_${i}`] = 'val';
    expect(
      evaluateUsersUpdateRule({
        uid: UID,
        auth: PHONE_AUTH,
        existing: EXISTING_CONSENT_DOC,
        mergePayload: {...payload, intakeAnswers: oversized},
        requestTime: UPDATE_TIME,
      }).allowed
    ).toBe(false);
  });

  it('allows signed-in reads and admin-only writes on intake_questions, guide_voice, and guide_examples', () => {
    for (const col of ['intake_questions', 'guide_voice', 'guide_examples']) {
      const colBlock = rules.match(new RegExp(`match /${col}/\\{docId\\}\\s*\\{[\\s\\S]*?\\}`));
      expect(colBlock, `missing match block for ${col}`).not.toBeNull();
      expect(colBlock![0]).toContain('allow get: if isValidId(docId) && isSignedIn();');
      expect(colBlock![0]).toContain(
        'allow list: if isSignedIn() && request.query.limit is int && request.query.limit <= 100;'
      );
      expect(colBlock![0]).toContain('allow create, update: if isValidId(docId) && isAdmin()');
      expect(colBlock![0]).toContain('allow delete: if isValidId(docId) && isAdmin();');
    }
  });

  it('enforces guide/admin-only access on guideEdits/{editId} and trainingExamples/{exampleId} (blocking regular users)', () => {
    const editsBlock =
      rules.match(/^    match \/guideEdits\/\{editId\} \{([\s\S]*?)\n    \}/m)?.[1] ?? '';
    expect(editsBlock).toContain('allow get: if isValidId(editId) && (isGuide() || isAdmin());');
    expect(editsBlock).toContain('allow list: if isGuide() || isAdmin();');
    expect(editsBlock).toContain('isValidGuideEdit(incoming(), editId)');
    expect(editsBlock).toContain('allow update: if false;');
    expect(editsBlock).not.toContain('isOwner');

    const trainingBlock =
      rules.match(/^    match \/trainingExamples\/\{exampleId\} \{([\s\S]*?)\n    \}/m)?.[1] ?? '';
    expect(trainingBlock).toContain(
      'allow get: if isValidId(exampleId) && (isGuide() || isAdmin());'
    );
    expect(trainingBlock).toContain('allow list: if isGuide() || isAdmin();');
    expect(trainingBlock).toContain('isValidTrainingExample(incoming(), exampleId)');
    expect(trainingBlock).not.toContain('isOwner');
  });

  it('allows owner to save valid language (en/hinglish/hi) on users/{uid} and rejects unsupported codes', () => {
    for (const lang of ['en', 'hinglish', 'hi']) {
      expect(
        evaluateUsersUpdateRule({
          uid: UID,
          auth: PHONE_AUTH,
          existing: EXISTING_CONSENT_DOC,
          mergePayload: {language: lang, updatedAt: UPDATE_TIME},
          requestTime: UPDATE_TIME,
        })
      ).toEqual({allowed: true, failedCheck: null});
    }

    expect(
      evaluateUsersUpdateRule({
        uid: UID,
        auth: PHONE_AUTH,
        existing: EXISTING_CONSENT_DOC,
        mergePayload: {language: 'fr', updatedAt: UPDATE_TIME},
        requestTime: UPDATE_TIME,
      })
    ).toEqual({allowed: false, failedCheck: 'isValidUser.language'});
  });

  it('allows signed-in reads and admin-only writes on ask_bank/{docId}', () => {
    const colBlock = rules.match(/match \/ask_bank\/\{docId\}\s*\{[\s\S]*?\}/);
    expect(colBlock).not.toBeNull();
    expect(colBlock![0]).toContain('allow get: if isValidId(docId) && isSignedIn();');
    expect(colBlock![0]).toContain(
      'allow list: if isSignedIn() && request.query.limit is int && request.query.limit <= 100;'
    );
    expect(colBlock![0]).toContain(
      'allow create, update: if isValidId(docId) && isAdmin() && isValidAskBankDoc(incoming(), docId);'
    );
    expect(colBlock![0]).toContain('allow delete: if isValidId(docId) && isAdmin();');
  });

  it('enforces owner create, guide/admin read, immutable update, and owner/admin delete on askChipClicks/{clickId}', () => {
    const clickBlock =
      rules.match(/^    match \/askChipClicks\/\{clickId\} \{([\s\S]*?)\n    \}/m)?.[1] ?? '';
    expect(clickBlock).toContain('allow get: if isValidId(clickId) && (isGuide() || isAdmin());');
    expect(clickBlock).toContain('allow list: if isGuide() || isAdmin();');
    expect(clickBlock).toContain('isOwner(incoming().uid)');
    expect(clickBlock).toContain('isValidAskChipClick(incoming(), clickId)');
    expect(clickBlock).toContain('incoming().createdAt == request.time');
    expect(clickBlock).toContain('allow update: if false;');
    expect(clickBlock).toContain(
      'allow delete: if isValidId(clickId) && (isOwner(existing().uid) || isAdmin());'
    );
  });

  it('supports optional language on fcmTokens and optional body_hinglish/body_hi on waTemplates', () => {
    const fcmFn =
      rules.match(/function isValidFcmToken\(data, uid, tokenId\) \{([\s\S]*?)\n    \}/)?.[1] ?? '';
    expect(fcmFn).toContain("'language'");
    expect(fcmFn).toContain("(!('language' in data) || isUserLanguage(data.language))");

    const waFn =
      rules.match(/function isValidWaTemplateDoc\(data, docId\) \{([\s\S]*?)\n    \}/)?.[1] ?? '';
    expect(waFn).toContain("'body_hinglish', 'body_hi'");
    expect(waFn).toContain("(!('body_hinglish' in data)");
    expect(waFn).toContain("(!('body_hi' in data)");
  });

  it('allows owner to save Life Compass 5-pillar fields on users/{uid} and rejects invalid ratings or >200 char unsettledNote', () => {
    const validCompassMerge = {
      primaryFocus: 'artha',
      secondaryFocus: 'swasthya',
      pillarRatings: {dharma: 4, artha: 2, kama: 3, moksha: 3, swasthya: 2},
      unsettledNote: 'Balancing EMI commitments while planning a role move.',
      intakeByPillar: {artha: {biggest_constraint: 'Cashflow buffer'}},
      updatedAt: UPDATE_TIME,
    };

    expect(
      evaluateUsersUpdateRule({
        uid: UID,
        auth: PHONE_AUTH,
        existing: EXISTING_CONSENT_DOC,
        mergePayload: validCompassMerge,
        requestTime: UPDATE_TIME,
      })
    ).toEqual({allowed: true, failedCheck: null});

    // Rejects out-of-range pillar rating (0 or 6)
    expect(
      evaluateUsersUpdateRule({
        uid: UID,
        auth: PHONE_AUTH,
        existing: EXISTING_CONSENT_DOC,
        mergePayload: {
          ...validCompassMerge,
          pillarRatings: {dharma: 6, artha: 2, kama: 3, moksha: 3, swasthya: 2},
        },
        requestTime: UPDATE_TIME,
      }).allowed
    ).toBe(false);

    // Rejects unsettledNote > 200 chars
    expect(
      evaluateUsersUpdateRule({
        uid: UID,
        auth: PHONE_AUTH,
        existing: EXISTING_CONSENT_DOC,
        mergePayload: {
          ...validCompassMerge,
          unsettledNote: 'a'.repeat(201),
        },
        requestTime: UPDATE_TIME,
      }).allowed
    ).toBe(false);
  });

  it('enforces signed-in read and admin-only write on pillars/{docId} and support_shelf/{docId}', () => {
    for (const col of ['pillars', 'support_shelf']) {
      const colBlock = rules.match(new RegExp(`match /${col}/\\{docId\\}\\s*\\{[\\s\\S]*?\\}`));
      expect(colBlock, `missing match block for ${col}`).not.toBeNull();
      expect(colBlock![0]).toContain('allow get: if isValidId(docId) && isSignedIn();');
      expect(colBlock![0]).toContain(
        'allow list: if isSignedIn() && request.query.limit is int && request.query.limit <= 100;'
      );
      expect(colBlock![0]).toContain('allow create, update: if isValidId(docId) && isAdmin()');
      expect(colBlock![0]).toContain('allow delete: if isValidId(docId) && isAdmin();');
    }
  });

  it('enforces owner create/read/delete and immutable update on pillarRatings, focusChanges, and checkIns, and server-only write on personalContext', () => {
    for (const [col, idParam] of [
      ['pillarRatings', 'ratingId'],
      ['focusChanges', 'changeId'],
      ['checkIns', 'checkInId'],
    ]) {
      const matchRe = new RegExp(
        `^    match /${col}/\\{${idParam}\\} \\{([\\s\\S]*?)\\n    \\}`,
        'm'
      );
      const block = rules.match(matchRe)?.[1] ?? '';
      expect(block, `missing match block for ${col}`).toBeTruthy();
      expect(block).toContain('isOwner(resource.data.uid) || isGuide() || isAdmin()');
      expect(block).toContain('isOwner(incoming().uid)');
      expect(block).toContain('allow update: if false;');
      expect(block).toContain('(isOwner(existing().uid) || isAdmin())');
    }

    const pcBlock =
      rules.match(/^    match \/personalContext\/\{uid\} \{([\s\S]*?)\n    \}/m)?.[1] ?? '';
    expect(pcBlock).toContain('allow get: if isValidId(uid) && (isOwner(uid) || isGuide() || isAdmin());');
    expect(pcBlock).toContain('allow list, create, update, delete: if false;');
  });

  it('enforces owner read / server-only write on /purchases/{purchaseId} and zero client access on /webhookEvents/{eventId}', () => {
    const purchasesBlock =
      rules.match(/^    match \/purchases\/\{purchaseId\} \{([\s\S]*?)\n    \}/m)?.[1] ?? '';
    expect(purchasesBlock).toContain(
      'allow get: if isValidId(purchaseId) && (isOwner(resource.data.uid) || isGuide() || isAdmin());'
    );
    expect(purchasesBlock).toContain(
      'isVerifiedUser() && resource.data.uid == request.auth.uid && request.query.limit is int && request.query.limit <= 50'
    );
    expect(purchasesBlock).toContain('allow create, update, delete: if false;');

    const webhookBlock =
      rules.match(/^    match \/webhookEvents\/\{eventId\} \{([\s\S]*?)\n    \}/m)?.[1] ?? '';
    expect(webhookBlock).toContain('allow read, write: if false;');
  });
});
