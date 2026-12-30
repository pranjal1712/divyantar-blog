import {deleteUser, signOut} from 'firebase/auth';
import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {INDIAN_CITIES} from '../../data/indianCities.ts';
import type {PillarKey, PillarRatingsMap} from '../types/compass.ts';
import type {BirthPlace, FirestoreUserProfile, LanguageCode} from '../types/divtara.ts';
import {OperationType, auth, db, handleFirestoreError} from './firebase.ts';
import {isPillarKeyClient} from './pillars.ts';
import {
  CONSENT_POLICY_VERSION,
  isValidLanguage,
  sanitizeIntakeAnswers,
  type SanitizedProfileFields,
} from './validation.ts';

const USER_SUBCOLLECTIONS = ['consentLogs', 'dailyNotes', 'plans', 'asks', 'fcmTokens'] as const;

function timestampToIso(value: unknown): string | null {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return null;
}

function mapDocToProfile(uid: string, raw: Record<string, unknown>): FirestoreUserProfile {
  const consentRaw = (raw.consent ?? {}) as Record<string, unknown>;
  return {
    uid,
    phone: typeof raw.phone === 'string' ? raw.phone : '',
    name: typeof raw.name === 'string' ? raw.name : undefined,
    birthDate: typeof raw.birthDate === 'string' ? raw.birthDate : undefined,
    birthTime:
      typeof raw.birthTime === 'string' || raw.birthTime === null
        ? (raw.birthTime as string | null)
        : undefined,
    timeConfidence:
      raw.timeConfidence === 'exact' ||
      raw.timeConfidence === 'approximate' ||
      raw.timeConfidence === 'unknown'
        ? raw.timeConfidence
        : undefined,
    birthPlace:
      raw.birthPlace && typeof raw.birthPlace === 'object'
        ? (raw.birthPlace as BirthPlace)
        : undefined,
    situation:
      typeof raw.situation === 'string'
        ? (raw.situation as FirestoreUserProfile['situation'])
        : undefined,
    primaryFocus: isPillarKeyClient(raw.primaryFocus) ? raw.primaryFocus : undefined,
    secondaryFocus:
      raw.secondaryFocus === null
        ? null
        : isPillarKeyClient(raw.secondaryFocus)
          ? raw.secondaryFocus
          : undefined,
    pillarRatings:
      raw.pillarRatings && typeof raw.pillarRatings === 'object'
        ? (raw.pillarRatings as PillarRatingsMap)
        : undefined,
    unsettledNote: typeof raw.unsettledNote === 'string' ? raw.unsettledNote : undefined,
    contextAnswers: Array.isArray(raw.contextAnswers)
      ? (raw.contextAnswers as number[])
      : undefined,
    contextMultiAnswers:
      raw.contextMultiAnswers && typeof raw.contextMultiAnswers === 'object'
        ? (raw.contextMultiAnswers as FirestoreUserProfile['contextMultiAnswers'])
        : undefined,
    incomeSources: Array.isArray(raw.incomeSources)
      ? (raw.incomeSources as string[])
      : undefined,
    dependents: Array.isArray(raw.dependents) ? (raw.dependents as string[]) : undefined,
    biggestWorries: Array.isArray(raw.biggestWorries)
      ? (raw.biggestWorries as string[])
      : undefined,
    activeHomeTab: isPillarKeyClient(raw.activeHomeTab) ? raw.activeHomeTab : undefined,
    coachMarkDismissed: raw.coachMarkDismissed === true,
    lastVisitAt: timestampToIso(raw.lastVisitAt),
    previousVisitAt: timestampToIso(raw.previousVisitAt),
    tabVisits:
      raw.tabVisits && typeof raw.tabVisits === 'object'
        ? (raw.tabVisits as Partial<Record<PillarKey, number>>)
        : undefined,
    note: typeof raw.note === 'string' ? raw.note : undefined,
    intakeAnswers:
      raw.intakeAnswers && typeof raw.intakeAnswers === 'object'
        ? sanitizeIntakeAnswers(raw.intakeAnswers as Record<string, unknown>)
        : undefined,
    intakeByPillar:
      raw.intakeByPillar && typeof raw.intakeByPillar === 'object'
        ? (raw.intakeByPillar as Partial<Record<PillarKey, Record<string, string>>>)
        : undefined,
    language: isValidLanguage(raw.language) ? raw.language : 'en',
    cohort: typeof raw.cohort === 'string' ? raw.cohort : undefined,
    testerSince: timestampToIso(raw.testerSince),
    consent: {
      isOver18: consentRaw.isOver18 === true,
      acceptedDataUse: consentRaw.acceptedDataUse === true,
      policyVersion:
        typeof consentRaw.policyVersion === 'string'
          ? consentRaw.policyVersion
          : CONSENT_POLICY_VERSION,
      acceptedAt: timestampToIso(consentRaw.acceptedAt),
    },
    onboardingCompleted:
      raw.onboardingCompleted === true ||
      Boolean(
        typeof raw.name === 'string' &&
          raw.name.trim().length > 0 &&
          typeof raw.birthDate === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(raw.birthDate.trim()) &&
          raw.birthPlace &&
          typeof raw.birthPlace === 'object'
      ),
    createdAt: timestampToIso(raw.createdAt),
    updatedAt: timestampToIso(raw.updatedAt),
  };
}

function sanitizeBirthPlaceForRules(bp: BirthPlace): Record<string, unknown> {
  const out: Record<string, unknown> = {
    city: String(bp.city ?? '').trim().slice(0, 100),
    state: String(bp.state ?? '').trim().slice(0, 100),
    country: (String(bp.country ?? 'India').trim() || 'India').slice(0, 60),
    lat: Number(bp.lat),
    lng: Number(bp.lng),
    source:
      bp.source === 'google_places' || bp.source === 'nominatim' ? bp.source : 'cities',
  };
  if (typeof bp.timezone === 'string' && bp.timezone.trim()) {
    out.timezone = bp.timezone.trim().slice(0, 60);
  }
  return out;
}

function normalizePhoneForRules(phone: string | null | undefined): string | null {
  const clean = (phone ?? '').trim();
  if (/^\+[0-9]{7,19}$/.test(clean)) return clean;
  const digits = clean.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length >= 7 && digits.length <= 19) return `+${digits}`;
  return null;
}

/**
 * Mirrors an authenticated user's profile to client Firestore (`users/{uid}`)
 * strictly adhering to `firestore.rules` (`isValidUser` + `allow create`/`allow update`),
 * so returning users keep their completed profile across reloads even if the server restarts.
 */
export async function mirrorProfileToClientFirestore(
  profile: FirestoreUserProfile
): Promise<boolean> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== profile.uid) return false;

  let tokenPhone: string | null = currentUser.phoneNumber ?? null;
  if (!tokenPhone) {
    try {
      const tokenRes = await currentUser.getIdTokenResult();
      if (typeof tokenRes.claims?.verified_phone === 'string') {
        tokenPhone = tokenRes.claims.verified_phone;
      }
    } catch {
      // ignore
    }
  }
  const validPhone = normalizePhoneForRules(tokenPhone || profile.phone);
  if (!validPhone) return false;

  try {
    const userRef = doc(db, 'users', profile.uid);
    const existingSnap = await getDoc(userRef).catch(() => null);
    const exists = Boolean(existingSnap?.exists());

    const safeLanguage: LanguageCode = isValidLanguage(profile.language) ? profile.language : 'en';
    const hasCompleteCore = Boolean(
      profile.onboardingCompleted &&
        profile.name &&
        profile.name.trim().length > 0 &&
        profile.birthDate &&
        /^\d{4}-\d{2}-\d{2}$/.test(profile.birthDate) &&
        profile.birthPlace
    );

    // Core mutable fields allowed on both `create` and `update` by `firestore.rules`
    const mutableFields: Record<string, unknown> = {
      language: safeLanguage,
      onboardingCompleted: hasCompleteCore,
      updatedAt: serverTimestamp(),
    };

    if (hasCompleteCore && profile.birthPlace) {
      const timeConf = profile.timeConfidence ?? 'exact';
      const normalizedBirthTime =
        timeConf === 'unknown'
          ? null
          : typeof profile.birthTime === 'string' &&
              /^[0-2][0-9]:[0-5][0-9]$/.test(profile.birthTime)
            ? profile.birthTime
            : '12:00';
      const ctx =
        Array.isArray(profile.contextAnswers) && profile.contextAnswers.length === 3
          ? profile.contextAnswers.map((n) => Math.max(0, Math.min(10, Number(n) || 0)))
          : [0, 0, 0];

      mutableFields.name = profile.name!.trim().slice(0, 60);
      mutableFields.birthDate = profile.birthDate!.trim();
      mutableFields.timeConfidence = timeConf;
      mutableFields.birthTime = normalizedBirthTime;
      mutableFields.birthPlace = sanitizeBirthPlaceForRules(profile.birthPlace);
      mutableFields.situation = profile.situation ?? 'career';
      mutableFields.contextAnswers = ctx;
      mutableFields.note = (profile.note ?? '').trim().slice(0, 90);
    }

    if (profile.primaryFocus && isPillarKeyClient(profile.primaryFocus)) {
      mutableFields.primaryFocus = profile.primaryFocus;
    }
    if (profile.secondaryFocus !== undefined) {
      mutableFields.secondaryFocus =
        profile.secondaryFocus && isPillarKeyClient(profile.secondaryFocus)
          ? profile.secondaryFocus
          : null;
    }
    if (profile.pillarRatings) {
      mutableFields.pillarRatings = profile.pillarRatings;
    }
    if (typeof profile.unsettledNote === 'string') {
      mutableFields.unsettledNote = profile.unsettledNote.trim().slice(0, 200);
    }
    if (profile.intakeAnswers && Object.keys(profile.intakeAnswers).length > 0) {
      mutableFields.intakeAnswers = sanitizeIntakeAnswers(profile.intakeAnswers);
    }
    if (profile.intakeByPillar && Object.keys(profile.intakeByPillar).length > 0) {
      mutableFields.intakeByPillar = profile.intakeByPillar;
    }

    if (!exists) {
      const createPayload: Record<string, unknown> = {
        uid: profile.uid,
        phone: validPhone,
        consent: {
          isOver18: true,
          acceptedDataUse: true,
          policyVersion: profile.consent?.policyVersion || CONSENT_POLICY_VERSION,
          acceptedAt: serverTimestamp(),
        },
        createdAt: serverTimestamp(),
        ...mutableFields,
      };
      if (profile.activeHomeTab && isPillarKeyClient(profile.activeHomeTab)) {
        createPayload.activeHomeTab = profile.activeHomeTab;
      }
      if (typeof profile.coachMarkDismissed === 'boolean') {
        createPayload.coachMarkDismissed = profile.coachMarkDismissed;
      }
      await setDoc(userRef, createPayload);
    } else {
      // Strictly send ONLY keys allowed by firestore.rules `affectedKeys().hasOnly([...])`
      await setDoc(userRef, mutableFields, {merge: true});
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Best-effort mirror for focus preference updates when user doc already exists.
 * Uses only keys permitted by `firestore.rules` on client update.
 */
export async function mirrorHomePrefsToClientFirestore(
  uid: string,
  prefs: {activeHomeTab?: PillarKey; coachMarkDismissed?: boolean}
): Promise<boolean> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== uid) return false;
  if (!prefs.activeHomeTab || !isPillarKeyClient(prefs.activeHomeTab)) {
    return false;
  }
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) return false;
    return true;
  } catch {
    return false;
  }
}

export async function mirrorFocusSwitchToClientFirestore(
  uid: string,
  params: {
    primaryFocus: PillarKey;
    secondaryFocus?: PillarKey | null;
    situation: FirestoreUserProfile['situation'];
  }
): Promise<boolean> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== uid) return false;
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) return false;
    await setDoc(
      userRef,
      {
        primaryFocus: params.primaryFocus,
        ...(params.secondaryFocus !== undefined ? {secondaryFocus: params.secondaryFocus} : {}),
        situation: params.situation ?? 'career',
        updatedAt: serverTimestamp(),
      },
      {merge: true}
    );
    return true;
  } catch {
    return false;
  }
}

export async function fetchUserProfile(uid: string): Promise<FirestoreUserProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return mapDocToProfile(uid, snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function saveUserConsent(
  uid: string,
  phone: string,
  language: LanguageCode = 'en',
  options?: {testingOpenReport?: boolean}
): Promise<FirestoreUserProfile> {
  const userPath = `users/${uid}`;
  const safeLanguage: LanguageCode = isValidLanguage(language) ? language : 'en';
  const existing = await fetchUserProfile(uid);
  if (existing && existing.consent.isOver18 && existing.consent.acceptedDataUse) {
    return existing;
  }

  const isBetaTester = options?.testingOpenReport === true;

  try {
    await setDoc(doc(db, 'users', uid), {
      uid,
      phone,
      language: safeLanguage,
      ...(isBetaTester ? {cohort: 'beta-1', testerSince: serverTimestamp()} : {}),
      consent: {
        isOver18: true,
        acceptedDataUse: true,
        policyVersion: CONSENT_POLICY_VERSION,
        acceptedAt: serverTimestamp(),
      },
      onboardingCompleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, userPath);
  }

  const logPath = `users/${uid}/consentLogs`;
  try {
    await addDoc(collection(db, 'users', uid, 'consentLogs'), {
      uid,
      isOver18: true,
      acceptedDataUse: true,
      policyVersion: CONSENT_POLICY_VERSION,
      acceptedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, logPath);
  }

  const created = await fetchUserProfile(uid);
  if (!created) {
    throw new Error('Could not read saved consent profile.');
  }
  return created;
}

export function buildOnboardingUpdatePayload(fields: SanitizedProfileFields) {
  return {
    name: fields.name,
    birthDate: fields.birthDate,
    birthTime: fields.birthTime,
    timeConfidence: fields.timeConfidence,
    birthPlace: fields.birthPlace,
    situation: fields.situation,
    ...(fields.primaryFocus ? {primaryFocus: fields.primaryFocus} : {}),
    ...(fields.secondaryFocus !== undefined ? {secondaryFocus: fields.secondaryFocus} : {}),
    ...(fields.pillarRatings ? {pillarRatings: fields.pillarRatings} : {}),
    ...(fields.unsettledNote !== undefined ? {unsettledNote: fields.unsettledNote} : {}),
    contextAnswers: fields.contextAnswers,
    note: fields.note,
    ...(fields.intakeAnswers && Object.keys(fields.intakeAnswers).length > 0
      ? {intakeAnswers: fields.intakeAnswers}
      : {}),
    ...(fields.language ? {language: fields.language} : {}),
    onboardingCompleted: true,
    updatedAt: serverTimestamp(),
  };
}

export function buildProfileEditPayload(fields: SanitizedProfileFields) {
  return {
    name: fields.name,
    birthDate: fields.birthDate,
    birthTime: fields.birthTime,
    timeConfidence: fields.timeConfidence,
    birthPlace: fields.birthPlace,
    situation: fields.situation,
    ...(fields.primaryFocus ? {primaryFocus: fields.primaryFocus} : {}),
    ...(fields.secondaryFocus !== undefined ? {secondaryFocus: fields.secondaryFocus} : {}),
    ...(fields.pillarRatings ? {pillarRatings: fields.pillarRatings} : {}),
    ...(fields.unsettledNote !== undefined ? {unsettledNote: fields.unsettledNote} : {}),
    contextAnswers: fields.contextAnswers,
    note: fields.note,
    ...(fields.intakeAnswers && Object.keys(fields.intakeAnswers).length > 0
      ? {intakeAnswers: fields.intakeAnswers}
      : {}),
    ...(fields.language ? {language: fields.language} : {}),
    updatedAt: serverTimestamp(),
  };
}

export async function saveUserLanguage(
  uid: string,
  language: LanguageCode
): Promise<void> {
  const safeLanguage: LanguageCode = isValidLanguage(language) ? language : 'en';
  const path = `users/${uid}`;
  try {
    await setDoc(
      doc(db, 'users', uid),
      {
        language: safeLanguage,
        updatedAt: serverTimestamp(),
      },
      {merge: true}
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveOnboardingProfile(
  uid: string,
  fields: SanitizedProfileFields
): Promise<FirestoreUserProfile> {
  const path = `users/${uid}`;
  try {
    await setDoc(doc(db, 'users', uid), buildOnboardingUpdatePayload(fields), {
      merge: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  const updated = await fetchUserProfile(uid);
  if (!updated) {
    throw new Error('Could not read saved profile.');
  }
  return updated;
}

export async function updateUserProfile(
  uid: string,
  fields: SanitizedProfileFields
): Promise<FirestoreUserProfile> {
  const path = `users/${uid}`;
  try {
    await setDoc(doc(db, 'users', uid), buildProfileEditPayload(fields), {
      merge: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  const updated = await fetchUserProfile(uid);
  if (!updated) {
    throw new Error('Could not read updated profile.');
  }
  return updated;
}

export async function searchFirestoreCities(rawQuery: string): Promise<BirthPlace[]> {
  const q = rawQuery.trim().toLowerCase();
  if (q.length < 2 || !auth.currentUser) return [];

  try {
    const citiesQuery = query(
      collection(db, 'cities'),
      where('searchName', '>=', q),
      where('searchName', '<=', `${q}\uf8ff`),
      limit(8)
    );
    const snap = await getDocs(citiesQuery);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        city: String(data.name ?? ''),
        state: String(data.state ?? ''),
        country: String(data.country ?? 'India'),
        lat: Number(data.lat ?? 0),
        lng: Number(data.lng ?? 0),
        source: 'cities' as const,
      };
    });
  } catch {
    // Fall back silently to server-side catalog/Nominatim search
    return [];
  }
}

export async function seedCitiesCollectionIfAdmin(): Promise<number> {
  const user = auth.currentUser;
  if (!user) return 0;
  const token = await user.getIdTokenResult();
  const isAdminClaim =
    token.claims.role === 'admin' ||
    token.claims.admin === true ||
    (user.email === 'ankit.iitv@gmail.com' && user.emailVerified);
  if (!isAdminClaim) return 0;

  try {
    const existingSnap = await getDocs(query(collection(db, 'cities'), limit(1)));
    if (!existingSnap.empty) return 0;

    let written = 0;
    const chunkSize = 100;
    for (let i = 0; i < INDIAN_CITIES.length; i += chunkSize) {
      const batch = writeBatch(db);
      const slice = INDIAN_CITIES.slice(i, i + chunkSize);
      for (const city of slice) {
        batch.set(doc(db, 'cities', city.id), {
          name: city.name,
          searchName: city.searchName,
          state: city.state,
          country: city.country,
          lat: city.lat,
          lng: city.lng,
        });
        written += 1;
      }
      await batch.commit();
    }
    return written;
  } catch {
    return 0;
  }
}

export function needsRecentLoginForDeletion(): boolean {
  const user = auth.currentUser;
  if (!user?.metadata.lastSignInTime) return false;
  const lastSignInMs = Date.parse(user.metadata.lastSignInTime);
  if (!Number.isFinite(lastSignInMs)) return false;
  // Firebase requires recent login within ~5 minutes to delete an auth account
  return Date.now() - lastSignInMs > 4.5 * 60 * 1000;
}

export async function deleteAllUserData(uid: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || currentUser.uid !== uid) {
    throw new Error('You must be signed in to delete your data.');
  }

  for (const sub of USER_SUBCOLLECTIONS) {
    const subPath = `users/${uid}/${sub}`;
    try {
      const subQuery = query(
        collection(db, 'users', uid, sub),
        where('uid', '==', uid)
      );
      const snap = await getDocs(subQuery);
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((docSnap) => {
          batch.delete(docSnap.ref);
        });
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, subPath);
    }
  }

  const userPath = `users/${uid}`;
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, userPath);
  }

  try {
    await deleteUser(currentUser);
  } catch {
    // If Firebase Auth requires recent login before deleting the auth record,
    // still sign out cleanly after all Firestore data has been erased.
    await signOut(auth);
  }
}
