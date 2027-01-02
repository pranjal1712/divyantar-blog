import {auth} from './firebase.ts';

const BETA_SESSION_STORAGE_KEY = 'divyantar_beta_session_v1';

export interface StoredBetaSession {
  token: string;
  uid: string;
  phone: string;
  isAdmin: boolean;
  isGuide: boolean;
  createdAt: string;
}

export interface ActiveAuthUser {
  uid: string;
  phoneNumber: string | null;
  email: string | null;
  emailVerified: boolean;
  isBetaTokenSession: boolean;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
  getIdTokenResult: (forceRefresh?: boolean) => Promise<{claims: Record<string, unknown>}>;
}

type BetaSessionListener = (session: StoredBetaSession | null) => void;
const listeners = new Set<BetaSessionListener>();

let phoneExchangeInProgress = false;
const exchangeCompleteListeners = new Set<() => void>();

export function isPhoneExchangeInProgress(): boolean {
  return phoneExchangeInProgress;
}

export function setPhoneExchangeInProgress(active: boolean): void {
  const wasActive = phoneExchangeInProgress;
  phoneExchangeInProgress = active;
  if (wasActive && !active) {
    for (const listener of exchangeCompleteListeners) {
      try {
        listener();
      } catch {
        // ignore listener errors
      }
    }
  }
}

export function subscribePhoneExchangeComplete(listener: () => void): () => void {
  exchangeCompleteListeners.add(listener);
  return () => {
    exchangeCompleteListeners.delete(listener);
  };
}

export function getStoredBetaSession(): StoredBetaSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(BETA_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredBetaSession>;
    if (
      typeof parsed?.token === 'string' &&
      parsed.token.startsWith('beta.') &&
      typeof parsed.uid === 'string' &&
      parsed.uid.trim().length > 0 &&
      typeof parsed.phone === 'string' &&
      parsed.phone.trim().length > 0
    ) {
      return {
        token: parsed.token,
        uid: parsed.uid,
        phone: parsed.phone,
        isAdmin: parsed.isAdmin === true,
        isGuide: parsed.isGuide === true,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveStoredBetaSession(session: {
  token: string;
  uid: string;
  phone: string;
  isAdmin?: boolean;
  isGuide?: boolean;
}): StoredBetaSession {
  const full: StoredBetaSession = {
    token: session.token,
    uid: session.uid,
    phone: session.phone,
    isAdmin: session.isAdmin === true,
    isGuide: session.isGuide === true,
    createdAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(BETA_SESSION_STORAGE_KEY, JSON.stringify(full));
    } catch {
      // ignore storage quota errors
    }
  }
  for (const listener of listeners) {
    try {
      listener(full);
    } catch {
      // ignore listener errors
    }
  }
  return full;
}

export function clearStoredBetaSession(): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(BETA_SESSION_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  for (const listener of listeners) {
    try {
      listener(null);
    } catch {
      // ignore
    }
  }
}

export function subscribeBetaSession(listener: BetaSessionListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function buildBetaAuthUser(session: StoredBetaSession): ActiveAuthUser {
  return {
    uid: session.uid,
    phoneNumber: session.phone,
    email: null,
    emailVerified: false,
    isBetaTokenSession: true,
    getIdToken: async () => session.token,
    getIdTokenResult: async () => ({
      claims: {
        verified_phone: session.phone,
        auth_mode: 'fixed_code',
        ...(session.isAdmin ? {role: 'admin', admin: true} : {}),
        ...(session.isGuide ? {guide: true} : {}),
      },
    }),
  };
}

/**
 * Returns the active authenticated user.
 * Prefers real Firebase Auth when present, EXCEPT when a canonical phone-mapped beta session
 * exists for the same phone with a different UID (e.g. legacy ph_* account attached when IAM
 * customToken signing was unavailable) so client requests NEVER drift onto a duplicate UID.
 */
export function getActiveAuthUser(): ActiveAuthUser | null {
  const fbUser = auth.currentUser;
  const beta = getStoredBetaSession();
  if (fbUser) {
    if (
      beta &&
      fbUser.phoneNumber &&
      beta.phone === fbUser.phoneNumber &&
      beta.uid !== fbUser.uid
    ) {
      return buildBetaAuthUser(beta);
    }
    return {
      uid: fbUser.uid,
      phoneNumber: fbUser.phoneNumber,
      email: fbUser.email,
      emailVerified: fbUser.emailVerified,
      isBetaTokenSession: false,
      getIdToken: (forceRefresh?: boolean) => fbUser.getIdToken(forceRefresh),
      getIdTokenResult: async (forceRefresh?: boolean) => {
        const res = await fbUser.getIdTokenResult(forceRefresh);
        return {claims: res.claims as Record<string, unknown>};
      },
    };
  }
  return beta ? buildBetaAuthUser(beta) : null;
}
