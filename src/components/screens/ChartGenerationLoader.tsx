import React, {useEffect, useMemo, useState} from 'react';
import type {ChartResult} from '../../types/chart';
import type {LanguageCode} from '../../types/divtara';
import {PlanetGlyphGroup} from '../public/AstroGlyphIcons';
import {
  ObservatoryZodiacInstrument,
  PrecisionReadout,
  StarfieldCanvas,
} from '../public/CosmicVisuals';

export interface ChartPrecisionData {
  ascSign?: string;
  ascDeg?: number;
  ascMin?: number;
  moonNakshatra?: string;
  dashaLabel?: string;
  planetHouses?: Partial<Record<PlanetCode, number>>;
  planetLongitudes?: Partial<Record<PlanetCode, number>>;
}

export interface ChartGenerationLoaderProps {
  title: string;
  subtitle: string;
  steps: string[];
  completedCount: number;
  language?: LanguageCode;
  birthSeed?: string;
  planetHouses?: Partial<Record<PlanetCode, number>>;
  chartPrecision?: ChartPrecisionData | null;
}

type PlanetCode = 'Su' | 'Mo' | 'Ma' | 'Me' | 'Ju' | 'Ve' | 'Sa' | 'Ra' | 'Ke';

interface HouseCentroid {
  house: number;
  x: number;
  y: number;
}

/**
 * Extracts real Ascendant, Moon nakshatra, current Mahadasha–Antardasha, and planet
 * house/longitude placements from a resolved ChartResult for the ChartGenerationLoader.
 */
export function extractChartPrecision(chart: ChartResult | null | undefined): ChartPrecisionData | null {
  if (!chart) return null;

  const rawDeg = Number.isFinite(chart.ascendant?.degreeInSign) ? chart.ascendant.degreeInSign : 0;
  const ascDeg = Math.floor(rawDeg);
  const ascMin = Math.floor((rawDeg - ascDeg) * 60);
  const ascSign = chart.ascendant?.sign;
  const moonNakshatra = chart.moonNakshatra?.name || chart.planets?.Moon?.nakshatra?.name;
  const maha = chart.dasha?.currentMahadasha?.lord;
  const antar = chart.dasha?.currentAntardasha?.lord;
  const dashaLabel = maha && antar ? `${maha}–${antar}` : maha || undefined;

  const planetHouses: Partial<Record<PlanetCode, number>> = {};
  const planetLongitudes: Partial<Record<PlanetCode, number>> = {};
  for (const p of chart.planetList ?? []) {
    if (p.code) {
      planetHouses[p.code] = p.house;
      planetLongitudes[p.code] = p.siderealLongitude;
    }
  }

  return {
    ascSign,
    ascDeg,
    ascMin,
    moonNakshatra,
    dashaLabel,
    planetHouses,
    planetLongitudes,
  };
}

/**
 * 12 North-Indian diamond house centroids inside the 220x220 inner frame (x: 20..240, y: 20..240).
 */
const NORTH_INDIAN_HOUSE_CENTROIDS: readonly HouseCentroid[] = [
  {house: 1, x: 130, y: 78},   // Top center diamond (Lagna)
  {house: 2, x: 75, y: 44},    // Top-left upper triangle
  {house: 3, x: 44, y: 75},    // Left-top triangle
  {house: 4, x: 78, y: 130},   // Left center diamond
  {house: 5, x: 44, y: 185},   // Left-bottom triangle
  {house: 6, x: 75, y: 216},   // Bottom-left triangle
  {house: 7, x: 130, y: 182},  // Bottom center diamond
  {house: 8, x: 185, y: 216},  // Bottom-right triangle
  {house: 9, x: 216, y: 185},  // Right-bottom triangle
  {house: 10, x: 182, y: 130}, // Right center diamond
  {house: 11, x: 216, y: 75},  // Right-top triangle
  {house: 12, x: 185, y: 44},  // Top-right upper triangle
];

const PLANETS: readonly {code: PlanetCode; color: string; startDx: number; startDy: number}[] = [
  {code: 'Su', color: '#F7B84F', startDx: 0, startDy: -28},
  {code: 'Mo', color: '#FBF5E6', startDx: -26, startDy: -18},
  {code: 'Ma', color: '#FF989B', startDx: -30, startDy: 10},
  {code: 'Me', color: '#6FE3A5', startDx: -24, startDy: 24},
  {code: 'Ju', color: '#F2A93B', startDx: 0, startDy: 30},
  {code: 'Ve', color: '#F4C9B8', startDx: 26, startDy: 22},
  {code: 'Sa', color: '#B9BBDD', startDx: 30, startDy: 0},
  {code: 'Ra', color: '#9EA8F8', startDx: 24, startDy: -22},
  {code: 'Ke', color: '#D4D5EE', startDx: -14, startDy: -28},
];

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export const ROTATING_STATUS_LINES: Record<LanguageCode, readonly string[]> = {
  en: [
    'Calculating your chart...',
    'Mapping your current dasha...',
    'Finding your timing windows...',
  ],
  hi: [
    'आपकी कुंडली की गणना हो रही है...',
    'आपकी वर्तमान दशा जोड़ी जा रही है...',
    'आपके अनुकूल समय-अवसर निकाले जा रहे हैं...',
  ],
  hinglish: [
    'Aapka chart calculate ho raha hai...',
    'Current dasha map ki ja rahi hai...',
    'Aapke timing windows nikale ja rahe hain...',
  ],
};

export const ChartGenerationLoader: React.FC<ChartGenerationLoaderProps> = ({
  title,
  subtitle,
  steps,
  completedCount,
  language = 'en',
  birthSeed = 'divyantar',
  planetHouses,
  chartPrecision,
}) => {
  const statusLines = ROTATING_STATUS_LINES[language] ?? ROTATING_STATUS_LINES.en;
  const [statusIdx, setStatusIdx] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setStatusIdx((prev) => (prev + 1) % statusLines.length);
    }, 1100);
    return () => window.clearInterval(id);
  }, [statusLines.length]);

  const effectiveHouses = chartPrecision?.planetHouses ?? planetHouses;

  const placedPlanets = useMemo(() => {
    const base = hashSeed(birthSeed || 'divyantar');
    const houseUsage = new Map<number, number>();
    return PLANETS.map((planet, idx) => {
      const providedHouse = effectiveHouses?.[planet.code];
      const houseNum =
        typeof providedHouse === 'number' && providedHouse >= 1 && providedHouse <= 12
          ? providedHouse
          : ((base + idx * 5 + (idx % 3) * 2) % 12) + 1;
      const slotInHouse = houseUsage.get(houseNum) ?? 0;
      houseUsage.set(houseNum, slotInHouse + 1);

      const centroid =
        NORTH_INDIAN_HOUSE_CENTROIDS.find((c) => c.house === houseNum) ??
        NORTH_INDIAN_HOUSE_CENTROIDS[0];
      const offsetX = slotInHouse === 0 ? 0 : slotInHouse % 2 === 1 ? 15 : -15;
      const offsetY = slotInHouse > 1 ? 12 : 0;

      return {
        ...planet,
        houseNum,
        x: centroid.x + offsetX,
        y: centroid.y + offsetY,
        delayMs: 360 + idx * 105,
      };
    });
  }, [birthSeed, effectiveHouses]);

  const hasResolvedPrecision = Boolean(
    chartPrecision &&
      (chartPrecision.ascSign || chartPrecision.moonNakshatra || chartPrecision.dashaLabel)
  );

  return (
    <div
      className="flow flow-step flow-prep ns-screen-enter dv-chart-gen-stage"
      data-testid="reading-chart-loading"
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px 20px',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Living 3-layer starfield backdrop */}
      <StarfieldCanvas parallax={false} className="z-[1] opacity-85" />

      <div
        className="ns-glass"
        style={{
          position: 'relative',
          zIndex: 2,
          width: '100%',
          maxWidth: '416px',
          padding: '24px 20px 22px',
          display: 'grid',
          gap: '16px',
          justifyItems: 'center',
          textAlign: 'center',
        }}
      >
        {/* Observatory Zodiac Instrument + North-Indian chart with planets settling into real houses */}
        <div
          className="dv-chart-gen-orb ns-logo-orbit"
          aria-hidden="true"
          style={{
            position: 'relative',
            width: '236px',
            height: '236px',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <div className="dv-chart-gold-glow" />
          {/* Reused Observatory Zodiac Instrument (360° ticks, sign glyphs, orbits, radar sweep) */}
          <ObservatoryZodiacInstrument
            testId="chart-gen-zodiac-instrument"
            showMicroLabels={false}
            resolvedPlanetAngles={chartPrecision?.planetLongitudes}
            className="absolute inset-0 h-full w-full opacity-85"
          />

          <svg
            data-testid="chart-gen-svg"
            viewBox="0 0 260 260"
            width="174"
            height="174"
            style={{overflow: 'visible', position: 'relative', zIndex: 2}}
          >
            <defs>
              <linearGradient id="dvGenGoldStroke" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#F7B84F" stopOpacity="0.95" />
                <stop offset="50%" stopColor="#FBF5E6" stopOpacity="0.72" />
                <stop offset="100%" stopColor="#6FE3A5" stopOpacity="0.88" />
              </linearGradient>
              <radialGradient id="dvGenCenterGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#0E1030" stopOpacity="0.78" />
                <stop offset="72%" stopColor="#0E1030" stopOpacity="0.34" />
                <stop offset="100%" stopColor="#0E1030" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Quiet backing for clean legibility over observatory orbits */}
            <circle cx="130" cy="130" r="118" fill="url(#dvGenCenterGlow)" />

            {/* North-Indian Diamond Chart — lines stroke themselves in */}
            <g fill="none" stroke="url(#dvGenGoldStroke)" strokeLinecap="round" strokeLinejoin="round">
              <rect
                x="34"
                y="34"
                width="192"
                height="192"
                rx="6"
                strokeWidth="1.5"
                className="dv-chart-draw-box"
              />
              <line
                x1="34"
                y1="34"
                x2="226"
                y2="226"
                strokeWidth="1.2"
                strokeOpacity="0.7"
                className="dv-chart-draw-diag-a"
              />
              <line
                x1="226"
                y1="34"
                x2="34"
                y2="226"
                strokeWidth="1.2"
                strokeOpacity="0.7"
                className="dv-chart-draw-diag-b"
              />
              <polygon
                points="130,34 226,130 130,226 34,130"
                strokeWidth="1.45"
                className="dv-chart-draw-diamond"
              />
            </g>

            {/* Quiet center Divyantar 4-point star */}
            <path
              d="M130 121.5 L132.1 127.9 L138.5 130 L132.1 132.1 L130 138.5 L127.9 132.1 L121.5 130 L127.9 127.9 Z"
              fill="#F7B84F"
              fillOpacity="0.88"
            />

            {/* Planet glyphs gliding smoothly into their actual houses */}
            {placedPlanets.map((p) => (
              <g
                key={p.code}
                data-testid={`chart-gen-planet-${p.code}`}
                data-house={p.houseNum}
                transform={`translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`}
                style={{transition: 'transform 650ms cubic-bezier(0.2, 0.8, 0.2, 1)'}}
              >
                <g
                  className="dv-planet-glide"
                  style={
                    {
                      animationDelay: `${p.delayMs}ms`,
                      '--dv-dx': `${p.startDx}px`,
                      '--dv-dy': `${p.startDy}px`,
                    } as React.CSSProperties
                  }
                >
                  <circle
                    r="11"
                    fill="rgba(14, 16, 48, 0.94)"
                    stroke={p.color}
                    strokeOpacity="0.72"
                    strokeWidth="1.1"
                  />
                  <PlanetGlyphGroup
                    code={p.code}
                    x={0}
                    y={0}
                    size={13.5}
                    color={p.color}
                    opacity={0.96}
                    strokeWidth={1.8}
                    testId={`chart-gen-planet-icon-${p.code}`}
                  />
                </g>
              </g>
            ))}
          </svg>
        </div>

        {/* Monospaced precision readout resolving user's real Ascendant / Moon nakshatra / Dasha */}
        <div
          style={{
            minHeight: '34px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '6px 10px',
            borderRadius: '10px',
            border: '1px solid rgba(255, 255, 255, 0.09)',
            background: 'rgba(11, 13, 41, 0.65)',
            width: '100%',
          }}
        >
          {hasResolvedPrecision ? (
            <PrecisionReadout
              testId="chart-gen-precision-readout"
              ascSign={chartPrecision?.ascSign}
              ascDeg={chartPrecision?.ascDeg ?? 0}
              ascMin={chartPrecision?.ascMin ?? 0}
              moonNakshatra={chartPrecision?.moonNakshatra || 'Resolving…'}
              dashaLabel={chartPrecision?.dashaLabel || 'Resolving…'}
              isSample={false}
            />
          ) : (
            <div
              data-testid="chart-gen-precision-readout"
              className="font-mono text-[11px] tracking-[0.04em] text-[#9EA2CC] tabular-nums"
            >
              <span className="text-[#F7B84F]">Asc --°--′</span>
              <span aria-hidden="true" className="mx-1.5 text-white/30">
                ·
              </span>
              <span>Moon nakshatra</span>
              <span aria-hidden="true" className="mx-1.5 text-white/30">
                ·
              </span>
              <span className="text-[#6FE3A5]">Dasha resolving</span>
            </div>
          )}
        </div>

        <div style={{display: 'grid', gap: '6px'}}>
          <h1 className="ns-heading" style={{fontSize: '25px', margin: 0}}>
            {title}
          </h1>
          <p
            key={statusLines[statusIdx]}
            data-testid="chart-gen-status"
            className="dv-status-fade"
            style={{
              margin: 0,
              fontSize: '14px',
              fontWeight: 500,
              color: '#F7B84F',
              minHeight: '22px',
            }}
          >
            {statusLines[statusIdx]}
          </p>
          <p style={{margin: 0, fontSize: '12.5px', color: '#B9BBDD'}}>{subtitle}</p>
        </div>

        <div style={{width: '100%', display: 'grid', gap: '9px', textAlign: 'left'}}>
          {steps.map((label, idx) => {
            const done = completedCount > idx;
            return (
              <div
                key={label}
                data-testid={`loading-tick-${idx}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '9px 12px',
                  borderRadius: '14px',
                  background: done ? 'rgba(79, 203, 138, 0.12)' : 'rgba(255, 255, 255, 0.04)',
                  border: done
                    ? '1px solid rgba(79, 203, 138, 0.35)'
                    : '1px solid rgba(255, 255, 255, 0.08)',
                  transition: 'all 220ms cubic-bezier(0.2, 0.8, 0.2, 1)',
                }}
              >
                <span
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '999px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: done ? '#4FCB8A' : 'rgba(255, 255, 255, 0.1)',
                    color: done ? '#0E1030' : '#B9BBDD',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    flexShrink: 0,
                  }}
                >
                  {done ? '✓' : '·'}
                </span>
                <span style={{fontSize: '13.5px', fontWeight: done ? 600 : 400, color: '#FBF5E6'}}>
                  {label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
