import React, {useEffect, useRef, useState} from 'react';
import {
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signOut,
  type ConfirmationResult,
} from 'firebase/auth';
import {BRAND_NAME} from '../../../config/brand';
import {trackAnalyticsEvent} from '../../lib/analytics';
import {api} from '../../lib/api';
import {
  clearStoredBetaSession,
  getActiveAuthUser,
  saveStoredBetaSession,
  setPhoneExchangeInProgress,
} from '../../lib/betaSession';
import {auth, ensureAuthPersistence, signInWithCustomToken} from '../../lib/firebase';
import {getOrCreateVisitorKey, isFunnelBirthDraftReady, readFunnelDraft} from '../../lib/funnelDraft';
import {isPreviewDevEnvironment} from '../../lib/previewEnv';
import {COUNTRY_DIAL_CODES, normalizePhoneNumber} from '../../lib/validation';
import {useAppStore} from '../../store/useAppStore';
import {FunnelStepBar} from '../FunnelStepBar';

const RESEND_COOLDOWN_SECONDS = 30;
const OTP_LENGTH = 6;

declare global {
  interface Window {
    grecaptcha?: {
      reset: (widgetId?: number) => void;
    };
  }
}

export interface AuthErrorInfo {
  code: string | null;
  message: string;
  friendly: string;
}

export function extractAuthErrorInfo(
  error: unknown,
  lang: 'en' | 'hi' | 'hinglish' = 'en'
): AuthErrorInfo {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as {code?: unknown}).code || '') || null
      : null;
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as {message?: unknown}).message || '')
        : String(error ?? '');

  const isHi = lang === 'hi';
  const isHinglish = lang === 'hinglish';

  let friendly: string;
  switch (code) {
    case 'auth/invalid-phone-number':
    case 'auth/missing-phone-number':
    case 'invalid_indian_mobile':
      friendly =
        code === 'invalid_indian_mobile' && message
          ? message
          : isHi
            ? 'कृपया सही 10 अंकों का मोबाइल नंबर दर्ज करें।'
            : isHinglish
              ? 'Kripya sahi 10-digit mobile number daalein.'
              : 'Please enter a valid mobile number (e.g. 9876543210 or +919876543210).';
      break;
    case 'auth/too-many-requests':
    case 'rate_limited':
    case 'otp_rate_limited':
    case 'otp_daily_limit':
    case 'otp_ip_rate_limited':
    case 'otp_ip_daily_limited':
    case 'otp_device_rate_limited':
    case 'otp_device_daily_limited':
    case 'otp_resend_limit':
    case 'otp_cooldown':
    case 'otp_verify_locked':
      friendly =
        message ||
        (isHi
          ? 'बहुत अधिक प्रयास हुए हैं। कृपया थोड़ी देर बाद फिर प्रयास करें।'
          : isHinglish
            ? 'Bahut zyada tries ho gaye hain. Kripya thodi der baad dobara try karein.'
            : 'Too many attempts right now. Please wait 15 minutes and try again.');
      break;
    case 'auth/quota-exceeded':
      friendly = isHi
        ? 'इस समय SMS सेवा की सीमा पूरी हो गई है। कृपया थोड़ी देर बाद प्रयास करें।'
        : isHinglish
          ? 'Is waqt SMS quota poora ho gaya hai. Kripya thodi der baad try karein.'
          : 'SMS quota for this project has been reached. Please try again later.';
      break;
    case 'auth/invalid-verification-code':
    case 'invalid_code':
      friendly =
        (code === 'invalid_code' && message) ||
        (isHi
          ? 'यह 6 अंकों का कोड मेल नहीं खाया। कृपया जाँच कर फिर से दर्ज करें।'
          : isHinglish
            ? 'Yeh 6-digit code match nahi hua. Kripya check karke dobara daalein.'
            : 'That 6-digit code did not match. Please check and try again.');
      break;
    case 'phone_not_in_allowlist':
    case 'shared_test_number_blocked':
    case 'tester_code_not_configured':
      friendly =
        message ||
        (isHi
          ? 'यह मोबाइल नंबर अभी साइन-इन के लिए उपलब्ध नहीं है।'
          : isHinglish
            ? 'Yeh mobile number abhi sign-in ke liye available nahi hai.'
            : 'This mobile number is not enabled for sign-in right now.');
      break;
    case 'auth/code-expired':
    case 'otp_expired':
      friendly =
        (code === 'otp_expired' && message) ||
        (isHi
          ? 'इस कोड की समय-सीमा समाप्त हो गई है। नया कोड पाने के लिए फिर भेजें पर टैप करें।'
          : isHinglish
            ? 'Is code ka time khatam ho gaya hai. Naya code paane ke liye dobara bhejein par tap karein.'
            : 'That code has expired. Tap Resend code to get a fresh one.');
      break;
    case 'auth/operation-not-allowed':
      if (/region/i.test(message)) {
        friendly = isHi
          ? 'इस क्षेत्र के लिए SMS साइन-इन अभी चालू नहीं है।'
          : isHinglish
            ? 'Is region ke liye SMS sign-in abhi enable nahi hai.'
            : 'SMS for this region is not enabled yet in Firebase Authentication (Settings → SMS region policy).';
      } else {
        friendly = isHi
          ? 'फोन साइन-इन अभी उपलब्ध नहीं है। कृपया कुछ देर बाद प्रयास करें।'
          : isHinglish
            ? 'Phone sign-in abhi available nahi hai. Kripya thodi der baad try karein.'
            : 'Phone sign-in is not enabled yet in Firebase Authentication for this project.';
      }
      break;
    case 'auth/billing-not-enabled':
      friendly =
        'SMS delivery requires billing to be enabled on the Firebase project (or use a configured test phone number).';
      break;
    case 'auth/unauthorized-domain':
      friendly = `This domain is not yet listed under Firebase Authorized Domains. Please contact the ${BRAND_NAME} team.`;
      break;
    case 'auth/captcha-check-failed':
    case 'auth/invalid-app-credential':
      friendly = isHi
        ? 'सुरक्षा जाँच पूरी नहीं हो सकी। कृपया फिर प्रयास करें।'
        : isHinglish
          ? 'Security check poora nahi ho saka. Kripya dobara try karein.'
          : 'Security check could not complete. Please try again.';
      break;
    case 'auth/network-request-failed':
      friendly = isHi
        ? 'नेटवर्क में समस्या है। कृपया अपना इंटरनेट जाँच कर फिर प्रयास करें।'
        : isHinglish
          ? 'Network mein dikkat hai. Apna internet check karke dobara try karein.'
          : 'Network error while verifying your number. Check your connection and try again.';
      break;
    default:
      friendly =
        message ||
        (isHi
          ? 'अभी साइन-इन पूरा नहीं हो सका। कृपया फिर प्रयास करें।'
          : isHinglish
            ? 'Abhi sign-in poora nahi ho saka. Kripya dobara try karein.'
            : 'Could not complete sign-in right now. Please try again.');
      break;
  }

  return {code, message, friendly};
}

const FIREBASE_CONFIG_ERROR_CODES = new Set([
  'auth/operation-not-allowed',
  'auth/billing-not-enabled',
  'auth/unauthorized-domain',
  'auth/invalid-app-credential',
  'auth/captcha-check-failed',
  'auth/internal-error',
  'auth/quota-exceeded',
]);

export function isFirebaseConfigAuthError(code: string | null): boolean {
  return Boolean(code && FIREBASE_CONFIG_ERROR_CODES.has(code));
}

export interface PhoneLoginScreenProps {
  initialAuthMode?: 'fixed_code' | 'sms' | null;
}

export const PhoneLoginScreen: React.FC<PhoneLoginScreenProps> = ({
  initialAuthMode = null,
}) => {
  const {state, goScreen, showToast} = useAppStore();
  const lang = state.language ?? 'en';
  const isHi = lang === 'hi';
  const isHinglish = lang === 'hinglish';

  const [authMode, setAuthMode] = useState<'fixed_code' | 'sms' | null>(initialAuthMode);
  const [smsAllowedCountries, setSmsAllowedCountries] = useState<string[]>(['IN']);
  const [dialCode, setDialCode] = useState<string>('+91');
  const [phoneInput, setPhoneInput] = useState('');
  const [normalizedPhone, setNormalizedPhone] = useState<string | null>(null);
  const [isNewAccount, setIsNewAccount] = useState(true);
  const [otpDigits, setOtpDigits] = useState<string[]>(Array(OTP_LENGTH).fill(''));
  const [stage, setStage] = useState<'phone' | 'otp'>('phone');
  const [verifiedTick, setVerifiedTick] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resendSecondsLeft, setResendSecondsLeft] = useState(0);
  const [errorInfo, setErrorInfo] = useState<AuthErrorInfo | null>(null);

  const activeOtpFlowRef = useRef<'msg91_sms' | 'firebase_sms' | 'static_tester' | 'fixed_code'>(
    'fixed_code'
  );
  const confirmationRef = useRef<ConfirmationResult | null>(null);
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);
  const recaptchaWidgetIdRef = useRef<number | null>(null);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  const otpCode = otpDigits.join('');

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
        if (active) setAuthMode('fixed_code');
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
    if (stage === 'otp') {
      window.setTimeout(() => {
        otpRefs.current[0]?.focus();
      }, 60);
    }
  }, [stage]);

  // WebOTP API SMS auto-fill where supported (Android Chrome / mobile WebKit)
  useEffect(() => {
    if (stage !== 'otp' || authMode !== 'sms') return;
    if (
      typeof window === 'undefined' ||
      !('OTPCredential' in window) ||
      typeof navigator === 'undefined' ||
      !navigator.credentials?.get
    ) {
      return;
    }
    const ac = new AbortController();
    const creds = navigator.credentials as unknown as {
      get: (options: Record<string, unknown>) => Promise<{code?: string} | null>;
    };
    creds
      .get({
        otp: {transport: ['sms']},
        signal: ac.signal,
      })
      .then((otpCred) => {
        const received = typeof otpCred?.code === 'string' ? otpCred.code.replace(/\D/g, '') : '';
        if (received.length >= OTP_LENGTH) {
          const six = received.slice(0, OTP_LENGTH);
          setOtpDigits(six.split(''));
          window.setTimeout(() => otpRefs.current[OTP_LENGTH - 1]?.focus(), 0);
        }
      })
      .catch(() => {
        // Ignore abort / unsupported / user dismissed
      });
    return () => {
      ac.abort();
    };
  }, [stage, authMode]);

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
    const verifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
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
        // Fall through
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

  const handleAuthFailure = (error: unknown) => {
    const info = extractAuthErrorInfo(error, lang);
    const retryAfter =
      typeof error === 'object' && error !== null && 'retryAfterSec' in error
        ? Number((error as {retryAfterSec?: unknown}).retryAfterSec)
        : NaN;
    if (info.code === 'otp_cooldown' && Number.isFinite(retryAfter) && retryAfter > 0) {
      setResendSecondsLeft(Math.ceil(retryAfter));
    }
    if (!isFixedCode && isFirebaseConfigAuthError(info.code)) {
      void api.reportClientError({
        route: '/login/firebase-phone',
        message: `Firebase Phone Auth error (${info.code || 'unknown'}): ${info.message}`,
        code: info.code || 'firebase_phone_error',
      });
      setErrorInfo({
        code: info.code,
        message: info.message,
        friendly: isHi
          ? 'लॉग-इन अभी अस्थायी रूप से उपलब्ध नहीं है, कृपया थोड़ी देर बाद प्रयास करें।'
          : isHinglish
            ? 'Login abhi temporary unavailable hai, kripya thodi der baad try karein.'
            : 'Login temporarily unavailable, try again shortly.',
      });
      return;
    }
    setErrorInfo(info);
  };

  const isFixedCode = authMode !== 'sms';

  const startFirebasePhoneOtp = async (phoneE164: string) => {
    const otpGate = await api.checkOtpEligibility(phoneE164);
    activeOtpFlowRef.current = otpGate.flow;
    if (otpGate.flow === 'firebase_sms') {
      await ensureAuthPersistence();
      const verifier = await getOrCreateRecaptcha();
      const confirmation = await signInWithPhoneNumber(auth, otpGate.normalizedPhone, verifier);
      confirmationRef.current = confirmation;
    } else {
      confirmationRef.current = null;
    }
  };

  // Step 1: Validate phone & advance to 6-box OTP stage (for BOTH fixed_code & sms modes)
  const handleSendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorInfo(null);

    const e164 = normalizePhoneNumber(phoneInput, dialCode);
    if (!e164) {
      setErrorInfo({
        code: null,
        message: 'Invalid phone input format',
        friendly: isHi
          ? 'कृपया 10 अंकों का सही मोबाइल नंबर दर्ज करें।'
          : isHinglish
            ? 'Kripya sahi 10-digit mobile number daalein.'
            : 'Please enter a valid 10-digit mobile number.',
      });
      return;
    }

    setBusy(true);
    try {
      const check = await api.checkPhoneAllowed(e164).catch(() => ({
        allowed: true,
        accountExists: false,
      }));
      if (!check.allowed) {
        setErrorInfo({
          code: 'phone-not-allowed',
          message: 'Phone blocked on live host',
          friendly:
            'This shared test number is not available on the live app. Please sign in with your own mobile number.',
        });
        return;
      }
      setIsNewAccount(check.accountExists !== true);

      let cooldownSec = RESEND_COOLDOWN_SECONDS;
      if (!isFixedCode) {
        if (e164.startsWith('+91')) {
          // Primary route for Indian (+91) numbers: MSG91 SendOTP v5 with automatic Firebase fallback
          const msg91Res = await api.sendMsg91Otp({
            phone: e164,
            language: lang,
            visitorKey: getOrCreateVisitorKey(),
          });
          if (msg91Res.ok) {
            activeOtpFlowRef.current = msg91Res.flow;
            confirmationRef.current = null;
            cooldownSec = msg91Res.cooldownSec || RESEND_COOLDOWN_SECONDS;
          } else if (msg91Res.fallbackToFirebase) {
            await startFirebasePhoneOtp(msg91Res.normalizedPhone || e164);
          }
        } else {
          // Non-+91 numbers keep Firebase Phone OTP unchanged
          await startFirebasePhoneOtp(e164);
        }
      } else {
        activeOtpFlowRef.current = 'fixed_code';
      }

      setNormalizedPhone(e164);
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      setVerifiedTick(false);
      setResendSecondsLeft(cooldownSec);
      setStage('otp');
      trackAnalyticsEvent('otp_sent', {method: activeOtpFlowRef.current});
      void api.trackFunnelEvent('otp_sent', getOrCreateVisitorKey()).catch(() => {});
      showToast(
        isHi
          ? '6 अंकों का OTP भेजा गया है।'
          : isHinglish
            ? '6-digit OTP bhej diya gaya hai.'
            : 'Verification OTP sent.'
      );
    } catch (error) {
      resetRecaptchaAfterFailure();
      if (
        error instanceof Error &&
        !('code' in error) &&
        /live app|test number|valid mobile/i.test(error.message)
      ) {
        setErrorInfo({
          code: 'phone-not-allowed',
          message: error.message,
          friendly: error.message,
        });
      } else {
        handleAuthFailure(error);
      }
    } finally {
      setBusy(false);
    }
  };

  // Step 2: Verify 6-digit OTP & show "Verified" tick animation
  const submitOtpCode = async (codeToVerify: string) => {
    setErrorInfo(null);
    const cleanCode = codeToVerify.replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (cleanCode.length !== OTP_LENGTH) {
      setErrorInfo({
        code: null,
        message: 'OTP must be 6 digits',
        friendly: isHi
          ? 'कृपया 6 अंकों का कोड दर्ज करें।'
          : isHinglish
            ? 'Kripya 6-digit code daalein.'
            : 'Please enter the 6-digit code.',
      });
      return;
    }

    const e164 = normalizedPhone || normalizePhoneNumber(phoneInput, dialCode);
    if (!e164) {
      setStage('phone');
      return;
    }

    setBusy(true);
    const visitorKey = getOrCreateVisitorKey();
    try {
      await ensureAuthPersistence();
      if (isFixedCode || activeOtpFlowRef.current === 'static_tester') {
        const loginRes = await api.fixedCodeLogin(e164, cleanCode, visitorKey);
        trackAnalyticsEvent('login_success', {
          method: activeOtpFlowRef.current,
          is_new_user: loginRes.isNewUser !== false,
          registration_guard_key: loginRes.uid,
        });
        setVerifiedTick(true);
        await new Promise((resolve) => window.setTimeout(resolve, 420));
        if (loginRes.customToken) {
          clearStoredBetaSession();
          await signInWithCustomToken(auth, loginRes.customToken);
        } else if (loginRes.sessionToken) {
          saveStoredBetaSession({
            token: loginRes.sessionToken,
            uid: loginRes.uid,
            phone: loginRes.normalizedPhone || e164,
            isAdmin: loginRes.isAdmin,
            isGuide: loginRes.isGuide,
          });
          if (auth.currentUser && auth.currentUser.uid !== loginRes.uid) {
            await signOut(auth).catch(() => {});
          }
        }
        const activeToken = await getActiveAuthUser()
          ?.getIdToken()
          .catch(() => loginRes.sessionToken ?? null);
        void api.trackFunnelEvent('otp_verified', visitorKey, activeToken).catch(() => {});
      } else if (activeOtpFlowRef.current === 'msg91_sms') {
        // Hold onAuthStateChanged until canonical UID sign-in completes so no duplicate user doc is created
        setPhoneExchangeInProgress(true);
        try {
          const verified = await api.verifyMsg91Otp({
            phone: e164,
            otp: cleanCode,
            language: lang,
            visitorKey,
          });
          trackAnalyticsEvent('login_success', {
            method: 'msg91_sms',
            is_new_user: verified.isNewUser,
            registration_guard_key: verified.uid,
          });
          setVerifiedTick(true);
          await new Promise((resolve) => window.setTimeout(resolve, 420));
          if (verified.customToken) {
            clearStoredBetaSession();
            await signInWithCustomToken(auth, verified.customToken);
          } else {
            saveStoredBetaSession({
              token: verified.sessionToken,
              uid: verified.uid,
              phone: verified.normalizedPhone || e164,
              isAdmin: verified.isAdmin,
              isGuide: verified.isGuide,
            });
            if (auth.currentUser && auth.currentUser.uid !== verified.uid) {
              await signOut(auth).catch(() => {});
            }
          }
          const activeToken = await getActiveAuthUser()
            ?.getIdToken()
            .catch(() => verified.sessionToken);
          void api.trackFunnelEvent('otp_verified', visitorKey, activeToken).catch(() => {});
        } finally {
          setPhoneExchangeInProgress(false);
        }
      } else {
        if (!confirmationRef.current) {
          setStage('phone');
          setErrorInfo({
            code: null,
            message: 'Missing confirmationResult',
            friendly: isHi
              ? 'कृपया नया OTP मँगवाएँ।'
              : isHinglish
                ? 'Kripya naya OTP mangwaayein.'
                : 'Please request a new verification OTP.',
          });
          setBusy(false);
          return;
        }
        // Hold onAuthStateChanged until canonical UID exchange completes so no transient duplicate user doc is touched
        setPhoneExchangeInProgress(true);
        try {
          const cred = await confirmationRef.current.confirm(cleanCode);
          const firebaseIdToken = await cred.user.getIdToken();
          const exchange = await api.exchangeFirebasePhoneToken(firebaseIdToken, visitorKey);
          trackAnalyticsEvent('login_success', {
            method: 'sms',
            is_new_user: exchange.isNewUser,
            registration_guard_key: exchange.uid,
          });
          setVerifiedTick(true);
          await new Promise((resolve) => window.setTimeout(resolve, 420));
          if (exchange.uid === cred.user.uid) {
            // Canonical UID matches Firebase Auth UID directly — keep native Firebase Auth session
            clearStoredBetaSession();
          } else if (exchange.customToken) {
            clearStoredBetaSession();
            await signInWithCustomToken(auth, exchange.customToken);
          } else {
            // Attaching to an existing record without customToken: switch cleanly to canonical betaSession & sign out mismatched FB UID
            saveStoredBetaSession({
              token: exchange.sessionToken,
              uid: exchange.uid,
              phone: exchange.normalizedPhone || e164,
              isAdmin: exchange.isAdmin,
              isGuide: exchange.isGuide,
            });
            await signOut(auth).catch(() => {});
          }
          const activeToken = await getActiveAuthUser()
            ?.getIdToken()
            .catch(() => exchange.sessionToken);
          void api.trackFunnelEvent('otp_verified', visitorKey, activeToken).catch(() => {});
        } finally {
          setPhoneExchangeInProgress(false);
        }
      }
    } catch (error) {
      setVerifiedTick(false);
      handleAuthFailure(error);
      setBusy(false);
    }
  };

  const handleVerifyFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitOtpCode(otpCode);
  };

  const applyPastedOrAutoFillDigits = (raw: string, startIndex = 0) => {
    const digitsOnly = raw.replace(/\D/g, '').slice(0, OTP_LENGTH);
    if (!digitsOnly) return;
    setOtpDigits((prev) => {
      const next = prev.slice();
      if (digitsOnly.length >= OTP_LENGTH) {
        for (let i = 0; i < OTP_LENGTH; i++) {
          next[i] = digitsOnly[i] ?? '';
        }
      } else {
        for (let i = 0; i < digitsOnly.length && startIndex + i < OTP_LENGTH; i++) {
          next[startIndex + i] = digitsOnly[i] ?? '';
        }
      }
      const nextFocus = Math.min(OTP_LENGTH - 1, startIndex + digitsOnly.length);
      window.setTimeout(() => otpRefs.current[nextFocus]?.focus(), 0);
      return next;
    });
  };

  const handleOtpBoxChange = (idx: number, raw: string) => {
    const clean = raw.replace(/\D/g, '');
    if (clean.length > 1) {
      applyPastedOrAutoFillDigits(clean, idx);
      return;
    }
    setOtpDigits((prev) => {
      const next = prev.slice();
      next[idx] = clean;
      return next;
    });
    if (clean && idx < OTP_LENGTH - 1) {
      otpRefs.current[idx + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (!otpDigits[idx] && idx > 0) {
        otpRefs.current[idx - 1]?.focus();
        setOtpDigits((prev) => {
          const next = prev.slice();
          next[idx - 1] = '';
          return next;
        });
      }
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      otpRefs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < OTP_LENGTH - 1) {
      otpRefs.current[idx + 1]?.focus();
    }
  };

  const handleResend = async () => {
    if (!normalizedPhone || busy || resendSecondsLeft > 0) return;
    setErrorInfo(null);
    setBusy(true);
    try {
      let cooldownSec = RESEND_COOLDOWN_SECONDS;
      if (!isFixedCode) {
        if (activeOtpFlowRef.current === 'msg91_sms' && normalizedPhone.startsWith('+91')) {
          const resendRes = await api.resendMsg91Otp({
            phone: normalizedPhone,
            language: lang,
            visitorKey: getOrCreateVisitorKey(),
          });
          if (resendRes.ok) {
            cooldownSec = resendRes.cooldownSec || RESEND_COOLDOWN_SECONDS;
          } else if (resendRes.fallbackToFirebase) {
            await startFirebasePhoneOtp(normalizedPhone);
          }
        } else {
          await startFirebasePhoneOtp(normalizedPhone);
        }
      }
      setOtpDigits(Array(OTP_LENGTH).fill(''));
      setResendSecondsLeft(cooldownSec);
      showToast(
        isHi
          ? 'नया OTP भेजा गया है।'
          : isHinglish
            ? 'Naya OTP bhej diya gaya hai.'
            : 'A fresh OTP has been sent.'
      );
      window.setTimeout(() => otpRefs.current[0]?.focus(), 50);
    } catch (error) {
      resetRecaptchaAfterFailure();
      handleAuthFailure(error);
    } finally {
      setBusy(false);
    }
  };

  const backLabel = isHi ? 'वापस' : 'Back';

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
  const visibleDialCodes = isFixedCode
    ? COUNTRY_DIAL_CODES
    : COUNTRY_DIAL_CODES.filter((c) => {
        const isos = DIAL_CODE_TO_ISO[c.code] ?? [];
        return isos.some((iso) => smsAllowedCountries.includes(iso));
      });
  const effectiveDialCodes =
    visibleDialCodes.length > 0 ? visibleDialCodes : COUNTRY_DIAL_CODES.slice(0, 1);

  const countryCodeSelect = (
    <select
      aria-label="Country code"
      data-testid="phone-country-code"
      value={effectiveDialCodes.some((c) => c.code === dialCode) ? dialCode : effectiveDialCodes[0].code}
      onChange={(e) => setDialCode(e.target.value)}
      disabled={busy || effectiveDialCodes.length <= 1}
      className="ns-input"
      style={{
        width: '96px',
        flexShrink: 0,
        padding: '10px 8px',
        fontSize: '16px',
        fontWeight: 600,
      }}
    >
      {effectiveDialCodes.map((c) => (
        <option key={c.code} value={c.code} style={{background: '#0E1030', color: '#FBF5E6'}}>
          {c.code}
        </option>
      ))}
    </select>
  );

  return (
    <div className="flow flow-step ns-screen-enter" data-testid="onboarding-phone-step">
      <div className="flow-inner">
        <div className="sth" style={{display: 'grid', gap: '10px'}}>
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
            <button
              type="button"
              className="back dv-back-btn"
              data-testid="login-back-btn"
              onClick={() => {
                if (stage === 'otp') {
                  setStage('phone');
                  setErrorInfo(null);
                  setVerifiedTick(false);
                } else if (
                  Boolean(state.pendingAskQuestion?.trim()) ||
                  Boolean(state.birthPlace) ||
                  isFunnelBirthDraftReady(readFunnelDraft())
                ) {
                  goScreen('about');
                } else {
                  goScreen('welcome');
                }
              }}
            >
              <span aria-hidden="true">←</span>
              <span>{backLabel}</span>
            </button>
            <span className="ns-label" data-testid="login-step-indicator">
              3/3
            </span>
          </div>
          <FunnelStepBar currentStep={3} language={lang} />
        </div>

        <div className="flow-pad" style={{display: 'grid', gap: '18px', alignContent: 'start'}}>
          {authMode === null ? (
            <div style={{textAlign: 'center', padding: '40px 0'}}>
              <div className="spin" style={{margin: '0 auto'}} />
            </div>
          ) : stage === 'phone' ? (
            <div className="ns-glass" style={{padding: '22px 18px', display: 'grid', gap: '16px'}}>
              <div>
                <div className="ns-label">
                  {isHi ? 'अंतिम चरण · सत्यापन' : isHinglish ? 'Last step · verification' : 'Last step · verification'}
                </div>
                <h1 className="ns-heading" style={{fontSize: '26px', margin: '8px 0 6px'}}>
                  {isHi ? (
                    <>
                      अपना मोबाइल <em>नंबर दर्ज करें</em>
                    </>
                  ) : isHinglish ? (
                    <>
                      Apna mobile <em>number daalein</em>
                    </>
                  ) : (
                    <>
                      Enter your <em>mobile number</em>
                    </>
                  )}
                </h1>
                <p
                  data-testid="otp-reassurance-copy"
                  className="cs"
                  style={{margin: 0, color: '#B9BBDD', fontSize: '14px'}}
                >
                  {isHi
                    ? 'आपका उत्तर निजी रूप से सहेजने के लिए हम एक कोड टेक्स्ट करेंगे।'
                    : isHinglish
                      ? 'Aapka jawab private save karne ke liye hum ek code SMS karenge.'
                      : "We'll text a code to save your answer privately."}
                </p>
              </div>

              <form id="phone-login-form" onSubmit={handleSendCode} style={{display: 'grid', gap: '14px'}}>
                <div className="fld" style={{margin: 0}}>
                  <label htmlFor="f-phone" style={{color: '#FBF5E6'}}>
                    {isHi ? 'मोबाइल नंबर' : isHinglish ? 'Mobile number' : 'Mobile number'}
                  </label>
                  <div style={{display: 'flex', gap: '8px', alignItems: 'center'}}>
                    {countryCodeSelect}
                    <input
                      className="ns-input"
                      id="f-phone"
                      data-testid="login-phone-input"
                      data-clarity-mask="true"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="98765 43210"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      disabled={busy}
                      style={{flex: 1, fontSize: '16px'}}
                    />
                  </div>
                </div>
              </form>
            </div>
          ) : (
            <div
              className="ns-glass ns-screen-enter"
              data-testid="onboarding-otp-step"
              style={{padding: '22px 18px', display: 'grid', gap: '16px'}}
            >
              <div>
                <div className="ns-label">
                  {isHi ? 'कोड सत्यापन' : isHinglish ? 'Code check' : 'Verify code'}
                </div>
                <h1 className="ns-heading" style={{fontSize: '26px', margin: '8px 0 6px'}}>
                  {isHi ? (
                    <>
                      6 अंकों का <em>कोड दर्ज करें</em>
                    </>
                  ) : isHinglish ? (
                    <>
                      6-digit <em>code daalein</em>
                    </>
                  ) : (
                    <>
                      Enter the <em>6-digit code</em>
                    </>
                  )}
                </h1>
                <p className="cs" data-clarity-mask="true" style={{margin: 0, color: '#B9BBDD', fontSize: '14px'}}>
                  {isHi
                    ? `${normalizedPhone} पर भेजा गया कोड डालें।`
                    : isHinglish
                      ? `${normalizedPhone} ke liye apna 6-digit code daalein.`
                      : `Enter the 6-digit code for ${normalizedPhone}.`}
                </p>
              </div>

              {verifiedTick ? (
                <div style={{display: 'flex', justifyContent: 'center', padding: '14px 0'}}>
                  <span className="v3-verified-badge" data-testid="otp-verified-tick">
                    <span aria-hidden="true">✓</span>
                    <span>
                      {isHi ? 'सत्यापित' : isHinglish ? 'Verified' : 'Verified'}
                    </span>
                  </span>
                </div>
              ) : (
                <form
                  id="otp-verify-form"
                  onSubmit={handleVerifyFormSubmit}
                  style={{display: 'grid', gap: '14px'}}
                >
                  <div
                    className="v3-otp-grid"
                    role="group"
                    aria-label="6-digit verification code"
                    data-testid="otp-boxes-group"
                    data-clarity-mask="true"
                  >
                    {otpDigits.map((digit, idx) => (
                      <input
                        key={idx}
                        ref={(el) => {
                          otpRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                        aria-label={`Digit ${idx + 1}`}
                        data-testid={`otp-digit-${idx}`}
                        data-clarity-mask="true"
                        maxLength={OTP_LENGTH}
                        value={digit}
                        disabled={busy}
                        className={`v3-otp-box${digit ? ' filled' : ''}`}
                        onChange={(e) => handleOtpBoxChange(idx, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        onPaste={(e) => {
                          e.preventDefault();
                          const pasted = e.clipboardData?.getData('text') || '';
                          applyPastedOrAutoFillDigits(pasted, 0);
                        }}
                      />
                    ))}
                  </div>

                  {isFixedCode && (
                    <div
                      data-testid="otp-beta-code-hint"
                      style={{fontSize: '12.5px', color: '#F4C9B8'}}
                    >
                      {isHi
                        ? 'बीटा कोड: 123456 दर्ज करें।'
                        : isHinglish
                          ? 'Beta access code: 123456 daalein.'
                          : 'Beta access code: enter 123456.'}
                    </div>
                  )}

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '12px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <button
                      type="button"
                      className="lnk"
                      data-testid="otp-resend-btn"
                      disabled={busy || resendSecondsLeft > 0}
                      onClick={() => void handleResend()}
                      style={{minHeight: '44px', padding: '6px 0'}}
                    >
                      {resendSecondsLeft > 0
                        ? isHi
                          ? `${resendSecondsLeft} सेकंड में फिर भेजें`
                          : isHinglish
                            ? `${resendSecondsLeft}s mein dobara bhejein`
                            : `Resend in ${resendSecondsLeft}s`
                        : isHi
                          ? 'कोड फिर भेजें'
                          : isHinglish
                            ? 'Code dobara bhejein'
                            : 'Resend code'}
                    </button>
                    <button
                      type="button"
                      className="lnk"
                      disabled={busy}
                      onClick={() => {
                        setStage('phone');
                        setResendSecondsLeft(0);
                        setErrorInfo(null);
                      }}
                      style={{minHeight: '44px', padding: '6px 0'}}
                    >
                      {isHi ? 'नंबर बदलें' : isHinglish ? 'Number badlein' : 'Change number'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          <div id="recaptcha-container" />

          {/* Privacy reassurance note */}
          <div
            data-testid="phone-privacy-note"
            style={{
              padding: '13px 15px',
              borderRadius: '16px',
              background: 'rgba(255, 255, 255, 0.045)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              fontSize: '13px',
              lineHeight: 1.5,
              color: '#B9BBDD',
            }}
          >
            <strong style={{color: '#FBF5E6'}}>
              {isHi
                ? 'आपका नंबर निजी रहता है।'
                : isHinglish
                  ? 'Aapka number private rehta hai.'
                  : 'Your number stays private.'}
            </strong>{' '}
            {isHi
              ? 'केवल लॉग इन के लिए उपयोग होता है। कभी बेचा नहीं जाता, कभी भी हटा सकते हैं।'
              : isHinglish
                ? 'Sirf sign-in ke liye use hota hai. Kabhi nahi becha jaata, kabhi bhi delete karein.'
                : 'Used only to sign you in. Never sold, never spammed, delete anytime.'}
          </div>

          {errorInfo && (
            <div className="errbox" role="alert">
              <div>{errorInfo.friendly}</div>
              {isPreviewDevEnvironment() && errorInfo.code && (
                <div className="errcode">{errorInfo.code}</div>
              )}
            </div>
          )}
        </div>

        <div className="fixed">
          {authMode === null ? null : stage === 'phone' ? (
            <button
              type="submit"
              form="phone-login-form"
              data-testid="login-send-code-btn"
              className="btn ns-gold-btn"
              style={{width: '100%', minHeight: '48px'}}
              disabled={busy || phoneInput.trim().length < 6}
            >
              {busy && <span className="ns-btn-spinner" data-testid="signin-spinner" aria-hidden="true" />}
              <span>
                {busy
                  ? isHi
                    ? 'OTP भेजा जा रहा है…'
                    : isHinglish
                      ? 'OTP bhej rahe hain…'
                      : 'Sending OTP…'
                  : !isFixedCode
                    ? isHi
                      ? 'OTP भेजें →'
                      : isHinglish
                        ? 'OTP bhejein →'
                        : 'Send OTP →'
                    : isHi
                      ? 'कोड भेजें →'
                      : isHinglish
                        ? 'Code bhejein →'
                        : 'Send code →'}
              </span>
            </button>
          ) : (
            <button
              type="submit"
              form="otp-verify-form"
              data-testid="otp-verify-btn"
              className="btn ns-gold-btn"
              style={{width: '100%', minHeight: '48px'}}
              disabled={busy || verifiedTick || otpCode.length !== OTP_LENGTH}
            >
              {busy && !verifiedTick && (
                <span className="ns-btn-spinner" data-testid="signin-spinner" aria-hidden="true" />
              )}
              <span>
                {verifiedTick
                  ? isHi
                    ? 'सत्यापित ✓'
                    : 'Verified ✓'
                  : busy
                    ? isHi
                      ? 'जाँच रहे हैं…'
                      : isHinglish
                        ? 'Verify kar rahe hain…'
                        : 'Verifying…'
                    : isNewAccount
                      ? isHi
                        ? 'सत्यापित करें और आगे बढ़ें →'
                        : isHinglish
                          ? 'Verify karein aur aage badhein →'
                          : 'Verify & continue →'
                      : isHi
                        ? 'सत्यापित करें →'
                        : isHinglish
                          ? 'Verify & sign in →'
                          : 'Verify & sign in →'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
