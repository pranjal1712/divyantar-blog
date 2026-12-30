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
  getIdTokenResult: () => Promise<{claims: Record<string, unknown>}>;
}

type BetaSessionListener = (session: StoredBetaSession | null) => void;
const listeners = new Set<BetaSessionListener>();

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
 * Returns the active authenticated user — preferring real Firebase Auth when present,
 * and seamlessly falling back to the persisted HMAC-signed beta session token across reloads.
 */
export function getActiveAuthUser(): ActiveAuthUser | null {
  const fbUser = auth.currentUser;
  if (fbUser) {
    return {
      uid: fbUser.uid,
      phoneNumber: fbUser.phoneNumber,
      email: fbUser.email,
      emailVerified: fbUser.emailVerified,
      isBetaTokenSession: false,
      getIdToken: (forceRefresh?: boolean) => fbUser.getIdToken(forceRefresh),
      getIdTokenResult: async () => {
        const res = await fbUser.getIdTokenResult();
        return {claims: res.claims as Record<string, unknown>};
      },
    };
  }
  const beta = getStoredBetaSession();
  return beta ? buildBetaAuthUser(beta) : null;
}
