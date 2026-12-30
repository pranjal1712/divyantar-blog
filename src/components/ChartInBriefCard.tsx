import React, {useState} from 'react';
import {formatChartPeriodLine, getUiStrings} from '../lib/i18n';
import {useAppStore} from '../store/useAppStore';
import type {ChartInBrief} from '../types/divtara';

interface ChartInBriefCardProps {
  brief: ChartInBrief;
  compact?: boolean;
  onViewFullChart?: () => void;
  footer?: React.ReactNode;
}

export const ChartInBriefCard: React.FC<ChartInBriefCardProps> = ({
  brief,
  compact = false,
  onViewFullChart,
  footer,
}) => {
  const {state} = useAppStore();
  const ui = getUiStrings(state.language);
  const [showAllPlanets, setShowAllPlanets] = useState(!compact);

  const visiblePlanets = showAllPlanets ? brief.planets : brief.planets.slice(0, 4);
  const mainPeriodLine = formatChartPeriodLine(
    'main',
    brief.currentMainPeriod.lord,
    brief.currentMainPeriod.untilLabel,
    '',
    state.language
  );
  const subPeriodLine = formatChartPeriodLine(
    'current_sub',
    brief.currentSubPeriod.lord,
    brief.currentSubPeriod.untilLabel,
    '',
    state.language
  );
  const nextSubPeriodLine = brief.nextSubPeriod
    ? formatChartPeriodLine(
        'next_sub',
        brief.nextSubPeriod.lord,
        '',
        brief.nextSubPeriod.windowLabel,
        state.language
      )
    : null;

  return (
    <div className="card" data-testid="chart-in-brief-card">
      <div className="lbl2">{ui.chartBriefTitle}</div>
      <p className="cs" style={{marginTop: '4px', fontSize: '12.5px'}}>
        {ui.chartBriefSub}
      </p>

      {/* Core placements (Rising sign hidden when birth time is unknown) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '8px',
          marginTop: '12px',
        }}
      >
        {brief.timeConfidence !== 'unknown' && (
          <div
            data-testid="chart-brief-rising"
            style={{
              padding: '10px 12px',
              borderRadius: '10px',
              background: 'var(--soft)',
              border: '1px solid var(--line)',
            }}
          >
            <div style={{fontSize: '11.5px', color: 'var(--mut)'}}>{ui.chartRisingLabel}</div>
            <div style={{fontSize: '14px', fontWeight: 600, color: 'var(--ink)', marginTop: '2px'}}>
              {brief.risingLabel}
            </div>
          </div>
        )}
        <div
          style={{
            padding: '10px 12px',
            borderRadius: '12px',
            background: 'var(--soft)',
          }}
        >
          <div style={{fontSize: '11.5px', color: 'var(--mut)'}}>{ui.chartMoonLabel}</div>
          <div style={{fontSize: '14px', fontWeight: 600, color: 'var(--ink)', marginTop: '2px'}}>
            {brief.moonSign}
          </div>
        </div>
        <div
          style={{
            padding: '10px 12px',
            borderRadius: '12px',
            background: 'var(--soft)',
          }}
        >
          <div style={{fontSize: '11.5px', color: 'var(--mut)'}}>{ui.chartBirthStarLabel}</div>
          <div style={{fontSize: '14px', fontWeight: 600, color: 'var(--ink)', marginTop: '2px'}}>
            {brief.birthStar}
          </div>
        </div>
        <div
          style={{
            padding: '10px 12px',
            borderRadius: '12px',
            background: 'var(--soft)',
          }}
        >
          <div style={{fontSize: '11.5px', color: 'var(--mut)'}}>{ui.chartSunLabel}</div>
          <div style={{fontSize: '14px', fontWeight: 600, color: 'var(--ink)', marginTop: '2px'}}>
            {brief.sunSign}
          </div>
        </div>
      </div>

      {/* Life periods */}
      <div
        className="tnum"
        style={{
          marginTop: '12px',
          padding: '12px 14px',
          borderRadius: '10px',
          background: 'var(--gold-soft)',
          border: '1px solid color-mix(in srgb, var(--p-artha) 32%, var(--line))',
          color: 'var(--ink)',
          display: 'grid',
          gap: '5px',
          fontSize: '13.5px',
          lineHeight: 1.5,
        }}
      >
        <div style={{fontWeight: 600}}>
          {mainPeriodLine}
          {brief.timeConfidence === 'unknown' ? ' (approximate)' : ''}
        </div>
        <div>
          {subPeriodLine}
          {brief.timeConfidence === 'unknown' ? ' (approximate)' : ''}
        </div>
        {nextSubPeriodLine && (
          <div style={{color: 'var(--mut)', fontSize: '13px'}}>{nextSubPeriodLine}</div>
        )}
      </div>

      {/* Where each planet sits */}
      <div style={{marginTop: '14px'}}>
        <div
          style={{
            fontSize: '12px',
            fontWeight: 600,
            color: 'var(--mut)',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
            marginBottom: '6px',
          }}
        >
          {ui.chartWherePlanetsSit}
        </div>
        <ul
          style={{
            listStyle: 'none',
            padding: 0,
            margin: 0,
            display: 'grid',
            gap: '6px',
          }}
        >
          {visiblePlanets.map((item) => (
            <li
              key={item.planet}
              style={{
                fontSize: '13.5px',
                color: 'var(--ink)',
                lineHeight: 1.45,
                paddingBottom: '6px',
                borderBottom: '1px solid var(--line)',
              }}
            >
              {item.line}
            </li>
          ))}
        </ul>

        {compact && brief.planets.length > 4 && (
          <button
            type="button"
            className="lnk"
            style={{marginTop: '8px', fontSize: '13px'}}
            onClick={() => setShowAllPlanets((v) => !v)}
          >
            {showAllPlanets ? 'Show fewer planets' : `Show all ${brief.planets.length} planets`}
          </button>
        )}
      </div>

      {brief.timeConfidence !== 'exact' && (
        <p className="cs" style={{fontSize: '12px', marginTop: '10px'}}>
          {brief.timeConfidence === 'unknown'
            ? 'Add your birth time in Profile to see your rising sign and house placements.'
            : 'House placements are approximate because your birth time is approximate.'}
        </p>
      )}

      {onViewFullChart && (
        <button
          type="button"
          className="lnk"
          style={{marginTop: '10px'}}
          onClick={onViewFullChart}
        >
          View full birth chart
        </button>
      )}

      {footer}
    </div>
  );
};
