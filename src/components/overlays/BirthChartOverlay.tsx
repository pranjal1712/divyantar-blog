import React, {useEffect, useMemo, useState} from 'react';
import {api} from '../../lib/api';
import {formatHumanDateRange, formatHumanMonthYear} from '../../lib/dateFormat';
import {useAppStore} from '../../store/useAppStore';
import type {BirthChartApiResponse} from '../../types/divtara';
import {InkDivider} from '../compass/InkDaylightPrimitives';
import {OverlayTopBar} from './OverlayTopBar';

function signIndexFromLongitude(longitude: number): number {
  return Math.floor((((longitude % 360) + 360) % 360) / 30);
}

function degreeInSign(longitude: number): string {
  const deg = ((longitude % 30) + 30) % 30;
  return `${deg.toFixed(1)}°`;
}

function houseFromSign(signIdx: number, risingIdx: number): number {
  return ((signIdx - risingIdx + 12) % 12) + 1;
}

function formatDashaDate(iso: string | undefined, approx: boolean): string {
  return formatHumanMonthYear(iso, {approx, fallback: '—'});
}

/**
 * Coordinates (in 300x300 viewBox) for each of the 12 houses in a classic North Indian
 * diamond Kundli (House 1 at top center diamond, moving counter-clockwise).
 */
const NORTH_INDIAN_HOUSE_ANCHORS: Record<
  number,
  {rashiX: number; rashiY: number; planetsX: number; planetsY: number}
> = {
  1: {rashiX: 150, rashiY: 118, planetsX: 150, planetsY: 74},
  2: {rashiX: 75, rashiY: 42, planetsX: 75, planetsY: 24},
  3: {rashiX: 34, rashiY: 75, planetsX: 28, planetsY: 96},
  4: {rashiX: 118, rashiY: 150, planetsX: 74, planetsY: 150},
  5: {rashiX: 34, rashiY: 225, planetsX: 28, planetsY: 204},
  6: {rashiX: 75, rashiY: 258, planetsX: 75, planetsY: 278},
  7: {rashiX: 150, rashiY: 186, planetsX: 150, planetsY: 228},
  8: {rashiX: 225, rashiY: 258, planetsX: 225, planetsY: 278},
  9: {rashiX: 266, rashiY: 225, planetsX: 272, planetsY: 204},
  10: {rashiX: 182, rashiY: 150, planetsX: 226, planetsY: 150},
  11: {rashiX: 266, rashiY: 75, planetsX: 272, planetsY: 96},
  12: {rashiX: 225, rashiY: 42, planetsX: 225, planetsY: 24},
};

const NorthIndianKundliDiagram: React.FC<{
  risingIndex: number;
  planets: Array<{code: string; longitude: number}>;
}> = ({risingIndex, planets}) => {
  const housePlanets = useMemo(() => {
    const map: Record<number, string[]> = {};
    for (let h = 1; h <= 12; h += 1) map[h] = [];
    for (const p of planets) {
      const sIdx = signIndexFromLongitude(p.longitude);
      const h = houseFromSign(sIdx, risingIndex);
      map[h].push(p.code);
    }
    return map;
  }, [planets, risingIndex]);

  return (
    <div
      data-testid="north-indian-kundli-svg"
      style={{
        display: 'grid',
        justifyItems: 'center',
        padding: '8px 0 4px',
      }}
    >
      <svg
        viewBox="0 0 300 300"
        width="280"
        height="280"
        role="img"
        aria-label="North Indian Vedic birth chart (Kundli)"
        style={{
          maxWidth: '100%',
          height: 'auto',
          background: 'var(--bg)',
          borderRadius: '10px',
        }}
      >
        {/* Outer square */}
        <rect
          x="6"
          y="6"
          width="288"
          height="288"
          fill="none"
          stroke="var(--ink)"
          strokeWidth="1.6"
        />
        {/* Diagonals */}
        <line x1="6" y1="6" x2="294" y2="294" stroke="var(--ink)" strokeWidth="1.15" />
        <line x1="294" y1="6" x2="6" y2="294" stroke="var(--ink)" strokeWidth="1.15" />
        {/* Inner diamond */}
        <polygon
          points="150,6 294,150 150,294 6,150"
          fill="none"
          stroke="var(--ink)"
          strokeWidth="1.35"
        />

        {Array.from({length: 12}, (_, i) => i + 1).map((houseNum) => {
          const anchor = NORTH_INDIAN_HOUSE_ANCHORS[houseNum];
          const rashiNumber = ((risingIndex + houseNum - 1) % 12) + 1;
          const pList = housePlanets[houseNum] ?? [];
          const line1 = pList.slice(0, 3).join(' ');
          const line2 = pList.slice(3, 6).join(' ');
          return (
            <g key={houseNum}>
              <text
                x={anchor.rashiX}
                y={anchor.rashiY}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize="10.5"
                fontWeight="600"
                fill="var(--mut)"
              >
                {rashiNumber}
              </text>
              {line1 && (
                <text
                  x={anchor.planetsX}
                  y={anchor.planetsY}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize="11.5"
                  fontWeight="700"
                  fill="var(--ink)"
                >
                  {line1}
                </text>
              )}
              {line2 && (
                <text
                  x={anchor.planetsX}
                  y={anchor.planetsY + 13}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize="11"
                  fontWeight="700"
                  fill="var(--p-dharma)"
                >
                  {line2}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const BirthChartOverlay: React.FC<{overrideChart?: import('../../types/chart').ChartResult}> = ({
  overrideChart,
}) => {
  const {state} = useAppStore();
  const [fallbackData, setFallbackData] = useState<BirthChartApiResponse | null>(null);
  const chart = overrideChart ?? state.chart ?? null;

  useEffect(() => {
    if (chart?.wheel) return;
    let active = true;
    api
      .getChart()
      .then((res) => {
        if (active) setFallbackData(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [chart?.wheel]);

  const data = chart?.wheel ?? fallbackData;
  const timeConfidence = chart?.input.timeConfidence ?? state.timeConfidence ?? 'exact';
  const isTimeUnknown = timeConfidence === 'unknown';
  const isTimeExact = timeConfidence === 'exact';
  const FULL_SIGN_NAMES = [
    'Aries',
    'Taurus',
    'Gemini',
    'Cancer',
    'Leo',
    'Virgo',
    'Libra',
    'Scorpio',
    'Sagittarius',
    'Capricorn',
    'Aquarius',
    'Pisces',
  ];
  const risingSign =
    chart?.ascendant.sign ??
    (data ? FULL_SIGN_NAMES[data.risingIndex] ?? data.signs[data.risingIndex] ?? '—' : '—');
  const moonNakshatra = chart?.moonNakshatra ?? null;
  const dasha = chart?.dasha ?? null;

  return (
    <>
      <OverlayTopBar title="Your birth chart" />
      {!data ? (
        <div className="sec" data-testid="birth-chart-skeleton">
          <div className="card" style={{display: 'grid', gap: '12px', padding: '18px'}}>
            <div className="skel-line" style={{width: '45%', height: '14px'}} />
            <div className="skel-line" style={{width: '100%', height: '220px', borderRadius: '12px'}} />
            <div className="skel-line" style={{width: '80%', height: '16px'}} />
          </div>
        </div>
      ) : (
        <div className="sec" style={{paddingBottom: '32px'}}>
          {/* North Indian Kundli SVG (hidden when birth time is unknown) */}
          <div className="card" style={{display: 'grid', gap: '10px'}}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap'}}>
              <div>
                <div className="lbl2">Vedic birth chart (Lahiri Sidereal)</div>
                {!isTimeUnknown ? (
                  <div className="big" style={{marginTop: '4px'}} data-testid="birth-chart-rising">
                    Rising (Lagna): {risingSign}
                    {!isTimeExact ? ' (approx.)' : ''}
                  </div>
                ) : (
                  <div className="big" style={{marginTop: '4px'}}>
                    Moon chart (birth time unknown)
                  </div>
                )}
              </div>
              <span className="chip tnum">
                {data.planets.length} planets
              </span>
            </div>

            {!isTimeUnknown ? (
              <NorthIndianKundliDiagram risingIndex={data.risingIndex} planets={data.planets} />
            ) : (
              <div
                data-testid="birth-chart-unknown-time-note"
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: 'var(--soft)',
                  fontSize: '13px',
                  color: 'var(--mut)',
                  lineHeight: 1.5,
                }}
              >
                Rising sign and house placements are hidden because your birth time is unknown. Add
                your birth time in Profile to view your full North Indian Kundli and houses.
              </div>
            )}

            {/* Moon Nakshatra callout */}
            {moonNakshatra && (
              <div
                data-testid="birth-chart-moon-nakshatra"
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: 'var(--gold-soft)',
                  border: '1px solid var(--line)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  flexWrap: 'wrap',
                  fontSize: '13.5px',
                }}
              >
                <div>
                  <span style={{color: 'var(--mut)', fontSize: '12px', display: 'block'}}>
                    Moon Nakshatra (Birth Star)
                  </span>
                  <strong style={{color: 'var(--ink)'}}>
                    {moonNakshatra.name} · Pada {moonNakshatra.pada}
                  </strong>
                </div>
                <span className="tnum" style={{fontSize: '12.5px', color: 'var(--mut)'}}>
                  Lord: {moonNakshatra.lord}
                </span>
              </div>
            )}

            {/* Planetary positions ledger */}
            <div
              role="table"
              aria-label="Planetary placements ledger"
              style={{
                display: 'grid',
                borderTop: '1px solid var(--line)',
                fontSize: '13.5px',
              }}
            >
              <div
                role="row"
                style={{
                  display: 'grid',
                  gridTemplateColumns: isTimeUnknown ? '74px 1fr 74px' : '68px 1fr 78px 66px',
                  gap: '8px',
                  padding: '8px 2px',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: 'var(--mut)',
                  borderBottom: '1px solid var(--line)',
                }}
              >
                <span role="columnheader">Body</span>
                <span role="columnheader">Sign</span>
                {!isTimeUnknown && <span role="columnheader">House</span>}
                <span role="columnheader" style={{textAlign: 'right'}}>Deg</span>
              </div>

              {data.planets.map((planet) => {
                const sIdx = signIndexFromLongitude(planet.longitude);
                const signName = data.signs[sIdx] ?? '—';
                const houseNum = houseFromSign(sIdx, data.risingIndex);
                return (
                  <div
                    role="row"
                    key={planet.code}
                    className="tnum"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isTimeUnknown ? '74px 1fr 74px' : '68px 1fr 78px 66px',
                      gap: '8px',
                      alignItems: 'center',
                      padding: '10px 2px',
                      borderBottom: '1px solid var(--line)',
                      color: 'var(--ink)',
                    }}
                  >
                    <span role="cell" style={{fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px'}}>
                      <span
                        aria-hidden="true"
                        style={{
                          width: '7px',
                          height: '7px',
                          borderRadius: '2px',
                          background: 'var(--p-dharma)',
                          flexShrink: 0,
                        }}
                      />
                      {planet.code}
                    </span>
                    <span role="cell" style={{fontWeight: 500}}>{signName}</span>
                    {!isTimeUnknown && (
                      <span role="cell" style={{color: 'var(--mut)'}}>
                        {isTimeExact ? `House ${houseNum}` : `House ${houseNum} (approx)`}
                      </span>
                    )}
                    <span role="cell" style={{textAlign: 'right', color: 'var(--mut)'}}>
                      {degreeInSign(planet.longitude)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Vimshottari Dasha Table */}
          {dasha && (
            <div className="card" data-testid="birth-chart-dasha-table" style={{display: 'grid', gap: '10px'}}>
              <div>
                <div className="lbl2">Vimshottari Dasha (Life periods)</div>
                <div className="ct" style={{fontSize: '16px', marginTop: '2px'}}>
                  Current: {dasha.currentMahadasha.lord} – {dasha.currentAntardasha.lord}
                </div>
                {isTimeUnknown && (
                  <div style={{fontSize: '12px', color: 'var(--mut)', marginTop: '2px'}}>
                    Dates are approximate because birth time is unknown.
                  </div>
                )}
              </div>

              <div className="dv-dasha-list" style={{borderTop: '1px solid var(--line)'}}>
                <div className="dv-dasha-row is-current">
                  <span className="dv-dasha-planet">{dasha.currentMahadasha.lord} Mahadasha</span>
                  <span className="dv-dasha-label">current chapter</span>
                  <span className="dv-dasha-dates tnum">
                    {formatHumanDateRange(
                      dasha.currentMahadasha.startIso,
                      dasha.currentMahadasha.endIso,
                      {approx: isTimeUnknown, fallback: '—'}
                    )}
                  </span>
                </div>
                {dasha.nextMahadashas?.slice(0, 2).map((maha, idx) => (
                  <div
                    key={`next-md-${maha.lord}-${idx}`}
                    data-testid={`birth-chart-next-mahadasha-${idx}`}
                    className="dv-dasha-row"
                  >
                    <span className="dv-dasha-planet">{maha.lord} Mahadasha</span>
                    <span className="dv-dasha-label">
                      {idx === 0 ? 'next chapter' : 'chapter after next'}
                    </span>
                    <span className="dv-dasha-dates tnum">
                      {formatHumanDateRange(maha.startIso, maha.endIso, {
                        approx: isTimeUnknown,
                        fallback: '—',
                      })}
                    </span>
                  </div>
                ))}
                <div className="dv-dasha-row is-current">
                  <span className="dv-dasha-planet">
                    {dasha.currentAntardasha.mahaLord || dasha.currentMahadasha.lord} –{' '}
                    {dasha.currentAntardasha.lord}
                  </span>
                  <span className="dv-dasha-label">current sub-period</span>
                  <span className="dv-dasha-dates tnum">
                    {formatHumanDateRange(
                      dasha.currentAntardasha.startIso,
                      dasha.currentAntardasha.endIso,
                      {approx: isTimeUnknown, fallback: '—'}
                    )}
                  </span>
                </div>
                {dasha.nextAntardashas?.slice(0, 4).map((sub, idx) => (
                  <div
                    key={`${sub.mahaLord}-${sub.lord}-${idx}`}
                    className="dv-dasha-row"
                  >
                    <span className="dv-dasha-planet" style={{fontWeight: 500, color: 'var(--mut)'}}>
                      {sub.mahaLord} – {sub.lord}
                    </span>
                    <span className="dv-dasha-label">upcoming sub-period</span>
                    <span className="dv-dasha-dates tnum" style={{color: 'var(--mut)'}}>
                      {formatDashaDate(sub.startIso, isTimeUnknown)} -{' '}
                      {formatDashaDate(sub.endIso, isTimeUnknown)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <InkDivider label="Plain-language notes" />

          {data.highlights.map((item) => (
            <div className="card" key={item.title} style={{padding: '14px 16px'}}>
              <div className="ct" style={{fontSize: '16px'}}>
                {item.title}
              </div>
              <div className="cs" style={{margin: '4px 0 0'}}>
                {item.subtitle}
              </div>
            </div>
          ))}

          <p className="cs" style={{fontSize: '12.5px', textAlign: 'center'}}>
            {data.footnote}
          </p>
        </div>
      )}
    </>
  );
};
