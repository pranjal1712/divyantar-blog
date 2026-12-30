import React, {useState} from 'react';
import {BRAND_NAME} from '../../../config/brand';
import {getUiStrings} from '../../lib/i18n';
import {useAppStore} from '../../store/useAppStore';

/**
 * 2-tap beta feedback survey (QA Report 6 Dec — Section 4):
 * - Tap 1: 0–10 NPS score
 * - Optional 1-line comment (never auto-focused so it never captures stray typing)
 * - Tap 2: Send (or "Later" which snoozes server-side for 7 days)
 */
export const ExitSurveyModal: React.FC = () => {
  const {state, dismissExitSurvey, submitExitSurvey} = useAppStore();
  const [nps, setNps] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!state.exitSurveyOpen || state.screen !== 'app' || state.tab !== 'home') {
    return null;
  }

  const ui = getUiStrings(state.language);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (nps === null) {
      setError(
        state.language === 'hi'
          ? 'कृपया 0 से 10 के बीच एक अंक चुनें।'
          : 'Please pick a score from 0 to 10.'
      );
      return;
    }
    setBusy(true);
    const res = await submitExitSurvey({
      nps,
      comment: comment.trim(),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
    }
  };

  return (
    <div
      className="sheetw on"
      role="dialog"
      aria-modal="true"
      data-testid="exit-survey-modal"
      aria-label={`${BRAND_NAME} quick feedback`}
      style={{zIndex: 90}}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) dismissExitSurvey();
      }}
    >
      <div className="sheet" style={{maxHeight: '82vh', overflowY: 'auto'}}>
        <div className="grab" />
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px'}}>
          <div>
            <h2 className="big" style={{fontSize: '19px', margin: 0}}>
              {ui.surveyTitle}
            </h2>
          </div>
          <button
            type="button"
            className="lnk"
            data-testid="survey-later-btn"
            disabled={busy}
            onClick={dismissExitSurvey}
            style={{margin: 0, fontSize: '13px', minHeight: '34px'}}
          >
            {ui.surveyLaterBtn}
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{display: 'grid', gap: '14px', marginTop: '14px'}}>
          <div>
            <div className="ct" style={{fontSize: '13.5px', marginBottom: '8px'}}>
              {ui.surveyNpsPrompt}
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(11, minmax(0, 1fr))',
                gap: '4px',
              }}
            >
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => {
                const active = nps === val;
                return (
                  <button
                    key={val}
                    type="button"
                    className="tnum"
                    data-testid={`survey-nps-${val}`}
                    onClick={() => setNps(val)}
                    aria-pressed={active}
                    style={{
                      minHeight: '42px',
                      borderRadius: '8px',
                      border: active ? '1.5px solid var(--p-artha)' : '1px solid var(--line)',
                      background: active ? 'var(--ink)' : 'var(--bg)',
                      color: active ? 'var(--ink-on-dark)' : 'var(--ink)',
                      fontSize: '12px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {val}
                  </button>
                );
              })}
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '11px',
                color: 'var(--mut)',
                marginTop: '4px',
              }}
            >
              <span>{ui.surveyNotLikely}</span>
              <span>{ui.surveyVeryLikely}</span>
            </div>
          </div>

          <input
            id="survey-comment"
            className="inp"
            type="text"
            maxLength={240}
            autoFocus={false}
            placeholder={ui.surveyCommentPlaceholder}
            aria-label={ui.surveyCommentPlaceholder}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            style={{minHeight: '42px', fontSize: '13.5px'}}
          />

          {error && (
            <div className="errbox" role="alert">
              {error}
            </div>
          )}

          <div style={{display: 'flex', gap: '8px', paddingBottom: '6px'}}>
            <button
              type="submit"
              className="btn gold"
              data-testid="survey-send-btn"
              disabled={busy || nps === null}
              style={{flex: 1, minHeight: '44px'}}
            >
              {busy ? ui.surveySendingBtn : ui.surveySendBtn}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
