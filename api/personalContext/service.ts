import crypto from 'crypto';
import {DateTime} from 'luxon';
import type {
  CitedUserDataItem,
  FocusChangeRecord,
  PersonalContextItem,
  PersonalContextItemKey,
  PersonalContextRecord,
  PillarKey,
  PillarRatingRecord,
  PillarRatingsMap,
  WeeklyCheckInRecord,
} from '../../src/types/compass.ts';
import type {LanguageCode} from '../../src/types/divtara.ts';
import {listUserAsks} from '../ask/service.ts';
import {getAnyCachedUserChart} from '../chart/cache.ts';
import {getIstDateString} from '../daily/ist.ts';
import {listUserMoodsLastNDays} from '../daily/service.ts';
import {getAdminDb} from '../firebaseAdmin.ts';
import {normalizeLanguage} from '../guidance/language.ts';
import {listUserReportFeedback} from '../packs/reportFeedback.ts';
import {listPacksForReview} from '../packs/service.ts';
import {handleFirestoreWriteError, recordFirestoreWriteSuccess} from '../storageHealth.ts';
import {
  DEFAULT_PILLAR_RATINGS,
  PILLAR_KEYS,
  getPillarLocalizedName,
  isPillarKey,
  mapPillarToLegacySituation,
  mapSituationToPillar,
  pickDefaultPrimaryFocus,
  validatePillarRatings,
  validateUnsettledNote,
} from '../compass/pillars.ts';
import {computeContextHash} from './contextHash.ts';

const pillarRatingsMemory = new Map<string, PillarRatingRecord>();
const focusChangesMemory = new Map<string, FocusChangeRecord>();
const checkInsMemory = new Map<string, WeeklyCheckInRecord>();
const personalContextMemory = new Map<string, PersonalContextRecord>();

interface UserProfileSnapshot {
  uid: string;
  name?: string;
  phone?: string;
  birthDate?: string;
  birthTime?: string | null;
  timeConfidence?: 'exact' | 'approximate' | 'unknown';
  birthPlace?: {city?: string; state?: string; country?: string};
  situation?: string;
  primaryFocus?: PillarKey;
  secondaryFocus?: PillarKey | null;
  pillarRatings?: PillarRatingsMap;
  unsettledNote?: string;
  contextAnswers?: number[];
  incomeSources?: string[];
  dependents?: string[];
  biggestWorries?: string[];
  activeHomeTab?: PillarKey;
  tabVisits?: Partial<Record<PillarKey, number>>;
  intakeAnswers?: Record<string, string>;
  intakeByPillar?: Partial<Record<PillarKey, Record<string, string>>>;
  note?: string;
  language?: LanguageCode;
  updatedAt?: unknown;
}

const userOverlayMemory = new Map<string, Partial<UserProfileSnapshot>>();

export function upsertUserOverlayMemory(uid: string, patch: Partial<UserProfileSnapshot>): void {
  const prev = userOverlayMemory.get(uid) ?? {};
  userOverlayMemory.set(uid, {...prev, ...patch, uid});
}

async function loadUserDoc(uid: string): Promise<UserProfileSnapshot | null> {
  const mem = userOverlayMemory.get(uid);
  try {
    const db = getAdminDb();
    const snap = await db.collection('users').doc(uid).get();
    if (snap.exists) {
      const data = snap.data() as UserProfileSnapshot;
      return {...data, ...(mem ?? {}), uid};
    }
  } catch {
    // Graceful fallback to memory overlay
  }
  return mem ? ({...mem, uid} as UserProfileSnapshot) : null;
}

async function patchUserDocCompassFields(
  uid: string,
  patch: Partial<UserProfileSnapshot>
): Promise<boolean> {
  upsertUserOverlayMemory(uid, patch);
  try {
    const db = getAdminDb();
    const userRef = db.collection('users').doc(uid);
    const snap = await userRef.get();
    if (!snap.exists) {
      // Never create a skeleton users/{uid} doc with only compass fields and no birth details/consent
      return false;
    }
    await userRef.set(
      {
        ...patch,
        updatedAt: new Date().toISOString(),
      },
      {merge: true}
    );
    recordFirestoreWriteSuccess();
    return true;
  } catch (err) {
    handleFirestoreWriteError('users.compassPatch', err);
    return false;
  }
}

export async function listUserPillarRatings(uid: string): Promise<PillarRatingRecord[]> {
  const merged = new Map<string, PillarRatingRecord>();
  for (const r of pillarRatingsMemory.values()) {
    if (r.uid === uid) merged.set(r.id, r);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('pillarRatings').where('uid', '==', uid).get();
    for (const d of snap.docs) {
      const data = d.data() as PillarRatingRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      pillarRatingsMemory.set(rec.id, rec);
    }
  } catch {
    // memory mirror fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function savePillarRating(input: {
  uid: string;
  ratings: PillarRatingsMap;
  unsettledNote?: string;
  primaryFocus?: PillarKey;
  secondaryFocus?: PillarKey | null;
  source?: PillarRatingRecord['source'];
  now?: Date;
}): Promise<{record: PillarRatingRecord; personalContext: PersonalContextRecord; persistedToFirestore: boolean}> {
  const validRatings = validatePillarRatings(input.ratings);
  if (!validRatings.valid) {
    throw new Error(validRatings.error ?? 'Invalid pillar ratings.');
  }
  const validNote = validateUnsettledNote(input.unsettledNote ?? '');
  if (!validNote.valid) {
    throw new Error(validNote.error ?? 'Invalid note.');
  }

  const primaryFocus =
    input.primaryFocus && isPillarKey(input.primaryFocus)
      ? input.primaryFocus
      : pickDefaultPrimaryFocus(validRatings.ratings);
  const secondaryFocus =
    input.secondaryFocus && isPillarKey(input.secondaryFocus) && input.secondaryFocus !== primaryFocus
      ? input.secondaryFocus
      : null;

  const nowIso = (input.now ?? new Date()).toISOString();
  const id = `pr_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const record: PillarRatingRecord = {
    id,
    uid: input.uid,
    ratings: validRatings.ratings,
    unsettledNote: validNote.value,
    primaryFocus,
    secondaryFocus,
    source: input.source ?? 'rerate',
    createdAt: nowIso,
  };

  pillarRatingsMemory.set(id, record);
  let persisted = false;
  try {
    const db = getAdminDb();
    await db.collection('pillarRatings').doc(id).set(record, {merge: false});
    recordFirestoreWriteSuccess();
    persisted = true;
  } catch (err) {
    handleFirestoreWriteError('pillarRatings.set', err);
  }

  await patchUserDocCompassFields(input.uid, {
    primaryFocus,
    secondaryFocus,
    ...(input.primaryFocus ? {activeHomeTab: primaryFocus} : {}),
    pillarRatings: validRatings.ratings,
    unsettledNote: validNote.value,
    situation: mapPillarToLegacySituation(primaryFocus),
  });

  const personalContext = await rebuildPersonalContext(input.uid);
  return {record, personalContext, persistedToFirestore: persisted};
}

export async function listUserFocusChanges(uid: string): Promise<FocusChangeRecord[]> {
  const merged = new Map<string, FocusChangeRecord>();
  for (const r of focusChangesMemory.values()) {
    if (r.uid === uid) merged.set(r.id, r);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('focusChanges').where('uid', '==', uid).get();
    for (const d of snap.docs) {
      const data = d.data() as FocusChangeRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      focusChangesMemory.set(rec.id, rec);
    }
  } catch {
    // memory mirror fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function recordFocusChange(input: {
  uid: string;
  fromPillar: PillarKey | null;
  toPillar: PillarKey;
  secondaryPillar?: PillarKey | null;
  reason?: string;
  contextAnswers?: number[];
  intakeAnswers?: Record<string, string>;
  packId?: string | null;
  now?: Date;
}): Promise<{record: FocusChangeRecord; personalContext: PersonalContextRecord; persistedToFirestore: boolean}> {
  if (!isPillarKey(input.toPillar)) {
    throw new Error('toPillar must be one of dharma, artha, kama, moksha, swasthya.');
  }
  const secondaryPillar =
    input.secondaryPillar && isPillarKey(input.secondaryPillar) && input.secondaryPillar !== input.toPillar
      ? input.secondaryPillar
      : null;

  const nowIso = (input.now ?? new Date()).toISOString();
  const id = `fc_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const record: FocusChangeRecord = {
    id,
    uid: input.uid,
    fromPillar: input.fromPillar,
    toPillar: input.toPillar,
    secondaryPillar,
    reason: (input.reason ?? '').trim().slice(0, 240) || 'Updated primary focus in Apni Disha',
    ...(Array.isArray(input.contextAnswers) ? {contextAnswers: input.contextAnswers} : {}),
    ...(input.packId ? {packId: input.packId} : {}),
    createdAt: nowIso,
  };

  focusChangesMemory.set(id, record);
  let persisted = false;
  try {
    const db = getAdminDb();
    await db.collection('focusChanges').doc(id).set(record, {merge: false});
    recordFirestoreWriteSuccess();
    persisted = true;
  } catch (err) {
    handleFirestoreWriteError('focusChanges.set', err);
  }

  const existingUser = await loadUserDoc(input.uid);
  const nextIntakeByPillar: Partial<Record<PillarKey, Record<string, string>>> = {
    ...(existingUser?.intakeByPillar ?? {}),
  };
  if (input.intakeAnswers && Object.keys(input.intakeAnswers).length > 0) {
    nextIntakeByPillar[input.toPillar] = {
      ...(nextIntakeByPillar[input.toPillar] ?? {}),
      ...input.intakeAnswers,
    };
  }

  await patchUserDocCompassFields(input.uid, {
    primaryFocus: input.toPillar,
    secondaryFocus: secondaryPillar,
    situation: mapPillarToLegacySituation(input.toPillar),
    ...(Array.isArray(input.contextAnswers) ? {contextAnswers: input.contextAnswers} : {}),
    ...(input.intakeAnswers && Object.keys(input.intakeAnswers).length > 0
      ? {intakeAnswers: nextIntakeByPillar[input.toPillar]}
      : {}),
    intakeByPillar: nextIntakeByPillar,
  });

  const personalContext = await rebuildPersonalContext(input.uid);
  return {record, personalContext, persistedToFirestore: persisted};
}

export async function listUserWeeklyCheckIns(uid: string): Promise<WeeklyCheckInRecord[]> {
  const merged = new Map<string, WeeklyCheckInRecord>();
  for (const r of checkInsMemory.values()) {
    if (r.uid === uid) merged.set(r.id, r);
  }
  try {
    const db = getAdminDb();
    const snap = await db.collection('checkIns').where('uid', '==', uid).get();
    for (const d of snap.docs) {
      const data = d.data() as WeeklyCheckInRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      checkInsMemory.set(rec.id, rec);
    }
  } catch {
    // memory mirror fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listAllWeeklyCheckIns(): Promise<WeeklyCheckInRecord[]> {
  const merged = new Map<string, WeeklyCheckInRecord>();
  for (const r of checkInsMemory.values()) merged.set(r.id, r);
  try {
    const db = getAdminDb();
    const snap = await db.collection('checkIns').get();
    for (const d of snap.docs) {
      const data = d.data() as WeeklyCheckInRecord;
      const rec = {...data, id: data.id || d.id};
      merged.set(rec.id, rec);
      checkInsMemory.set(rec.id, rec);
    }
  } catch {
    // memory fallback
  }
  return Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function validateScale1to5(val: unknown, label: string): number {
  const n = Number(val);
  if (!Number.isInteger(n) || n < 1 || n > 5) {
    throw new Error(`${label} must be a whole number from 1 to 5.`);
  }
  return n;
}

export async function saveWeeklyCheckIn(input: {
  uid: string;
  energy: number;
  sleep?: number;
  stress?: number;
  mood?: number;
  focusAreaRating?: number;
  whatMovedChips?: string[];
  planWeekNumber?: number | null;
  onTime?: boolean;
  pillarRatings?: PillarRatingsMap;
  note?: string;
  now?: Date;
}): Promise<{record: WeeklyCheckInRecord; personalContext: PersonalContextRecord; persistedToFirestore: boolean}> {
  const energy = validateScale1to5(input.energy, 'energy');
  // Phase 1c/2: subtle wellness — UI captures single "energy this week" slider + primary focus rating
  const sleep =
    input.sleep !== undefined && Number.isFinite(Number(input.sleep))
      ? validateScale1to5(input.sleep, 'sleep')
      : energy;
  const stress =
    input.stress !== undefined && Number.isFinite(Number(input.stress))
      ? validateScale1to5(input.stress, 'stress')
      : Math.max(1, Math.min(5, 6 - energy));
  const mood =
    input.mood !== undefined && Number.isFinite(Number(input.mood))
      ? validateScale1to5(input.mood, 'mood')
      : energy;

  const existingUser = await loadUserDoc(input.uid);
  const existingPrimaryFocus: PillarKey =
    existingUser?.primaryFocus && isPillarKey(existingUser.primaryFocus)
      ? existingUser.primaryFocus
      : 'dharma';

  let pillarRatings = existingUser?.pillarRatings ? {...existingUser.pillarRatings} : {...DEFAULT_PILLAR_RATINGS};
  if (input.pillarRatings) {
    const validated = validatePillarRatings(input.pillarRatings);
    if (!validated.valid) {
      throw new Error(validated.error ?? 'Invalid pillar ratings.');
    }
    pillarRatings = validated.ratings;
  }

  let focusAreaRating: number | undefined;
  if (input.focusAreaRating !== undefined && Number.isFinite(Number(input.focusAreaRating))) {
    focusAreaRating = validateScale1to5(input.focusAreaRating, 'focusAreaRating');
    pillarRatings = {
      ...pillarRatings,
      [existingPrimaryFocus]: focusAreaRating,
    };
  } else {
    focusAreaRating = pillarRatings[existingPrimaryFocus] ?? 3;
  }

  const whatMovedChips = Array.isArray(input.whatMovedChips)
    ? Array.from(
        new Set(
          input.whatMovedChips
            .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
            .map((c) => c.trim().slice(0, 60))
        )
      ).slice(0, 6)
    : [];

  const now = input.now ?? new Date();
  const dateIst = getIstDateString(now);
  const dtIst = DateTime.fromISO(dateIst, {zone: 'Asia/Kolkata'});
  const weekKey = dtIst.isValid ? `${dtIst.weekYear}-W${String(dtIst.weekNumber).padStart(2, '0')}` : dateIst;

  const id = `chk_${input.uid}_${weekKey}`;
  const record: WeeklyCheckInRecord = {
    id,
    uid: input.uid,
    weekKey,
    dateIst,
    energy,
    sleep,
    stress,
    mood,
    focusAreaRating,
    whatMovedChips,
    ...(typeof input.planWeekNumber === 'number' && Number.isInteger(input.planWeekNumber)
      ? {planWeekNumber: input.planWeekNumber}
      : {}),
    onTime: typeof input.onTime === 'boolean' ? input.onTime : true,
    pillarRatings,
    note: (input.note ?? '').trim().slice(0, 240),
    createdAt: now.toISOString(),
  };

  checkInsMemory.set(id, record);
  let persisted = false;
  try {
    const db = getAdminDb();
    await db.collection('checkIns').doc(id).set(record, {merge: false});
    recordFirestoreWriteSuccess();
    persisted = true;
  } catch (err) {
    handleFirestoreWriteError('checkIns.set', err);
  }

  await patchUserDocCompassFields(input.uid, {
    pillarRatings,
  });

  const personalContext = await rebuildPersonalContext(input.uid);
  return {record, personalContext, persistedToFirestore: persisted};
}

export function computeWeeklyCheckInDue(
  checkIns: WeeklyCheckInRecord[],
  now: Date = new Date()
): {
  due: boolean;
  overdue: boolean;
  lastCheckInAt: string | null;
  daysSinceLast: number | null;
  latest: WeeklyCheckInRecord | null;
} {
  const latest = checkIns[0] ?? null;
  if (!latest) {
    return {due: true, overdue: false, lastCheckInAt: null, daysSinceLast: null, latest: null};
  }
  const diffMs = now.getTime() - Date.parse(latest.createdAt);
  const days = Number.isFinite(diffMs) ? Math.max(0, Math.floor(diffMs / (24 * 60 * 60 * 1000))) : 7;
  return {
    due: days >= 6,
    overdue: days >= 10,
    lastCheckInAt: latest.createdAt,
    daysSinceLast: days,
    latest,
  };
}

// =========================================================================
// Derived personalContext/{uid} — server-only write, owner-readable
// =========================================================================

async function loadExistingPersonalContext(uid: string): Promise<PersonalContextRecord | null> {
  const mem = personalContextMemory.get(uid);
  if (mem) return mem;
  try {
    const db = getAdminDb();
    const snap = await db.collection('personalContext').doc(uid).get();
    if (snap.exists) {
      const data = snap.data() as PersonalContextRecord;
      personalContextMemory.set(uid, data);
      return data;
    }
  } catch {
    // memory fallback
  }
  return null;
}

async function persistPersonalContext(record: PersonalContextRecord): Promise<boolean> {
  personalContextMemory.set(record.uid, record);
  try {
    const db = getAdminDb();
    await db.collection('personalContext').doc(record.uid).set(record, {merge: false});
    recordFirestoreWriteSuccess();
    return true;
  } catch (err) {
    handleFirestoreWriteError('personalContext.set', err);
    return false;
  }
}

function avg(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const s = nums.reduce((a, b) => a + b, 0);
  return Math.round((s / nums.length) * 10) / 10;
}

export async function rebuildPersonalContext(
  uid: string,
  options?: {
    overridesPatch?: Partial<Record<PersonalContextItemKey, string>>;
    deletedKeysOverride?: PersonalContextItemKey[];
    now?: Date;
  }
): Promise<PersonalContextRecord> {
  const nowIso = (options?.now ?? new Date()).toISOString();

  const {listRecentMoments} = await import('../moments/service.ts');
  const [
    existingCtx,
    userDoc,
    ratingsHistory,
    checkIns,
    asks,
    moods,
    reportFeedback,
    allPacks,
    recentMomentsRaw,
  ] = await Promise.all([
    loadExistingPersonalContext(uid),
    loadUserDoc(uid),
    listUserPillarRatings(uid),
    listUserWeeklyCheckIns(uid),
    listUserAsks(uid),
    listUserMoodsLastNDays(uid, 14),
    listUserReportFeedback(uid),
    listPacksForReview('all'),
    listRecentMoments(uid, 8),
  ]);

  const userPacks = allPacks.filter((p) => p.uid === uid);
  const latestRating = ratingsHistory[0] ?? null;
  const pillarRatings: PillarRatingsMap = {
    ...DEFAULT_PILLAR_RATINGS,
    ...(latestRating?.ratings ?? {}),
    ...(userDoc?.pillarRatings ?? {}),
    ...(checkIns[0]?.pillarRatings ?? {}),
  };

  const primaryFocus: PillarKey =
    (userDoc?.primaryFocus && isPillarKey(userDoc.primaryFocus) ? userDoc.primaryFocus : null) ??
    latestRating?.primaryFocus ??
    (userDoc?.situation ? mapSituationToPillar(userDoc.situation) : null) ??
    (userPacks[0]?.situation ? mapSituationToPillar(userPacks[0].situation) : null) ??
    pickDefaultPrimaryFocus(pillarRatings);

  const secondaryFocus: PillarKey | null =
    userDoc?.secondaryFocus && isPillarKey(userDoc.secondaryFocus) && userDoc.secondaryFocus !== primaryFocus
      ? userDoc.secondaryFocus
      : latestRating?.secondaryFocus && latestRating.secondaryFocus !== primaryFocus
        ? latestRating.secondaryFocus
        : null;

  const preferredLanguage = normalizeLanguage(
    userDoc?.language ?? userPacks[0]?.language ?? asks[0]?.language
  );

  const unsettledNote = (
    userDoc?.unsettledNote ??
    latestRating?.unsettledNote ??
    userDoc?.note ??
    ''
  )
    .trim()
    .slice(0, 200);

  const intakeByPillar: Partial<Record<PillarKey, Record<string, string>>> = {
    ...(userDoc?.intakeByPillar ?? {}),
  };
  if (userDoc?.intakeAnswers && Object.keys(userDoc.intakeAnswers).length > 0) {
    intakeByPillar[primaryFocus] = {
      ...(intakeByPillar[primaryFocus] ?? {}),
      ...userDoc.intakeAnswers,
    };
  }

  // Extract constraints & goals in user's own words from intake answers
  const allIntakeValues: Record<string, string> = {};
  for (const pillarMap of Object.values(intakeByPillar)) {
    if (!pillarMap) continue;
    for (const [k, v] of Object.entries(pillarMap)) {
      if (typeof v === 'string' && v.trim()) {
        allIntakeValues[k] = v.trim();
      }
    }
  }

  const incomeSources = Array.isArray(userDoc?.incomeSources)
    ? userDoc.incomeSources.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : allIntakeValues.income_sources
      ? allIntakeValues.income_sources.split(/\s*[,+]\s*/).filter(Boolean)
      : [];
  const dependents = Array.isArray(userDoc?.dependents)
    ? userDoc.dependents.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : allIntakeValues.dependents
      ? allIntakeValues.dependents.split(/\s*[,+]\s*/).filter(Boolean)
      : [];
  const biggestWorries = Array.isArray(userDoc?.biggestWorries)
    ? userDoc.biggestWorries.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : allIntakeValues.biggest_worries
      ? allIntakeValues.biggest_worries.split(/\s*[,+]\s*/).filter(Boolean)
      : [];

  const constraints: string[] = [];
  if (allIntakeValues.biggest_constraint) constraints.push(allIntakeValues.biggest_constraint);
  if (dependents.length > 0) {
    constraints.push(`Dependents: ${dependents.join(', ')}`);
  } else if (allIntakeValues.income_dependents) {
    constraints.push(`Dependents: ${allIntakeValues.income_dependents}`);
  }
  if (allIntakeValues.notice_period) constraints.push(`Notice period: ${allIntakeValues.notice_period}`);

  const goalsInOwnWords: string[] = [];
  if (allIntakeValues.outcome_90_days) goalsInOwnWords.push(allIntakeValues.outcome_90_days);
  if (allIntakeValues.decision_deadline) goalsInOwnWords.push(`Deadline: ${allIntakeValues.decision_deadline}`);

  const topConcerns: string[] = [];
  if (unsettledNote) topConcerns.push(unsettledNote);
  if (biggestWorries.length > 0) topConcerns.push(`Worries: ${biggestWorries.join(', ')}`);
  const lowPillars = PILLAR_KEYS.filter((k) => (pillarRatings[k] ?? 3) <= 2).map((k) =>
    `${getPillarLocalizedName(k, 'en')} (${pillarRatings[k]}/5)`
  );
  if (lowPillars.length > 0) {
    topConcerns.push(`Areas feeling unsettled: ${lowPillars.join(', ')}`);
  }

  // Feedback calibration (what felt accurate vs off)
  const accurateSignals: string[] = [];
  const offSignals: string[] = [];
  for (const rf of reportFeedback.slice(0, 12)) {
    if (rf.rating === 'accurate') {
      accurateSignals.push(rf.comment ? `${rf.section}: ${rf.comment}` : `${rf.section} felt accurate`);
    } else if (rf.rating === 'not_really') {
      offSignals.push(rf.comment ? `${rf.section}: ${rf.comment}` : `${rf.section} felt off`);
    }
  }

  // Recent wellness & mood trend
  const recentCheckIns = checkIns.slice(0, 4);
  const averageEnergy = avg(recentCheckIns.map((c) => c.energy));
  const averageSleep = avg(recentCheckIns.map((c) => c.sleep));
  const averageStress = avg(recentCheckIns.map((c) => c.stress));
  const averageMood = avg(recentCheckIns.map((c) => c.mood));

  const latestMoodLabels = moods.slice(0, 5).map((m) => m.mood);
  const isGentleNeeded =
    (averageEnergy !== null && averageEnergy <= 2.5) ||
    (averageStress !== null && averageStress >= 4) ||
    latestMoodLabels.filter((m) => m === 'Low' || m === 'Stretched').length >= 2;

  const latestMovedChips = (recentCheckIns[0]?.whatMovedChips ?? []).slice(0, 3);
  const movedSuffix =
    latestMovedChips.length > 0 ? ` Recent progress: ${latestMovedChips.join(', ')}.` : '';

  const trendSummary =
    recentCheckIns.length > 0
      ? `Weekly check-in avg — energy ${averageEnergy}/5, focus rating ${recentCheckIns[0]?.focusAreaRating ?? pillarRatings[primaryFocus]}/5.${movedSuffix}`
      : latestMoodLabels.length > 0
        ? `Recent daily moods: ${latestMoodLabels.slice(0, 3).join(', ')}.`
        : 'No weekly check-in logged yet.';

  const overrides: Partial<Record<PersonalContextItemKey, string>> = {
    ...(existingCtx?.overrides ?? {}),
    ...(options?.overridesPatch ?? {}),
  };
  const deletedKeys: PersonalContextItemKey[] = options?.deletedKeysOverride
    ? Array.from(new Set(options.deletedKeysOverride))
    : Array.from(new Set(existingCtx?.deletedKeys ?? []));
  const deletedSet = new Set(deletedKeys);

  const recentAskQuestions = asks
    .filter((a) => !a.offTopic)
    .slice(0, 3)
    .map((a) => a.question);

  const rawItems: PersonalContextItem[] = [
    {
      key: 'primary_focus',
      label: 'Primary life focus',
      value: `${getPillarLocalizedName(primaryFocus, 'en')} (rated ${pillarRatings[primaryFocus]}/5)`,
      source: 'Disha focus',
      editable: true,
      updatedAt: nowIso,
    },
    ...(secondaryFocus
      ? [
          {
            key: 'secondary_focus' as const,
            label: 'Secondary focus',
            value: `${getPillarLocalizedName(secondaryFocus, 'en')} (rated ${pillarRatings[secondaryFocus]}/5)`,
            source: 'Disha focus',
            editable: true,
            updatedAt: nowIso,
          },
        ]
      : []),
    ...(unsettledNote
      ? [
          {
            key: 'unsettled_note' as const,
            label: 'What feels most unsettled right now',
            value: unsettledNote,
            source: 'Your own words',
            editable: true,
            updatedAt: nowIso,
          },
        ]
      : []),
    {
      key: 'pillar_ratings',
      label: 'Life area ratings (1–5)',
      value: PILLAR_KEYS.map((k) => `${getPillarLocalizedName(k, 'en')} ${pillarRatings[k]}/5`).join(' · '),
      source: 'Self check-in',
      editable: false,
      updatedAt: nowIso,
    },
    ...(constraints.length > 0
      ? [
          {
            key: 'constraints' as const,
            label: 'Key constraints to protect',
            value: constraints.join(' · '),
            source: 'Your intake answers',
            editable: true,
            updatedAt: nowIso,
          },
        ]
      : []),
    ...(goalsInOwnWords.length > 0
      ? [
          {
            key: 'goals_90d' as const,
            label: '90-day goal in your words',
            value: goalsInOwnWords.join(' · '),
            source: 'Your intake answers',
            editable: true,
            updatedAt: nowIso,
          },
        ]
      : []),
    {
      key: 'preferred_language',
      label: 'Language & pacing',
      value: `${preferredLanguage === 'hi' ? 'Hindi' : preferredLanguage === 'hinglish' ? 'Hinglish' : 'English'} · ${isGentleNeeded ? 'Gentle pacing' : 'Calm & direct'}`,
      source: 'Profile preference',
      editable: false,
      updatedAt: nowIso,
    },
    {
      key: 'wellness_trend',
      label: 'Recent energy & mood trend',
      value: trendSummary,
      source: 'Check-ins & moods',
      editable: false,
      updatedAt: nowIso,
    },
    ...(accurateSignals.length > 0 || offSignals.length > 0
      ? [
          {
            key: 'feedback_calibration' as const,
            label: 'What resonated vs felt off',
            value: [
              accurateSignals.length > 0 ? `Accurate: ${accurateSignals.slice(0, 2).join('; ')}` : '',
              offSignals.length > 0 ? `Felt off: ${offSignals.slice(0, 2).join('; ')}` : '',
            ]
              .filter(Boolean)
              .join(' | '),
            source: 'Your section ratings',
            editable: true,
            updatedAt: nowIso,
          },
        ]
      : []),
    ...(recentAskQuestions.length > 0
      ? [
          {
            key: 'recent_questions' as const,
            label: 'Recent questions on your mind',
            value: recentAskQuestions.join(' · '),
            source: 'Ask history',
            editable: false,
            updatedAt: nowIso,
          },
        ]
      : []),
  ];

  const recentMoments = recentMomentsRaw.slice(0, 6).map((m) => ({
    id: m.id,
    eventLabel: m.eventLabel,
    area: m.area,
    dateIst: m.dateIst,
    outcome: m.outcome,
  }));

  const activeHomeTab: PillarKey =
    userDoc?.activeHomeTab && isPillarKey(userDoc.activeHomeTab)
      ? userDoc.activeHomeTab
      : primaryFocus;
  const tabVisits = userDoc?.tabVisits ?? {};

  const oneLinerParts: string[] = [];
  if (incomeSources.length > 0) {
    oneLinerParts.push(incomeSources.map((s) => s.toLowerCase()).join(' + '));
  }
  if (dependents.length > 0) {
    const depLower = dependents.map((d) => d.toLowerCase());
    oneLinerParts.push(
      depLower.length === 1 && depLower[0] === 'just me'
        ? 'supporting yourself'
        : `${depLower.join(' & ')} depend on you`
    );
  }
  if (biggestWorries.length > 0) {
    oneLinerParts.push(`weighing ${biggestWorries.slice(0, 2).map((w) => w.toLowerCase()).join(' & ')}`);
  }
  if (recentMoments.length > 0) {
    const latestMoment = recentMoments[0];
    const outcomeText =
      latestMoment.outcome === 'went_well'
        ? ' (went well)'
        : latestMoment.outcome === 'not_great'
          ? ' (felt tough)'
          : latestMoment.outcome === 'okay'
            ? ' (went okay)'
            : '';
    oneLinerParts.push(`recent ${latestMoment.eventLabel.toLowerCase()}${outcomeText}`);
  }
  const userContextOneLiner =
    oneLinerParts.length > 0 ? oneLinerParts.slice(0, 3).join(', ') : '';

  const extraSignalItems: PersonalContextItem[] = [
    ...(incomeSources.length > 0
      ? [
          {
            key: 'income_sources' as const,
            label: 'How you earn',
            value: incomeSources.join(', '),
            source: 'Your intake',
            editable: false,
            updatedAt: nowIso,
          },
        ]
      : []),
    ...(dependents.length > 0
      ? [
          {
            key: 'dependents' as const,
            label: 'Who depends on you',
            value: dependents.join(', '),
            source: 'Your intake',
            editable: false,
            updatedAt: nowIso,
          },
        ]
      : []),
    ...(biggestWorries.length > 0
      ? [
          {
            key: 'biggest_worries' as const,
            label: 'Top worries right now',
            value: biggestWorries.join(', '),
            source: 'Your intake',
            editable: false,
            updatedAt: nowIso,
          },
        ]
      : []),
    ...(recentMoments.length > 0
      ? [
          {
            key: 'recent_moments' as const,
            label: 'Recent moments logged',
            value: recentMoments
              .slice(0, 3)
              .map((m) =>
                m.outcome ? `${m.eventLabel} (${m.outcome.replace('_', ' ')})` : m.eventLabel
              )
              .join(' · '),
            source: 'Today moments',
            editable: false,
            updatedAt: nowIso,
          },
        ]
      : []),
  ];

  // Apply user overrides & deletions cleanly
  const items: PersonalContextItem[] = [...rawItems, ...extraSignalItems]
    .filter((item) => !deletedSet.has(item.key))
    .map((item) => {
      const ov = overrides[item.key];
      if (typeof ov === 'string' && ov.trim().length > 0) {
        return {
          ...item,
          value: ov.trim().slice(0, 280),
          userEdited: true,
        };
      }
      return item;
    });

  const finalUnsettledNote = deletedSet.has('unsettled_note')
    ? ''
    : (overrides.unsettled_note ?? unsettledNote);
  const finalIncomeSources = deletedSet.has('income_sources') ? [] : incomeSources;
  const finalDependents = deletedSet.has('dependents') ? [] : dependents;
  const finalBiggestWorries = deletedSet.has('biggest_worries') ? [] : biggestWorries;

  const contextHash = computeContextHash({
    incomeSources: finalIncomeSources,
    dependents: finalDependents,
    biggestWorries: finalBiggestWorries,
    primaryFocus,
    secondaryFocus,
    intakeAnswers: allIntakeValues,
    unsettledNote: finalUnsettledNote,
    note: userDoc?.note ?? '',
    contextAnswers: userDoc?.contextAnswers ?? [],
    birthDate: userDoc?.birthDate ?? '',
    birthTime: userDoc?.birthTime ?? '',
    timeConfidence: userDoc?.timeConfidence ?? '',
  });

  const record: PersonalContextRecord = {
    uid,
    primaryFocus,
    secondaryFocus,
    pillarRatings,
    unsettledNote: finalUnsettledNote,
    topConcerns: deletedSet.has('top_concerns') ? [] : topConcerns,
    constraints: deletedSet.has('constraints')
      ? []
      : overrides.constraints
        ? [overrides.constraints]
        : constraints,
    goalsInOwnWords: deletedSet.has('goals_90d')
      ? []
      : overrides.goals_90d
        ? [overrides.goals_90d]
        : goalsInOwnWords,
    incomeSources: finalIncomeSources,
    dependents: finalDependents,
    biggestWorries: finalBiggestWorries,
    activeHomeTab,
    tabVisits,
    recentQuestions: deletedSet.has('recent_questions') ? [] : recentAskQuestions,
    recentMoments: deletedSet.has('recent_moments') ? [] : recentMoments,
    userContextOneLiner,
    preferredLanguage,
    tonePreference: isGentleNeeded ? 'gentle_paced' : 'calm_direct',
    accurateSignals: deletedSet.has('feedback_calibration') ? [] : accurateSignals.slice(0, 5),
    offSignals: deletedSet.has('feedback_calibration') ? [] : offSignals.slice(0, 5),
    recentMoodTrend: {
      summary: deletedSet.has('wellness_trend') ? 'Cleared by user.' : trendSummary,
      averageEnergy: deletedSet.has('wellness_trend') ? null : averageEnergy,
      averageSleep: deletedSet.has('wellness_trend') ? null : averageSleep,
      averageStress: deletedSet.has('wellness_trend') ? null : averageStress,
      averageMood: deletedSet.has('wellness_trend') ? null : averageMood,
      lastCheckInAt: checkIns[0]?.createdAt ?? null,
    },
    intakeByPillar,
    items,
    overrides,
    deletedKeys,
    contextHash,
    rebuiltAt: nowIso,
    updatedAt: nowIso,
  };

  if (existingCtx?.contextHash && existingCtx.contextHash !== contextHash) {
    import('../ask/suggestedQuestions.ts')
      .then((m) => m.deleteUserSuggestedCache(uid))
      .catch(() => {});
  }

  await persistPersonalContext(record);
  return record;
}

export async function getOrRebuildPersonalContext(uid: string): Promise<PersonalContextRecord> {
  const existing = await loadExistingPersonalContext(uid);
  if (existing) return existing;
  return rebuildPersonalContext(uid);
}

export async function editPersonalContextItem(
  uid: string,
  key: PersonalContextItemKey,
  newValue: string
): Promise<PersonalContextRecord> {
  const cleanVal = newValue.trim().slice(0, 280);
  if (!cleanVal) {
    throw new Error('Value cannot be empty. Use delete to remove an item.');
  }
  const existing = await getOrRebuildPersonalContext(uid);
  const nextDeleted = existing.deletedKeys.filter((k) => k !== key);
  if (key === 'unsettled_note') {
    await patchUserDocCompassFields(uid, {unsettledNote: cleanVal.slice(0, 200)});
  }
  return rebuildPersonalContext(uid, {
    overridesPatch: {[key]: cleanVal},
    deletedKeysOverride: nextDeleted,
  });
}

export async function deletePersonalContextItem(
  uid: string,
  key: PersonalContextItemKey
): Promise<PersonalContextRecord> {
  const existing = await getOrRebuildPersonalContext(uid);
  const nextOverrides = {...existing.overrides};
  delete nextOverrides[key];
  const nextDeleted = Array.from(new Set([...existing.deletedKeys, key]));
  if (key === 'unsettled_note') {
    await patchUserDocCompassFields(uid, {unsettledNote: ''});
  }
  // Persist cleared override before rebuild
  personalContextMemory.set(uid, {
    ...existing,
    overrides: nextOverrides,
    deletedKeys: nextDeleted,
  });
  return rebuildPersonalContext(uid, {
    deletedKeysOverride: nextDeleted,
  });
}

/**
 * Strips phone numbers, emails, and raw UIDs before injecting personalContext into any LLM prompt.
 */
export function redactPiiText(text: string): string {
  return (text ?? '')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[redacted]')
    .replace(/(?:\+?\d[\d\s-]{8,15}\d)/g, '[redacted]')
    .replace(/\bph_[a-f0-9]{12,40}\b/gi, '[redacted]')
    .trim();
}

export function redactPersonalContextForLlm(ctx: PersonalContextRecord): {
  primaryFocus: PillarKey;
  secondaryFocus: PillarKey | null;
  activeHomeTab: PillarKey;
  tabVisits: Partial<Record<PillarKey, number>>;
  pillarRatings: PillarRatingsMap;
  unsettledNote: string;
  incomeSources: string[];
  dependents: string[];
  biggestWorries: string[];
  constraints: string[];
  goalsInOwnWords: string[];
  recentQuestions: string[];
  recentMoments: Array<{eventLabel: string; area: PillarKey; outcome: string | null}>;
  userContextOneLiner: string;
  tonePreference: PersonalContextRecord['tonePreference'];
  wellnessSummary: string;
  accurateSignals: string[];
  offSignals: string[];
  citedUserData: CitedUserDataItem[];
} {
  const citedUserData = extractCitedUserData(ctx);
  return {
    primaryFocus: ctx.primaryFocus,
    secondaryFocus: ctx.secondaryFocus,
    activeHomeTab: ctx.activeHomeTab ?? ctx.primaryFocus,
    tabVisits: ctx.tabVisits ?? {},
    pillarRatings: ctx.pillarRatings,
    unsettledNote: redactPiiText(ctx.unsettledNote),
    incomeSources: (ctx.incomeSources ?? []).map(redactPiiText).filter(Boolean),
    dependents: (ctx.dependents ?? []).map(redactPiiText).filter(Boolean),
    biggestWorries: (ctx.biggestWorries ?? []).map(redactPiiText).filter(Boolean),
    constraints: ctx.constraints.map(redactPiiText).filter(Boolean),
    goalsInOwnWords: ctx.goalsInOwnWords.map(redactPiiText).filter(Boolean),
    recentQuestions: (ctx.recentQuestions ?? []).map(redactPiiText).filter(Boolean).slice(0, 4),
    recentMoments: (ctx.recentMoments ?? []).slice(0, 5).map((m) => ({
      eventLabel: redactPiiText(m.eventLabel),
      area: m.area,
      outcome: m.outcome,
    })),
    userContextOneLiner: redactPiiText(ctx.userContextOneLiner ?? ''),
    tonePreference: ctx.tonePreference,
    wellnessSummary: redactPiiText(ctx.recentMoodTrend.summary),
    accurateSignals: ctx.accurateSignals.map(redactPiiText).filter(Boolean).slice(0, 3),
    offSignals: ctx.offSignals.map(redactPiiText).filter(Boolean).slice(0, 3),
    citedUserData,
  };
}

export function extractCitedUserData(ctx: PersonalContextRecord): CitedUserDataItem[] {
  const cited: CitedUserDataItem[] = [
    {
      key: 'primary_focus',
      label: 'Primary focus',
      summary: `${getPillarLocalizedName(ctx.primaryFocus, 'en')} (rated ${ctx.pillarRatings[ctx.primaryFocus]}/5)`,
    },
  ];
  if (ctx.unsettledNote) {
    cited.push({
      key: 'unsettled_note',
      label: 'What feels unsettled',
      summary: redactPiiText(ctx.unsettledNote).slice(0, 120),
    });
  }
  if (ctx.constraints.length > 0) {
    cited.push({
      key: 'constraints',
      label: 'Your constraints',
      summary: redactPiiText(ctx.constraints[0]).slice(0, 120),
    });
  }
  if (ctx.goalsInOwnWords.length > 0) {
    cited.push({
      key: 'goals_90d',
      label: '90-day goal',
      summary: redactPiiText(ctx.goalsInOwnWords[0]).slice(0, 120),
    });
  }
  if (ctx.recentMoodTrend.lastCheckInAt) {
    cited.push({
      key: 'wellness_trend',
      label: 'Weekly check-in',
      summary: ctx.recentMoodTrend.summary.slice(0, 120),
    });
  }
  return cited;
}

/**
 * Full DPDP JSON export of all data Divyantar stores for this user.
 */
export async function exportAllUserDataJson(uid: string): Promise<Record<string, unknown>> {
  const {listUserDishaEvents, listUserTrackRecords} = await import('../disha/service.ts');
  const {getUserNotificationPreferences, listUserPushLogs} = await import('../push/service.ts');
  const {listUserPlans, listUserPlanWeeks, listUserRecaps} = await import('../plans/service.ts');
  const {listRecentMoments} = await import('../moments/service.ts');
  const [
    userDoc,
    personalContext,
    pillarRatings,
    focusChanges,
    checkIns,
    chart,
    asks,
    moods,
    reportFeedback,
    allPacks,
    dishaEvents,
    trackRecords,
    notificationPrefs,
    dishaPlans,
    planWeeks,
    recaps,
    pushLogs,
    moments,
  ] = await Promise.all([
    loadUserDoc(uid),
    getOrRebuildPersonalContext(uid),
    listUserPillarRatings(uid),
    listUserFocusChanges(uid),
    listUserWeeklyCheckIns(uid),
    getAnyCachedUserChart(uid),
    listUserAsks(uid),
    listUserMoodsLastNDays(uid, 90),
    listUserReportFeedback(uid),
    listPacksForReview('all'),
    listUserDishaEvents(uid),
    listUserTrackRecords(uid),
    getUserNotificationPreferences(uid),
    listUserPlans(uid),
    listUserPlanWeeks(uid),
    listUserRecaps(uid),
    listUserPushLogs(uid),
    listRecentMoments(uid, 50),
  ]);

  const packs = allPacks
    .filter((p) => p.uid === uid)
    .map((p) => ({
      id: p.id,
      pillar: p.pillar ?? mapSituationToPillar(p.situation),
      situation: p.situation,
      status: p.status,
      headline: p.plan.headline,
      stepCompletions: p.stepCompletions,
      createdAt: p.createdAt,
    }));

  return {
    exportedAt: new Date().toISOString(),
    product: 'Divyantar — Apni Disha',
    uid,
    profile: userDoc,
    personalContext,
    pillarRatings,
    focusChanges,
    weeklyCheckIns: checkIns,
    checkIns,
    dishaEvents,
    trackRecord: trackRecords,
    trackRecords,
    notificationPrefs,
    dishaPlans,
    planWeeks,
    recaps,
    pushLogs,
    moments,
    chartSummary: chart
      ? {
          ascendant: chart.ascendant.sign,
          moonSign: chart.planets.Moon.sign,
          birthStar: chart.moonNakshatra.name,
          timeConfidence: chart.input.timeConfidence,
          ayanamsa: chart.ayanamsa.system,
        }
      : null,
    plans: dishaPlans.length > 0 ? dishaPlans : packs,
    clarityPacks: packs,
    asks: asks.map((a) => ({
      id: a.id,
      dateIst: a.dateIst,
      question: a.question,
      topic: a.topic,
      createdAt: a.createdAt,
    })),
    moods,
    reportFeedback,
  };
}

/**
 * DPDP deletion of all Apni Disha collections for a user.
 */
export async function deleteUserCompassData(uid: string): Promise<string[]> {
  const {deleteUserDishaData} = await import('../disha/service.ts');
  const {deleteUserNotificationPreferences, deleteUserPushLogs} = await import('../push/service.ts');
  const {deleteUserPlanData} = await import('../plans/service.ts');
  const {deleteUserMoments} = await import('../moments/service.ts');
  const {deleteUserSuggestedCache} = await import('../ask/suggestedQuestions.ts');
  const {deleteUserV2RoomData} = await import('../rooms/service.ts');
  const deletedCollections = [
    'pillarRatings',
    'focusChanges',
    'checkIns',
    'personalContext',
    'dishaEvents',
    'trackRecords',
    'trackRecord',
    'notificationPrefs',
    'plans',
    'planWeeks',
    'recaps',
    'pushLogs',
    'moments',
    'suggestedQuestionsCache',
    'openLoops',
    'dailyMoves',
    'cashRunway',
    'savedDecisions',
    'careerPipeline',
    'careerLocks',
    'roomMeasures',
  ];

  for (const [id, r] of pillarRatingsMemory.entries()) {
    if (r.uid === uid) pillarRatingsMemory.delete(id);
  }
  for (const [id, r] of focusChangesMemory.entries()) {
    if (r.uid === uid) focusChangesMemory.delete(id);
  }
  for (const [id, r] of checkInsMemory.entries()) {
    if (r.uid === uid) checkInsMemory.delete(id);
  }
  personalContextMemory.delete(uid);
  userOverlayMemory.delete(uid);

  await Promise.all([
    deleteUserDishaData(uid),
    deleteUserNotificationPreferences(uid),
    deleteUserPushLogs(uid),
    deleteUserPlanData(uid),
    deleteUserMoments(uid),
    deleteUserSuggestedCache(uid),
    deleteUserV2RoomData(uid),
  ]);

  try {
    const db = getAdminDb();
    const [prSnap, fcSnap, chkSnap] = await Promise.all([
      db.collection('pillarRatings').where('uid', '==', uid).get(),
      db.collection('focusChanges').where('uid', '==', uid).get(),
      db.collection('checkIns').where('uid', '==', uid).get(),
    ]);
    for (const d of prSnap.docs) await d.ref.delete();
    for (const d of fcSnap.docs) await d.ref.delete();
    for (const d of chkSnap.docs) await d.ref.delete();
    await db.collection('personalContext').doc(uid).delete();
  } catch {
    // Best-effort cleanup
  }

  return deletedCollections;
}

export function resetCompassPersonalContextForTest(): void {
  pillarRatingsMemory.clear();
  focusChangesMemory.clear();
  checkInsMemory.clear();
  personalContextMemory.clear();
  userOverlayMemory.clear();
}
