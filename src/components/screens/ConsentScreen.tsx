import React, {useState} from 'react';
import {BRAND_NAME} from '../../../config/brand';
import {useAppStore} from '../../store/useAppStore';
import type {LanguageCode} from '../../types/divtara';
import {Icon} from '../SvgSprites';

const LANG_OPTIONS: Array<{code: LanguageCode; label: string}> = [
  {code: 'en', label: 'English'},
  {code: 'hinglish', label: 'Hinglish'},
  {code: 'hi', label: 'हिन्दी'},
];

export const ConsentScreen: React.FC = () => {
  const {state, setLanguage, submitConsent, signOutUser} = useAppStore();
  const [accepted, setAccepted] = useState(false);
  const [showPolicy, setShowPolicy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canContinue = accepted && !busy;

  const handleContinue = async () => {
    if (!canContinue) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      await submitConsent();
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : 'Could not save your consent right now. Please try again.'
      );
      setBusy(false);
    }
  };

  return (
    <div className="flow flow-step" data-testid="onboarding-consent-screen">
      <div className="flow-inner">
        <div className="sth">
          <div className="prog" aria-label="Setup progress 50%">
            <i style={{width: '50%'}} />
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <div className="stxt">Step 1 of 2 · Privacy</div>
            <div style={{display: 'flex', gap: '4px'}} role="group" aria-label="Language">
              {LANG_OPTIONS.map((opt) => {
                const active = state.language === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => setLanguage(opt.code)}
                    style={{
                      padding: '4px 9px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: active ? 700 : 500,
                      border: active ? '1px solid var(--ink)' : '1px solid var(--line)',
                      background: active ? 'var(--gold-soft)' : 'transparent',
                      color: 'var(--ink)',
                      cursor: 'pointer',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flow-pad">
          <h1 className="big" style={{fontSize: '25px'}}>
            Your privacy comes first
          </h1>
          <p className="cs" style={{marginTop: '6px'}}>
            {BRAND_NAME} uses your birth details only to calculate your personal timing and answer
            your questions calmly. Everything stays private in India and you can delete it anytime.
          </p>

          <div className="card" style={{marginTop: '18px'}}>
            <label className="consent-item">
              <input
                type="checkbox"
                data-testid="consent-single-checkbox"
                checked={accepted}
                onChange={(e) => setAccepted(e.target.checked)}
              />
              <span>
                <b>
                  I am 18 or older and agree to {BRAND_NAME} storing my birth details to give me
                  personal guidance (
                  <button
                    type="button"
                    className="lnk-inline"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setShowPolicy(true);
                    }}
                  >
                    Privacy & DPDP Notice
                  </button>
                  )
                </b>
                <small>
                  Stored privately in India (Mumbai region). View, edit, export as JSON, or delete
                  all your data anytime from the You tab. Read our full{' '}
                  <a href="/privacy" target="_blank" rel="noopener noreferrer" className="lnk-inline">
                    Privacy Policy
                  </a>{' '}
                  and{' '}
                  <a href="/terms" target="_blank" rel="noopener noreferrer" className="lnk-inline">
                    Terms
                  </a>
                  .
                </small>
              </span>
            </label>
          </div>

          {errorMsg && (
            <div className="errbox" role="alert">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="fixed">
          <button
            type="button"
            className="btn gold"
            disabled={!canContinue}
            onClick={handleContinue}
          >
            {busy ? 'Saving…' : 'Continue →'}
          </button>
          <button
            type="button"
            className="back"
            style={{justifySelf: 'center'}}
            disabled={busy}
            onClick={() => void signOutUser()}
          >
            Sign out
          </button>
        </div>
      </div>

      <div
        className={`sheetw${showPolicy ? ' on' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Privacy Policy"
        onClick={(e) => {
          if (e.target === e.currentTarget) setShowPolicy(false);
        }}
      >
        <div className="sheet">
          <div className="grab" />
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
            <h2 className="big" style={{fontSize: '20px'}}>
              {BRAND_NAME} Privacy & DPDP Notice
            </h2>
            <button
              type="button"
              className="back"
              onClick={() => setShowPolicy(false)}
              aria-label="Close privacy policy"
            >
              <Icon name="x" />
            </button>
          </div>

          <div style={{display: 'grid', gap: '10px', marginTop: '12px'}}>
            <p className="cs">
              <b>What we store:</b> Your phone number for sign-in, your name, birth date, optional
              birth time, birth place coordinates, your chosen area of life, and questions you ask.
            </p>
            <p className="cs">
              <b>Why we store it:</b> Strictly to calculate your chart timing and give you calm,
              practical guidance. We never sell your data or share it with advertisers.
            </p>
            <p className="cs">
              <b>Third-party processing:</b> Guidance text is generated using privacy-redacted
              summaries (your phone number and exact personal identifiers are stripped before any AI
              writer call). Data is encrypted in Google Cloud Firestore in Mumbai, India
              (asia-south1).
            </p>
            <p className="cs">
              <b>Your DPDP rights:</b> Open “What {BRAND_NAME} knows about you” in the You tab at
              any time to view, edit, or remove individual items, download all your data as JSON, or
              permanently delete your account and all stored records.
            </p>
          </div>

          <button
            type="button"
            className="btn"
            style={{marginTop: '16px'}}
            onClick={() => setShowPolicy(false)}
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
