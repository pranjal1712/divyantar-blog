import React, {useMemo, useState} from 'react';
import {getPillarShortTag} from '../../lib/pillars';
import {useAppStore} from '../../store/useAppStore';

export const IntakeScreen: React.FC = () => {
  const {state, setIntakeAnswer, goScreen, completeOnboarding} = useAppStore();
  const questions = state.onboarding?.intakeQuestions?.[state.sit] ?? [];
  const orderedQuestions = useMemo(
    () => [
      ...questions.filter((q) => q.situation !== 'all'),
      ...questions.filter((q) => q.situation === 'all'),
    ],
    [questions]
  );

  const [stepIdx, setStepIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const totalSteps = Math.max(1, orderedQuestions.length);
  const safeIdx = Math.min(stepIdx, totalSteps - 1);
  const currentQ = orderedQuestions[safeIdx] ?? null;
  const isLastStep = safeIdx >= orderedQuestions.length - 1;
  const progressPct = Math.round(((safeIdx + 1) / totalSteps) * 100);

  const handleComplete = async () => {
    if (saving) return;
    setErrorMsg(null);
    setSaving(true);
    try {
      const result = await completeOnboarding();
      if (!result.ok) {
        setErrorMsg(result.error);
        setSaving(false);
      }
    } catch (err) {
      const realReason =
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : 'Network error while saving your details. Please check your connection and try again.';
      setErrorMsg(realReason);
      setSaving(false);
    }
  };

  const handlePrimaryAction = () => {
    if (!isLastStep) {
      setErrorMsg(null);
      setStepIdx((prev) => prev + 1);
      return;
    }
    void handleComplete();
  };

  const handleBack = () => {
    setErrorMsg(null);
    if (safeIdx > 0) {
      setStepIdx((prev) => prev - 1);
    } else {
      goScreen('context');
    }
  };

  const val = currentQ ? state.intakeAnswers[currentQ.fieldKey] ?? '' : '';

  return (
    <div className="flow flow-step" data-testid="onboarding-intake-stepped">
      <div className="flow-inner">
        <div className="sth">
          <div className="prog" aria-label={`Final specifics progress ${progressPct}%`}>
            <i style={{width: `${progressPct}%`}} />
          </div>
          <div className="stxt tnum">
            {getPillarShortTag(state.primaryFocus, state.language)} · Final question {safeIdx + 1}{' '}
            of {totalSteps}
          </div>
        </div>

        <div className="flow-pad" style={{display: 'grid', gap: '16px', alignContent: 'start'}}>
          {currentQ ? (
            <div>
              <div className="lbl2" style={{color: 'var(--gold-ink)', marginBottom: '6px'}}>
                Optional · makes your plan more specific
              </div>
              <label
                className="big"
                htmlFor={`intake-${currentQ.fieldKey}`}
                style={{display: 'block', fontSize: '25px', lineHeight: 1.25}}
              >
                {currentQ.label}
              </label>

              {currentQ.inputType === 'chips' && currentQ.options && currentQ.options.length > 0 ? (
                <div style={{display: 'grid', gap: '8px', marginTop: '16px'}}>
                  {currentQ.options.map((opt) => {
                    const active = val === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setIntakeAnswer(currentQ.fieldKey, active ? '' : opt)}
                        style={{
                          minHeight: '50px',
                          padding: '12px 14px',
                          borderRadius: '12px',
                          textAlign: 'left',
                          border: active ? '1.5px solid var(--ink)' : '1px solid var(--line)',
                          background: active ? 'var(--gold-soft)' : 'var(--card)',
                          color: 'var(--ink)',
                          fontSize: '15px',
                          fontWeight: active ? 700 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="fld" style={{marginTop: '16px'}}>
                  <input
                    className="inp"
                    id={`intake-${currentQ.fieldKey}`}
                    value={val}
                    onChange={(e) => setIntakeAnswer(currentQ.fieldKey, e.target.value.slice(0, 160))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handlePrimaryAction();
                    }}
                    maxLength={160}
                    placeholder={currentQ.placeholder || 'Type a short answer (any text or date works)'}
                    style={{minHeight: '50px', fontSize: '16px'}}
                  />
                </div>
              )}
            </div>
          ) : (
            <div>
              <h1 className="big" style={{fontSize: '25px', lineHeight: 1.25}}>
                Ready to build your Apni Disha
              </h1>
              <p className="cs" style={{marginTop: '6px'}}>
                Tap below to create your personalized timing windows and first 90-day step.
              </p>
            </div>
          )}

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
            disabled={saving}
            style={{minHeight: '50px'}}
            onClick={handlePrimaryAction}
          >
            {saving
              ? 'Saving your details…'
              : isLastStep
                ? 'Create my summary'
                : 'Next →'}
          </button>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              width: '100%',
            }}
          >
            <button
              type="button"
              className="back"
              disabled={saving}
              style={{minHeight: '40px'}}
              onClick={handleBack}
            >
              Back
            </button>
            <button
              type="button"
              className="back"
              disabled={saving}
              style={{minHeight: '40px'}}
              onClick={() => void handleComplete()}
            >
              {isLastStep ? 'Skip & finish' : 'Skip rest & finish'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
