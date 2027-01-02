import {readFileSync} from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {getApps, initializeApp, type App} from 'firebase-admin/app';
import {getAuth, type DecodedIdToken} from 'firebase-admin/auth';
import {getFirestore, type Firestore} from 'firebase-admin/firestore';
import {isBetaSessionToken, verifyBetaSessionToken} from './auth/betaSessionToken.ts';
import {LAUNCH_DEFAULTS} from './config/launchDefaults.ts';
import {
  getAuthMode,
  getConsoleAdminEmails,
  getConsoleAstrologerEmails,
  isPhoneInTestPhoneAllowlist,
} from './config/launchFlags.ts';
import {isTestEnvironment} from './safety/dataSafetyGuard.ts';
import {
  getInMemoryTestFirestore,
  resetInMemoryTestFirestore,
} from './testing/inMemoryFirestore.ts';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.resolve(__dirname, '../firebase-applet-config.json');
export const firebaseAppletConfig = JSON.parse(
  readFileSync(configPath, 'utf8')
) as FirebaseAppletConfig;

export const DEFAULT_FIRESTORE_DATABASE_ID = LAUNCH_DEFAULTS.FIRESTORE_DATABASE_ID;
export const DEFAULT_LEGACY_FIRESTORE_DATABASE_ID =
  firebaseAppletConfig.firestoreDatabaseId || LAUNCH_DEFAULTS.LEGACY_FIRESTORE_DATABASE_ID;

const ADMIN_EMAIL = 'ankit.iitv@gmail.com';
const EMULATOR_TEST_PROJECT_ID = 'demo-divtara-test';

let adminApp: App | null = null;
let adminDb: Firestore | null = null;
let adminDbDatabaseId: string | null = null;
let legacyAdminDb: Firestore | null = null;
let legacyAdminDbDatabaseId: string | null = null;
let emulatorTestApp: App | null = null;
let emulatorTestDb: Firestore | null = null;

// Dev-only in-memory admin elevation set when preview SA lacks Firebase Auth IAM
const devElevatedAdminUids = new Set<string>();

export function getFirestoreDatabaseId(): string {
  const configured = process.env.FIRESTORE_DATABASE_ID?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_FIRESTORE_DATABASE_ID;
}

export function getLegacyFirestoreDatabaseId(): string {
  const configured = process.env.LEGACY_FIRESTORE_DATABASE_ID?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_LEGACY_FIRESTORE_DATABASE_ID;
}

export function getAdminApp(): App {
  if (!adminApp) {
    const existing = getApps();
    adminApp =
      existing.length > 0
        ? existing[0]
        : initializeApp({
            projectId: firebaseAppletConfig.projectId,
          });
  }
  return adminApp;
}

export function getActiveFirestoreTarget(): {
  projectId: string;
  databaseId: string;
  mode: 'isolated_memory' | 'emulator' | 'live';
} {
  if (isTestEnvironment()) {
    if (process.env.FIRESTORE_EMULATOR_HOST?.trim()) {
      return {
        projectId: EMULATOR_TEST_PROJECT_ID,
        databaseId: '(default)',
        mode: 'emulator',
      };
    }
    return {
      projectId: EMULATOR_TEST_PROJECT_ID,
      databaseId: 'isolated-test-memory',
      mode: 'isolated_memory',
    };
  }
  return {
    projectId: firebaseAppletConfig.projectId,
    databaseId: getFirestoreDatabaseId(),
    mode: 'live',
  };
}

export function isUsingIsolatedTestDb(): boolean {
  return getActiveFirestoreTarget().mode !== 'live';
}

export function resetIsolatedTestDbForTest(): void {
  if (isTestEnvironment()) {
    resetInMemoryTestFirestore();
  }
}

export function getAdminDb(): Firestore {
  // CRITICAL DATA SAFETY: Automated tests must NEVER connect to the live Firestore DB.
  if (isTestEnvironment()) {
    if (process.env.FIRESTORE_EMULATOR_HOST?.trim()) {
      if (!emulatorTestDb) {
        if (!emulatorTestApp) {
          const existingTest = getApps().find((a) => a.name === 'divtara-emulator-test');
          emulatorTestApp =
            existingTest ??
            initializeApp({projectId: EMULATOR_TEST_PROJECT_ID}, 'divtara-emulator-test');
        }
        emulatorTestDb = getFirestore(emulatorTestApp);
      }
      return emulatorTestDb;
    }
    return getInMemoryTestFirestore();
  }

  const targetDatabaseId = getFirestoreDatabaseId();
  if (!adminDb || adminDbDatabaseId !== targetDatabaseId) {
    const app = getAdminApp();
    adminDb =
      targetDatabaseId && targetDatabaseId !== '(default)'
        ? getFirestore(app, targetDatabaseId)
        : getFirestore(app);
    adminDbDatabaseId = targetDatabaseId;
  }
  return adminDb;
}

/**
 * Read-only handle to the legacy free-tier Firestore database, used strictly by
 * the one-time background migration into `divyantar-prod`. Returns null in test
 * environments or when legacy and active database IDs are identical.
 */
export function getLegacyAdminDb(): Firestore | null {
  if (isTestEnvironment()) {
    return null;
  }
  const legacyId = getLegacyFirestoreDatabaseId();
  const activeId = getFirestoreDatabaseId();
  if (!legacyId || legacyId === activeId) {
    return null;
  }
  if (!legacyAdminDb || legacyAdminDbDatabaseId !== legacyId) {
    const app = getAdminApp();
    legacyAdminDb =
      legacyId !== '(default)' ? getFirestore(app, legacyId) : getFirestore(app);
    legacyAdminDbDatabaseId = legacyId;
  }
  return legacyAdminDb;
}

export async function verifyBearerToken(
  authHeader: string | undefined
): Promise<DecodedIdToken | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;
  if (isBetaSessionToken(token)) {
    const verified = verifyBetaSessionToken(token);
    if (!verified) return null;
    if (getAuthMode() === 'sms') {
      const tokenAuthMode = (verified as Record<string, unknown>).auth_mode;
      if (tokenAuthMode === 'firebase_sms' || tokenAuthMode === 'msg91_sms') {
        return verified;
      }
      if (
        tokenAuthMode === 'fixed_code' &&
        isPhoneInTestPhoneAllowlist(
          typeof verified.phone_number === 'string' ? verified.phone_number : null
        )
      ) {
        return verified;
      }
      return null;
    }
    return verified;
  }
  try {
    return await getAuth(getAdminApp()).verifyIdToken(token);
  } catch {
    return null;
  }
}

export function normalizeE164Phone(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\s\-()]/g, '');
  if (!cleaned) return null;
  if (/^\+[0-9]{7,19}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^[6-9][0-9]{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  if (/^0[6-9][0-9]{9}$/.test(cleaned)) {
    return `+91${cleaned.slice(1)}`;
  }
  if (/^91[6-9][0-9]{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  return null;
}

/**
 * Parses env ADMIN_PHONES (comma-separated E.164 phone numbers, e.g. "+919876543210,+919811112222").
 * Strictly server-side — never expose this list to browser clients.
 */
export function getAdminPhones(raw: string | undefined = process.env.ADMIN_PHONES): Set<string> {
  const set = new Set<string>();
  if (!raw || !raw.trim()) return set;
  for (const part of raw.split(/[,;\n]+/)) {
    const normalized = normalizeE164Phone(part);
    if (normalized) {
      set.add(normalized);
    }
  }
  return set;
}

export function isPhoneInAdminPhones(
  phone: string | null | undefined,
  rawAdminPhones: string | undefined = process.env.ADMIN_PHONES
): boolean {
  const normalized = normalizeE164Phone(phone);
  if (!normalized) return false;
  return getAdminPhones(rawAdminPhones).has(normalized);
}

export function markDevAdminUid(uid: string): void {
  if (isDevEnvironment()) {
    devElevatedAdminUids.add(uid);
  }
}

export function getDecodedTokenPhone(decoded: DecodedIdToken | null): string | null {
  if (!decoded) return null;
  if (typeof decoded.phone_number === 'string' && decoded.phone_number.trim()) {
    return normalizeE164Phone(decoded.phone_number);
  }
  const claimPhone = (decoded as Record<string, unknown>).verified_phone;
  if (typeof claimPhone === 'string' && claimPhone.trim()) {
    return normalizeE164Phone(claimPhone);
  }
  return null;
}

export function isAdminToken(
  decoded: DecodedIdToken | null,
  rawAdminPhones: string | undefined = process.env.ADMIN_PHONES
): boolean {
  if (!decoded) return false;
  if (decoded.role === 'admin' || decoded.role === 'owner' || decoded.admin === true) {
    return true;
  }
  const normalizedEmail =
    typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
  if (
    normalizedEmail &&
    decoded.email_verified === true &&
    (normalizedEmail === ADMIN_EMAIL || getConsoleAdminEmails().includes(normalizedEmail))
  ) {
    return true;
  }
  const tokenPhone = getDecodedTokenPhone(decoded);
  if (tokenPhone && isPhoneInAdminPhones(tokenPhone, rawAdminPhones)) {
    return true;
  }
  if (isDevEnvironment() && devElevatedAdminUids.has(decoded.uid)) {
    return true;
  }
  return false;
}

export function isGuideToken(decoded: DecodedIdToken | null): boolean {
  if (!decoded) return false;
  if (decoded.role === 'guide' || decoded.role === 'astrologer' || decoded.guide === true) {
    return true;
  }
  const normalizedEmail =
    typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
  if (
    normalizedEmail &&
    decoded.email_verified === true &&
    getConsoleAstrologerEmails().includes(normalizedEmail)
  ) {
    return true;
  }
  return false;
}

export function isGuideOrAdminToken(
  decoded: DecodedIdToken | null,
  rawAdminPhones: string | undefined = process.env.ADMIN_PHONES
): boolean {
  return isAdminToken(decoded, rawAdminPhones) || isGuideToken(decoded);
}

export interface AdminRoleSyncResult {
  matchedAdminPhone: boolean;
  role: 'admin' | 'guide' | 'user';
  isAdmin: boolean;
  isGuide: boolean;
  claimsUpdated: boolean;
  firestoreUpdated: boolean;
  refreshTokenRequired: boolean;
}

async function lookupFirestoreRoleForToken(
  decoded: DecodedIdToken,
  tokenPhone: string | null
): Promise<'admin' | 'guide' | null> {
  try {
    const db = getAdminDb();
    const email =
      typeof decoded.email === 'string' && decoded.email_verified === true
        ? decoded.email.trim().toLowerCase()
        : '';

    const adminsSnap = await db.collection('admins').get();
    for (const doc of adminsSnap.docs) {
      const data = (doc.data() ?? {}) as Record<string, unknown>;
      const docEmail = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
      const docPhone = typeof data.phone === 'string' ? normalizeE164Phone(data.phone) : null;
      const matched =
        (email && (docEmail === email || doc.id.toLowerCase() === email)) ||
        (tokenPhone && docPhone === tokenPhone) ||
        doc.id === decoded.uid ||
        data.uid === decoded.uid;
      if (matched) {
        const rawRole = typeof data.role === 'string' ? data.role.trim().toLowerCase() : '';
        if (rawRole === 'astrologer' || rawRole === 'guide') {
          return 'guide';
        }
        return 'admin';
      }
    }

    const guidesSnap = await db.collection('guides').get();
    for (const doc of guidesSnap.docs) {
      const data = (doc.data() ?? {}) as Record<string, unknown>;
      const docPhone = typeof data.phone === 'string' ? normalizeE164Phone(data.phone) : null;
      if (doc.id === decoded.uid || data.uid === decoded.uid || (tokenPhone && docPhone === tokenPhone)) {
        return 'guide';
      }
    }
  } catch {
    // Non-fatal fallback when Firestore is unavailable
  }
  return null;
}

/**
 * When a signed-in user's verified Firebase phone_number (or verified_phone custom claim)
 * is listed in env ADMIN_PHONES, automatically grants admin + guide custom claims
 * and writes admins/{uid} + guides/{uid}. Also resolves allowlisted admin/astrologer
 * emails and existing Firestore admins/guides docs and syncs custom claims when needed.
 */
export async function grantAdminRoleIfAllowed(
  decoded: DecodedIdToken,
  options?: {
    adminPhonesRaw?: string;
    setClaimsFn?: (uid: string, claims: Record<string, unknown>) => Promise<void>;
    writeRoleDocsFn?: (uid: string, phone: string) => Promise<void>;
  }
): Promise<AdminRoleSyncResult> {
  const adminPhonesRaw =
    options && 'adminPhonesRaw' in options ? options.adminPhonesRaw : process.env.ADMIN_PHONES;
  const tokenPhone = getDecodedTokenPhone(decoded);
  const matchedAdminPhone = Boolean(tokenPhone && isPhoneInAdminPhones(tokenPhone, adminPhonesRaw));

  if (!matchedAdminPhone) {
    let isAdmin = isAdminToken(decoded, adminPhonesRaw);
    let isGuide = isGuideOrAdminToken(decoded, adminPhonesRaw);
    if (!isAdmin && !isGuide && !options?.writeRoleDocsFn) {
      const fsRole = await lookupFirestoreRoleForToken(decoded, tokenPhone);
      if (fsRole === 'admin') {
        isAdmin = true;
        isGuide = true;
      } else if (fsRole === 'guide') {
        isGuide = true;
      }
    }

    let claimsUpdated = false;
    const needsAdminClaimSync =
      isAdmin && !(decoded.role === 'admin' && decoded.admin === true && decoded.guide === true);
    const needsGuideClaimSync =
      !isAdmin && isGuide && !(decoded.role === 'guide' && decoded.guide === true);
    if ((needsAdminClaimSync || needsGuideClaimSync) && !options?.writeRoleDocsFn) {
      const targetClaims = isAdmin
        ? {role: 'admin', admin: true, guide: true}
        : {role: 'guide', guide: true};
      try {
        if (options?.setClaimsFn) {
          await options.setClaimsFn(decoded.uid, targetClaims);
          claimsUpdated = true;
        } else if (!isTestEnvironment()) {
          const authClient = getAuth(getAdminApp());
          const userRecord = await authClient.getUser(decoded.uid);
          const existingClaims = (userRecord.customClaims ?? {}) as Record<string, unknown>;
          await authClient.setCustomUserClaims(decoded.uid, {
            ...existingClaims,
            ...targetClaims,
          });
          claimsUpdated = true;
        }
      } catch {
        // Non-fatal when preview/Cloud Run SA lacks Auth IAM
      }
    }

    return {
      matchedAdminPhone: false,
      role: isAdmin ? 'admin' : isGuide ? 'guide' : 'user',
      isAdmin,
      isGuide,
      claimsUpdated,
      firestoreUpdated: false,
      refreshTokenRequired: claimsUpdated,
    };
  }

  const alreadyHasClaims =
    decoded.role === 'admin' && decoded.admin === true && decoded.guide === true;

  let claimsUpdated = false;
  if (!alreadyHasClaims) {
    try {
      if (options?.setClaimsFn) {
        await options.setClaimsFn(decoded.uid, {role: 'admin', admin: true, guide: true});
      } else {
        const authClient = getAuth(getAdminApp());
        const userRecord = await authClient.getUser(decoded.uid);
        const existingClaims = (userRecord.customClaims ?? {}) as Record<string, unknown>;
        await authClient.setCustomUserClaims(decoded.uid, {
          ...existingClaims,
          role: 'admin',
          admin: true,
          guide: true,
        });
      }
      claimsUpdated = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[Divyantar Auth] Could not set custom claims for ADMIN_PHONES user ${decoded.uid}: ${msg}`);
    }
  }

  let firestoreUpdated = false;
  try {
    const normalizedPhone = tokenPhone ?? '';
    if (options?.writeRoleDocsFn) {
      await options.writeRoleDocsFn(decoded.uid, normalizedPhone);
    } else {
      const db = getAdminDb();
      const nowIso = new Date().toISOString();
      await Promise.all([
        db.collection('admins').doc(decoded.uid).set(
          {
            uid: decoded.uid,
            phone: normalizedPhone,
            role: 'owner',
            grantedVia: 'ADMIN_PHONES',
            updatedAt: nowIso,
          },
          {merge: true}
        ),
        db.collection('guides').doc(decoded.uid).set(
          {
            uid: decoded.uid,
            phone: normalizedPhone,
            grantedVia: 'ADMIN_PHONES',
            updatedAt: nowIso,
          },
          {merge: true}
        ),
      ]);
    }
    firestoreUpdated = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[Divyantar Auth] Could not write admins/guides docs for ${decoded.uid}: ${msg}`);
  }

  return {
    matchedAdminPhone: true,
    role: 'admin',
    isAdmin: true,
    isGuide: true,
    claimsUpdated,
    firestoreUpdated,
    refreshTokenRequired: claimsUpdated,
  };
}

export function isDevEnvironment(): boolean {
  return process.env.NODE_ENV !== 'production';
}
