import React, {useState} from 'react';
import {
  CLIENT_PILLARS,
  getPillarLabel,
  getPillarShortTag,
  getPillarSubtitle,
  mapPillarToLegacySituationClient,
} from '../../lib/pillars';
import {useAppStore} from '../../store/useAppStore';
import type {PillarKey, PillarRatingsMap} from '../../types/compass';
import {
  getPillarCssVars,
  PillarCompassRadar,
  SanganeriEmptyState,
} from '../compass/InkDaylightPrimitives';
import {OverlayTopBar} from './OverlayTopBar';

const RATING_WORDS: Record<number, string> = {
  1: 'Unsettled',
  2: 'Heavy',
  3: 'Mixed',
  4: 'Steady',
  5: 'Settled',
};

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return 'Not updated yet';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Recently';
  return dt.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

export const MyFocusOverlay: React.FC = () => {
  const {
    state,
    saveRatingsAndFocus,
    switchFocus,
    selectPastPack,
    setTab,
    closeOverlay,
    openEditContext,
  } = useAppStore();

  const [mode, setMode] = useState<'overview' | 'rerate' | 'switch'>('overview');
  const [draftRatings, setDraftRatings] = useState<PillarRatingsMap>({...state.pillarRatings});
  const [draftUnsettled, setDraftUnsettled] = useState(state.unsettledNote);
  const [draftSecondary, setDraftSecondary] = useState<PillarKey | null>(state.secondaryFocus);
  const [savingRatings, setSavingRatings] = useState(false);

  // Switch focus flow state
  const [targetPillar, setTargetPillar] = useState<PillarKey>(
    state.primaryFocus === 'dharma' ? 'artha' : 'dharma'
  );
  const [switchReason, setSwitchReason] = useState('');
  const [switchCtx, setSwitchCtx] = useState<number[]>([0, 0, 0]);
  const [switchNote, setSwitchNote] = useState('');
  const [switchError, setSwitchError] = useState<string | null>(null);

  const pillars = state.compassState?.pillars ?? CLIENT_PILLARS;
  const targetSit = mapPillarToLegacySituationClient(targetPillar);
  const switchQuestions = state.onboarding?.contextQuestions?.[targetSit] ?? [];
  const pastPlans = state.compassState?.pastPlans ?? [];

  const handleOpenRerate = () => {
    setDraftRatings({...state.pillarRatings});
    setDraftUnsettled(state.unsettledNote);
    setDraftSecondary(state.secondaryFocus);
    setMode('rerate');
  };

  const handleOpenSwitch = (initialPillar?: PillarKey) => {
    const chosen =
      initialPillar && initialPillar !== state.primaryFocus
        ? initialPillar
        : state.primaryFocus === 'dharma'
          ? 'artha'
          : 'dharma';
    setTargetPillar(chosen);
    const chosenSit = mapPillarToLegacySituationClient(chosen);
    setSwitchCtx(state.ctx[chosenSit]?.slice() ?? [0, 0, 0]);
    setSwitchReason('');
    setSwitchNote('');
    setSwitchError(null);
    setMode('switch');
  };

  const handleSaveRerate = async () => {
    if (savingRatings) return;
    setSavingRatings(true);
    const res = await saveRatingsAndFocus({
      ratings: draftRatings,
      unsettledNote: draftUnsettled.trim().slice(0, 200),
      primaryFocus: state.primaryFocus,
      secondaryFocus: draftSecondary === state.primaryFocus ? null : draftSecondary,
      source: 'rerate',
    });
    setSavingRatings(false);
    if (res.ok) {
      setMode('overview');
    }
  };

  const handleConfirmSwitch = async () => {
    if (state.focusSwitching) return;
    setSwitchError(null);
    const res = await switchFocus({
      toPillar: targetPillar,
      secondaryPillar:
        state.secondaryFocus === targetPillar ? state.primaryFocus : state.secondaryFocus,
      reason: switchReason.trim().slice(0, 200),
      contextAnswers: switchCtx,
      note: switchNote.trim().slice(0, 120) || undefined,
      generatePlan: true,
    });
    if (!res.ok) {
      setSwitchError(res.error);
      return;
    }
    setMode('overview');
    closeOverlay();
    setTab('plan');
  };

  if (mode === 'rerate') {
    return (
      <>
        <OverlayTopBar title="Re-rate my life areas" />
        <div className="sec" style={{paddingBottom: '32px'}}>
          <div className="card">
            <div className="ct">How settled does each area feel today?</div>
            <p className="cs" style={{marginTop: '4px'}}>
              1 means unsettled · 5 means steady. Updating these refreshes your guidance immediately.
            </p>
            <div style={{marginTop: '12px'}}>
              <PillarCompassRadar
                ratings={draftRatings}
                primaryFocus={state.primaryFocus}
                language={state.language}
                pillars={pillars}
                size={220}
              />
            </div>
            <div style={{display: 'grid', gap: '12px', marginTop: '14px'}}>
              {pillars.map((pillar) => {
                const score = draftRatings[pillar.key] ?? 3;
                const palette = getPillarCssVars(pillar.key);
                return (
                  <div
                    key={pillar.key}
                    style={{
                      padding: '12px',
                      borderRadius: '12px',
                      border: '1px solid var(--line)',
                      borderTop: `2px solid ${palette.fg}`,
                      background: 'var(--bg)',
                      display: 'grid',
                      gap: '8px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'baseline',
                      }}
                    >
                      <b style={{fontSize: '15px', color: 'var(--ink)'}}>
                        {getPillarLabel(pillar.key, state.language, pillars)}
                      </b>
                      <span className="tnum" style={{fontSize: '12.5px', fontWeight: 600, color: palette.fg}}>
                        {score}/5 · {RATING_WORDS[score]}
                      </span>
                    </div>
                    <div style={{display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '6px'}}>
                      {[1, 2, 3, 4, 5].map((num) => {
                        const active = score === num;
                        return (
                          <button
                            key={num}
                            type="button"
                            className="tnum"
                            aria-pressed={active}
                            onClick={() =>
                              setDraftRatings((prev) => ({...prev, [pillar.key]: num}))
                            }
                            style={{
                              minHeight: '44px',
                              borderRadius: '10px',
                              border: active
                                ? `1.5px solid ${palette.fg}`
                                : '1px solid var(--line)',
                              background: active ? palette.bg : 'var(--card)',
                              color: active ? palette.fg : 'var(--ink)',
                              fontWeight: active ? 700 : 500,
                              fontSize: '14.5px',
                              cursor: 'pointer',
                            }}
                          >
                            {num}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="fld" style={{marginTop: '16px'}}>
              <label htmlFor="focus-unsettled">What feels most unsettled right now?</label>
              <textarea
                id="focus-unsettled"
                className="inp"
                rows={2}
                maxLength={200}
                value={draftUnsettled}
                onChange={(e) => setDraftUnsettled(e.target.value)}
                placeholder="One honest sentence (max 200 chars)"
                style={{height: 'auto', padding: '10px 12px'}}
              />
              <div style={{fontSize: '11.5px', color: 'var(--mut)', textAlign: 'right', marginTop: '4px'}}>
                {draftUnsettled.length}/200
              </div>
            </div>

            <div className="q" style={{marginTop: '14px'}}>
              <div className="ql">
                Second Focus{' '}
                {state.compassState?.dishaProgress?.unlockedFeatures?.secondFocus
                  ? '(unlocked at Sthir)'
                  : '(unlocks at Sthir · 60 Disha pts)'}
              </div>
              {state.compassState?.dishaProgress &&
              !state.compassState.dishaProgress.unlockedFeatures.secondFocus ? (
                <p className="cs" style={{margin: '6px 0 0', fontSize: '12.5px'}}>
                  Complete weekly check-ins or window tasks to reach Sthir (60 pts) and unlock a
                  Second Focus area.
                </p>
              ) : (
                <div className="opts">
                  {pillars
                    .filter((p) => p.key !== state.primaryFocus)
                    .map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        className="opt"
                        aria-pressed={draftSecondary === p.key}
                        onClick={() =>
                          setDraftSecondary((prev) => (prev === p.key ? null : p.key))
                        }
                        style={{minHeight: '44px'}}
                      >
                        {getPillarLabel(p.key, state.language, pillars)}
                      </button>
                    ))}
                </div>
              )}
            </div>

            <div style={{display: 'grid', gap: '8px', marginTop: '16px'}}>
              <button
                type="button"
                className="btn gold"
                disabled={savingRatings}
                onClick={() => void handleSaveRerate()}
              >
                {savingRatings ? 'Saving…' : 'Save life area ratings'}
              </button>
              <button
                type="button"
                className="btn soft"
                disabled={savingRatings}
                onClick={() => setMode('overview')}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  if (mode === 'switch') {
    return (
      <>
        <OverlayTopBar title="Change my focus" />
        <div className="sec" style={{paddingBottom: '32px'}}>
          <div className="card">
            <div className="ct">Which life area would you like to focus on now?</div>
            <p className="cs" style={{marginTop: '4px'}}>
              Your past plans stay saved. Switching updates your Disha plan, daily note, and
              suggested questions right away.
            </p>

            <div className="opts" style={{marginTop: '12px'}}>
              {pillars.map((p) => {
                const active = targetPillar === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    className="opt"
                    aria-pressed={active}
                    onClick={() => {
                      setTargetPillar(p.key);
                      const s = mapPillarToLegacySituationClient(p.key);
                      setSwitchCtx(state.ctx[s]?.slice() ?? [0, 0, 0]);
                    }}
                    style={{minHeight: '44px'}}
                  >
                    {getPillarShortTag(p.key, state.language, pillars)}
                  </button>
                );
              })}
            </div>

            <div className="fld" style={{marginTop: '14px'}}>
              <label htmlFor="switch-reason">What shifted? (optional)</label>
              <input
                id="switch-reason"
                className="inp"
                maxLength={200}
                value={switchReason}
                onChange={(e) => setSwitchReason(e.target.value)}
                placeholder="e.g. An unexpected job interview came up this week"
              />
            </div>

            {switchQuestions.slice(0, 3).map((q, qi) => (
              <div className="q" key={q.label} style={{marginTop: '14px'}}>
                <div className="ql">{q.label}</div>
                <div className="opts">
                  {q.options.map((opt, oi) => (
                    <button
                      key={opt.label}
                      type="button"
                      className="opt"
                      aria-pressed={(switchCtx[qi] ?? 0) === oi}
                      onClick={() => {
                        setSwitchCtx((prev) => {
                          const next = prev.slice();
                          next[qi] = oi;
                          return next;
                        });
                      }}
                      style={{minHeight: '44px'}}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            <div className="fld" style={{marginTop: '14px'}}>
              <label htmlFor="switch-note">Anything specific for this focus? (optional)</label>
              <input
                id="switch-note"
                className="inp"
                maxLength={120}
                value={switchNote}
                onChange={(e) => setSwitchNote(e.target.value)}
                placeholder="Short detail to include in your plan"
              />
            </div>

            {switchError && (
              <div className="errbox" role="alert" style={{marginTop: '12px'}}>
                {switchError}
              </div>
            )}

            <div style={{display: 'grid', gap: '8px', marginTop: '16px'}}>
              <button
                type="button"
                className="btn gold"
                disabled={state.focusSwitching}
                onClick={() => void handleConfirmSwitch()}
              >
                {state.focusSwitching
                  ? 'Updating your Disha…'
                  : `Switch focus to ${getPillarLabel(targetPillar, state.language, pillars)}`}
              </button>
              <button
                type="button"
                className="btn soft"
                disabled={state.focusSwitching}
                onClick={() => setMode('overview')}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <OverlayTopBar title="My Focus & Disha chart" />
      <div className="sec" style={{paddingBottom: '32px'}}>
        <div className="card">
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px'}}>
            <div className="lbl2">Active focus</div>
            <span style={{fontSize: '12px', color: 'var(--mut)'}}>
              Updated {formatShortDate(state.compassState?.lastUpdatedAt)}
            </span>
          </div>
          <div className="big" style={{marginTop: '4px'}}>
            {getPillarShortTag(state.primaryFocus, state.language, pillars)}
          </div>
          {state.secondaryFocus && (
            <p className="cs" style={{marginTop: '4px'}}>
              Secondary focus: {getPillarShortTag(state.secondaryFocus, state.language, pillars)}
            </p>
          )}
          {state.unsettledNote ? (
            <div
              style={{
                marginTop: '10px',
                padding: '10px 12px',
                borderRadius: '12px',
                background: 'var(--soft)',
                fontSize: '13.5px',
                color: 'var(--ink)',
                lineHeight: 1.5,
              }}
            >
              <span style={{fontSize: '11.5px', color: 'var(--mut)', display: 'block', marginBottom: '2px'}}>
                What’s unsettled right now
              </span>
              {state.unsettledNote}
            </div>
          ) : null}

          <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '14px'}}>
            <button
              type="button"
              className="btn gold"
              style={{minHeight: '44px', padding: '10px 12px'}}
              onClick={() => handleOpenSwitch()}
            >
              Change focus
            </button>
            <button
              type="button"
              className="btn soft"
              style={{minHeight: '44px', padding: '10px 12px'}}
              onClick={handleOpenRerate}
            >
              Re-rate my areas
            </button>
          </div>

          <button
            type="button"
            className="lnk"
            style={{marginTop: '10px', display: 'inline-block'}}
            onClick={() => openEditContext()}
          >
            Update my situation details →
          </button>
        </div>

        <div className="card">
          <div className="ct">Disha chart · Five life areas</div>
          <div style={{margin: '10px 0 12px'}}>
            <PillarCompassRadar
              ratings={state.pillarRatings}
              primaryFocus={state.primaryFocus}
              language={state.language}
              pillars={pillars}
              size={224}
            />
          </div>
          <div style={{display: 'grid', gap: '10px', marginTop: '10px'}}>
            {pillars.map((pillar) => {
              const score = state.pillarRatings[pillar.key] ?? 3;
              const isPrimary = pillar.key === state.primaryFocus;
              const isSecondary = pillar.key === state.secondaryFocus;
              const palette = getPillarCssVars(pillar.key);
              return (
                <div
                  key={pillar.key}
                  style={{
                    padding: '12px',
                    borderRadius: '12px',
                    border: isPrimary ? `1.5px solid ${palette.fg}` : '1px solid var(--line)',
                    borderTop: `2px solid ${palette.fg}`,
                    background: isPrimary ? palette.bg : 'var(--card)',
                    display: 'grid',
                    gap: '6px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <div>
                      <b style={{fontSize: '15px', color: 'var(--ink)'}}>
                        {getPillarLabel(pillar.key, state.language, pillars)}
                      </b>
                      <div style={{fontSize: '12.5px', color: 'var(--mut)'}}>
                        {getPillarSubtitle(pillar.key, state.language, pillars)}
                      </div>
                    </div>
                    <div className="tnum" style={{textAlign: 'right'}}>
                      <span style={{fontSize: '13.5px', fontWeight: 700, color: palette.fg}}>
                        {score}/5
                      </span>
                      <div style={{fontSize: '12px', color: 'var(--mut)'}}>
                        {isPrimary ? 'Primary' : isSecondary ? 'Secondary' : RATING_WORDS[score]}
                      </div>
                    </div>
                  </div>
                  {!isPrimary && (
                    <button
                      type="button"
                      className="lnk"
                      style={{justifySelf: 'start', fontSize: '13px', padding: '4px 0', minHeight: '44px'}}
                      onClick={() => handleOpenSwitch(pillar.key)}
                    >
                      Make this my primary focus →
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="card">
          <div className="ct">Past focus plans</div>
          <p className="cs" style={{marginTop: '4px'}}>
            Switching focus never deletes earlier plans. Tap any plan to view it in Disha.
          </p>
          {pastPlans.length === 0 && state.pastPacks.length === 0 ? (
            <div style={{marginTop: '12px'}}>
              <SanganeriEmptyState
                title="No past plans saved yet"
                subtitle="Your first focus plan will stay archived here whenever you switch to another life area."
              />
            </div>
          ) : (
            <div style={{display: 'grid', gap: '8px', marginTop: '10px'}}>
              {(state.pastPacks.length > 0
                ? state.pastPacks.map((p) => ({
                    id: p.id,
                    pillarName: getPillarShortTag(
                      p.pillar ?? 'dharma',
                      state.language,
                      pillars
                    ),
                    headline: p.plan.headline,
                    done: p.stepCompletions.filter(Boolean).length,
                    total: p.stepCompletions.length || 5,
                    createdAt: p.createdAt,
                    isCurrent: state.pack?.id === p.id,
                  }))
                : pastPlans.map((p) => ({
                    id: p.id,
                    pillarName: p.pillarName,
                    headline: p.headline,
                    done: p.completedSteps,
                    total: p.totalSteps,
                    createdAt: p.createdAt,
                    isCurrent: p.isCurrent,
                  }))
              ).map((plan) => (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => {
                    selectPastPack(plan.id);
                    closeOverlay();
                    setTab('plan');
                  }}
                  style={{
                    textAlign: 'left',
                    padding: '12px',
                    minHeight: '44px',
                    borderRadius: '12px',
                    border: plan.isCurrent ? '1.5px solid var(--gold)' : '1px solid var(--line)',
                    background: plan.isCurrent ? 'var(--gold-soft)' : 'var(--bg)',
                    cursor: 'pointer',
                    display: 'grid',
                    gap: '4px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '12px',
                      color: 'var(--mut)',
                    }}
                  >
                    <span>
                      {plan.pillarName} · {plan.done}/{plan.total} steps
                    </span>
                    <span>{formatShortDate(plan.createdAt)}</span>
                  </div>
                  <div style={{fontSize: '14px', fontWeight: 600, color: 'var(--ink)'}}>
                    {plan.headline}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
};
