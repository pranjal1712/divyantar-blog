import React, {useState} from 'react';
import {
  CLIENT_PILLARS,
  getPillarLabel,
  getPillarSubtitle,
  pickDefaultPrimaryFocusClient,
} from '../../lib/pillars';
import {getFirstName} from '../../lib/homeProfileHelpers';
import {useAppStore} from '../../store/useAppStore';
import type {PillarKey} from '../../types/compass';
import {getPillarCssVars, PillarCompassRadar} from '../compass/InkDaylightPrimitives';

const SCALE_OPTIONS: readonly {score: number; label: string}[] = [
  {score: 1, label: '1 · Unsettled right now'},
  {score: 2, label: '2 · Feels heavy'},
  {score: 3, label: '3 · Mixed — up and down'},
  {score: 4, label: '4 · Mostly steady'},
  {score: 5, label: '5 · Calm and settled'},
];

const TOTAL_SITUATION_STEPS = CLIENT_PILLARS.length + 2; // 5 pillar ratings + optional unsettled note + primary focus confirm

export const SituationScreen: React.FC = () => {
  const {
    state,
    setPillarRating,
    setPrimaryFocus,
    setSecondaryFocus,
    setUnsettledNote,
    goScreen,
  } = useAppStore();

  const [stepIdx, setStepIdx] = useState(0);
  const [manualFocusChosen, setManualFocusChosen] = useState(false);

  const displayName = getFirstName(state.name, 'Friend');
  const progressPct = Math.round(((stepIdx + 1) / TOTAL_SITUATION_STEPS) * 100);

  const handleRate = (pillar: PillarKey, score: number) => {
    setPillarRating(pillar, score);
    if (!manualFocusChosen) {
      const nextRatings = {...state.pillarRatings, [pillar]: score};
      const recommended = pickDefaultPrimaryFocusClient(nextRatings);
      setPrimaryFocus(recommended);
    }
  };

  const handleSelectPrimary = (pillar: PillarKey) => {
    setManualFocusChosen(true);
    setPrimaryFocus(pillar);
  };

  const handleSelectSecondary = (pillar: PillarKey) => {
    if (pillar === state.primaryFocus) return;
    setSecondaryFocus(state.secondaryFocus === pillar ? null : pillar);
  };

  const handleNext = () => {
    if (stepIdx < TOTAL_SITUATION_STEPS - 1) {
      setStepIdx((prev) => prev + 1);
    } else {
      goScreen('context');
    }
  };

  const handleBack = () => {
    if (stepIdx > 0) {
      setStepIdx((prev) => prev - 1);
    } else {
      goScreen('about');
    }
  };

  const activePillar = stepIdx < CLIENT_PILLARS.length ? CLIENT_PILLARS[stepIdx] : null;

  return (
    <div className="flow flow-step" data-testid="onboarding-situation-stepped">
      <div className="flow-inner">
        <div className="sth">
          <div className="prog" aria-label={`Life areas progress ${progressPct}%`}>
            <i style={{width: `${progressPct}%`}} />
          </div>
          <div className="stxt tnum">
            Your life areas · Question {stepIdx + 1} of {TOTAL_SITUATION_STEPS}
          </div>
        </div>

        <div className="flow-pad" style={{display: 'grid', gap: '16px', alignContent: 'start'}}>
          {/* Sub-steps 0..4: One life area rating per screen */}
          {activePillar && (
            <div>
              <div
                className="lbl2"
                style={{color: getPillarCssVars(activePillar.key).fg, marginBottom: '6px'}}
              >
                Area {stepIdx + 1} of {CLIENT_PILLARS.length}
              </div>
              <h1 className="big" style={{fontSize: '25px', lineHeight: 1.25}}>
                How settled does {getPillarLabel(activePillar.key, state.language)} feel?
              </h1>
              <p className="cs" style={{marginTop: '6px'}}>
                {getPillarSubtitle(activePillar.key, state.language)}
              </p>

              <div
                role="group"
                aria-label={`Rate ${activePillar.name_en} from 1 to 5`}
                style={{display: 'grid', gap: '8px', marginTop: '16px'}}
              >
                {SCALE_OPTIONS.map((opt) => {
                  const active = (state.pillarRatings[activePillar.key] ?? 3) === opt.score;
                  const palette = getPillarCssVars(activePillar.key);
                  return (
                    <button
                      key={opt.score}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleRate(activePillar.key, opt.score)}
                      style={{
                        minHeight: '50px',
                        padding: '10px 14px',
                        borderRadius: '12px',
                        textAlign: 'left',
                        border: active ? `1.5px solid ${palette.fg}` : '1px solid var(--line)',
                        background: active ? palette.bg : 'var(--card)',
                        color: active ? palette.fg : 'var(--ink)',
                        fontSize: '15px',
                        fontWeight: active ? 700 : 500,
                        cursor: 'pointer',
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sub-step 5: One optional unsettled note */}
          {stepIdx === CLIENT_PILLARS.length && (
            <div>
              <h1 className="big" style={{fontSize: '25px', lineHeight: 1.25}}>
                {displayName}, what feels most unsettled right now?
              </h1>
              <p className="cs" style={{marginTop: '6px'}}>
                Optional — one short sentence helps us tailor your timing windows.
              </p>
              <div className="fld" style={{marginTop: '16px'}}>
                <label htmlFor="f-unsettled">Your note (optional)</label>
                <textarea
                  id="f-unsettled"
                  className="inp"
                  rows={3}
                  maxLength={200}
                  value={state.unsettledNote}
                  onChange={(e) => setUnsettledNote(e.target.value)}
                  placeholder="e.g. Unsure whether to switch roles before August or build a savings cushion first."
                  style={{height: 'auto', padding: '12px', fontSize: '15px', resize: 'vertical'}}
                />
                <div className="tnum" style={{fontSize: '12px', color: 'var(--mut)', textAlign: 'right', marginTop: '4px'}}>
                  {state.unsettledNote.length}/200
                </div>
              </div>
            </div>
          )}

          {/* Sub-step 6: Confirm primary focus + optional secondary focus */}
          {stepIdx === CLIENT_PILLARS.length + 1 && (
            <div style={{display: 'grid', gap: '14px'}}>
              <div>
                <h1 className="big" style={{fontSize: '25px', lineHeight: 1.25}}>
                  Which area do you want to focus on first?
                </h1>
                <p className="cs" style={{marginTop: '6px'}}>
                  We picked your lowest-rated area — tap any other if you prefer.
                </p>
              </div>

              <div className="card" style={{padding: '12px'}}>
                <PillarCompassRadar
                  ratings={state.pillarRatings}
                  primaryFocus={state.primaryFocus}
                  language={state.language}
                  size={212}
                />
              </div>

              <div style={{display: 'grid', gap: '8px'}}>
                <div className="ql">Primary focus</div>
                {CLIENT_PILLARS.map((pillar) => {
                  const active = state.primaryFocus === pillar.key;
                  const palette = getPillarCssVars(pillar.key);
                  return (
                    <button
                      key={pillar.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectPrimary(pillar.key)}
                      style={{
                        minHeight: '48px',
                        padding: '10px 14px',
                        borderRadius: '12px',
                        textAlign: 'left',
                        border: active ? `1.5px solid ${palette.fg}` : '1px solid var(--line)',
                        background: active ? palette.bg : 'var(--card)',
                        color: active ? palette.fg : 'var(--ink)',
                        fontSize: '14.5px',
                        fontWeight: active ? 700 : 500,
                        cursor: 'pointer',
                      }}
                    >
                      {getPillarLabel(pillar.key, state.language)} · {state.pillarRatings[pillar.key] ?? 3}/5
                    </button>
                  );
                })}
              </div>

              <div>
                <div className="ql" style={{marginBottom: '6px'}}>
                  Optional second area
                </div>
                <div className="opts">
                  {CLIENT_PILLARS.filter((p) => p.key !== state.primaryFocus).map((pillar) => (
                    <button
                      key={pillar.key}
                      type="button"
                      className="opt"
                      aria-pressed={state.secondaryFocus === pillar.key}
                      onClick={() => handleSelectSecondary(pillar.key)}
                      style={{minHeight: '44px'}}
                    >
                      {getPillarLabel(pillar.key, state.language)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="fixed">
          <button
            type="button"
            className="btn gold"
            style={{minHeight: '50px'}}
            onClick={handleNext}
          >
            {stepIdx < TOTAL_SITUATION_STEPS - 1
              ? 'Next →'
              : `Continue with ${getPillarLabel(state.primaryFocus, state.language)} →`}
          </button>
          <button
            type="button"
            className="back"
            style={{justifySelf: 'center', minHeight: '40px'}}
            onClick={handleBack}
          >
            Back
          </button>
        </div>
      </div>
    </div>
  );
};
