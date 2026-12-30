import React, {useState} from 'react';
import {useAppStore} from '../../store/useAppStore';
import {DishaProgressRing, DishaWeeklyRecapCard} from '../compass/InkDaylightPrimitives';
import {OverlayTopBar} from './OverlayTopBar';

/**
 * You -> My progress (Phase 3 lighter gamification).
 * Houses Disha levels, points, Pillar Balance score, 4 earned/upcoming badges,
 * and the zero-birth-data weekly recap share card — keeping the Disha & Home surfaces calm
 * with zero unlock walls by level.
 */
export const MyProgressOverlay: React.FC = () => {
  const {state, openOverlay, useDishaStreakSkip, showToast} = useAppStore();
  const [skipBusy, setSkipBusy] = useState(false);
  const [showRecapCard, setShowRecapCard] = useState(false);

  const dishaProgress = state.compassState?.dishaProgress ?? null;

  return (
    <>
      <OverlayTopBar title="My progress" />
      <div className="sec" style={{marginTop: '12px', display: 'grid', gap: '12px'}} data-testid="my-progress-overlay">
        {!dishaProgress ? (
          <div className="card">
            <div className="ct">Your progress starts with one check-in</div>
            <p className="cs" style={{marginTop: '6px'}}>
              Complete this week’s 20-second check-in or tick one Disha step to begin tracking your
              steady streak and balance.
            </p>
            <button
              type="button"
              className="btn"
              style={{marginTop: '12px', minHeight: '44px'}}
              onClick={() => openOverlay('checkin')}
            >
              Do weekly check-in
            </button>
          </div>
        ) : (
          <>
            {/* Calm Ring + Level + Streak + Balance Summary */}
            <div className="card" style={{display: 'grid', gap: '12px'}}>
              <div style={{display: 'flex', alignItems: 'center', gap: '14px'}}>
                <div style={{position: 'relative', width: '76px', height: '76px', flexShrink: 0}}>
                  <DishaProgressRing
                    pct={dishaProgress.progressRingPct}
                    size={76}
                    strokeWidth={4}
                    label={`Disha progress ${dishaProgress.progressRingPct}%`}
                  />
                  <span
                    className="tnum"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      display: 'grid',
                      placeItems: 'center',
                      fontSize: '14px',
                      fontWeight: 700,
                      color: 'var(--ink)',
                    }}
                  >
                    {dishaProgress.points}
                  </span>
                </div>
                <div style={{flex: 1, minWidth: 0}}>
                  <div className="lbl2">Apni Disha · {dishaProgress.level}</div>
                  <div
                    style={{
                      display: 'flex',
                      gap: '10px',
                      flexWrap: 'wrap',
                      marginTop: '4px',
                      fontSize: '13.5px',
                      color: 'var(--ink)',
                    }}
                  >
                    <span className="tnum">
                      <b>{dishaProgress.weeklyStreak.currentWeeks}w</b> streak
                    </span>
                    <span className="tnum">
                      · <b>{dishaProgress.pillarBalanceScore}</b>/100 balance
                    </span>
                    <span className="tnum">
                      · <b>{dishaProgress.points}</b> pts
                    </span>
                  </div>
                  <p className="cs" style={{marginTop: '4px', fontSize: '12.5px'}}>
                    {dishaProgress.nextLevel
                      ? `${dishaProgress.pointsToNextLevel} pts to ${dishaProgress.nextLevel}. All Disha features stay open at every level.`
                      : 'Margdarshak — steady mastery across your life areas.'}
                  </p>
                </div>
              </div>

              <div className="prog gd" aria-label={`Level progress ${dishaProgress.levelProgressPct}%`}>
                <i style={{width: `${dishaProgress.levelProgressPct}%`}} />
              </div>

              <div style={{display: 'flex', gap: '8px', flexWrap: 'wrap'}}>
                <button
                  type="button"
                  className="btn soft"
                  style={{width: 'auto', minHeight: '40px', padding: '6px 14px', fontSize: '13px'}}
                  onClick={() => openOverlay('checkin')}
                >
                  Weekly check-in
                </button>
                {dishaProgress.weeklyStreak.freeSkipAvailable &&
                  !dishaProgress.weeklyStreak.checkedInThisWeek && (
                    <button
                      type="button"
                      className="btn line"
                      disabled={skipBusy}
                      style={{width: 'auto', minHeight: '40px', padding: '6px 14px', fontSize: '13px'}}
                      onClick={async () => {
                        setSkipBusy(true);
                        await useDishaStreakSkip();
                        setSkipBusy(false);
                      }}
                    >
                      {skipBusy ? 'Saving…' : 'Use 1 free weekly skip'}
                    </button>
                  )}
                {dishaProgress.weeklyRecap && (
                  <button
                    type="button"
                    className="btn line"
                    style={{width: 'auto', minHeight: '40px', padding: '6px 14px', fontSize: '13px'}}
                    onClick={() => setShowRecapCard((v) => !v)}
                  >
                    {showRecapCard ? 'Hide weekly recap' : 'Share weekly recap'}
                  </button>
                )}
              </div>
            </div>

            {showRecapCard && dishaProgress.weeklyRecap && (
              <DishaWeeklyRecapCard
                recap={dishaProgress.weeklyRecap}
                onCopySuccess={() => showToast('Weekly recap copied (zero birth details).')}
              />
            )}

            {/* 4 Calm Badges */}
            <div className="card" style={{display: 'grid', gap: '10px'}}>
              <div className="lbl2">Milestones &amp; badges</div>
              <div style={{display: 'grid', gap: '8px'}}>
                {dishaProgress.badges.map((badge) => (
                  <div
                    key={badge.key}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: '1px solid var(--line)',
                      background: badge.earned ? 'var(--green-soft)' : 'var(--bg)',
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        width: '26px',
                        height: '26px',
                        borderRadius: '50%',
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: '12px',
                        fontWeight: 700,
                        flexShrink: 0,
                        background: badge.earned ? 'var(--green)' : 'var(--soft)',
                        color: badge.earned ? '#fff' : 'var(--mut)',
                      }}
                    >
                      {badge.earned ? '✓' : '·'}
                    </span>
                    <div style={{flex: 1, minWidth: 0}}>
                      <div style={{fontSize: '13.5px', fontWeight: 700, color: 'var(--ink)'}}>
                        {badge.title}
                      </div>
                      <div style={{fontSize: '12.5px', color: 'var(--mut)', marginTop: '2px'}}>
                        {badge.description}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
};
