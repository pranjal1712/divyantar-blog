import React, {useState} from 'react';
import {CLIENT_PILLARS, getPillarLabel, getPillarShortTag} from '../../lib/pillars';
import {useAppStore} from '../../store/useAppStore';
import type {
  PillarRatingsMap,
  TrackRecordOutcome,
  WeeklyCheckInRecapRecord,
} from '../../types/compass';
import {getPillarCssVars} from '../compass/InkDaylightPrimitives';
import {OverlayTopBar} from './OverlayTopBar';

const ENERGY_LABELS: Record<number, string> = {
  1: 'Drained',
  2: 'Low',
  3: 'Steady',
  4: 'Good',
  5: 'Strong',
};

const FOCUS_RATING_LABELS: Record<number, string> = {
  1: 'Stuck',
  2: 'Heavy',
  3: 'Steady',
  4: 'Moving',
  5: 'Clear',
};

const WHAT_MOVED_CHIPS: readonly string[] = [
  'Had a key conversation',
  'Finished a pending task',
  'Felt clearer on timing',
  'Protected my rest',
  'Hit a blocker',
  'Stepped back to wait',
];

export const WeeklyCheckInOverlay: React.FC = () => {
  const {state, submitWeeklyCheckIn, closeOverlay, setTab, setSelectedPlanWeekNumber} =
    useAppStore();

  const pillars = state.compassState?.pillars ?? CLIENT_PILLARS;
  const primaryFocus = state.primaryFocus;
  const primaryPalette = getPillarCssVars(primaryFocus);
  const primaryLabel = getPillarShortTag(primaryFocus, state.language, pillars);
  const dueTrackItems = state.dishaPlanBundle?.dueTrackItems ?? [];

  const [energy, setEnergy] = useState<number>(3);
  const [focusAreaRating, setFocusAreaRating] = useState<number>(
    state.pillarRatings[primaryFocus] ?? 3
  );
  const [whatMovedChips, setWhatMovedChips] = useState<string[]>([]);
  const [trackOutcomes, setTrackOutcomes] = useState<Record<string, TrackRecordOutcome>>({});
  const [includePillars, setIncludePillars] = useState(false);
  const [pillarRatings, setPillarRatings] = useState<PillarRatingsMap>({...state.pillarRatings});
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recap, setRecap] = useState<WeeklyCheckInRecapRecord | null>(null);

  const toggleChip = (chip: string) => {
    setWhatMovedChips((prev) =>
      prev.includes(chip) ? prev.filter((c) => c !== chip) : [...prev, chip].slice(0, 4)
    );
  };

  const handleSave = async () => {
    if (saving) return;
    setErrorMsg(null);
    setSaving(true);

    const trackRecordResolutions = dueTrackItems
      .filter((due) => Boolean(trackOutcomes[due.item.windowId]))
      .map((due) => ({
        windowId: due.item.windowId,
        outcome: trackOutcomes[due.item.windowId],
        pillar: due.pillar,
        windowTitle: due.item.prompt,
        windowDateRange: due.item.windowDateRange,
      }));

    const nextRatings: PillarRatingsMap = {
      ...(includePillars ? pillarRatings : state.pillarRatings),
      [primaryFocus]: focusAreaRating,
    };

    const res = await submitWeeklyCheckIn({
      energy,
      focusAreaRating,
      whatMovedChips,
      trackRecordResolutions: trackRecordResolutions.length > 0 ? trackRecordResolutions : undefined,
      pillarRatings: nextRatings,
      note: note.trim().slice(0, 240),
    });

    setSaving(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }

    if (res.recap) {
      setRecap(res.recap);
    } else {
      closeOverlay();
    }
  };

  if (recap) {
    const balanceDeltaText =
      recap.balanceDelta > 0
        ? `+${recap.balanceDelta}`
        : recap.balanceDelta < 0
          ? `${recap.balanceDelta}`
          : '0';

    return (
      <>
        <OverlayTopBar title="Weekly recap" />
        <div className="sec" style={{paddingBottom: '32px'}}>
          <div
            className="card"
            data-testid="weekly-recap-card"
            style={{borderTop: `3px solid ${primaryPalette.fg}`, display: 'grid', gap: '14px'}}
          >
            <div>
              <div className="lbl2">Check-in complete · {recap.primaryFocusLabel}</div>
              <div className="big" style={{marginTop: '4px'}}>
                {recap.pointsEarned > 0
                  ? `+${recap.pointsEarned} Disha pts earned`
                  : 'Weekly reflection saved'}
              </div>
              <p className="cs" style={{marginTop: '4px'}}>
                Your 90-day Disha plan has adjusted quietly to match your energy this week.
              </p>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: '8px',
              }}
            >
              <div
                style={{
                  padding: '10px',
                  borderRadius: '10px',
                  border: '1px solid var(--line)',
                  background: 'var(--bg)',
                }}
              >
                <div style={{fontSize: '11px', color: 'var(--mut)'}}>Weekly streak</div>
                <div className="tnum" style={{fontSize: '18px', fontWeight: 700, marginTop: '2px'}}>
                  {recap.streakWeeks} wk
                </div>
              </div>
              <div
                style={{
                  padding: '10px',
                  borderRadius: '10px',
                  border: '1px solid var(--line)',
                  background: 'var(--bg)',
                }}
              >
                <div style={{fontSize: '11px', color: 'var(--mut)'}}>Balance score</div>
                <div className="tnum" style={{fontSize: '18px', fontWeight: 700, marginTop: '2px'}}>
                  {recap.balanceAfter}{' '}
                  <span
                    style={{
                      fontSize: '12px',
                      color:
                        recap.balanceDelta > 0
                          ? 'var(--green)'
                          : recap.balanceDelta < 0
                            ? 'var(--p-kama)'
                            : 'var(--mut)',
                    }}
                  >
                    ({balanceDeltaText})
                  </span>
                </div>
              </div>
              <div
                style={{
                  padding: '10px',
                  borderRadius: '10px',
                  border: '1px solid var(--line)',
                  background: 'var(--bg)',
                }}
              >
                <div style={{fontSize: '11px', color: 'var(--mut)'}}>Track checks</div>
                <div className="tnum" style={{fontSize: '18px', fontWeight: 700, marginTop: '2px'}}>
                  {recap.trackItemsResolved}
                </div>
              </div>
            </div>

            {recap.adaptationSummary && (
              <div
                data-testid="recap-adaptation-note"
                style={{
                  padding: '11px 13px',
                  borderRadius: '10px',
                  borderLeft: `3px solid ${primaryPalette.fg}`,
                  background: 'var(--soft)',
                  fontSize: '13px',
                  lineHeight: 1.5,
                  color: 'var(--ink)',
                }}
              >
                <b>Next week adjusted ({recap.adaptationApplied}):</b> {recap.adaptationSummary}
              </div>
            )}

            {recap.nextWeekGoal && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: '1px solid var(--line)',
                  background: 'var(--bg)',
                  display: 'grid',
                  gap: '4px',
                }}
              >
                <div className="lbl2">
                  Next week{recap.nextWeekNumber ? ` (W${recap.nextWeekNumber})` : ''} ·{' '}
                  {recap.nextWeekWindow || 'Upcoming window'}
                </div>
                <div style={{fontSize: '14.5px', fontWeight: 600, color: 'var(--ink)', lineHeight: 1.45}}>
                  {recap.nextWeekGoal}
                </div>
              </div>
            )}

            <div style={{display: 'flex', gap: '8px', flexWrap: 'wrap'}}>
              <button
                type="button"
                className="btn"
                style={{flex: '1 1 160px'}}
                onClick={() => {
                  if (recap.nextWeekNumber) {
                    setSelectedPlanWeekNumber(recap.nextWeekNumber);
                  }
                  setTab('plan');
                  closeOverlay();
                }}
              >
                View next week in Disha
              </button>
              <button
                type="button"
                className="btn soft"
                style={{width: 'auto', padding: '0 16px'}}
                onClick={closeOverlay}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <OverlayTopBar title="Weekly check-in" />
      <div className="sec" style={{paddingBottom: '32px'}}>
        <div className="card">
          <div className="ct">20-second weekly check-in</div>
          <p className="cs" style={{marginTop: '4px'}}>
            Gently adjusts next week&apos;s pace in your 90-day Disha.
          </p>

          {/* 1) Energy this week slider (1–5) */}
          <div style={{display: 'grid', gap: '8px', marginTop: '16px'}}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
              <label
                htmlFor="energy-this-week-slider"
                style={{fontSize: '14.5px', fontWeight: 600, color: 'var(--ink)'}}
              >
                Energy this week
              </label>
              <span className="tnum" style={{fontSize: '13px', fontWeight: 700, color: 'var(--p-dharma)'}}>
                {energy}/5 · {ENERGY_LABELS[energy]}
              </span>
            </div>
            <input
              id="energy-this-week-slider"
              data-testid="energy-this-week-slider"
              type="range"
              min={1}
              max={5}
              step={1}
              value={energy}
              onChange={(e) => setEnergy(Number(e.target.value))}
              aria-label="Energy this week"
              style={{width: '100%', accentColor: 'var(--ink)'}}
            />
            <div
              className="tnum"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '11.5px',
                color: 'var(--mut)',
              }}
            >
              <span>1 · Drained</span>
              <span>3 · Steady</span>
              <span>5 · Strong</span>
            </div>
          </div>

          {/* 2) Focus area rating (1–5) */}
          <div style={{display: 'grid', gap: '8px', marginTop: '18px'}}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
              <span style={{fontSize: '14.5px', fontWeight: 600, color: 'var(--ink)'}}>
                Focus area · {primaryLabel}
              </span>
              <span className="tnum" style={{fontSize: '13px', fontWeight: 700, color: primaryPalette.fg}}>
                {focusAreaRating}/5 · {FOCUS_RATING_LABELS[focusAreaRating]}
              </span>
            </div>
            <div style={{display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '6px'}}>
              {[1, 2, 3, 4, 5].map((num) => (
                <button
                  key={num}
                  type="button"
                  className="tnum"
                  aria-pressed={focusAreaRating === num}
                  data-testid={`focus-rating-${num}`}
                  onClick={() => {
                    setFocusAreaRating(num);
                    setPillarRatings((prev) => ({...prev, [primaryFocus]: num}));
                  }}
                  style={{
                    minHeight: '44px',
                    borderRadius: '10px',
                    border:
                      focusAreaRating === num
                        ? `1.5px solid ${primaryPalette.fg}`
                        : '1px solid var(--line)',
                    background: focusAreaRating === num ? primaryPalette.bg : 'var(--card)',
                    color: focusAreaRating === num ? primaryPalette.fg : 'var(--ink)',
                    fontWeight: focusAreaRating === num ? 700 : 500,
                    cursor: 'pointer',
                  }}
                >
                  {num}
                </button>
              ))}
            </div>
          </div>

          {/* 3) What moved? chips */}
          <div style={{display: 'grid', gap: '8px', marginTop: '18px'}}>
            <div style={{fontSize: '14px', fontWeight: 600, color: 'var(--ink)'}}>
              What moved this week?
            </div>
            <div style={{display: 'flex', flexWrap: 'wrap', gap: '6px'}}>
              {WHAT_MOVED_CHIPS.map((chip) => {
                const active = whatMovedChips.includes(chip);
                return (
                  <button
                    key={chip}
                    type="button"
                    aria-pressed={active}
                    className={`chip${active ? ' on' : ''}`}
                    style={{cursor: 'pointer', minHeight: '36px'}}
                    onClick={() => toggleChip(chip)}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4) Due Track Record Items */}
          {dueTrackItems.length > 0 && (
            <div
              data-testid="checkin-due-track-items"
              style={{
                display: 'grid',
                gap: '10px',
                marginTop: '18px',
                paddingTop: '14px',
                borderTop: '1px solid var(--line)',
              }}
            >
              <div>
                <div className="lbl2">Track record check-ins due (+10 pts each)</div>
                <p className="cs" style={{marginTop: '2px', fontSize: '12.5px'}}>
                  How did these timing windows line up with real life?
                </p>
              </div>
              {dueTrackItems.slice(0, 3).map((due) => {
                const chosen = trackOutcomes[due.item.windowId];
                return (
                  <div
                    key={due.item.windowId}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: '1px solid var(--line)',
                      background: 'var(--bg)',
                      display: 'grid',
                      gap: '8px',
                    }}
                  >
                    <div className="tnum" style={{fontSize: '11.5px', color: 'var(--mut)'}}>
                      Week {due.weekNumber} · {due.item.windowDateRange}
                    </div>
                    <div style={{fontSize: '13px', color: 'var(--ink)', lineHeight: 1.45}}>
                      {due.item.prompt}
                    </div>
                    <div style={{display: 'flex', gap: '6px', flexWrap: 'wrap'}}>
                      {(
                        [
                          ['happened', 'Happened'],
                          ['partly', 'Partly'],
                          ['didnt', "Didn't"],
                        ] as const
                      ).map(([outcome, label]) => (
                        <button
                          key={outcome}
                          type="button"
                          aria-pressed={chosen === outcome}
                          className={`chip${chosen === outcome ? ' on' : ''}`}
                          style={{cursor: 'pointer', minHeight: '34px'}}
                          onClick={() =>
                            setTrackOutcomes((prev) => ({...prev, [due.item.windowId]: outcome}))
                          }
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Optional note */}
          <div className="fld" style={{marginTop: '16px'}}>
            <label htmlFor="checkin-note">Short note for next week (optional)</label>
            <textarea
              id="checkin-note"
              className="inp"
              rows={2}
              maxLength={240}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Clearer schedule after closing two open tasks."
              style={{height: 'auto', padding: '10px 12px'}}
            />
          </div>

          <div style={{marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--line)'}}>
            <button
              type="button"
              className="lnk"
              style={{minHeight: '36px'}}
              onClick={() => setIncludePillars((prev) => !prev)}
            >
              {includePillars
                ? 'Hide all 5 Disha chart ratings'
                : 'Also update other Disha chart ratings (optional)'}
            </button>

            {includePillars && (
              <div style={{display: 'grid', gap: '10px', marginTop: '10px'}}>
                {pillars.map((pillar) => {
                  const val =
                    pillar.key === primaryFocus ? focusAreaRating : (pillarRatings[pillar.key] ?? 3);
                  const palette = getPillarCssVars(pillar.key);
                  return (
                    <div key={pillar.key} style={{display: 'grid', gap: '6px'}}>
                      <div style={{display: 'flex', justifyContent: 'space-between', fontSize: '13px'}}>
                        <b>{getPillarLabel(pillar.key, state.language, pillars)}</b>
                        <span className="tnum" style={{color: palette.fg, fontWeight: 600}}>
                          {val}/5
                        </span>
                      </div>
                      <div style={{display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '6px'}}>
                        {[1, 2, 3, 4, 5].map((num) => (
                          <button
                            key={num}
                            type="button"
                            className="tnum"
                            aria-pressed={val === num}
                            onClick={() => {
                              setPillarRatings((prev) => ({...prev, [pillar.key]: num}));
                              if (pillar.key === primaryFocus) setFocusAreaRating(num);
                            }}
                            style={{
                              minHeight: '44px',
                              borderRadius: '10px',
                              border:
                                val === num ? `1.5px solid ${palette.fg}` : '1px solid var(--line)',
                              background: val === num ? palette.bg : 'var(--card)',
                              color: val === num ? palette.fg : 'var(--ink)',
                              fontWeight: val === num ? 700 : 500,
                              cursor: 'pointer',
                            }}
                          >
                            {num}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="errbox" role="alert" style={{marginTop: '12px'}}>
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            className="btn"
            style={{marginTop: '16px'}}
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? 'Saving check-in…' : 'Save check-in & see weekly recap'}
          </button>
        </div>
      </div>
    </>
  );
};
