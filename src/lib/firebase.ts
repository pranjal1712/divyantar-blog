import {getApps, initializeApp} from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  indexedDBLocalPersistence,
  setPersistence,
  signInWithCustomToken,
} from 'firebase/auth';
import {doc, getDocFromServer, getFirestore} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  parseAllowedAuthDomains,
  resolveFirebaseAuthDomain,
} from '../../config/authDomains.ts';

const viteEnv =
  typeof import.meta !== 'undefined' && (import.meta as unknown as {env?: Record<string, string | undefined>}).env
    ? (import.meta as unknown as {env: Record<string, string | undefined>}).env
    : {};

export const ALLOWED_FIREBASE_AUTH_DOMAINS = parseAllowedAuthDomains(
  viteEnv.VITE_FIREBASE_AUTH_ALLOWED_DOMAINS,
  firebaseConfig.authDomain
);

export const EFFECTIVE_FIREBASE_AUTH_DOMAIN = resolveFirebaseAuthDomain({
  defaultAuthDomain: firebaseConfig.authDomain,
  explicitAuthDomain: viteEnv.VITE_FIREBASE_AUTH_DOMAIN,
  allowedDomainsRaw: viteEnv.VITE_FIREBASE_AUTH_ALLOWED_DOMAINS,
  currentHostname: typeof window !== 'undefined' ? window.location.hostname : '',
});

const effectiveFirebaseConfig = {
  ...firebaseConfig,
  authDomain: EFFECTIVE_FIREBASE_AUTH_DOMAIN,
};

export const app =
  getApps().find((a) => a.name === '[DEFAULT]') ?? initializeApp(effectiveFirebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Isolated Firebase App + Auth instance for /console staff Google sign-in.
// Keeps /console completely separate from the main app's Phone + OTP auth session.
export const CONSOLE_FIREBASE_APP_NAME = 'divyantar-console';
export const consoleApp =
  getApps().find((a) => a.name === CONSOLE_FIREBASE_APP_NAME) ??
  initializeApp(effectiveFirebaseConfig, CONSOLE_FIREBASE_APP_NAME);
export const consoleAuth = getAuth(consoleApp);

export {signInWithCustomToken};

let authPersistencePromise: Promise<void> | null = null;
let consoleAuthPersistencePromise: Promise<void> | null = null;

/**
 * Ensures Firebase Auth persists the signed-in session across reloads
 * (including static-code custom token login inside preview iframes).
 */
export function ensureAuthPersistence(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.resolve();
  }
  if (!authPersistencePromise) {
    authPersistencePromise = setPersistence(auth, browserLocalPersistence)
      .catch(() => setPersistence(auth, indexedDBLocalPersistence))
      .catch(() => setPersistence(auth, browserSessionPersistence))
      .catch(() => {
        // Fallback to default SDK persistence if storage is restricted
      });
  }
  return authPersistencePromise;
}

export function ensureConsoleAuthPersistence(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.resolve();
  }
  if (!consoleAuthPersistencePromise) {
    consoleAuthPersistencePromise = setPersistence(consoleAuth, browserLocalPersistence)
      .catch(() => setPersistence(consoleAuth, indexedDBLocalPersistence))
      .catch(() => setPersistence(consoleAuth, browserSessionPersistence))
      .catch(() => {
        // Fallback to default SDK persistence if storage is restricted
      });
  }
  return consoleAuthPersistencePromise;
}

// Kick off persistence setup immediately on module load
void ensureAuthPersistence();
void ensureConsoleAuthPersistence();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.warn('Firestore client is currently offline; server API endpoints remain active.');
    }
    // Permission errors on the probe path are expected under default-deny rules.
  }
}

