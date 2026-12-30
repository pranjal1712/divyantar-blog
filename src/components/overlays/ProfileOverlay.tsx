import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  RecaptchaVerifier,
  reauthenticateWithPhoneNumber,
  signInWithPhoneNumber,
  type ConfirmationResult,
} from 'firebase/auth';
import {api} from '../../lib/api';
import {auth} from '../../lib/firebase';
import {
  COUNTRY_DIAL_CODES,
  computeProfileCompleteness,
  formatBirthDateDisplay,
  formatBirthPlaceDisplay,
  formatBirthTimeDisplay,
  formatDdmmyyyyAutoSlash,
  isoToDdmmyyyy,
  parseDdmmyyyyToIso,
} from '../../lib/validation';
import {getUiStrings, LANGUAGE_REGISTRY} from '../../lib/i18n';
import {isGoogleCalendarFeatureEnabled} from '../../lib/calendarConnect';
import {useAppStore} from '../../store/useAppStore';
import type {BirthPlace, LanguageCode, TimeConfidence} from '../../types/divtara';
import {PlaceAutocomplete} from '../PlaceAutocomplete';
import {Icon} from '../SvgSprites';
import {OverlayTopBar} from './OverlayTopBar';

const GENDER_OPTIONS: Array<{value: '' | 'female' | 'male' | 'non_binary' | 'prefer_not_to_say'; label: string}> = [
  {value: '', label: 'Select (optional)'},
  {value: 'female', label: 'Female'},
  {value: 'male', label: 'Male'},
  {value: 'non_binary', label: 'Non-binary'},
  {value: 'prefer_not_to_say', label: 'Prefer not to say'},
];

const RELATIONSHIP_OPTIONS: Array<{
  value: '' | 'single' | 'dating' | 'married' | 'divorced' | 'prefer_not_to_say';
  label: string;
}> = [
  {value: '', label: 'Select (optional)'},
  {value: 'single', label: 'Single'},
  {value: 'dating', label: 'In a relationship'},
  {value: 'married', label: 'Married'},
  {value: 'divorced', label: 'Divorced / Separated'},
  {value: 'prefer_not_to_say', label: 'Prefer not to say'},
];

const DAILY_REPORT_TIME_OPTIONS = [
  {value: '06:30', label: '6:30 AM IST'},
  {value: '07:30', label: '7:30 AM IST'},
  {value: '08:00', label: '8:00 AM IST'},
  {value: '09:00', label: '9:00 AM IST'},
  {value: '20:00', label: '8:00 PM IST'},
];

let pendingOpenDeleteMode = false;

export function requestOpenProfileDeleteMode(): void {
  pendingOpenDeleteMode = true;
}

export interface ProfileOverlayProps {
  initialMode?: 'edit' | 'delete';
}

export const ProfileOverlay: React.FC<ProfileOverlayProps> = ({initialMode}) => {
  const {
    state,
    initials,
    openOverlay,
    saveProfileEdits,
    changePhoneNumber,
    saveLanguagePreference,
    exportMyDataJson,
    deleteAccountAndData,
    signOutUser,
    showToast,
    connectCalendar,
    disconnectCalendar,
  } = useAppStore();

  const calendarFeatureEnabled = isGoogleCalendarFeatureEnabled();
  const [calendarBusy, setCalendarBusy] = useState(false);

  const ui = getUiStrings(state.language);
  const activeLanguages = LANGUAGE_REGISTRY.filter((entry) => entry.enabled);
  const [mode, setMode] = useState<'edit' | 'delete'>(() => {
    if (initialMode) return initialMode;
    if (pendingOpenDeleteMode) {
      pendingOpenDeleteMode = false;
      return 'delete';
    }
    return 'edit';
  });

  // Edit form draft state
  const [draftName, setDraftName] = useState(state.name);
  const [draftDobText, setDraftDobText] = useState(isoToDdmmyyyy(state.dob));
  const [draftTob, setDraftTob] = useState(state.tob);
  const [draftUnknownTime, setDraftUnknownTime] = useState(state.timeConfidence === 'unknown');
  const [draftPobText, setDraftPobText] = useState(
    state.pob || formatBirthPlaceDisplay(state.birthPlace)
  );
  const [draftPlace, setDraftPlace] = useState<BirthPlace | null>(state.birthPlace);
  const [draftGender, setDraftGender] = useState<
    '' | 'female' | 'male' | 'non_binary' | 'prefer_not_to_say'
  >(state.gender || '');
  const [draftRelStatus, setDraftRelStatus] = useState<
    '' | 'single' | 'dating' | 'married' | 'divorced' | 'prefer_not_to_say'
  >(state.relationshipStatus || '');
  const [draftOccupation, setDraftOccupation] = useState(state.occupation || '');
  const [draftCurrentCity, setDraftCurrentCity] = useState(state.currentCity || '');
  const [draftEmail, setDraftEmail] = useState(state.email || '');
  const [draftLanguage, setDraftLanguage] = useState<LanguageCode>(state.language);
  const [draftDailyReportTime, setDraftDailyReportTime] = useState(
    state.dailyReportTime || '08:00'
  );
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [placeDropdownOpen, setPlaceDropdownOpen] = useState(false);

  // Auth mode & allowed SMS countries
  const [authMode, setAuthMode] = useState<'fixed_code' | 'sms'>('fixed_code');
  const [smsAllowedCountries, setSmsAllowedCountries] = useState<string[]>(['IN']);

  // Inline mobile change via OTP
  const [phoneChangeOpen, setPhoneChangeOpen] = useState(false);
  const [newDialCode, setNewDialCode] = useState('+91');
  const [newPhoneInput, setNewPhoneInput] = useState('');
  const [phoneOtp, setPhoneOtp] = useState('');
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [phoneErr, setPhoneErr] = useState<string | null>(null);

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
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Delete confirmation & inline OTP re-auth state
  const [sendingOtp, setSendingOtp] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [reauthStage, setReauthStage] = useState<'idle' | 'otp' | 'code'>('idle');
  const [reauthOtp, setReauthOtp] = useState('');
  const reauthConfirmRef = useRef<ConfirmationResult | null>(null);
  const reauthRecaptchaRef = useRef<RecaptchaVerifier | null>(null);

  useEffect(() => {
    if (state.overlay === 'profile' && pendingOpenDeleteMode) {
      pendingOpenDeleteMode = false;
      setDeleteError(null);
      setReauthStage('idle');
      setReauthOtp('');
      setMode('delete');
    }
  }, [state.overlay]);

  useEffect(() => {
    setDraftName(state.name);
    setDraftDobText(isoToDdmmyyyy(state.dob));
    setDraftTob(state.tob);
    setDraftUnknownTime(state.timeConfidence === 'unknown');
    setDraftPobText(state.pob || formatBirthPlaceDisplay(state.birthPlace));
    setDraftPlace(state.birthPlace);
    setDraftGender(state.gender || '');
    setDraftRelStatus(state.relationshipStatus || '');
    setDraftOccupation(state.occupation || '');
    setDraftCurrentCity(state.currentCity || '');
    setDraftEmail(state.email || '');
    setDraftLanguage(state.language);
    setDraftDailyReportTime(state.dailyReportTime || '08:00');
  }, [
    state.name,
    state.dob,
    state.tob,
    state.timeConfidence,
    state.pob,
    state.birthPlace,
    state.gender,
    state.relationshipStatus,
    state.occupation,
    state.currentCity,
    state.email,
    state.language,
    state.dailyReportTime,
  ]);

  useEffect(() => {
    return () => {
      if (reauthRecaptchaRef.current) {
        try {
          reauthRecaptchaRef.current.clear();
        } catch {
          // ignore
        }
        reauthRecaptchaRef.current = null;
      }
    };
  }, []);

  const parsedDraftDobIso = useMemo(
    () => parseDdmmyyyyToIso(draftDobText) || (draftDobText.length === 10 && /^\d{4}-\d{2}-\d{2}$/.test(draftDobText) ? draftDobText : null),
    [draftDobText]
  );

  const liveCompletenessPct = useMemo(
    () =>
      computeProfileCompleteness({
        name: draftName,
        phone: state.phone,
        birthDate: parsedDraftDobIso || state.dob,
        birthTime: draftUnknownTime ? null : draftTob,
        timeConfidence: draftUnknownTime ? 'unknown' : 'exact',
        birthPlace: draftPlace,
        gender: draftGender,
        relationshipStatus: draftRelStatus,
        occupation: draftOccupation,
        currentCity: draftCurrentCity,
        email: draftEmail,
        language: draftLanguage,
        dailyReportTime: draftDailyReportTime,
      }),
    [
      draftName,
      state.phone,
      parsedDraftDobIso,
      state.dob,
      draftUnknownTime,
      draftTob,
      draftPlace,
      draftGender,
      draftRelStatus,
      draftOccupation,
      draftCurrentCity,
      draftEmail,
      draftLanguage,
      draftDailyReportTime,
    ]
  );

  const currentMonthKey = new Date().toISOString().slice(0, 7);
  const usedBirthEdits =
    state.birthCorrectionMonthKey === currentMonthKey
      ? (state.birthCorrectionsThisMonth ?? 0)
      : 0;
  const remainingBirthEdits = Math.max(0, 2 - usedBirthEdits);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setEditError(null);

    const isoDob = parsedDraftDobIso;
    if (!isoDob) {
      setEditError('Please enter your date of birth as DD/MM/YYYY.');
      return;
    }

    const nextConfidence: TimeConfidence = draftUnknownTime
      ? 'unknown'
      : state.timeConfidence === 'approximate'
        ? 'approximate'
        : 'exact';

    const fallbackCtx = state.ctx[state.sit]?.every((n) => n >= 0)
      ? state.ctx[state.sit].slice()
      : [0, 0, 0];

    setSaving(true);
    try {
      const result = await saveProfileEdits({
        name: draftName,
        birthDate: isoDob,
        birthTime: nextConfidence === 'unknown' ? null : draftTob,
        timeConfidence: nextConfidence,
        birthPlace: draftPlace,
        situation: state.sit,
        contextAnswers: fallbackCtx,
        note: state.note,
        language: draftLanguage,
        gender: draftGender,
        relationshipStatus: draftRelStatus,
        occupation: draftOccupation,
        currentCity: draftCurrentCity,
        email: draftEmail,
        dailyReportTime: draftDailyReportTime,
      });
      if (!result.ok) {
        setEditError(result.error);
        setSaving(false);
        return;
      }
      setSaving(false);
    } catch (err) {
      setEditError(
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : 'Could not save your changes right now. Please try again.'
      );
      setSaving(false);
    }
  };

  const handleConfirmPhoneChange = async () => {
    if (phoneBusy) return;
    setPhoneErr(null);
    setPhoneBusy(true);
    const res = await changePhoneNumber({
      phone: newPhoneInput,
      code: phoneOtp,
      defaultDialCode: newDialCode,
    });
    setPhoneBusy(false);
    if (!res.ok) {
      setPhoneErr(res.error);
      return;
    }
    setPhoneChangeOpen(false);
    setNewPhoneInput('');
    setPhoneOtp('');
  };

  const startReauthForDelete = async () => {
    const user = auth.currentUser;
    const rawPhone = (user?.phoneNumber || state.phone || '').trim();
    setDeleteError(null);
    if (!rawPhone) {
      setDeleteError('No verified phone number found on this account. Please contact support.');
      return;
    }

    setSendingOtp(true);
    try {
      const check = await api.checkOtpEligibility(rawPhone);
      const targetPhone = check.normalizedPhone || rawPhone;

      // Static code is allowed ONLY for TEST_PHONE_ALLOWLIST numbers
      if (check.flow === 'static_tester') {
        setReauthOtp('');
        setReauthStage('code');
        showToast('Enter your 6-digit verification code to confirm deletion.');
        return;
      }

      if (reauthRecaptchaRef.current) {
        try {
          reauthRecaptchaRef.current.clear();
        } catch {
          // ignore
        }
        reauthRecaptchaRef.current = null;
      }
      const verifier = new RecaptchaVerifier(auth, 'delete-recaptcha-container', {
        size: 'invisible',
      });
      reauthRecaptchaRef.current = verifier;

      const confirmation =
        user && user.phoneNumber && user.phoneNumber === targetPhone
          ? await reauthenticateWithPhoneNumber(user, targetPhone, verifier)
          : await signInWithPhoneNumber(auth, targetPhone, verifier);

      reauthConfirmRef.current = confirmation;
      setReauthOtp('');
      setReauthStage('otp');
      showToast('6-digit OTP sent to confirm account deletion.');
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : 'Could not send OTP right now. Please try again.';
      setDeleteError(message);
    } finally {
      setSendingOtp(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (deleting || sendingOtp) return;
    setDeleteError(null);

    if (reauthStage === 'idle') {
      await startReauthForDelete();
      return;
    }

    const code = reauthOtp.trim().replace(/\D/g, '');
    if (code.length !== 6) {
      setDeleteError('Enter the 6-digit OTP sent to your phone.');
      return;
    }

    setDeleting(true);
    try {
      if (reauthStage === 'otp') {
        if (!reauthConfirmRef.current) {
          setDeleteError('Please tap "Send OTP" first to request a fresh code.');
          setDeleting(false);
          return;
        }
        const credential = await reauthConfirmRef.current.confirm(code);
        const freshIdToken = await credential.user.getIdToken(true);
        await deleteAccountAndData({
          reauthIdToken: freshIdToken,
          reauthMode: 'firebase_sms',
        });
      } else {
        await deleteAccountAndData({
          reauthMode: 'static_code',
          code,
        });
      }
    } catch (error) {
      const errCode =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as {code?: unknown}).code)
          : '';
      if (errCode === 'auth/invalid-verification-code' || errCode === 'wrong_code') {
        setDeleteError('That 6-digit OTP did not match. Please check and try again.');
      } else if (errCode === 'auth/code-expired' || errCode === 'reauth_required') {
        setReauthStage('idle');
        setReauthOtp('');
        setDeleteError('Your OTP expired. Please tap "Send OTP" for a fresh code.');
      } else {
        setDeleteError(
          error instanceof Error && error.message.trim()
            ? error.message.trim()
            : 'Could not complete deletion right now. Please try again.'
        );
      }
      setDeleting(false);
    }
  };

  if (mode === 'delete') {
    const deletePhoneLabel = auth.currentUser?.phoneNumber || state.phone || 'your logged-in number';
    return (
      <>
        <OverlayTopBar title="Delete my account" />
        <div className="sec" style={{paddingBottom: '28px'}}>
          <div
            className="ns-glass"
            data-testid="delete-account-screen"
            style={{padding: '18px', display: 'grid', gap: '14px'}}
          >
            <div style={{fontFamily: 'var(--serif)', fontSize: '21px', color: '#FF8A8E'}}>
              Delete your account permanently?
            </div>
            <p style={{margin: 0, fontSize: '13.5px', lineHeight: 1.55, color: 'var(--ns-muted)'}}>
              This action cannot be undone. Permanently erasing your account will delete:
            </p>

            <ul
              data-testid="delete-erased-list"
              style={{
                margin: 0,
                paddingLeft: '18px',
                display: 'grid',
                gap: '6px',
                fontSize: '13.5px',
                lineHeight: 1.45,
                color: 'var(--ns-ivory)',
              }}
            >
              <li>Profile and birth details</li>
              <li>Birth charts and timing calculations</li>
              <li>Family profiles</li>
              <li>Asks and saved questions</li>
              <li>Reports, plans, and personal notes</li>
            </ul>

            <div
              data-testid="delete-retention-note"
              style={{
                padding: '10px 12px',
                borderRadius: '12px',
                border: '1px solid rgba(255,255,255,0.12)',
                background: 'rgba(255,255,255,0.04)',
                fontSize: '12.5px',
                lineHeight: 1.5,
                color: 'var(--ns-muted)',
              }}
            >
              Purchases history is kept only as required for tax and refund records.
            </div>

            <div
              style={{
                padding: '12px',
                borderRadius: '12px',
                border: '1px solid rgba(242, 169, 59, 0.28)',
                background: 'rgba(242, 169, 59, 0.07)',
                display: 'grid',
                gap: '6px',
              }}
            >
              <div style={{fontSize: '12px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#F7B84F'}}>
                Verify your number to continue
              </div>
              <div style={{fontSize: '13.5px', color: 'var(--ns-ivory)'}}>
                We will send a 6-digit OTP to <strong className="tnum">{deletePhoneLabel}</strong>.
              </div>
            </div>

            {reauthStage === 'idle' ? (
              <button
                type="button"
                className="ns-gold-btn"
                data-testid="delete-send-otp-btn"
                disabled={sendingOtp}
                onClick={() => void startReauthForDelete()}
                style={{minHeight: '48px'}}
              >
                {sendingOtp ? 'Sending OTP…' : 'Send OTP'}
              </button>
            ) : (
              <div className="fld" data-testid="inline-verify-delete-step" style={{marginTop: 0}}>
                <label htmlFor="delete-otp">
                  {reauthStage === 'otp'
                    ? `Enter the 6-digit OTP sent to ${deletePhoneLabel}`
                    : `Enter the 6-digit verification code for ${deletePhoneLabel}`}
                </label>
                <input
                  className="ns-input otp-inp"
                  id="delete-otp"
                  data-testid="delete-otp-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="• • • • • •"
                  value={reauthOtp}
                  onChange={(e) => setReauthOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  disabled={deleting}
                />
                <button
                  type="button"
                  className="lnk"
                  data-testid="delete-resend-otp-btn"
                  disabled={sendingOtp || deleting}
                  onClick={() => void startReauthForDelete()}
                  style={{justifySelf: 'start', fontSize: '12.5px', minHeight: '36px'}}
                >
                  {sendingOtp ? 'Sending…' : 'Resend OTP'}
                </button>
              </div>
            )}

            {deleteError && (
              <div className="errbox" role="alert">
                {deleteError}
              </div>
            )}

            <div id="delete-recaptcha-container" />

            <div style={{display: 'grid', gap: '8px', marginTop: '4px'}}>
              {reauthStage !== 'idle' && (
                <button
                  type="button"
                  className="btn danger"
                  data-testid="confirm-delete-btn"
                  disabled={deleting || reauthOtp.length !== 6}
                  onClick={() => void handleConfirmDelete()}
                  style={{
                    background: '#D9383E',
                    color: '#FBF5E6',
                    border: '1px solid rgba(255, 138, 142, 0.45)',
                    opacity: deleting || reauthOtp.length !== 6 ? 0.5 : 1,
                  }}
                >
                  {deleting ? 'Deleting permanently…' : 'Delete permanently'}
                </button>
              )}
              <button
                type="button"
                className="btn soft"
                disabled={deleting || sendingOtp}
                onClick={() => {
                  setMode('edit');
                  setReauthStage('idle');
                  setReauthOtp('');
                  setDeleteError(null);
                }}
              >
                Keep my account
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  const dobLabel = state.dob ? formatBirthDateDisplay(state.dob) : 'Date not set';
  const tobLabel = formatBirthTimeDisplay(
    state.timeConfidence === 'unknown' ? null : state.tob,
    state.timeConfidence
  );
  const placeLabel = state.birthPlace?.city || state.pob || 'Place not set';

  return (
    <>
      <OverlayTopBar title={state.language === 'hi' ? 'प्रोफ़ाइल संपादित करें' : 'Edit profile'} />
      <div className="sec" style={{paddingBottom: '36px'}}>
        {/* Header + Live Profile Completeness % */}
        <div
          className="ns-glass"
          data-testid="profile-completeness-card"
          style={{padding: '16px', display: 'grid', gap: '12px'}}
        >
          <div style={{display: 'flex', gap: '13px', alignItems: 'center'}}>
            <div
              className="av"
              style={{
                width: '52px',
                height: '52px',
                fontSize: '19px',
                background: 'linear-gradient(135deg, #F7B84F, #E8923A)',
                color: '#0E1030',
              }}
            >
              {initials}
            </div>
            <div style={{minWidth: 0, flex: 1}}>
              <div style={{fontFamily: 'var(--serif)', fontSize: '19px', color: 'var(--ns-ivory)'}}>
                {draftName.trim() || 'Friend'}
              </div>
              <div style={{fontSize: '12.5px', color: 'var(--ns-muted)'}}>
                {dobLabel} · {tobLabel} · {placeLabel}
              </div>
            </div>
            <div
              data-testid="profile-completeness-pct"
              className="tnum"
              style={{
                fontSize: '14px',
                fontWeight: 700,
                color: 'var(--ns-gold)',
                padding: '5px 10px',
                borderRadius: '999px',
                background: 'rgba(242, 169, 59, 0.16)',
                border: '1px solid rgba(242, 169, 59, 0.36)',
              }}
            >
              {liveCompletenessPct}%
            </div>
          </div>

          <div style={{display: 'grid', gap: '5px'}}>
            <div
              style={{
                height: '6px',
                borderRadius: '999px',
                background: 'rgba(255,255,255,0.1)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${liveCompletenessPct}%`,
                  height: '100%',
                  borderRadius: '999px',
                  background: 'linear-gradient(90deg, #F7B84F, #4FCB8A)',
                  transition: 'width 240ms ease',
                }}
              />
            </div>
            <div style={{fontSize: '11.5px', color: 'var(--ns-muted)'}}>
              Profile completeness · live preview ({liveCompletenessPct}%)
            </div>
          </div>
        </div>

        {/* Full Edit Profile Form */}
        <form onSubmit={handleSaveEdit} style={{display: 'grid', gap: '14px'}}>
          {/* Identity & Mobile */}
          <div className="ns-glass" style={{padding: '16px', display: 'grid', gap: '12px'}}>
            <div
              style={{
                fontSize: '10.5px',
                fontWeight: 700,
                letterSpacing: '0.11em',
                textTransform: 'uppercase',
                color: 'var(--ns-gold)',
              }}
            >
              Identity &amp; Mobile
            </div>

            <div className="fld" style={{margin: 0}}>
              <label htmlFor="ep-name">Name</label>
              <input
                className="ns-input"
                id="ep-name"
                data-testid="edit-profile-name"
                value={draftName}
                maxLength={60}
                onChange={(e) => setDraftName(e.target.value)}
              />
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '14px',
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.1)',
              }}
            >
              <div>
                <div style={{fontSize: '11.5px', color: 'var(--ns-muted)'}}>Mobile number</div>
                <div
                  data-testid="edit-profile-phone-display"
                  className="tnum"
                  style={{fontSize: '14px', fontWeight: 600, color: 'var(--ns-ivory)'}}
                >
                  {state.phone || 'Not set'}
                </div>
              </div>
              <button
                type="button"
                data-testid="edit-profile-change-phone-btn"
                onClick={() => {
                  setPhoneChangeOpen((v) => !v);
                  setPhoneErr(null);
                }}
                style={{
                  padding: '7px 12px',
                  borderRadius: '10px',
                  border: '1px solid rgba(242,169,59,0.4)',
                  background: 'rgba(242,169,59,0.14)',
                  color: 'var(--ns-gold)',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {phoneChangeOpen ? 'Cancel' : 'Change via OTP'}
              </button>
            </div>

            {phoneChangeOpen && (
              <div
                data-testid="edit-profile-phone-otp-box"
                style={{
                  padding: '12px',
                  borderRadius: '14px',
                  background: 'rgba(11, 12, 40, 0.6)',
                  border: '1px solid rgba(242, 169, 59, 0.3)',
                  display: 'grid',
                  gap: '8px',
                }}
              >
                <div style={{display: 'grid', gridTemplateColumns: '110px 1fr', gap: '8px'}}>
                  <select
                    className="ns-input"
                    value={newDialCode}
                    onChange={(e) => setNewDialCode(e.target.value)}
                    aria-label="Country code"
                    style={{minHeight: '42px', padding: '6px 8px', fontSize: '13px'}}
                  >
                    {(authMode === 'sms'
                      ? COUNTRY_DIAL_CODES.filter((c) => {
                          const map: Record<string, string[]> = {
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
                          return (map[c.code] ?? []).some((iso) => smsAllowedCountries.includes(iso));
                        })
                      : COUNTRY_DIAL_CODES
                    ).map((c) => (
                      <option
                        key={c.code}
                        value={c.code}
                        style={{background: '#0E1030', color: '#FBF5E6'}}
                      >
                        {c.code}
                      </option>
                    ))}
                  </select>
                  <input
                    className="ns-input"
                    type="tel"
                    inputMode="tel"
                    placeholder="New mobile number"
                    data-testid="edit-profile-new-phone"
                    value={newPhoneInput}
                    onChange={(e) => setNewPhoneInput(e.target.value)}
                    style={{minHeight: '42px', padding: '8px 12px', fontSize: '14px'}}
                  />
                </div>
                <div style={{display: 'flex', gap: '8px'}}>
                  <input
                    className="ns-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder={authMode === 'sms' ? 'Enter 6-digit SMS OTP' : 'Enter 6-digit code'}
                    data-testid="edit-profile-phone-otp"
                    value={phoneOtp}
                    onChange={(e) => setPhoneOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    style={{flex: 1, minHeight: '42px', padding: '8px 12px', fontSize: '14px'}}
                  />
                  <button
                    type="button"
                    className="ns-gold-btn"
                    data-testid="edit-profile-verify-phone-btn"
                    disabled={phoneBusy || !newPhoneInput.trim() || phoneOtp.length !== 6}
                    onClick={() => void handleConfirmPhoneChange()}
                    style={{width: 'auto', minHeight: '42px', padding: '0 16px', fontSize: '13px'}}
                  >
                    {phoneBusy ? 'Saving…' : 'Verify'}
                  </button>
                </div>
                {phoneErr && (
                  <div style={{fontSize: '12px', color: '#E5484D'}} role="alert">
                    {phoneErr}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Birth Details (max 2 edits per month; recomputes kundli/Disha/reports) */}
          <div
            className="ns-glass"
            style={{padding: '16px', display: 'grid', gap: '12px', position: 'relative', zIndex: 30}}
          >
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
              <span
                style={{
                  fontSize: '10.5px',
                  fontWeight: 700,
                  letterSpacing: '0.11em',
                  textTransform: 'uppercase',
                  color: 'var(--ns-gold)',
                }}
              >
                Birth Details (Kundli)
              </span>
              <span
                data-testid="birth-edits-remaining"
                className="tnum"
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  color: remainingBirthEdits > 0 ? 'var(--ns-muted)' : '#E5484D',
                }}
              >
                {remainingBirthEdits}/2 birth edits left this month
              </span>
            </div>

            <div className="two">
              <div className="fld" style={{margin: 0}}>
                <label htmlFor="ep-dob">Date of birth (DD/MM/YYYY)</label>
                <input
                  className="ns-input tnum"
                  id="ep-dob"
                  data-testid="edit-profile-dob"
                  type="text"
                  inputMode="numeric"
                  placeholder="DD/MM/YYYY"
                  maxLength={10}
                  value={draftDobText}
                  onChange={(e) => setDraftDobText(formatDdmmyyyyAutoSlash(e.target.value))}
                />
              </div>
              <div className="fld" style={{margin: 0}}>
                <label htmlFor="ep-tob">Time of birth</label>
                <input
                  className="ns-input"
                  id="ep-tob"
                  data-testid="edit-profile-tob"
                  type="time"
                  value={draftUnknownTime ? '' : draftTob}
                  disabled={draftUnknownTime}
                  onChange={(e) => setDraftTob(e.target.value)}
                />
              </div>
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '13px',
                color: 'var(--ns-muted)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={draftUnknownTime}
                data-testid="edit-profile-unknown-time"
                onChange={(e) => {
                  const checked = e.target.checked;
                  setDraftUnknownTime(checked);
                  if (checked) setDraftTob('');
                }}
                style={{width: '18px', height: '18px', accentColor: '#F2A93B'}}
              />
              <span>I don&apos;t know my exact birth time</span>
            </label>

            <PlaceAutocomplete
              id="ep-pob"
              value={draftPobText}
              selectedPlace={draftPlace}
              onTextChange={(txt) => {
                setDraftPobText(txt);
                if (draftPlace && formatBirthPlaceDisplay(draftPlace) !== txt) {
                  setDraftPlace(null);
                }
                if (editError) setEditError(null);
              }}
              onSelectPlace={(p) => {
                setDraftPlace(p);
                if (editError) setEditError(null);
              }}
              onOpenChange={setPlaceDropdownOpen}
            />

            <div style={{fontSize: '12px', color: 'var(--ns-muted)', lineHeight: 1.45}}>
              Changing birth details automatically recomputes your Kundli, Disha windows, and reports (up to 2 corrections per calendar month).
            </div>
          </div>

          {/* Optional Personal Details */}
          <div className="ns-glass" style={{padding: '16px', display: 'grid', gap: '12px'}}>
            <div
              style={{
                fontSize: '10.5px',
                fontWeight: 700,
                letterSpacing: '0.11em',
                textTransform: 'uppercase',
                color: 'var(--ns-gold)',
              }}
            >
              Optional Personal Details
            </div>

            <div className="two">
              <div className="fld" style={{margin: 0}}>
                <label htmlFor="ep-gender">Gender</label>
                <select
                  className="ns-input"
                  id="ep-gender"
                  data-testid="edit-profile-gender"
                  value={draftGender}
                  onChange={(e) =>
                    setDraftGender(
                      e.target.value as '' | 'female' | 'male' | 'non_binary' | 'prefer_not_to_say'
                    )
                  }
                >
                  {GENDER_OPTIONS.map((opt) => (
                    <option
                      key={opt.value}
                      value={opt.value}
                      style={{background: '#0E1030', color: '#FBF5E6'}}
                    >
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fld" style={{margin: 0}}>
                <label htmlFor="ep-rel">Relationship status</label>
                <select
                  className="ns-input"
                  id="ep-rel"
                  data-testid="edit-profile-relationship"
                  value={draftRelStatus}
                  onChange={(e) =>
                    setDraftRelStatus(
                      e.target.value as
                        | ''
                        | 'single'
                        | 'dating'
                        | 'married'
                        | 'divorced'
                        | 'prefer_not_to_say'
                    )
                  }
                >
                  {RELATIONSHIP_OPTIONS.map((opt) => (
                    <option
                      key={opt.value}
                      value={opt.value}
                      style={{background: '#0E1030', color: '#FBF5E6'}}
                    >
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="two">
              <div className="fld" style={{margin: 0}}>
                <label htmlFor="ep-occupation">Occupation</label>
                <input
                  className="ns-input"
                  id="ep-occupation"
                  data-testid="edit-profile-occupation"
                  maxLength={80}
                  placeholder="e.g. Software engineer"
                  value={draftOccupation}
                  onChange={(e) => setDraftOccupation(e.target.value)}
                />
              </div>
              <div className="fld" style={{margin: 0}}>
                <label htmlFor="ep-city">Current city</label>
                <input
                  className="ns-input"
                  id="ep-city"
                  data-testid="edit-profile-city"
                  maxLength={80}
                  placeholder="e.g. Bengaluru"
                  value={draftCurrentCity}
                  onChange={(e) => setDraftCurrentCity(e.target.value)}
                />
              </div>
            </div>

            <div className="fld" style={{margin: 0}}>
              <label htmlFor="ep-email">Email (optional)</label>
              <input
                className="ns-input"
                id="ep-email"
                data-testid="edit-profile-email"
                type="email"
                maxLength={120}
                placeholder="you@example.com"
                value={draftEmail}
                onChange={(e) => setDraftEmail(e.target.value)}
              />
            </div>
          </div>

          {/* Language & Daily Report Time */}
          <div className="ns-glass" data-testid="profile-language-card" style={{padding: '16px', display: 'grid', gap: '12px'}}>
            <div
              style={{
                fontSize: '10.5px',
                fontWeight: 700,
                letterSpacing: '0.11em',
                textTransform: 'uppercase',
                color: 'var(--ns-gold)',
              }}
            >
              {ui.langProfileTitle} &amp; Daily Report Time
            </div>

            <div style={{display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '7px'}}>
              {activeLanguages.map((entry) => {
                const code = entry.code as LanguageCode;
                const selected = draftLanguage === code;
                return (
                  <button
                    key={code}
                    type="button"
                    data-testid={`profile-lang-${code}`}
                    aria-pressed={selected}
                    onClick={() => {
                      setDraftLanguage(code);
                      void saveLanguagePreference(code);
                    }}
                    style={{
                      minHeight: '42px',
                      borderRadius: '12px',
                      border: selected
                        ? '1.5px solid var(--ns-gold)'
                        : '1px solid rgba(255,255,255,0.14)',
                      background: selected
                        ? 'rgba(242, 169, 59, 0.2)'
                        : 'rgba(255,255,255,0.04)',
                      color: selected ? 'var(--ns-gold)' : 'var(--ns-ivory)',
                      fontSize: '13px',
                      fontWeight: selected ? 700 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    {entry.nativeLabel}
                  </button>
                );
              })}
            </div>

            <div className="fld" style={{margin: 0}}>
              <label htmlFor="ep-daily-time">Daily report time</label>
              <select
                className="ns-input"
                id="ep-daily-time"
                data-testid="edit-profile-daily-time"
                value={draftDailyReportTime}
                onChange={(e) => setDraftDailyReportTime(e.target.value)}
              >
                {DAILY_REPORT_TIME_OPTIONS.map((opt) => (
                  <option
                    key={opt.value}
                    value={opt.value}
                    style={{background: '#0E1030', color: '#FBF5E6'}}
                  >
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {editError && !placeDropdownOpen && (
            <div className="errbox" role="alert" data-testid="edit-profile-error" style={{position: 'relative', zIndex: 1}}>
              {editError}
            </div>
          )}

          <button
            type="submit"
            className="ns-gold-btn"
            data-testid="edit-profile-save-btn"
            disabled={saving}
          >
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </form>

        {/* Calendar Optional Connect */}
        {calendarFeatureEnabled && (
          <div className="ns-glass" data-testid="profile-calendar-card" style={{padding: '16px', display: 'grid', gap: '8px'}}>
            <div style={{fontSize: '14px', fontWeight: 600, color: 'var(--ns-ivory)'}}>
              Connect Google Calendar (optional)
            </div>
            <p style={{margin: 0, fontSize: '12.5px', color: 'var(--ns-muted)'}}>
              {"Read-only access — we only read today's event titles to prefill \"What's happening today\". Easy to disconnect anytime."}
            </p>
            {state.calendarConnected ? (
              <div style={{display: 'grid', gap: '8px'}}>
                <div style={{fontSize: '13px', color: 'var(--ns-ivory)', fontWeight: 600}}>
                  Connected · {state.calendarEvents.length} event
                  {state.calendarEvents.length === 1 ? '' : 's'} found for today
                </div>
                <button type="button" className="btn soft" onClick={disconnectCalendar}>
                  Disconnect Google Calendar
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn soft"
                disabled={calendarBusy}
                onClick={async () => {
                  setCalendarBusy(true);
                  await connectCalendar();
                  setCalendarBusy(false);
                }}
              >
                {calendarBusy ? 'Connecting…' : 'Connect Google Calendar'}
              </button>
            )}
          </div>
        )}

        {/* Quick Links */}
        <div className="card lst">
          <button type="button" className="li" onClick={() => openOverlay('chart')}>
            <span className="ib">
              <Icon name="chart" />
            </span>
            <span>
              <b>{ui.profileMyChart}</b>
            </span>
            <span>
              <Icon name="chev" />
            </span>
          </button>
          <button type="button" className="li" onClick={() => openOverlay('personal_context')}>
            <span className="ib">
              <Icon name="doc" />
            </span>
            <span>
              <b>{ui.profileWhatKnows}</b>
            </span>
            <span>
              <Icon name="chev" />
            </span>
          </button>
        </div>

        {/* Privacy & DPDP Controls */}
        <div className="ns-glass" style={{padding: '16px', display: 'grid', gap: '10px'}}>
          <div style={{fontSize: '14px', fontWeight: 600, color: 'var(--ns-ivory)'}}>
            {ui.profilePrivacyTitle}
          </div>
          <p style={{margin: 0, fontSize: '12.5px', color: 'var(--ns-muted)', lineHeight: 1.5}}>
            {state.language === 'hi'
              ? 'आपके जन्म विवरण और नोट्स भारत (मुंबई क्षेत्र) में निजी रूप से सहेजे जाते हैं और आपकी अनुमति के बिना कभी साझा नहीं किए जाते।'
              : 'Your birth details and check-ins are stored privately in India (Mumbai region) and never shared without your consent.'}
          </p>
          <button type="button" className="btn soft" onClick={() => void exportMyDataJson()}>
            {ui.profileExportBtn}
          </button>
          <button type="button" className="btn soft" onClick={() => void signOutUser()}>
            {ui.profileSignOutBtn}
          </button>
          <button
            type="button"
            className="btn danger-line"
            onClick={() => {
              setDeleteError(null);
              setReauthStage('idle');
              setMode('delete');
            }}
          >
            {ui.profileDeleteBtn}
          </button>
        </div>
      </div>
    </>
  );
};
