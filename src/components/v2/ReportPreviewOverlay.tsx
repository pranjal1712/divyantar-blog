import React, {useEffect} from 'react';
import {useAppStore} from '../../store/useAppStore';
import {getPillarDisplayName} from '../../lib/pillars';
import {
  AreaIcon,
  DecisionCheckIcon,
  JournalIcon,
  ReportScrollIcon,
  WindowsStripIcon,
} from './V2Icons';

export const ReportPreviewOverlay: React.FC = () => {
  const {state, closeOverlay, loadReportPreview, openPaywallPlacement} = useAppStore();
  const isHi = state.language === 'hi';
  const area = state.activeHomeTab || state.primaryFocus || 'dharma';
  const areaLabel = getPillarDisplayName(area, state.language);

  useEffect(() => {
    void loadReportPreview();
  }, [loadReportPreview]);

  const preview = state.reportPreview;

  const iconForKey = (key: string) => {
    switch (key) {
      case 'timing':
        return <WindowsStripIcon size={19} />;
      case 'decision':
        return <DecisionCheckIcon size={19} />;
      case 'journal':
        return <JournalIcon size={19} />;
      default:
        return <ReportScrollIcon size={19} />;
    }
  };

  return (
    <div className="ov ns-screen-enter" data-testid="v2-report-preview-overlay" role="dialog" aria-modal="true">
      <div className="ovtop" style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px'}}>
        <button type="button" className="back dv-back-btn" data-testid="report-preview-back-btn" onClick={closeOverlay} aria-label={isHi ? 'वापस' : 'Back'}>
          <span aria-hidden="true">←</span>
          <span>{isHi ? 'वापस' : 'Back'}</span>
        </button>
        <b style={{fontFamily: 'var(--serif)', fontSize: '16px'}}>
          {isHi ? 'व्यक्तिगत 90-दिवसीय रिपोर्ट' : 'Your Personal Timing Report'}
        </b>
        <span className="v2-area-badge" data-testid="v2-non-tappable-area-badge">
          <AreaIcon area={area} size={13} />
          {areaLabel}
        </span>
      </div>

      <div className="ov-bd" style={{display: 'flex', flexDirection: 'column', gap: '14px'}}>
        {state.reportPreviewLoading && !preview ? (
          <div className="v2-card" style={{padding: '20px', textAlign: 'center', color: 'var(--mut)'}}>
            {isHi ? 'आपके चार्ट से नमूना तैयार हो रहा है…' : 'Computing your live chart sample…'}
          </div>
        ) : (
          <>
            {/* Icon grid of report sections */}
            <div className="v2-card" data-testid="v2-report-whats-inside">
              <div style={{fontSize: '11.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--mut)', marginBottom: '10px'}}>
                {isHi ? 'इस रिपोर्ट में क्या है' : 'What is inside'}
              </div>
              <div style={{display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px'}}>
                {(preview?.whatsInside ?? []).map((item, idx) => (
                  <div
                    key={`${item.icon}-${idx}`}
                    style={{
                      padding: '10px',
                      borderRadius: '13px',
                      background: 'var(--bg)',
                      border: '1px solid var(--line)',
                      display: 'grid',
                      gap: '5px',
                    }}
                  >
                    <span style={{color: 'var(--ink)'}}>{iconForKey(item.icon)}</span>
                    <div style={{fontSize: '12.5px', fontWeight: 700, color: 'var(--ink)'}}>
                      {item.title}
                    </div>
                    <div style={{fontSize: '11.5px', color: 'var(--mut)', lineHeight: 1.35}}>
                      {item.subtitle}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* ONE Real Unlocked Sample Section computed from the user's chart */}
            {preview?.sampleSection && (
              <div
                className="v2-card"
                data-testid="v2-report-unlocked-sample"
                style={{borderColor: 'var(--marigold)', background: 'var(--bg-elevated)'}}
              >
                <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '8px'}}>
                  <span className="v2-signal-pill good">
                    <span className="v2-signal-dot good" />
                    {isHi ? 'आपके चार्ट से लाइव नमूना' : 'Unlocked live sample'}
                  </span>
                </div>
                <h3 style={{margin: '0 0 6px', fontFamily: 'var(--serif)', fontSize: '16px', color: 'var(--ink)'}}>
                  {preview.sampleSection.title}
                </h3>
                <div style={{fontSize: '12px', fontWeight: 600, color: 'var(--saffron-ink)', marginBottom: '8px'}}>
                  {preview.sampleSection.basedOn}
                </div>
                <p style={{margin: '0 0 8px', fontSize: '13.5px', color: 'var(--ink)', lineHeight: 1.5}}>
                  {preview.sampleSection.summaryLine}
                </p>
                <p style={{margin: '0 0 10px', fontSize: '12.5px', color: 'var(--mut)', lineHeight: 1.45}}>
                  {preview.sampleSection.practicalNote}
                </p>
                <div
                  className="tnum"
                  style={{
                    padding: '8px 10px',
                    borderRadius: '10px',
                    background: 'var(--card)',
                    border: '1px solid var(--line)',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    color: 'var(--ink)',
                  }}
                >
                  {preview.sampleSection.windowRange}
                </div>
              </div>
            )}

            {/* Config-driven single honest price — zero fake strikethrough */}
            <div className="v2-card" style={{display: 'grid', gap: '10px'}}>
              <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
                <div>
                  <div style={{fontSize: '14px', fontWeight: 700, color: 'var(--ink)'}}>
                    {isHi ? 'पूर्ण व्यक्तिगत रिपोर्ट' : 'Full Personal Report'}
                  </div>
                  <div style={{fontSize: '12px', color: 'var(--mut)'}}>
                    {isHi ? 'एक बार भुगतान · कोई छिपा शुल्क नहीं' : 'One-time · clear pricing'}
                  </div>
                </div>
                <div
                  data-testid="v2-report-price"
                  className="tnum"
                  style={{fontFamily: 'var(--serif)', fontSize: '22px', fontWeight: 700, color: 'var(--ink)'}}
                >
                  {preview?.priceConfig?.reportLabel ?? '₹499'}
                </div>
              </div>

              <button
                type="button"
                data-testid="v2-report-unlock-btn"
                onClick={() => openPaywallPlacement('detailed_report')}
                className="btn primary"
                style={{width: '100%'}}
              >
                {isHi
                  ? `${preview?.priceConfig?.reportLabel ?? '₹499'} में पूरी रिपोर्ट खोलें`
                  : `Unlock full report · ${preview?.priceConfig?.reportLabel ?? '₹499'}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
