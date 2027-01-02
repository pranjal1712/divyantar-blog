import React, {useEffect, useRef, useState} from 'react';
import {api} from '../../lib/api';
import {formatMeasuredConfidence} from '../../lib/confidence';
import {auth} from '../../lib/firebase';
import {CLIENT_PILLARS, getPillarLabel} from '../../lib/pillars';
import {useAppStore} from '../../store/useAppStore';
import type {PillarKey} from '../../types/compass';
import type {HelpIntentKey} from '../../types/divtara';

const HELP_INTENTS: Array<{key: HelpIntentKey; label: string; hint: string}> = [
  {
    key: 'ask_question',
    label: 'Ask a specific question',
    hint: 'Get a clear, calm timing answer right away',
  },
  {
    key: 'decision_timing',
    label: 'Timing for a decision',
    hint: 'See when to act and when to pause',
  },
  {
    key: 'area_guidance',
    label: 'Guidance for an area of life',
    hint: 'Focus on Career & Work, Money, Love & Family, Peace of Mind, or Health',
  },
  {
    key: 'just_clarity',
    label: 'I just want to know where I stand',
    hint: 'Start with today’s timing and a simple next step',
  },
];

export const FirstReadingScreen: React.FC = () => {
  const {state, setHelpIntent, completePhase4Onboarding, goScreen} = useAppStore();
  const [selectedIntent, setSelectedIntent] = useState<HelpIntentKey | null>(state.helpIntent);
  const [selectedArea, setSelectedArea] = useState<PillarKey>(state.primaryFocus || 'dharma');
  const [mindText, setMindText] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const trackedRef = useRef(false);

  const reading = state.firstReading;

  // Record first_reading_shown funnel metric once when First Reading appears
  useEffect(() => {
    if (!reading || trackedRef.current) return;
    trackedRef.current = true;
    const elapsedMs = Math.max(0, Date.now() - (state.onboardingStartedAt || Date.now()));
    let visitorKey = 'client';
    try {
      visitorKey = window.localStorage.getItem('divyantar_visitor_key_v1') || 'client';
    } catch {
      // ignore
    }
    const track = async () => {
      const idToken = auth.currentUser
        ? await auth.currentUser.getIdToken().catch(() => null)
        : null;
      await api
        .trackFunnelEvent('first_reading_shown', visitorKey, idToken, elapsedMs)
        .catch(() => {});
    };
    void track();
  }, [reading, state.onboardingStartedAt]);

  if (!reading) {
    return (
      <div className="flow flow-step" data-testid="first-reading-screen">
        <div className="flow-inner">
          <div className="flow-pad" style={{textAlign: 'center', paddingTop: '48px'}}>
            <p className="cs">We need your birth details to show your first reading.</p>
            <button
              type="button"
              className="btn"
              style={{marginTop: '14px'}}
              onClick={() => goScreen('about')}
            >
              Enter birth details
            </button>
          </div>
        </div>
      </div>
    );
  }

  const showAreaFollowUp =
    selectedIntent === 'area_guidance' ||
    selectedIntent === 'decision_timing' ||
    selectedIntent === 'ask_question';
  const showMindFollowUp = selectedIntent !== null;

  const handleFinish = async (skipFollowUps = false) => {
    if (saving) return;
    setErrorMsg(null);
    setSaving(true);
    const trimmedMind = skipFollowUps ? '' : mindText.trim();
    const res = await completePhase4Onboarding({
      helpIntent: selectedIntent,
      primaryFocus: selectedArea,
      initialQuestion:
        selectedIntent === 'ask_question' || trimmedMind.length >= 8 ? trimmedMind : '',
      note: trimmedMind,
    });
    if (!res.ok) {
      setErrorMsg(res.error);
      setSaving(false);
    }
  };

  return (
    <div className="flow flow-step" data-testid="first-reading-screen">
      <div className="flow-inner">
        <div className="flow-pad" style={{display: 'grid', gap: '14px', alignContent: 'start'}}>
          <div>
            <div className="eyebrow">Your first reading</div>
            <h1 className="big" style={{fontSize: '25px', lineHeight: 1.25, marginTop: '4px'}}>
              Here is where your timing stands, {(reading.name || state.name || 'friend').split(' ')[0]}
            </h1>
          </div>

          {/* Card 1: Moon sign */}
          <div className="card" data-testid="first-reading-moon-card" data-clarity-mask="true">
            <div className="eyebrow">Moon sign</div>
            <div style={{fontSize: '18px', fontWeight: 700, marginTop: '4px'}}>
              {reading.moonSign}
            </div>
            <p className="cs" style={{marginTop: '4px'}}>
              {reading.moonSignLine}
            </p>
          </div>

          {/* Card 2: Current life period with end date in plain words */}
          <div className="card" data-testid="first-reading-period-card" data-clarity-mask="true">
            <div className="eyebrow">Current life period</div>
            <div style={{fontSize: '17px', fontWeight: 700, marginTop: '4px'}}>
              {reading.currentLifePeriod.headline}
            </div>
            <p className="cs" style={{marginTop: '4px'}}>
              {reading.currentLifePeriod.reassurance}
            </p>
          </div>

          {/* Card 3: Next good timing window this month */}
          <div
            className="card"
            data-testid="first-reading-window-card"
            data-clarity-mask="true"
            style={{background: 'var(--gold-soft)', borderColor: 'var(--ink)'}}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <div className="eyebrow">Next good timing window</div>
              {(() => {
                const rawConf = String(reading.nextGoodWindow.confidence || '').toLowerCase();
                const level =
                  rawConf === 'high' ? 'High' : rawConf === 'medium' ? 'Medium' : 'Low';
                const label = formatMeasuredConfidence({
                  level,
                  timeConfidence: state.timeConfidence,
                  isPrediction: false,
                });
                return label ? (
                  <span style={{fontSize: '11.5px', color: 'var(--mut)'}}>{label}</span>
                ) : null;
              })()}
            </div>
            <div className="tnum" style={{fontSize: '18px', fontWeight: 700, marginTop: '4px'}}>
              {state.timeConfidence === 'unknown'
                ? `~${reading.nextGoodWindow.dateRange}`
                : reading.nextGoodWindow.dateRange}
            </div>
            <p className="cs" style={{marginTop: '4px', color: 'var(--ink)'}}>
              {reading.nextGoodWindow.meaning}
            </p>
          </div>

          <p className="cs" style={{fontSize: '12px', color: 'var(--mut)'}}>
            {reading.basedOn}
          </p>

          {/* Divider -> ONE question after giving value */}
          <div
            style={{
              borderTop: '1px solid var(--line)',
              paddingTop: '14px',
              marginTop: '2px',
              display: 'grid',
              gap: '10px',
            }}
          >
            <h2 style={{fontSize: '18px', fontWeight: 700, lineHeight: 1.3}}>
              What would help you most right now?
            </h2>

            <div style={{display: 'grid', gap: '8px'}} data-testid="first-reading-intent-chips">
              {HELP_INTENTS.map((item) => {
                const active = selectedIntent === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedIntent(item.key);
                      setHelpIntent(item.key);
                    }}
                    style={{
                      minHeight: '50px',
                      padding: '11px 14px',
                      borderRadius: '12px',
                      textAlign: 'left',
                      border: active ? '1.5px solid var(--ink)' : '1px solid var(--line)',
                      background: active ? 'var(--gold-soft)' : 'var(--card)',
                      color: 'var(--ink)',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{fontSize: '14.5px', fontWeight: 700}}>{item.label}</div>
                    <div style={{fontSize: '12.5px', color: 'var(--mut)', marginTop: '2px'}}>
                      {item.hint}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Optional Follow-up 1 (skippable): Simple area chip */}
            {showAreaFollowUp && (
              <div style={{marginTop: '6px'}} data-testid="first-reading-area-followup">
                <div style={{fontSize: '13px', fontWeight: 600, marginBottom: '6px'}}>
                  Which area of life?{' '}
                  <span style={{color: 'var(--mut)', fontWeight: 400}}>(optional)</span>
                </div>
                <div style={{display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
                  {CLIENT_PILLARS.map((p) => {
                    const active = selectedArea === p.key;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedArea(p.key)}
                        style={{
                          padding: '8px 12px',
                          borderRadius: '10px',
                          fontSize: '13px',
                          fontWeight: active ? 700 : 500,
                          border: active ? '1.5px solid var(--ink)' : '1px solid var(--line)',
                          background: active ? 'var(--gold-soft)' : 'var(--card)',
                          color: 'var(--ink)',
                          cursor: 'pointer',
                        }}
                      >
                        {getPillarLabel(p.key, state.language)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Optional Follow-up 2 (skippable): What's on your mind? */}
            {showMindFollowUp && (
              <div className="fld" style={{marginTop: '4px'}} data-testid="first-reading-mind-followup">
                <label htmlFor="first-reading-mind-input">
                  {selectedIntent === 'ask_question'
                    ? 'What question is on your mind?'
                    : "What's on your mind?"}{' '}
                  <span style={{color: 'var(--mut)', fontWeight: 400}}>(optional)</span>
                </label>
                <input
                  id="first-reading-mind-input"
                  data-clarity-mask="true"
                  className="inp"
                  value={mindText}
                  onChange={(e) => setMindText(e.target.value)}
                  maxLength={240}
                  placeholder={
                    selectedIntent === 'ask_question'
                      ? 'e.g. Should I switch jobs in the next 3 months?'
                      : 'e.g. Feeling unsure about a career or family decision'
                  }
                  style={{minHeight: '46px', fontSize: '15px'}}
                />
              </div>
            )}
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
            style={{minHeight: '50px'}}
            disabled={saving}
            onClick={() => void handleFinish(false)}
          >
            {saving
              ? 'Opening your space…'
              : mindText.trim().length >= 8
                ? 'Get my answer →'
                : 'Continue to Divyantar →'}
          </button>
          <button
            type="button"
            className="back"
            style={{justifySelf: 'center', minHeight: '38px'}}
            disabled={saving}
            onClick={() => void handleFinish(true)}
          >
            Skip for now
          </button>
        </div>
      </div>
    </div>
  );
};
