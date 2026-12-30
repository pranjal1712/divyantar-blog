import React, {useState} from 'react';
import {CLIENT_PILLARS, getPillarLabel} from '../../lib/pillars';
import {useAppStore} from '../../store/useAppStore';
import type {PillarKey, PillarRatingsMap} from '../../types/compass';
import type {SafetyResponseUi} from '../../types/dailyAsk';
import {SafetyCareCard} from '../SafetyCareCard';

const INCOME_OPTIONS = ['Salary', 'Business', 'Freelance', 'Not earning'];
const DEPENDENT_OPTIONS = ['Just me', 'Partner', 'Kids', 'Parents'];
const WORRY_OPTIONS = ['Savings', 'Debt', 'Income', 'A big purchase'];

function toggleListValue(list: string[], value: string, exclusive?: string): string[] {
  const exists = list.some((item) => item.toLowerCase() === value.toLowerCase());
  if (exists) {
    return list.filter((item) => item.toLowerCase() !== value.toLowerCase());
  }
  if (exclusive && value.toLowerCase() === exclusive.toLowerCase()) {
    return [value];
  }
  return [
    ...list.filter((item) => !exclusive || item.toLowerCase() !== exclusive.toLowerCase()),
    value,
  ];
}

export const TellUsMoreOverlay: React.FC = () => {
  const {state, closeOverlay, saveRatingsAndFocus, saveMultiIntakeSelection} = useAppStore();
  const [ratings, setRatings] = useState<PillarRatingsMap>({...state.pillarRatings});
  const [primaryFocus, setPrimaryFocus] = useState<PillarKey>(state.primaryFocus || 'dharma');
  const [unsettledNote, setUnsettledNote] = useState<string>(state.unsettledNote || '');
  const [incomeSources, setIncomeSources] = useState<string[]>(state.incomeSources);
  const [dependents, setDependents] = useState<string[]>(state.dependents);
  const [biggestWorries, setBiggestWorries] = useState<string[]>(state.biggestWorries);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [safetyResponse, setSafetyResponse] = useState<SafetyResponseUi | null>(null);

  const handleSave = async () => {
    setErrorMsg(null);
    setSafetyResponse(null);
    setSaving(true);
    const [res, multiRes] = await Promise.all([
      saveRatingsAndFocus({
        ratings,
        primaryFocus,
        secondaryFocus: null,
        unsettledNote: unsettledNote.trim(),
        source: 'rerate',
      }),
      saveMultiIntakeSelection({
        incomeSources,
        dependents,
        biggestWorries,
      }),
    ]);
    setSaving(false);
    if (res.ok && 'safetyResponse' in res && res.safetyResponse) {
      setSafetyResponse(res.safetyResponse);
      return;
    }
    if (res.ok && multiRes.ok) {
      closeOverlay();
    } else {
      setErrorMsg(!res.ok ? res.error : !multiRes.ok ? multiRes.error : 'Could not save right now.');
    }
  };

  return (
    <div className="ov ns-screen-enter" data-testid="tell-us-more-overlay">
      <div className="ovh">
        <button type="button" className="back dv-back-btn" onClick={closeOverlay} aria-label="Back">
          <span aria-hidden="true">←</span>
          <span>Back</span>
        </button>
        <div className="ovt">Tell us more</div>
        <div style={{width: '48px'}} />
      </div>

      <div className="ovb" style={{display: 'grid', gap: '16px'}}>
        {safetyResponse && <SafetyCareCard safety={safetyResponse} />}

        <div>
          <h2 className="big" style={{fontSize: '21px'}}>
            Optional context to sharpen your guidance
          </h2>
          <p className="cs" style={{marginTop: '4px'}}>
            Completely optional. Pick all that apply so your suggested questions and advice match
            your real situation.
          </p>
        </div>

        {/* Multi-select life context chips */}
        <div className="card" style={{display: 'grid', gap: '14px'}} data-testid="multi-select-intake-card">
          <div>
            <div style={{fontSize: '13.5px', fontWeight: 700, display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
              <span>How do you earn?</span>
              {incomeSources.length === 0 && (
                <span style={{fontSize: '11.5px', color: 'var(--mut)', fontWeight: 500}}>Not set</span>
              )}
            </div>
            <div className="cs" style={{margin: '2px 0 8px', fontSize: '12px'}}>
              Pick all that apply (e.g. Salary + Business).
            </div>
            <div style={{display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
              {INCOME_OPTIONS.map((opt) => {
                const active = incomeSources.some((i) => i.toLowerCase() === opt.toLowerCase());
                return (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setIncomeSources((prev) => toggleListValue(prev, opt))}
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
                    {active ? `✓ ${opt}` : opt}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{fontSize: '13.5px', fontWeight: 700}}>Who depends on you?</div>
            <div className="cs" style={{margin: '2px 0 8px', fontSize: '12px'}}>
              Pick any combination — “Just me” clears other choices.
            </div>
            <div style={{display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
              {DEPENDENT_OPTIONS.map((opt) => {
                const active = dependents.some((i) => i.toLowerCase() === opt.toLowerCase());
                return (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDependents((prev) => toggleListValue(prev, opt, 'Just me'))}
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
                    {active ? `✓ ${opt}` : opt}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{fontSize: '13.5px', fontWeight: 700}}>Biggest worry?</div>
            <div className="cs" style={{margin: '2px 0 8px', fontSize: '12px'}}>
              Pick as many as feel true right now.
            </div>
            <div style={{display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
              {WORRY_OPTIONS.map((opt) => {
                const active = biggestWorries.some((i) => i.toLowerCase() === opt.toLowerCase());
                return (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setBiggestWorries((prev) => toggleListValue(prev, opt))}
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
                    {active ? `✓ ${opt}` : opt}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="card" style={{display: 'grid', gap: '14px'}}>
          <div style={{fontSize: '13.5px', fontWeight: 700}}>
            How settled does each area feel right now? (1 = tense, 5 = calm)
          </div>
          {CLIENT_PILLARS.map((pillar) => {
            const val = ratings[pillar.key] ?? 3;
            return (
              <div
                key={pillar.key}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <div style={{fontSize: '14px', fontWeight: 600}}>
                  {getPillarLabel(pillar.key, state.language)}
                </div>
                <div style={{display: 'flex', gap: '6px'}}>
                  {[1, 2, 3, 4, 5].map((score) => {
                    const active = val === score;
                    return (
                      <button
                        key={score}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setRatings((prev) => ({...prev, [pillar.key]: score}))}
                        style={{
                          width: '34px',
                          height: '34px',
                          borderRadius: '8px',
                          border: active ? '1.5px solid var(--ink)' : '1px solid var(--line)',
                          background: active ? 'var(--gold-soft)' : 'var(--card)',
                          color: 'var(--ink)',
                          fontWeight: active ? 700 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        {score}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="card" style={{display: 'grid', gap: '10px'}}>
          <div style={{fontSize: '13.5px', fontWeight: 700}}>Which area matters most right now?</div>
          <div style={{display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
            {CLIENT_PILLARS.map((p) => {
              const active = primaryFocus === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPrimaryFocus(p.key)}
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

        <div className="fld">
          <label htmlFor="tell-us-more-note">
            Anything specific on your mind?{' '}
            <span style={{color: 'var(--mut)', fontWeight: 400}}>(optional)</span>
          </label>
          <textarea
            id="tell-us-more-note"
            className="inp"
            rows={3}
            maxLength={200}
            value={unsettledNote}
            onChange={(e) => setUnsettledNote(e.target.value)}
            placeholder="e.g. Weighing a job change or a family conversation next month"
          />
        </div>

        {errorMsg && (
          <div className="errbox" role="alert">
            {errorMsg}
          </div>
        )}

        <button
          type="button"
          className="btn gold"
          disabled={saving}
          onClick={() => void handleSave()}
        >
          {saving ? 'Saving…' : 'Continue & save'}
        </button>
      </div>
    </div>
  );
};
