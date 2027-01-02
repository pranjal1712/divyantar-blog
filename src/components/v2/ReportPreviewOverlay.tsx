import React, {useEffect} from 'react';
import {formatTemplate, getAppCopy} from '../../lib/i18n';
import {getPillarDisplayName} from '../../lib/pillars';
import {useAppStore} from '../../store/useAppStore';
import {
  AreaIcon,
  DecisionCheckIcon,
  JournalIcon,
  ReportScrollIcon,
  WindowsStripIcon,
} from './V2Icons';

export const ReportPreviewOverlay: React.FC = () => {
  const {state, closeOverlay, loadReportPreview, openPaywallPlacement} = useAppStore();
  const lang = state.language ?? 'en';
  const copy = getAppCopy(lang);
  const area = state.activeHomeTab || state.primaryFocus || 'dharma';
  const areaLabel = getPillarDisplayName(area, lang);

  useEffect(() => {
    void loadReportPreview();
  }, [loadReportPreview, lang]);

  const preview = state.reportPreview;
  const priceLabel = preview?.priceConfig?.reportLabel ?? '₹499';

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
        <button type="button" className="back dv-back-btn" data-testid="report-preview-back-btn" onClick={closeOverlay} aria-label={copy.back}>
          <span aria-hidden="true">←</span>
          <span>{copy.back}</span>
        </button>
        <b style={{fontFamily: 'var(--serif)', fontSize: '16px'}}>
          {copy.previewOverlayTitle}
        </b>
        <span className="v2-area-badge" data-testid="v2-non-tappable-area-badge">
          <AreaIcon area={area} size={13} />
          {areaLabel}
        </span>
      </div>

      <div className="ov-bd" style={{display: 'flex', flexDirection: 'column', gap: '14px'}}>
        {state.reportPreviewLoading && !preview ? (
          <div className="v2-card" style={{padding: '20px', textAlign: 'center', color: 'var(--mut)'}}>
            {copy.previewComputing}
          </div>
        ) : (
          <>
            {/* Icon grid of report sections */}
            <div className="v2-card" data-testid="v2-report-whats-inside">
              <div style={{fontSize: '11.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--mut)', marginBottom: '10px'}}>
                {copy.previewWhatsInside}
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

            {/* ONE Real Sample Section computed from the user's chart */}
            {preview?.sampleSection && (
              <div
                className="v2-card"
                data-testid="v2-report-unlocked-sample"
                style={{borderColor: 'var(--marigold)', background: 'var(--bg-elevated)'}}
              >
                <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '8px'}}>
                  <span className="v2-signal-pill good">
                    <span className="v2-signal-dot good" />
                    {copy.previewLiveSampleBadge}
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

            {/* Config-driven single honest price */}
            <div className="v2-card" style={{display: 'grid', gap: '10px'}}>
              <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
                <div>
                  <div style={{fontSize: '14px', fontWeight: 700, color: 'var(--ink)'}}>
                    {copy.previewFullReportTitle}
                  </div>
                  <div style={{fontSize: '12px', color: 'var(--mut)'}}>
                    {copy.previewOneTimeNote}
                  </div>
                </div>
                <div
                  data-testid="v2-report-price"
                  className="tnum"
                  style={{fontFamily: 'var(--serif)', fontSize: '22px', fontWeight: 700, color: 'var(--ink)'}}
                >
                  {priceLabel}
                </div>
              </div>

              <button
                type="button"
                data-testid="v2-report-unlock-btn"
                onClick={() => openPaywallPlacement('detailed_report')}
                className="btn primary"
                style={{width: '100%'}}
              >
                {formatTemplate(copy.previewUnlockBtn, {price: priceLabel})}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
