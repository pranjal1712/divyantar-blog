import React, {useEffect, useState} from 'react';
import {getPillarShortTag, TRUST_LINE} from '../../lib/pillars';
import {useAppStore} from '../../store/useAppStore';
import {
  CompassShareCard,
  CompassTimeRibbonArt,
  EditorialInsightCard,
  TimingRecommendationCard,
} from '../compass/InkDaylightPrimitives';
import {OverlayTopBar} from './OverlayTopBar';

export const YourSeasonOverlay: React.FC = () => {
  const {
    state,
    loadYourSeason,
    openOverlay,
    completeWindowAction,
    submitTrackRecord,
    showToast,
  } = useAppStore();
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!state.yourSeason && !state.yourSeasonLoading) {
      void loadYourSeason();
    }
  }, [state.yourSeason, state.yourSeasonLoading, loadYourSeason]);

  const season = state.yourSeason;
  const trackEntries = state.compassState?.trackRecord?.entries ?? [];

  return (
    <>
      <OverlayTopBar title="90-day Disha · Timing" />
      <div className="sec" style={{paddingBottom: '36px'}}>
        {state.yourSeasonLoading && !season && (
          <div className="card" style={{padding: '28px 18px', textAlign: 'center'}}>
            <div style={{maxWidth: '240px', margin: '0 auto 14px'}}>
              <CompassTimeRibbonArt compact />
            </div>
            <div className="ct">Calculating your timing windows…</div>
            <p className="cs" style={{marginTop: '6px'}}>
              Combining your running period (dasha), current transits, and recent check-ins.
            </p>
          </div>
        )}

        {!state.yourSeasonLoading && !season && (
          <div className="card">
            <div className="ct">Timing windows could not load yet</div>
            <p className="cs" style={{marginTop: '6px'}}>
              Make sure your birth details are saved in Profile, then try again.
            </p>
            <button
              type="button"
              className="btn"
              style={{marginTop: '12px'}}
              onClick={() => void loadYourSeason()}
            >
              Try again
            </button>
          </div>
        )}

        {season && (
          <>
            <EditorialInsightCard
              kicker="90-day Disha · Timing summary"
              title={season.headline}
              pillar={state.primaryFocus}
              howCalculatedContent={
                <div className="tnum" style={{display: 'grid', gap: '10px', color: 'var(--ink)'}}>
                  <div>
                    <b>Engine &amp; Ayanamsa:</b> Internal Vedic engine ·{' '}
                    {season.howCalculated.ayanamsa}
                    {season.howCalculated.ayanamsaDegrees !== null
                      ? ` (${season.howCalculated.ayanamsaDegrees.toFixed(2)}°)`
                      : ''}
                  </div>
                  <div>
                    <b>Birth time confidence:</b> {season.howCalculated.timeConfidence}
                    {season.howCalculated.birthPlaceLabel
                      ? ` · ${season.howCalculated.birthPlaceLabel}`
                      : ''}
                  </div>
                  <div>
                    <b>Life periods:</b> {season.howCalculated.currentMainPeriod} ·{' '}
                    {season.howCalculated.currentSubPeriod}
                    {season.howCalculated.nextSubPeriod
                      ? ` · Next: ${season.howCalculated.nextSubPeriod}`
                      : ''}
                  </div>
                  {season.howCalculated.activeTransits.length > 0 && (
                    <div>
                      <b>Active transits:</b>
                      <ul style={{margin: '4px 0 0 18px', display: 'grid', gap: '4px'}}>
                        {season.howCalculated.activeTransits.map((t, i) => (
                          <li key={`tr-${i}`}>{t}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {season.howCalculated.rulesTrace.length > 0 && (
                    <div>
                      <b>Auditable timing rules applied:</b>
                      <ul style={{margin: '4px 0 0 18px', display: 'grid', gap: '4px'}}>
                        {season.howCalculated.rulesTrace.map((rule) => (
                          <li key={`${rule.pillar}-${rule.ruleId}`}>
                            <code style={{fontSize: '12px'}}>{rule.ruleId}</code> — {rule.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <p className="cs" style={{margin: '4px 0 0', fontSize: '12px'}}>
                    {season.howCalculated.trustLine || TRUST_LINE}
                  </p>
                </div>
              }
            >
              <div style={{fontSize: '12.5px', color: 'var(--mut)', marginBottom: '8px'}}>
                {season.basisLine}
              </div>
              <p className="cs" style={{margin: 0, lineHeight: 1.65, color: 'var(--ink)'}}>
                {season.shortExplanation}
              </p>

              {season.howCalculated.timeConfidence !== 'exact' && (
                <div
                  style={{
                    marginTop: '12px',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    background: 'var(--soft)',
                    border: '1px solid var(--line)',
                    fontSize: '12.5px',
                    color: 'var(--mut)',
                  }}
                >
                  Birth time is marked as <b>{season.howCalculated.timeConfidence}</b> — we rely on
                  Moon sign, birth star, and longer periods with lower confidence on house-specific
                  timing.
                </div>
              )}
            </EditorialInsightCard>

            {/* Concrete timing cards per pillar with Why this timing, Window Action, and Track Record */}
            <div style={{display: 'grid', gap: '12px'}}>
              {season.pillarWindows.map((win) => {
                const winId = win.windowActionTask?.id ?? win.windowId ?? `win_${win.pillar}_current`;
                const existingOutcome =
                  trackEntries.find((e) => e.windowId === winId)?.outcome ?? null;
                return (
                  <TimingRecommendationCard
                    key={win.pillar}
                    pillar={win.pillar}
                    pillarName={win.pillarName}
                    strength={win.strength}
                    strengthLabel={win.strengthLabel}
                    userRating={win.userRating}
                    headline={win.headline}
                    guidance={win.guidance}
                    basisLine={win.basisLine}
                    windowDateRange={win.windowDateRange}
                    confidence={win.confidence}
                    deterministicFactors={win.deterministicFactors}
                    ifThenAction={win.ifThenAction}
                    windowActionTask={win.windowActionTask}
                    recordedOutcome={existingOutcome}
                    busy={busyKey === win.pillar}
                    onCompleteAction={async (task) => {
                      setBusyKey(win.pillar);
                      await completeWindowAction({
                        windowId: task.id,
                        pillar: task.pillar,
                        title: task.title,
                      });
                      await loadYourSeason();
                      setBusyKey(null);
                    }}
                    onRecordOutcome={async (outcome) => {
                      setBusyKey(win.pillar);
                      await submitTrackRecord({
                        windowId: winId,
                        pillar: win.pillar,
                        windowLabel: win.windowDateRange,
                        suggestionSummary: win.ifThenAction,
                        outcome,
                      });
                      setBusyKey(null);
                    }}
                  />
                );
              })}
            </div>

            {/* 6-Month Horizon (unlocked calmly at Sadhak 150+ Disha pts) */}
            <div className="card" data-testid="six-month-horizon-card">
              <div className="lbl2">6-Month Timing Outlook · Sadhak milestone</div>
              {season.sixMonthViewUnlocked && (season.sixMonthWindows?.length ?? 0) > 0 ? (
                <div style={{display: 'grid', gap: '10px', marginTop: '10px'}}>
                  {(season.sixMonthWindows ?? []).map((m) => (
                    <div
                      key={m.monthLabel}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '10px',
                        border: '1px solid var(--line)',
                        background: 'var(--bg)',
                        display: 'grid',
                        gap: '4px',
                      }}
                    >
                      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
                        <b className="tnum" style={{fontSize: '14px', color: 'var(--ink)'}}>
                          {m.monthLabel}
                        </b>
                        <span className="chip">
                          {m.strength === 'supportive'
                            ? 'Supportive window'
                            : m.strength === 'lower-energy'
                              ? 'Lower-energy window'
                              : 'Steady window'}
                        </span>
                      </div>
                      <div style={{fontSize: '13px', color: 'var(--ink)'}}>{m.note}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="cs" style={{marginTop: '6px'}}>
                  Reaching <b>Sadhak</b> (150 Disha points from weekly check-ins, window actions, and
                  Track record logs) opens your 6-month timing horizon.
                </p>
              )}
            </div>

            <CompassShareCard
              pillar={state.primaryFocus}
              pillarName={getPillarShortTag(
                state.primaryFocus,
                state.language,
                state.compassState?.pillars
              )}
              headline={season.headline}
              excerpt={season.shortExplanation}
              windowNote={`${season.howCalculated.currentMainPeriod} · ${season.howCalculated.currentSubPeriod}`}
              onCopySuccess={() => showToast('Disha note copied to clipboard.')}
            />

            <div style={{display: 'flex', justifyContent: 'center', gap: '16px', flexWrap: 'wrap'}}>
              <button type="button" className="lnk" onClick={() => openOverlay('chart')}>
                View full birth chart
              </button>
              <button type="button" className="lnk" onClick={() => openOverlay('personal_context')}>
                What Divyantar knows about you
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );
};
