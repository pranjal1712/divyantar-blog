import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  GoogleAuthProvider,
  RecaptchaVerifier,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPhoneNumber,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import {api} from '../../lib/api';
import {
  buildBetaAuthUser,
  clearStoredBetaSession,
  getActiveAuthUser,
  getStoredBetaSession,
  saveStoredBetaSession,
  subscribeBetaSession,
  type ActiveAuthUser,
} from '../../lib/betaSession';
import {
  ALLOWED_FIREBASE_AUTH_DOMAINS,
  consoleAuth,
  ensureConsoleAuthPersistence,
  signInWithCustomToken,
} from '../../lib/firebase';
import {isPreviewDevEnvironment} from '../../lib/previewEnv';
import {COUNTRY_DIAL_CODES, normalizePhoneNumber} from '../../lib/validation';
import type {ConsoleRole} from '../../types/consoleData';

const ALLOWLISTED_ADMIN_EMAILS = new Set([
  'ankit.iitv@gmail.com',
  'sharma.akanksha2626@gmail.com',
]);

const ALLOWLISTED_ASTROLOGER_EMAILS = new Set(['thinkastro21@gmail.com']);

const RESEND_COOLDOWN_SECONDS = 30;
const OTP_LENGTH = 6;

const DIAL_CODE_TO_ISO: Record<string, string[]> = {
  '+91': ['IN'],
  '+971': ['AE'],
  '+1': ['US', 'CA'],
  '+44': ['GB', 'UK'],
  '+65': ['SG'],
  '+61': ['AU'],
  '+966': ['SA'],
  '+974': ['QA'],
  '+977': ['NP'],
  '+49': ['DE'],
};

declare global {
  interface Window {
    grecaptcha?: {
      reset: (widgetId?: number) => void;
    };
  }
}

export function maskConsolePhone(phone: string | null | undefined): string {
  const raw = String(phone ?? '').trim();
  if (!raw) return 'this number';
  const cleaned = raw.replace(/\s+/g, '');
  if (cleaned.startsWith('+') && cleaned.length >= 8) {
    const ccLen = cleaned.startsWith('+91') ? 3 : cleaned.startsWith('+1') ? 2 : 3;
    const prefix = cleaned.slice(0, ccLen);
    const last4 = cleaned.slice(-4);
    return `${prefix} ••••••${last4}`;
  }
  if (cleaned.length >= 6) {
    return `${'•'.repeat(Math.max(4, cleaned.length - 4))}${cleaned.slice(-4)}`;
  }
  return '••••';
}

export function extractConsoleAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as {code?: unknown}).code || '')
      : '';
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as {message?: unknown}).message || '')
        : String(error ?? '');

  switch (code) {
    case 'auth/invalid-phone-number':
    case 'auth/missing-phone-number':
      return 'Please enter a valid mobile number (for example 9876543210 or +919876543210).';
    case 'auth/too-many-requests':
    case 'rate_limited':
      return message || 'Too many attempts right now. Please wait a few minutes and try again.';
    case 'auth/invalid-verification-code':
    case 'invalid_code':
      return 'That 6-digit OTP did not match. Please check and try again.';
    case 'auth/code-expired':
      return 'That OTP expired. Request a new code and try again.';
    case 'auth/captcha-check-failed':
    case 'auth/invalid-app-credential':
      return 'Security verification could not complete. Please try again.';
    case 'auth/unauthorized-domain':
      return `This domain is not listed under Firebase Authorized Domains (expected: ${ALLOWED_FIREBASE_AUTH_DOMAINS.filter((d) => d !== 'localhost' && d !== '127.0.0.1').join(', ')}).`;
    case 'auth/operation-not-allowed':
      return 'Phone sign-in is not enabled for this region in Firebase Authentication.';
    case 'auth/network-request-failed':
      return 'Network error while reaching Firebase. Check your connection and try again.';
    case 'auth/popup-closed-by-user':
      return '';
    default:
      return message || 'Could not complete sign-in right now. Please try again.';
  }
}

export function isMobileBrowser(userAgent?: string): boolean {
  const ua =
    userAgent !== undefined
      ? userAgent
      : typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
        ? navigator.userAgent
        : '';
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i.test(ua);
}

export interface GoogleSignInRuntimeDeps {
  ensurePersistence?: () => Promise<void>;
  isMobile?: () => boolean;
  popupFn?: (provider: GoogleAuthProvider) => Promise<unknown>;
  redirectFn?: (provider: GoogleAuthProvider) => Promise<void>;
}

/**
 * Primary Firebase Google sign-in helper for /console and /admin.
 * Uses popup on desktop (COOP same-origin-allow-popups) and falls back to
 * redirect on mobile browsers or whenever popups are blocked/unsupported.
 */
export async function startGoogleConsoleSignIn(
  deps?: GoogleSignInRuntimeDeps
): Promise<'popup' | 'redirect'> {
  const ensurePersistence = deps?.ensurePersistence ?? ensureConsoleAuthPersistence;
  const mobile = deps?.isMobile ? deps.isMobile() : isMobileBrowser();
  const popupFn =
    deps?.popupFn ?? ((provider: GoogleAuthProvider) => signInWithPopup(consoleAuth, provider));
  const redirectFn =
    deps?.redirectFn ??
    ((provider: GoogleAuthProvider) => signInWithRedirect(consoleAuth, provider));

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({prompt: 'select_account'});

  await ensurePersistence();

  if (mobile) {
    await redirectFn(provider);
    return 'redirect';
  }

  try {
    await popupFn(provider);
    return 'popup';
  } catch (err) {
    const code = (err as {code?: string})?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/cancelled-popup-request'
    ) {
      await redirectFn(provider);
      return 'redirect';
    }
    throw err;
  }
}

export interface ConsoleAuthRuntime {
  ensurePersistence: () => Promise<void>;
  resolveRedirectResult?: () => Promise<void>;
  subscribeAuth: (cb: (user: ActiveAuthUser | null, rawFirebaseUser: User | null) => void) => () => void;
  getCurrentUser: () => ActiveAuthUser | null;
  syncAuthRole: (token: string) => Promise<{
    isAdmin: boolean;
    isGuide: boolean;
    role?: string;
    refreshTokenRequired?: boolean;
  }>;
  fetchConsoleMe: (token: string) => Promise<{
    ok: boolean;
    status: number;
    role?: ConsoleRole;
    email?: string;
  }>;
  signOutUser: () => Promise<void>;
  isDevPreview: () => boolean;
}

const defaultConsoleAuthRuntime: ConsoleAuthRuntime = {
  ensurePersistence: () => ensureConsoleAuthPersistence(),
  resolveRedirectResult: async () => {
    try {
      await getRedirectResult(consoleAuth);
    } catch {
      // Non-fatal: user may have closed redirect or not come from redirect flow
    }
  },
  subscribeAuth: (cb) => {
    let active = true;
    const unsubFb = onAuthStateChanged(
      consoleAuth,
      (fbUser) => {
        if (!active) return;
        if (fbUser) {
          cb(getActiveAuthUser(), fbUser);
          return;
        }
        const beta = getStoredBetaSession();
        cb(beta ? buildBetaAuthUser(beta) : null, null);
      },
      () => {
        if (!active) return;
        const beta = getStoredBetaSession();
        cb(beta ? buildBetaAuthUser(beta) : null, null);
      }
    );

    const unsubBeta = subscribeBetaSession((session) => {
      if (!active) return;
      if (consoleAuth.currentUser) return;
      cb(session ? buildBetaAuthUser(session) : null, null);
    });

    return () => {
      active = false;
      unsubFb();
      unsubBeta();
    };
  },
  getCurrentUser: () => getActiveAuthUser(),
  syncAuthRole: (token) => api.syncAuthRole(token),
  fetchConsoleMe: async (token) => {
    const res = await fetch('/api/console/data/me', {
      headers: {Authorization: `Bearer ${token}`},
    });
    if (!res.ok) {
      return {ok: false, status: res.status};
    }
    const data = (await res.json()) as {role?: ConsoleRole; email?: string};
    return {ok: true, status: res.status, role: data.role, email: data.email};
  },
  signOutUser: async () => {
    const current = getActiveAuthUser();
    if (current) {
      try {
        const token = await current.getIdToken();
        await api.signOutCleanup(token);
      } catch {
        // Non-blocking cache cleanup
      }
    }
    await signOut(consoleAuth).catch(() => {});
    clearStoredBetaSession();
  },
  isDevPreview: () => isPreviewDevEnvironment(),
};

export interface ConsoleAuthState {
  /** Real Firebase User when present (for callers expecting firebase/auth User). */
  user: User | null;
  /** Unified active user (real Firebase User or persisted beta/OTP session). */
  activeUser: ActiveAuthUser | null;
  /** True ONLY after Firebase Auth persistence + onAuthStateChanged + role verification complete. */
  authReady: boolean;
  /** True when signed-in user holds a verified guide/astrologer/analyst/admin/owner role. */
  hasRole: boolean;
  /** True when hasRole is true or running in local preview mode. */
  canAccess: boolean;
  /** Resolved console role when known. */
  consoleRole: ConsoleRole | 'admin' | 'guide' | null;
  /** Masked phone number for signed-in user (if available). */
  maskedPhone: string | null;
  /** Signed-in email (if available). */
  signedInEmail: string | null;
  /** True when running in preview/dev host mode. */
  isDev: boolean;
  /** Re-runs grantAdminRoleIfAllowed + token refresh + /api/console/data/me check. */
  recheckRole: () => Promise<boolean>;
  /** Signs out of Firebase Auth + clears beta session so another number can sign in. */
  signOutAndReset: () => Promise<void>;
  /** Returns a fresh Bearer token from the active user (Firebase or beta session). */
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
}

function hasRoleInClaims(
  claims: Record<string, unknown>,
  email: string | null,
  emailVerified: boolean,
  adminOnly: boolean
): {authorized: boolean; role: ConsoleRole | 'admin' | 'guide' | null} {
  const normalizedEmail = (email ?? '').trim().toLowerCase();
  const isAllowlistedAdminEmail = emailVerified && ALLOWLISTED_ADMIN_EMAILS.has(normalizedEmail);
  const isClaimAdmin =
    claims.role === 'admin' ||
    claims.role === 'owner' ||
    claims.admin === true ||
    isAllowlistedAdminEmail;
  if (isClaimAdmin) {
    return {
      authorized: true,
      role: claims.role === 'owner' || isAllowlistedAdminEmail ? 'owner' : 'admin',
    };
  }
  if (adminOnly) {
    return {authorized: false, role: null};
  }
  const isAllowlistedAstrologerEmail =
    emailVerified && ALLOWLISTED_ASTROLOGER_EMAILS.has(normalizedEmail);
  const isClaimGuide =
    claims.role === 'guide' ||
    claims.role === 'astrologer' ||
    claims.guide === true ||
    isAllowlistedAstrologerEmail;
  if (isClaimGuide) {
    return {
      authorized: true,
      role: claims.role === 'astrologer' || isAllowlistedAstrologerEmail ? 'astrologer' : 'guide',
    };
  }
  if (claims.role === 'analyst') {
    return {authorized: true, role: 'analyst'};
  }
  return {authorized: false, role: null};
}

export async function resolveConsoleRoleForUser(
  activeUser: ActiveAuthUser | null,
  runtime: Pick<ConsoleAuthRuntime, 'syncAuthRole' | 'fetchConsoleMe'> = defaultConsoleAuthRuntime,
  options?: {adminOnly?: boolean}
): Promise<{
  authorized: boolean;
  role: ConsoleRole | 'admin' | 'guide' | null;
}> {
  if (!activeUser) {
    return {authorized: false, role: null};
  }
  const adminOnly = options?.adminOnly === true;

  try {
    let token = await activeUser.getIdToken();
    let tokenRes = await activeUser.getIdTokenResult();
    let claims = (tokenRes?.claims ?? {}) as Record<string, unknown>;

    // 1. Always invoke /api/auth/sync-role so grantAdminRoleIfAllowed runs on the server
    //    (grants custom claims + admins/guides docs for ADMIN_PHONES & allowlisted staff).
    let syncResult: {
      isAdmin: boolean;
      isGuide: boolean;
      role?: string;
      refreshTokenRequired?: boolean;
    } | null = null;
    try {
      syncResult = await runtime.syncAuthRole(token);
      if (syncResult?.refreshTokenRequired && !activeUser.isBetaTokenSession) {
        token = await activeUser.getIdToken(true);
        tokenRes = await activeUser.getIdTokenResult(true);
        claims = (tokenRes?.claims ?? {}) as Record<string, unknown>;
      }
    } catch {
      // Non-fatal; continue verifying via /api/console/data/me and token claims
    }

    // 2. Check /api/console/data/me with the (possibly freshly refreshed) Bearer token
    try {
      const me = await runtime.fetchConsoleMe(token);
      if (me.ok && me.role) {
        if (!adminOnly || me.role === 'owner') {
          return {authorized: true, role: me.role};
        }
      }
    } catch {
      // Network or offline fallback to claims/sync
    }

    // 3. Check freshly-synced claims + syncAuthRole result
    const claimCheck = hasRoleInClaims(
      claims,
      activeUser.email,
      activeUser.emailVerified,
      adminOnly
    );
    if (claimCheck.authorized) {
      return claimCheck;
    }

    if (syncResult) {
      if (syncResult.isAdmin) {
        return {authorized: true, role: 'admin'};
      }
      if (!adminOnly && syncResult.isGuide) {
        return {authorized: true, role: 'guide'};
      }
    }

    return {authorized: false, role: null};
  } catch {
    return {authorized: false, role: null};
  }
}

export function useConsoleAuth(options?: {
  runtime?: ConsoleAuthRuntime;
  adminOnly?: boolean;
}): ConsoleAuthState {
  const runtime = options?.runtime ?? defaultConsoleAuthRuntime;
  const adminOnly = options?.adminOnly === true;

  const [user, setUser] = useState<User | null>(null);
  const [activeUser, setActiveUser] = useState<ActiveAuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [hasRole, setHasRole] = useState(false);
  const [consoleRole, setConsoleRole] = useState<ConsoleRole | 'admin' | 'guide' | null>(null);
  const checkSeqRef = useRef(0);
  const isDev = runtime.isDevPreview();

  const evaluateUser = useCallback(
    async (nextActive: ActiveAuthUser | null, nextFbUser: User | null): Promise<boolean> => {
      const seq = ++checkSeqRef.current;
      setUser(nextFbUser);
      setActiveUser(nextActive);
      if (!nextActive) {
        if (seq === checkSeqRef.current) {
          setHasRole(false);
          setConsoleRole(null);
          setAuthReady(true);
        }
        return false;
      }

      const result = await resolveConsoleRoleForUser(nextActive, runtime, {adminOnly});
      if (seq === checkSeqRef.current) {
        setHasRole(result.authorized);
        setConsoleRole(result.role);
        setAuthReady(true);
      }
      return result.authorized;
    },
    [runtime, adminOnly]
  );

  useEffect(() => {
    let mounted = true;
    let unsubscribe: (() => void) | null = null;

    void runtime
      .ensurePersistence()
      .catch(() => {})
      .then(() => runtime.resolveRedirectResult?.().catch(() => {}))
      .then(() => {
        if (!mounted) return;
        unsubscribe = runtime.subscribeAuth((nextActive, nextFbUser) => {
          if (!mounted) return;
          void evaluateUser(nextActive, nextFbUser);
        });
      });

    return () => {
      mounted = false;
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, [runtime, evaluateUser]);

  const recheckRole = useCallback(async (): Promise<boolean> => {
    const current = runtime.getCurrentUser();
    const rawFb = consoleAuth.currentUser;
    return evaluateUser(current, rawFb);
  }, [runtime, evaluateUser]);

  const signOutAndReset = useCallback(async (): Promise<void> => {
    checkSeqRef.current += 1;
    await runtime.signOutUser();
    setUser(null);
    setActiveUser(null);
    setHasRole(false);
    setConsoleRole(null);
    setAuthReady(true);
  }, [runtime]);

  const getIdToken = useCallback(
    async (forceRefresh?: boolean): Promise<string | null> => {
      if (activeUser) {
        return activeUser.getIdToken(forceRefresh);
      }
      const current = runtime.getCurrentUser();
      return current ? current.getIdToken(forceRefresh) : null;
    },
    [activeUser, runtime]
  );

  const rawPhone =
    activeUser?.phoneNumber ??
    (user?.phoneNumber ?? null);
  const maskedPhone = rawPhone ? maskConsolePhone(rawPhone) : null;
  const signedInEmail = activeUser?.email ?? user?.email ?? null;

  return {
    user,
    activeUser,
    authReady,
    hasRole,
    canAccess: hasRole || isDev,
    consoleRole,
    maskedPhone,
    signedInEmail,
    isDev,
    recheckRole,
    signOutAndReset,
    getIdToken,
  };
}

export interface ConsolePhoneSignInCardProps {
  onSignedIn: () => Promise<void> | void;
  title?: string;
  subtitle?: string;
  theme?: 'light' | 'dark';
  allowGoogleSignIn?: boolean;
  onGoogleSignIn?: () => Promise<void>;
  googleSigningIn?: boolean;
  externalError?: string | null;
  defaultShowPhoneForm?: boolean;
}

export const ConsoleSignInCard: React.FC<ConsolePhoneSignInCardProps> = ({
  onSignedIn,
  title = 'Sign in to Divyantar Console',
  subtitle = 'Use your authorized Google account (admin or astrologer) to open the operations console.',
  theme = 'light',
  allowGoogleSignIn = true,
  onGoogleSignIn,
  googleSigningIn = false,
  externalError = null,
  defaultShowPhoneForm = false,
}) => {
  const [showPhoneForm, setShowPhoneForm] = useState(defaultShowPhoneForm || !allowGoogleSignIn);
  const [authMode, setAuthMode] = useState<'fixed_code' | 'sms'>('sms');
  const [smsAllowedCountries, setSmsAllowedCountries] = useState<string[]>(['IN']);
  const [dialCode, setDialCode] = useState('+91');
  const [phoneInput, setPhoneInput] = useState('');
  const [normalizedPhone, setNormalizedPhone] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [stage, setStage] = useState<'phone' | 'otp'>('phone');
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [resendSecondsLeft, setResendSecondsLeft] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeOtpFlowRef = useRef<'msg91_sms' | 'firebase_sms' | 'static_tester' | 'fixed_code'>(
    'firebase_sms'
  );
  const confirmationRef = useRef<ConfirmationResult | null>(null);
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const recaptchaWidgetIdRef = useRef<number | null>(null);

  const isDark = theme === 'dark';
  const isFixedCode = authMode !== 'sms';

  useEffect(() => {
    let active = true;
    api
      .getAuthConfig()
      .then((cfg) => {
        if (!active) return;
        setAuthMode(cfg.authMode);
        if (Array.isArray(cfg.smsAllowedCountries) && cfg.smsAllowedCountries.length > 0) {
          setSmsAllowedCountries(cfg.smsAllowedCountries.map((c) => c.toUpperCase()));
        }
      })
      .catch(() => {
        // Default to SMS mode on config fetch errors
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (resendSecondsLeft <= 0) return;
    const timer = window.setTimeout(() => {
      setResendSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendSecondsLeft]);

  useEffect(() => {
    return () => {
      if (recaptchaRef.current) {
        try {
          recaptchaRef.current.clear();
        } catch {
          // ignore cleanup errors
        }
        recaptchaRef.current = null;
        recaptchaWidgetIdRef.current = null;
      }
    };
  }, []);

  const getOrCreateRecaptcha = async (): Promise<RecaptchaVerifier> => {
    if (recaptchaRef.current) {
      return recaptchaRef.current;
    }
    const verifier = new RecaptchaVerifier(consoleAuth, 'console-recaptcha-container', {
      size: 'invisible',
    });
    recaptchaRef.current = verifier;
    try {
      recaptchaWidgetIdRef.current = await verifier.render();
    } catch {
      recaptchaWidgetIdRef.current = null;
    }
    return verifier;
  };

  const resetRecaptchaAfterFailure = () => {
    const widgetId = recaptchaWidgetIdRef.current;
    if (widgetId !== null && typeof window !== 'undefined' && window.grecaptcha?.reset) {
      try {
        window.grecaptcha.reset(widgetId);
        return;
      } catch {
        // fall through
      }
    }
    if (recaptchaRef.current) {
      try {
        recaptchaRef.current.clear();
      } catch {
        // ignore
      }
      recaptchaRef.current = null;
      recaptchaWidgetIdRef.current = null;
    }
  };

  const visibleDialCodes = isFixedCode
    ? COUNTRY_DIAL_CODES
    : COUNTRY_DIAL_CODES.filter((c) => {
        const isos = DIAL_CODE_TO_ISO[c.code] ?? [];
        return isos.some((iso) => smsAllowedCountries.includes(iso));
      });
  const effectiveDialCodes =
    visibleDialCodes.length > 0 ? visibleDialCodes : COUNTRY_DIAL_CODES.slice(0, 1);

  const startConsoleFirebaseOtp = async (phoneE164: string) => {
    const otpGate = await api.checkOtpEligibility(phoneE164);
    activeOtpFlowRef.current = otpGate.flow;
    if (otpGate.flow === 'firebase_sms') {
      const verifier = await getOrCreateRecaptcha();
      const confirmation = await signInWithPhoneNumber(
        consoleAuth,
        otpGate.normalizedPhone,
        verifier
      );
      confirmationRef.current = confirmation;
    } else {
      confirmationRef.current = null;
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const e164 = normalizePhoneNumber(phoneInput, dialCode);
    if (!e164) {
      setErrorMsg('Please enter a valid 10-digit mobile number.');
      return;
    }

    setBusy(true);
    try {
      const check = await api.checkPhoneAllowed(e164).catch(() => ({
        allowed: true,
        accountExists: false,
      }));
      if (!check.allowed) {
        setErrorMsg(
          'This shared test number is not available on the live host. Please use your own mobile number.'
        );
        return;
      }

      await ensureConsoleAuthPersistence();

      let cooldownSec = RESEND_COOLDOWN_SECONDS;
      if (!isFixedCode) {
        if (e164.startsWith('+91')) {
          const msg91Res = await api.sendMsg91Otp({phone: e164, language: 'en'});
          if (msg91Res.ok) {
            activeOtpFlowRef.current = msg91Res.flow;
            confirmationRef.current = null;
            cooldownSec = msg91Res.cooldownSec || RESEND_COOLDOWN_SECONDS;
          } else if (msg91Res.fallbackToFirebase) {
            await startConsoleFirebaseOtp(msg91Res.normalizedPhone || e164);
          }
        } else {
          await startConsoleFirebaseOtp(e164);
        }
      } else {
        activeOtpFlowRef.current = 'fixed_code';
      }

      setNormalizedPhone(e164);
      setOtpInput('');
      setResendSecondsLeft(cooldownSec);
      setStage('otp');
    } catch (err) {
      resetRecaptchaAfterFailure();
      const friendly = extractConsoleAuthError(err);
      if (friendly) setErrorMsg(friendly);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanCode = otpInput.replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (cleanCode.length !== OTP_LENGTH) {
      setErrorMsg('Please enter the 6-digit OTP.');
      return;
    }

    const e164 = normalizedPhone || normalizePhoneNumber(phoneInput, dialCode);
    if (!e164) {
      setStage('phone');
      return;
    }

    setBusy(true);
    try {
      await ensureConsoleAuthPersistence();
      if (isFixedCode || activeOtpFlowRef.current === 'static_tester') {
        const loginRes = await api.fixedCodeLogin(e164, cleanCode);
        if (loginRes.customToken) {
          await signInWithCustomToken(consoleAuth, loginRes.customToken);
        } else if (loginRes.sessionToken) {
          saveStoredBetaSession({
            token: loginRes.sessionToken,
            uid: loginRes.uid,
            phone: loginRes.normalizedPhone || e164,
            isAdmin: loginRes.isAdmin,
            isGuide: loginRes.isGuide,
          });
        }
      } else if (activeOtpFlowRef.current === 'msg91_sms') {
        const verified = await api.verifyMsg91Otp({
          phone: e164,
          otp: cleanCode,
          language: 'en',
        });
        if (verified.customToken) {
          clearStoredBetaSession();
          await signInWithCustomToken(consoleAuth, verified.customToken);
        } else if (verified.sessionToken) {
          saveStoredBetaSession({
            token: verified.sessionToken,
            uid: verified.uid,
            phone: verified.normalizedPhone || e164,
            isAdmin: verified.isAdmin,
            isGuide: verified.isGuide,
          });
          if (consoleAuth.currentUser && consoleAuth.currentUser.uid !== verified.uid) {
            await signOut(consoleAuth).catch(() => {});
          }
        }
      } else {
        if (!confirmationRef.current) {
          setStage('phone');
          setErrorMsg('OTP session expired. Please request a new OTP.');
          setBusy(false);
          return;
        }
        const cred = await confirmationRef.current.confirm(cleanCode);
        const firebaseIdToken = await cred.user.getIdToken();
        const exchange = await api.exchangeFirebasePhoneToken(firebaseIdToken);
        if (exchange.uid === cred.user.uid) {
          clearStoredBetaSession();
        } else if (exchange.customToken) {
          clearStoredBetaSession();
          await signInWithCustomToken(consoleAuth, exchange.customToken);
        } else if (exchange.sessionToken) {
          saveStoredBetaSession({
            token: exchange.sessionToken,
            uid: exchange.uid,
            phone: exchange.normalizedPhone || e164,
            isAdmin: exchange.isAdmin,
            isGuide: exchange.isGuide,
          });
          await signOut(consoleAuth).catch(() => {});
        }
      }
      await onSignedIn();
    } catch (err) {
      const friendly = extractConsoleAuthError(err);
      if (friendly) setErrorMsg(friendly);
    } finally {
      setBusy(false);
    }
  };

  const handleResendOtp = async () => {
    if (!normalizedPhone || busy || resendSecondsLeft > 0) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      let cooldownSec = RESEND_COOLDOWN_SECONDS;
      if (!isFixedCode) {
        if (activeOtpFlowRef.current === 'msg91_sms' && normalizedPhone.startsWith('+91')) {
          const resendRes = await api.resendMsg91Otp({phone: normalizedPhone, language: 'en'});
          if (resendRes.ok) {
            cooldownSec = resendRes.cooldownSec || RESEND_COOLDOWN_SECONDS;
          } else if (resendRes.fallbackToFirebase) {
            await startConsoleFirebaseOtp(normalizedPhone);
          }
        } else {
          await startConsoleFirebaseOtp(normalizedPhone);
        }
      }
      setOtpInput('');
      setResendSecondsLeft(cooldownSec);
    } catch (err) {
      resetRecaptchaAfterFailure();
      const friendly = extractConsoleAuthError(err);
      if (friendly) setErrorMsg(friendly);
    } finally {
      setBusy(false);
    }
  };

  const handleBuiltInGoogleSignIn = async () => {
    if (onGoogleSignIn) {
      await onGoogleSignIn();
      return;
    }
    setGoogleBusy(true);
    setErrorMsg(null);
    try {
      const flow = await startGoogleConsoleSignIn();
      if (flow === 'popup') {
        await onSignedIn();
      }
    } catch (err) {
      const friendly = extractConsoleAuthError(err);
      if (friendly) setErrorMsg(friendly);
    } finally {
      setGoogleBusy(false);
    }
  };

  const combinedError = errorMsg || externalError;
  const pageBg = isDark
    ? 'dv-console-dark bg-[#0E1030] text-[#FBF5E6]'
    : 'dv-console-root bg-[#FAF6F0] text-[#1B1917]';
  const cardCls = isDark
    ? 'bg-[#161942] border-white/10 text-[#FBF5E6]'
    : 'bg-white border-[#E5DCCB] text-[#1B1917] shadow-sm';
  const eyebrowCls = isDark ? 'text-[#F2A93B]' : 'text-[#7A5119]';
  const mutedCls = isDark ? 'text-[#B9BBDD]' : 'text-[#5C5348]';
  const inputCls = isDark
    ? 'bg-[#0E1030] border-white/15 text-[#FBF5E6] placeholder:text-[#A6ABD4] focus:border-[#F2A93B]'
    : 'bg-[#FAF6F0] border-[#CFC4B2] text-[#1B1917] placeholder:text-[#5E564C] focus:border-[#1B1917]';
  const primaryBtnCls = isDark
    ? 'bg-[#F2A93B] text-[#0E1030] hover:bg-[#F7BD62]'
    : 'bg-[#1B1917] text-white hover:bg-[#2F2B27]';
  const secondaryBtnCls = isDark
    ? 'border-white/15 text-[#FBF5E6] hover:bg-white/5'
    : 'border-[#D8CCB6] text-[#2F2A24] hover:bg-[#F4EFE6]';

  return (
    <div className={`min-h-[100dvh] h-full overflow-y-auto flex items-center justify-center p-6 ${pageBg}`}>
      <div
        data-testid="console-phone-login-card"
        className={`max-w-md w-full border rounded-2xl p-6 space-y-5 ${cardCls}`}
      >
        <div className="space-y-1.5">
          <p className={`text-xs font-semibold uppercase tracking-wider ${eyebrowCls}`}>
            Divyantar Ops Console
          </p>
          <h1 className={`text-xl font-semibold ${isDark ? 'text-[#FBF5E6]' : 'text-[#1B1917]'}`}>{title}</h1>
          <p className={`text-sm leading-relaxed ${mutedCls}`}>{subtitle}</p>
        </div>

        {combinedError && (
          <div
            role="alert"
            data-testid="console-auth-error"
            className={
              isDark
                ? 'rounded-xl border border-[#E5484D]/40 bg-[#E5484D]/10 px-3.5 py-2.5 text-xs text-[#F9B4B6]'
                : 'rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800'
            }
          >
            {combinedError}
          </div>
        )}

        {allowGoogleSignIn && (
          <div className="space-y-2.5">
            <button
              type="button"
              data-testid="console-google-signin-btn"
              disabled={busy || googleBusy || googleSigningIn}
              onClick={() => void handleBuiltInGoogleSignIn()}
              className={`w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer ${primaryBtnCls}`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-4 w-4 shrink-0"
                fill="currentColor"
              >
                <path d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.48-1.72 4.35-5.27 4.35-3.17 0-5.76-2.63-5.76-5.88s2.59-5.88 5.76-5.88c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.15 14.69 3.25 12.17 3.25 7.21 3.25 3.2 7.26 3.2 12.22s4.01 8.97 8.97 8.97c5.18 0 8.62-3.64 8.62-8.77 0-.59-.06-1.04-.14-1.32Z" />
              </svg>
              <span>
                {googleBusy || googleSigningIn
                  ? 'Signing in with Google…'
                  : 'Sign in with Google'}
              </span>
            </button>
          </div>
        )}

        {allowGoogleSignIn && !showPhoneForm ? (
          <div className={`pt-3 border-t ${isDark ? 'border-white/10' : 'border-[#EAE2D3]'}`}>
            <button
              type="button"
              data-testid="console-toggle-phone-signin-btn"
              onClick={() => {
                setShowPhoneForm(true);
                setErrorMsg(null);
              }}
              className={`w-full inline-flex items-center justify-center px-4 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${secondaryBtnCls}`}
            >
              Or sign in with phone
            </button>
          </div>
        ) : (
          <div
            className={
              allowGoogleSignIn
                ? `pt-4 border-t ${isDark ? 'border-white/10' : 'border-[#EAE2D3]'} space-y-3`
                : 'space-y-3'
            }
          >
            {allowGoogleSignIn && (
              <div className="flex items-center justify-between gap-2">
                <p className={`text-xs font-medium ${mutedCls}`}>
                  Or sign in with phone (allowlisted admins)
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowPhoneForm(false);
                    setStage('phone');
                    setErrorMsg(null);
                  }}
                  className={`text-xs underline underline-offset-2 cursor-pointer ${mutedCls}`}
                >
                  Hide
                </button>
              </div>
            )}

            {stage === 'phone' ? (
              <form
                data-testid="console-phone-login-form"
                onSubmit={handleSendOtp}
                className="space-y-3.5"
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="console-phone-number"
                    className={`block text-xs font-medium ${mutedCls}`}
                  >
                    Mobile number
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Country code"
                      data-testid="console-phone-country-code"
                      value={
                        effectiveDialCodes.some((c) => c.code === dialCode)
                          ? dialCode
                          : effectiveDialCodes[0].code
                      }
                      onChange={(e) => setDialCode(e.target.value)}
                      disabled={busy || effectiveDialCodes.length <= 1}
                      className={`w-24 shrink-0 px-2.5 py-2.5 rounded-xl border text-sm font-medium outline-none ${inputCls}`}
                    >
                      {effectiveDialCodes.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code}
                        </option>
                      ))}
                    </select>
                    <input
                      id="console-phone-number"
                      data-testid="console-phone-input"
                      data-clarity-mask="true"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel-national"
                      placeholder="9876543210"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      disabled={busy}
                      className={`flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border text-sm outline-none ${inputCls}`}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  data-testid="console-send-otp-btn"
                  disabled={busy}
                  className={`w-full inline-flex items-center justify-center px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer ${secondaryBtnCls}`}
                >
                  {busy ? 'Sending OTP…' : 'Send OTP'}
                </button>
              </form>
            ) : (
              <form
                data-testid="console-otp-verify-form"
                onSubmit={handleVerifyOtp}
                className="space-y-3.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className={mutedCls}>
                    Code sent to{' '}
                    <strong className={isDark ? 'text-[#FBF5E6]' : 'text-[#1B1917]'}>
                      {maskConsolePhone(normalizedPhone)}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setStage('phone');
                      setOtpInput('');
                      setErrorMsg(null);
                    }}
                    disabled={busy}
                    className={`underline underline-offset-2 cursor-pointer ${eyebrowCls}`}
                  >
                    Change number
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="console-otp-code"
                    className={`block text-xs font-medium ${mutedCls}`}
                  >
                    6-digit OTP
                  </label>
                  <input
                    id="console-otp-code"
                    data-testid="console-otp-input"
                    data-clarity-mask="true"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="123456"
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH))}
                    disabled={busy}
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-base tracking-[0.25em] font-mono outline-none ${inputCls}`}
                  />
                </div>

                <button
                  type="submit"
                  data-testid="console-verify-otp-btn"
                  disabled={busy}
                  className={`w-full inline-flex items-center justify-center px-4 py-2.5 rounded-xl border text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer ${secondaryBtnCls}`}
                >
                  {busy ? 'Verifying…' : 'Verify & sign in'}
                </button>

                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => void handleResendOtp()}
                    disabled={busy || resendSecondsLeft > 0}
                    className={`underline underline-offset-2 disabled:no-underline disabled:opacity-50 cursor-pointer ${mutedCls}`}
                  >
                    {resendSecondsLeft > 0 ? `Resend OTP in ${resendSecondsLeft}s` : 'Resend OTP'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        <div className={`pt-2 flex items-center justify-between text-xs ${mutedCls}`}>
          <span>Authorized staff only</span>
          <a
            href="/"
            className={`underline underline-offset-2 ${isDark ? 'text-[#FBF5E6]' : 'text-[#1B1917]'}`}
          >
            Return to app
          </a>
        </div>

        <div id="console-recaptcha-container" />
      </div>
    </div>
  );
};

export const ConsolePhoneSignInCard = ConsoleSignInCard;

export interface ConsoleNoAccessCardProps {
  maskedPhone: string | null;
  signedInEmail: string | null;
  onSignOut: () => Promise<void> | void;
  theme?: 'light' | 'dark';
  detailMessage?: string;
}

export const ConsoleNoAccessCard: React.FC<ConsoleNoAccessCardProps> = ({
  maskedPhone,
  signedInEmail,
  onSignOut,
  theme = 'light',
  detailMessage = 'Your account does not have guide, astrologer, admin, or owner access to the operations console.',
}) => {
  const [signingOut, setSigningOut] = useState(false);
  const isDark = theme === 'dark';

  const handleSignOutClick = async () => {
    setSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  };

  const pageBg = isDark
    ? 'dv-console-dark bg-[#0E1030] text-[#FBF5E6]'
    : 'dv-console-root bg-[#FAF6F0] text-[#1B1917]';
  const cardCls = isDark
    ? 'bg-[#161942] border-white/10 text-[#FBF5E6]'
    : 'bg-white border-[#E5DCCB] text-[#1B1917] shadow-sm';
  const eyebrowCls = isDark ? 'text-[#FF8A8E]' : 'text-[#7A5119]';
  const mutedCls = isDark ? 'text-[#B9BBDD]' : 'text-[#5C5348]';
  const primaryBtnCls = isDark
    ? 'bg-[#F2A93B] text-[#0E1030] hover:bg-[#F7BD62]'
    : 'bg-[#1B1917] text-white hover:bg-[#2F2B27]';

  const signedInLabel = signedInEmail || maskedPhone || 'this account';
  const signOutButtonLabel =
    maskedPhone && !signedInEmail
      ? 'Sign out and use another number'
      : 'Sign out and use another account';

  return (
    <div className={`min-h-[100dvh] h-full overflow-y-auto flex items-center justify-center p-6 ${pageBg}`}>
      <div
        data-testid="console-no-access-card"
        className={`max-w-md w-full border rounded-2xl p-6 space-y-4 ${cardCls}`}
      >
        <p className={`text-xs font-semibold uppercase tracking-wider ${eyebrowCls}`}>
          Divyantar Ops Console
        </p>
        <h1 className={`text-xl font-semibold ${isDark ? 'text-[#FBF5E6]' : 'text-[#1B1917]'}`}>
          Guide or admin access required
        </h1>
        <p className={`text-sm leading-relaxed ${mutedCls}`}>{detailMessage}</p>
        <div
          data-testid="console-signed-in-identity"
          className={
            isDark
              ? 'rounded-xl bg-[#0E1030] border border-white/10 px-3.5 py-2.5 text-xs text-[#B9BBDD]'
              : 'rounded-xl bg-[#FAF6F0] border border-[#E5DCCB] px-3.5 py-2.5 text-xs text-[#5A5248]'
          }
        >
          Signed in as{' '}
          <span className={`font-semibold ${isDark ? 'text-[#FBF5E6]' : 'text-[#1B1917]'}`}>
            {signedInLabel}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            data-testid="console-signout-switch-btn"
            disabled={signingOut}
            onClick={() => void handleSignOutClick()}
            className={`inline-flex items-center justify-center px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer ${primaryBtnCls}`}
          >
            {signingOut ? 'Signing out…' : signOutButtonLabel}
          </button>
          <a
            href="/"
            className={`text-sm underline underline-offset-2 ${mutedCls}`}
          >
            Return to app
          </a>
        </div>
      </div>
    </div>
  );
};

export interface ConsoleAuthGateProps {
  authState: ConsoleAuthState;
  theme?: 'light' | 'dark';
  loadingLabel?: string;
  signInTitle?: string;
  signInSubtitle?: string;
  noAccessDetail?: string;
  children: React.ReactNode;
}

export const ConsoleAuthGate: React.FC<ConsoleAuthGateProps> = ({
  authState,
  theme = 'light',
  loadingLabel = 'Checking Divyantar console access…',
  signInTitle,
  signInSubtitle,
  noAccessDetail,
  children,
}) => {
  const isDark = theme === 'dark';

  if (!authState.authReady) {
    return (
      <div
        data-testid="console-auth-loader"
        role="status"
        aria-live="polite"
        className={`min-h-screen flex items-center justify-center p-6 ${
          isDark ? 'bg-[#0E1030] text-[#B9BBDD]' : 'bg-[#FAF6F0] text-[#5A5248]'
        }`}
      >
        <div className="flex flex-col items-center gap-3 text-center">
          <div
            className={`h-7 w-7 rounded-full border-2 animate-spin ${
              isDark
                ? 'border-[#F2A93B]/30 border-t-[#F2A93B]'
                : 'border-[#9A6E32]/30 border-t-[#9A6E32]'
            }`}
          />
          <p className="text-sm">{loadingLabel}</p>
        </div>
      </div>
    );
  }

  if (authState.canAccess) {
    return <>{children}</>;
  }

  if (!authState.activeUser) {
    return (
      <ConsolePhoneSignInCard
        theme={theme}
        title={signInTitle}
        subtitle={signInSubtitle}
        onSignedIn={async () => {
          await authState.recheckRole();
        }}
      />
    );
  }

  return (
    <ConsoleNoAccessCard
      theme={theme}
      maskedPhone={authState.maskedPhone}
      signedInEmail={authState.signedInEmail}
      detailMessage={noAccessDetail}
      onSignOut={authState.signOutAndReset}
    />
  );
};
