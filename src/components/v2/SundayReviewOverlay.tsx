import React, {useState} from 'react';
import {useAppStore} from '../../store/useAppStore';
import {getPillarDisplayName} from '../../lib/pillars';
import {formatShortHumanDate} from '../../lib/istTime';
import {AreaIcon, BrainDumpIcon, CheckCircleIcon} from './V2Icons';

export const SundayReviewOverlay: React.FC = () => {
  const {state, closeOverlay, openOverlay, updateOpenLoopAction, showToast} = useAppStore();
  const isHi = state.language === 'hi';
  const area = state.activeHomeTab || state.primaryFocus || 'dharma';
  const areaLabel = getPillarDisplayName(area, state.language);

  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [whatHelped, setWhatHelped] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const summary = state.roomsBundle?.sundayReview ?? {
    totalCount: 0,
    settledCount: 0,
    openCount: 0,
    progressLabel: '0 of 0 settled',
    openLoops: [],
    settledLoops: [],
  };

  const openLoops = (state.roomsBundle?.openLoops ?? []).filter((l) => l.status === 'open');
  const pct = summary.totalCount > 0 ? Math.round((summary.settledCount / summary.totalCount) * 100) : 0;

  const handleConfirmSettle = async (loopId: string) => {
    setBusyId(loopId);
    await updateOpenLoopAction(loopId, {
      action: 'settle',
      whatHelped: whatHelped.trim() || undefined,
    });
    setBusyId(null);
    setSettlingId(null);
    setWhatHelped('');
    showToast(isHi ? 'काम पूरा हुआ।' : 'Marked settled.');
  };

  const handleStillHeavy = async (loopId: string) => {
    setBusyId(loopId);
    await updateOpenLoopAction(loopId, {action: 'halve_redate'});
    setBusyId(null);
    showToast(isHi ? 'अगला कदम छोटा कर 7 दिन आगे बढ़ा दिया।' : 'Halved next step and moved +7 days.');
  };

  return (
    <div className="ov ns-screen-enter" data-testid="v2-sunday-review-overlay" role="dialog" aria-modal="true">
      <div className="ovtop" style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px'}}>
        <button type="button" className="back dv-back-btn" data-testid="sunday-review-back-btn" onClick={closeOverlay} aria-label={isHi ? 'वापस' : 'Back'}>
          <span aria-hidden="true">←</span>
          <span>{isHi ? 'वापस' : 'Back'}</span>
        </button>
        <b style={{fontFamily: 'var(--serif)', fontSize: '16px'}}>
          {isHi ? 'रविवार 6 PM समीक्षा' : 'Sunday 6 PM Review'}
        </b>
        <span className="v2-area-badge" data-testid="v2-non-tappable-area-badge">
          <AreaIcon area={area} size={13} />
          {areaLabel}
        </span>
      </div>

      <div className="ov-bd" style={{display: 'flex', flexDirection: 'column', gap: '14px'}}>
        {/* Visual Progress Meter */}
        <div className="v2-card" data-testid="v2-sunday-progress-meter">
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '8px'}}>
            <span style={{fontSize: '14px', fontWeight: 700, color: 'var(--ink)'}}>
              {summary.progressLabel}
            </span>
            <span className="tnum" style={{fontSize: '12px', color: 'var(--mut)', fontWeight: 600}}>
              {summary.openCount} {isHi ? 'खुले' : 'open'}
            </span>
          </div>
          <div className="v2-meter-track">
            <div className="v2-meter-fill" style={{width: `${pct}%`}} />
          </div>
        </div>

        {/* Open Loops List */}
        {openLoops.length === 0 ? (
          <div className="v2-card" style={{textAlign: 'center', padding: '22px 16px'}}>
            <div style={{fontSize: '15px', fontWeight: 700, color: 'var(--ink)', fontFamily: 'var(--serif)'}}>
              {isHi ? 'अभी कोई खुला काम नहीं है।' : 'All loops settled for now.'}
            </div>
          </div>
        ) : (
          <div style={{display: 'grid', gap: '10px'}}>
            {openLoops.map((loop) => (
              <div key={loop.id} className="v2-card" data-testid={`v2-review-loop-${loop.id}`}>
                <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px'}}>
                  <div>
                    <div style={{fontSize: '14px', fontWeight: 700, color: 'var(--ink)'}}>{loop.text}</div>
                    {loop.halvedStep && (
                      <div style={{fontSize: '12.5px', color: 'var(--mut)', marginTop: '3px'}}>{loop.halvedStep}</div>
                    )}
                  </div>
                  {loop.dueDate && (
                    <span className="tnum" style={{fontSize: '11.5px', fontWeight: 600, color: 'var(--saffron-ink)', flexShrink: 0}}>
                      {formatShortHumanDate(loop.dueDate, state.language)}
                    </span>
                  )}
                </div>

                {settlingId === loop.id ? (
                  <div style={{marginTop: '10px', display: 'grid', gap: '8px'}}>
                    <input
                      type="text"
                      value={whatHelped}
                      onChange={(e) => setWhatHelped(e.target.value)}
                      placeholder={isHi ? 'क्या मददगार रहा? (वैकल्पिक)' : 'What helped? (optional)'}
                      style={{
                        padding: '9px 11px',
                        borderRadius: '10px',
                        border: '1.5px solid var(--line-strong)',
                        background: 'var(--bg)',
                        color: 'var(--ink)',
                        fontSize: '13px',
                      }}
                    />
                    <div style={{display: 'flex', gap: '8px'}}>
                      <button
                        type="button"
                        disabled={busyId === loop.id}
                        onClick={() => void handleConfirmSettle(loop.id)}
                        className="btn primary"
                        style={{flex: 1, fontSize: '12.5px'}}
                      >
                        {isHi ? 'पूरा सहेजें' : 'Confirm settled'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSettlingId(null);
                          setWhatHelped('');
                        }}
                        className="btn ghost"
                        style={{fontSize: '12.5px'}}
                      >
                        {isHi ? 'रद्द' : 'Cancel'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{display: 'flex', gap: '8px', marginTop: '12px'}}>
                    <button
                      type="button"
                      disabled={busyId === loop.id}
                      onClick={() => setSettlingId(loop.id)}
                      style={{
                        flex: 1,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                        padding: '8px 10px',
                        borderRadius: '11px',
                        border: '1.5px solid var(--marigold)',
                        background: 'var(--marigold-soft)',
                        color: 'var(--ink)',
                        fontSize: '12.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <CheckCircleIcon size={15} />
                      {isHi ? 'पूरा हुआ' : 'Mark settled'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === loop.id}
                      onClick={() => void handleStillHeavy(loop.id)}
                      style={{
                        flex: 1,
                        padding: '8px 10px',
                        borderRadius: '11px',
                        border: '1.5px solid var(--line-strong)',
                        background: 'var(--card)',
                        color: 'var(--ink)',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {isHi ? 'अभी भारी है (+7 दिन)' : 'Still heavy (+7d)'}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          data-testid="v2-review-something-new-btn"
          onClick={() => openOverlay('brain_dump')}
          className="btn primary"
          style={{width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px'}}
        >
          <BrainDumpIcon size={16} />
          {isHi ? 'कुछ नया जोड़ें' : 'Something new'}
        </button>
      </div>
    </div>
  );
};
