import React, {useId, useState} from 'react';
import {BRAND_NAME} from '../../../config/brand';
import {CLIENT_PILLARS, getClientPillar, getPillarLabel} from '../../lib/pillars';
import type {
  CitedUserDataItem,
  ConfidenceLevel,
  DishaWeeklyRecap,
  DishaWindowActionTask,
  PillarDefinition,
  PillarKey,
  PillarRatingsMap,
  SeasonWindowStrength,
  TrackRecordOutcome,
} from '../../types/compass';
import type {LanguageCode} from '../../types/divtara';

const PILLAR_CSS_VAR: Record<PillarKey, {fg: string; bg: string}> = {
  dharma: {fg: 'var(--p-dharma)', bg: 'var(--p-dharma-bg)'},
  artha: {fg: 'var(--p-artha)', bg: 'var(--p-artha-bg)'},
  kama: {fg: 'var(--p-kama)', bg: 'var(--p-kama-bg)'},
  moksha: {fg: 'var(--p-moksha)', bg: 'var(--p-moksha-bg)'},
  swasthya: {fg: 'var(--p-swasthya)', bg: 'var(--p-swasthya-bg)'},
};

export function getPillarCssVars(pillar: PillarKey): {fg: string; bg: string} {
  return PILLAR_CSS_VAR[pillar] ?? PILLAR_CSS_VAR.dharma;
}

/* 1. Single ink stroke section divider with subtle compass meridian tick */
export const InkDivider: React.FC<{label?: string; className?: string}> = ({
  label,
  className = '',
}) => (
  <div
    className={className}
    style={{
      display: 'flex',
      alignItems: 'center',
      gap: '10px',
      width: '100%',
      margin: '6px 0',
    }}
    role="separator"
  >
    <span style={{flex: 1, height: '1px', background: 'var(--line)'}} />
    {label ? (
      <span
        style={{
          fontSize: '11px',
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
          color: 'var(--mut)',
          fontWeight: 600,
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </span>
    ) : (
      <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true" style={{color: 'var(--line-strong)', flex: 'none'}}>
        <path d="M8 1v10M2 6h12" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        <circle cx="8" cy="6" r="2" fill="var(--bg)" stroke="var(--p-artha)" strokeWidth="1.2" />
      </svg>
    )}
    <span style={{flex: 1, height: '1px', background: 'var(--line)'}} />
  </div>
);

/* 2. Line-drawn Compass + Time Ribbon Hero Motif (replaces starfields & zodiac wheels) */
export const CompassTimeRibbonArt: React.FC<{compact?: boolean}> = ({compact = false}) => (
  <svg
    viewBox={compact ? '0 0 320 64' : '0 0 420 118'}
    style={{width: '100%', height: 'auto', display: 'block', color: 'var(--ink)'}}
    aria-hidden="true"
  >
    {compact ? (
      <>
        <line x1="8" y1="32" x2="312" y2="32" stroke="var(--line-strong)" strokeWidth="1" />
        <line x1="64" y1="26" x2="64" y2="38" stroke="var(--p-dharma)" strokeWidth="1.2" />
        <line x1="128" y1="28" x2="128" y2="36" stroke="var(--p-artha)" strokeWidth="1.2" />
        <line x1="204" y1="28" x2="204" y2="36" stroke="var(--p-kama)" strokeWidth="1.2" />
        <line x1="268" y1="26" x2="268" y2="38" stroke="var(--p-swasthya)" strokeWidth="1.2" />
        <circle cx="160" cy="32" r="22" fill="var(--bg-elevated)" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="160" cy="32" r="16" fill="none" stroke="currentColor" strokeWidth="0.8" strokeOpacity="0.35" strokeDasharray="2 3" />
        <path d="M160 15 L164 32 L160 35 L156 32 Z" fill="currentColor" />
        <path d="M160 49 L164 32 L160 35 L156 32 Z" fill="none" stroke="currentColor" strokeWidth="1.1" />
        <circle cx="160" cy="32" r="2.4" fill="var(--bg)" stroke="var(--p-artha)" strokeWidth="1.4" />
      </>
    ) : (
      <>
        {/* Horizontal hand-inked time ribbon & sundial horizon */}
        <line x1="10" y1="62" x2="410" y2="62" stroke="var(--line-strong)" strokeWidth="1" />
        <path
          d="M18 62 Q114 34 210 62 T402 62"
          fill="none"
          stroke="var(--p-dharma)"
          strokeWidth="1.1"
          strokeOpacity="0.45"
        />
        {/* Five muted Indian pigment rhythm marks along the time ribbon */}
        <rect x="46" y="59" width="38" height="6" rx="2" fill="var(--p-dharma)" opacity="0.72" />
        <rect x="92" y="59" width="32" height="6" rx="2" fill="var(--p-artha)" opacity="0.78" />
        <rect x="296" y="59" width="34" height="6" rx="2" fill="var(--p-kama)" opacity="0.72" />
        <rect x="338" y="59" width="36" height="6" rx="2" fill="var(--p-swasthya)" opacity="0.72" />

        {/* Subtle tick marks like a brass sundial ruler */}
        {[28, 72, 116, 152, 268, 304, 348, 392].map((x) => (
          <line
            key={x}
            x1={x}
            y1="54"
            x2={x}
            y2="70"
            stroke="var(--line-strong)"
            strokeWidth="0.9"
          />
        ))}

        {/* Central line-drawn compass rose */}
        <circle cx="210" cy="60" r="44" fill="var(--bg-elevated)" stroke="currentColor" strokeWidth="1.4" />
        <circle
          cx="210"
          cy="60"
          r="35"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.9"
          strokeOpacity="0.35"
          strokeDasharray="2.5 3.5"
        />
        <path
          d="M210 10 V20 M210 100 V110 M160 60 H170 M250 60 H260"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <path d="M210 24 L217 60 L210 64.5 L203 60 Z" fill="currentColor" />
        <path
          d="M210 96 L217 60 L210 64.5 L203 60 Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
        <circle cx="210" cy="60" r="3.4" fill="var(--bg)" stroke="var(--p-artha)" strokeWidth="2" />
      </>
    )}
  </svg>
);

/* 3. SeasonRibbon — horizontal 90-day timing band per pillar (muted pigment + pattern + text label) */
export interface SeasonRibbonProps {
  pillar: PillarKey;
  pillarName: string;
  strength: SeasonWindowStrength;
  strengthLabel?: string;
  userRating?: number;
  headline?: string;
  guidance?: string;
  dateRangeLabel?: string;
  compact?: boolean;
}

function getRibbonSegments(strength: SeasonWindowStrength): [number, number, number] {
  // Deterministic 3-month (Days 1-30, 31-60, 61-90) cadence visual
  if (strength === 'supportive') return [0.92, 0.78, 0.86];
  if (strength === 'lower-energy') return [0.34, 0.44, 0.56];
  return [0.64, 0.7, 0.62];
}

function getStrengthText(strength: SeasonWindowStrength, fallback?: string): string {
  if (fallback) return fallback;
  if (strength === 'supportive') return 'Supportive window';
  if (strength === 'lower-energy') return 'Lower-energy window';
  return 'Steady window';
}

export const SeasonRibbon: React.FC<SeasonRibbonProps> = ({
  pillar,
  pillarName,
  strength,
  strengthLabel,
  userRating,
  headline,
  guidance,
  dateRangeLabel = 'Days 1–90',
  compact = false,
}) => {
  const palette = getPillarCssVars(pillar);
  const segs = getRibbonSegments(strength);
  const labelText = getStrengthText(strength, strengthLabel);
  const patternId = useId();

  return (
    <div
      style={{
        padding: compact ? '12px 14px' : '14px 16px',
        borderRadius: '12px',
        border: '1px solid var(--line)',
        background: 'var(--card)',
        display: 'grid',
        gap: '8px',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{display: 'flex', alignItems: 'baseline', gap: '8px'}}>
          <span
            aria-hidden="true"
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '2px',
              background: palette.fg,
              display: 'inline-block',
              flexShrink: 0,
            }}
          />
          <b style={{fontSize: '15px', color: 'var(--ink)', fontWeight: 600}}>{pillarName}</b>
          {typeof userRating === 'number' && (
            <span className="tnum" style={{fontSize: '12.5px', color: 'var(--mut)'}}>
              · {userRating}/5
            </span>
          )}
        </div>
        <span
          style={{
            fontSize: '12px',
            fontWeight: 600,
            color: palette.fg,
            background: palette.bg,
            padding: '2px 8px',
            borderRadius: '6px',
            whiteSpace: 'nowrap',
          }}
        >
          {labelText}
        </span>
      </div>

      {/* Horizontal 90-day time ribbon with pigment + hatched ink pattern for non-hue distinction */}
      <div aria-label={`${pillarName} 90-day band: ${labelText}`}>
        <svg viewBox="0 0 300 20" style={{width: '100%', height: '20px', display: 'block'}} aria-hidden="true">
          <defs>
            <pattern
              id={patternId}
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line x1="0" y1="0" x2="0" y2="6" stroke={palette.fg} strokeWidth="1.2" strokeOpacity="0.45" />
            </pattern>
          </defs>
          {/* Baseline hairline */}
          <line x1="0" y1="10" x2="300" y2="10" stroke="var(--line)" strokeWidth="1" />
          {segs.map((weight, idx) => {
            const x = idx * 102;
            const w = 96;
            const isLower = strength === 'lower-energy';
            const isSteady = strength === 'steady';
            return (
              <g key={idx}>
                <rect
                  x={x}
                  y="4"
                  width={w}
                  height="12"
                  rx="3"
                  fill={isLower ? `url(#${patternId})` : palette.fg}
                  fillOpacity={isLower ? 1 : isSteady ? weight * 0.65 : weight * 0.88}
                  stroke={palette.fg}
                  strokeWidth={isLower ? '1' : '0.6'}
                  strokeOpacity={isLower ? '0.6' : '0.3'}
                />
              </g>
            );
          })}
        </svg>
        <div
          className="tnum"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '11px',
            color: 'var(--mut)',
            marginTop: '2px',
          }}
        >
          <span>Days 1–30</span>
          <span>Days 31–60</span>
          <span>{dateRangeLabel === 'Days 1–90' ? 'Days 61–90' : dateRangeLabel}</span>
        </div>
      </div>

      {headline && (
        <div style={{fontSize: '14px', fontWeight: 600, color: 'var(--ink)', lineHeight: 1.4}}>
          {headline}
        </div>
      )}
      {!compact && guidance && (
        <p className="cs" style={{margin: 0, fontSize: '13.5px', lineHeight: 1.58}}>
          {guidance}
        </p>
      )}
    </div>
  );
};

/* 4. SundialTodayLine — Today's window rendered as a calm sundial-shadow line with logical basis */
export interface SundialTodayLineProps {
  windowLabel: string;
  headline: string;
  oneAction: string;
  streakDays?: number;
  goodHour?: string;
  basisLine?: string;
  windowDateRange?: string;
  confidence?: ConfidenceLevel;
  deterministicFactors?: string[];
  ifThenAction?: string;
  onOpenNote?: () => void;
  actionButtonLabel?: string;
}

export const SundialTodayLine: React.FC<SundialTodayLineProps> = ({
  windowLabel,
  headline,
  oneAction,
  streakDays = 0,
  goodHour,
  basisLine,
  windowDateRange,
  confidence,
  deterministicFactors,
  ifThenAction,
  onOpenNote,
  actionButtonLabel,
}) => {
  const [whyOpen, setWhyOpen] = useState(false);

  // Position shadow gently along daylight arc based on current IST hour (6 AM -> 8 PM)
  const nowHour = (() => {
    try {
      const hr = Number(
        new Intl.DateTimeFormat('en-US', {
          hour: 'numeric',
          hour12: false,
          timeZone: 'Asia/Kolkata',
        }).format(new Date())
      );
      if (Number.isFinite(hr)) return hr;
    } catch {
      // ignore
    }
    return 11;
  })();
  const ratio = Math.max(0.08, Math.min(0.92, (nowHour - 6) / 14));
  const markerX = Math.round(16 + ratio * 288);

  return (
    <div className="card" data-testid="sundial-today-card">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <div className="lbl2">Today’s window · {windowLabel}</div>
        <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
          {confidence && (
            <span
              className="tnum"
              style={{
                fontSize: '11.5px',
                fontWeight: 600,
                padding: '2px 7px',
                borderRadius: '6px',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--line)',
                color: 'var(--ink2)',
              }}
            >
              {confidence} confidence
            </span>
          )}
          {streakDays > 0 && (
            <span className="tnum" style={{fontSize: '12.5px', color: 'var(--gold-ink)', fontWeight: 600}}>
              {streakDays}d rhythm
            </span>
          )}
        </div>
      </div>

      {basisLine && (
        <div style={{fontSize: '12px', color: 'var(--mut)', marginTop: '4px', lineHeight: 1.4}}>
          {basisLine}
        </div>
      )}

      {windowDateRange && (
        <div
          className="tnum"
          style={{
            marginTop: '6px',
            fontSize: '12.5px',
            fontWeight: 600,
            color: 'var(--p-dharma)',
          }}
        >
          {windowDateRange}
        </div>
      )}

      {/* Minimalist sundial shadow line */}
      <div style={{margin: '10px 0 8px'}}>
        <svg viewBox="0 0 320 26" style={{width: '100%', height: '26px', display: 'block'}} aria-hidden="true">
          <line x1="12" y1="16" x2="308" y2="16" stroke="var(--line-strong)" strokeWidth="1" />
          <polygon
            points={`${markerX},16 ${Math.min(306, markerX + 38)},16 ${Math.min(306, markerX + 26)},21 ${markerX},21`}
            fill="var(--ink)"
            opacity="0.14"
          />
          {[16, 88, 160, 232, 304].map((x) => (
            <line key={x} x1={x} y1="12" x2={x} y2="20" stroke="var(--line-strong)" strokeWidth="1" />
          ))}
          <line x1={markerX} y1="3" x2={markerX} y2="16" stroke="var(--ink)" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx={markerX} cy="16" r="3" fill="var(--p-artha)" stroke="var(--bg)" strokeWidth="1.2" />
        </svg>
        <div
          className="tnum"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '11px',
            color: 'var(--mut)',
          }}
        >
          <span>Morning</span>
          <span>{goodHour ? `Clear slot: ${goodHour}` : 'Midday'}</span>
          <span>Evening</span>
        </div>
      </div>

      <div className="ct" style={{marginTop: '6px', fontSize: '18px', lineHeight: 1.38}}>
        {headline}
      </div>
      <p className="cs" style={{marginTop: '6px', lineHeight: 1.6, color: 'var(--ink)'}}>
        <b>If–then step:</b> {ifThenAction || oneAction}
      </p>

      {deterministicFactors && deterministicFactors.length > 0 && (
        <div style={{marginTop: '8px', borderTop: '1px solid var(--line)', paddingTop: '6px'}}>
          <button
            type="button"
            aria-expanded={whyOpen}
            onClick={() => setWhyOpen((v) => !v)}
            style={{
              width: '100%',
              minHeight: '36px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '12.5px',
              fontWeight: 600,
              color: 'var(--ink2)',
            }}
          >
            <span>Why this timing</span>
            <span style={{fontSize: '11.5px', color: 'var(--mut)'}}>
              {whyOpen ? 'Hide' : 'Show factors'}
            </span>
          </button>
          {whyOpen && (
            <ul
              style={{
                margin: '4px 0 4px 16px',
                padding: 0,
                display: 'grid',
                gap: '4px',
                fontSize: '12.5px',
                color: 'var(--mut)',
                lineHeight: 1.48,
              }}
            >
              {deterministicFactors.map((factor, idx) => (
                <li key={idx}>{factor}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {onOpenNote && (
        <button
          type="button"
          className="btn soft"
          style={{marginTop: '10px', minHeight: '44px'}}
          onClick={onOpenNote}
        >
          {actionButtonLabel || 'Open today’s full note'}
        </button>
      )}
    </div>
  );
};

/* 5. PillarCompassRadar — Clean line-drawn 5-axis SVG compass radar showing 1–5 ratings */
export interface PillarCompassRadarProps {
  ratings: PillarRatingsMap;
  primaryFocus?: PillarKey;
  language?: LanguageCode;
  pillars?: readonly PillarDefinition[];
  size?: number;
}

const RADAR_ORDER: readonly PillarKey[] = ['dharma', 'artha', 'kama', 'moksha', 'swasthya'];

export const PillarCompassRadar: React.FC<PillarCompassRadarProps> = ({
  ratings,
  primaryFocus,
  language = 'en',
  pillars = CLIENT_PILLARS,
  size = 248,
}) => {
  const cx = 140;
  const cy = 126;
  const maxR = 76;

  const pointAt = (index: number, value: number): [number, number] => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / RADAR_ORDER.length;
    const r = (Math.max(1, Math.min(5, value)) / 5) * maxR;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  const ringPoints = (level: number) =>
    RADAR_ORDER.map((_, idx) => pointAt(idx, level).map((n) => n.toFixed(1)).join(',')).join(' ');

  const dataPolygon = RADAR_ORDER.map((key, idx) =>
    pointAt(idx, ratings[key] ?? 3)
      .map((n) => n.toFixed(1))
      .join(',')
  ).join(' ');

  return (
    <div style={{display: 'grid', justifyItems: 'center', gap: '8px'}} data-testid="pillar-compass-radar">
      <svg
        viewBox="0 0 280 256"
        style={{width: '100%', maxWidth: `${size}px`, height: 'auto', display: 'block'}}
        role="img"
        aria-label={`Disha chart across five life areas: ${RADAR_ORDER.map(
          (k) => `${getClientPillar(k, pillars).name_en} ${ratings[k] ?? 3} of 5`
        ).join(', ')}`}
      >
        {/* Concentric pentagon scale hairlines (1..5) */}
        {[1, 2, 3, 4, 5].map((lvl) => (
          <polygon
            key={lvl}
            points={ringPoints(lvl)}
            fill="none"
            stroke="var(--line)"
            strokeWidth={lvl === 5 ? '1.1' : '0.75'}
            strokeDasharray={lvl === 3 ? '2.5 2.5' : undefined}
          />
        ))}

        {/* Five radial compass axes */}
        {RADAR_ORDER.map((key, idx) => {
          const [x, y] = pointAt(idx, 5);
          return (
            <line
              key={`axis-${key}`}
              x1={cx}
              y1={cy}
              x2={x}
              y2={y}
              stroke="var(--line-strong)"
              strokeWidth="0.85"
            />
          );
        })}

        {/* User rating ink polygon */}
        <polygon
          points={dataPolygon}
          fill="var(--p-dharma)"
          fillOpacity="0.14"
          stroke="var(--ink)"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />

        {/* Center compass pivot */}
        <circle cx={cx} cy={cy} r="2.6" fill="var(--bg)" stroke="var(--p-artha)" strokeWidth="1.4" />

        {/* Pillar vertex dots + labels with tabular scores */}
        {RADAR_ORDER.map((key, idx) => {
          const score = ratings[key] ?? 3;
          const [px, py] = pointAt(idx, score);
          const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / RADAR_ORDER.length;
          const lx = cx + (maxR + 28) * Math.cos(angle);
          const ly = cy + (maxR + 24) * Math.sin(angle);
          const palette = getPillarCssVars(key);
          const isPrimary = primaryFocus === key;
          const rawLabel = getPillarLabel(key, language, pillars).split('·')[0].trim();

          return (
            <g key={`pt-${key}`}>
              <circle
                cx={px}
                cy={py}
                r={isPrimary ? '5' : '3.8'}
                fill={palette.fg}
                stroke="var(--card)"
                strokeWidth="1.5"
              />
              <text
                x={lx}
                y={ly}
                textAnchor="middle"
                fontSize="11"
                fontWeight={isPrimary ? 700 : 600}
                fill={isPrimary ? 'var(--ink)' : 'var(--mut)'}
                fontFamily="var(--sans)"
              >
                {rawLabel}
              </text>
              <text
                x={lx}
                y={ly + 13}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight="600"
                fill={palette.fg}
                fontFamily="var(--sans)"
                style={{fontVariantNumeric: 'tabular-nums'}}
              >
                {score}/5
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

/* 6. EditorialInsightCard — Editorial note with 'Why' footnote and collapsible 'How calculated' fold */
export interface EditorialInsightCardProps {
  kicker?: string;
  title: string;
  pillar?: PillarKey;
  children: React.ReactNode;
  whyItems?: readonly CitedUserDataItem[];
  whyActionLabel?: string;
  onWhyAction?: () => void;
  howCalculatedContent?: React.ReactNode;
  footer?: React.ReactNode;
}

export const EditorialInsightCard: React.FC<EditorialInsightCardProps> = ({
  kicker,
  title,
  pillar,
  children,
  whyItems,
  whyActionLabel,
  onWhyAction,
  howCalculatedContent,
  footer,
}) => {
  const [howOpen, setHowOpen] = useState(false);
  const palette = pillar ? getPillarCssVars(pillar) : null;

  return (
    <article
      className="card"
      style={{
        borderTop: palette ? `2px solid ${palette.fg}` : undefined,
      }}
    >
      {kicker && (
        <div
          className="lbl2"
          style={{
            color: palette ? palette.fg : 'var(--gold-ink)',
            marginBottom: '6px',
          }}
        >
          {kicker}
        </div>
      )}
      <h2 className="big" style={{margin: 0}}>
        {title}
      </h2>

      <div style={{marginTop: '10px'}}>{children}</div>

      {whyItems && whyItems.length > 0 && (
        <div
          style={{
            marginTop: '14px',
            paddingTop: '12px',
            borderTop: '1px solid var(--line)',
            fontSize: '12.5px',
            color: 'var(--mut)',
            display: 'grid',
            gap: '4px',
          }}
        >
          <div style={{fontWeight: 600, color: 'var(--ink)', fontSize: '12px', letterSpacing: '0.04em', textTransform: 'uppercase'}}>
            Why this note says this
          </div>
          {whyItems.map((item) => (
            <div key={item.key} style={{lineHeight: 1.45}}>
              <b style={{color: 'var(--ink)', fontWeight: 600}}>{item.label}:</b> {item.summary}
            </div>
          ))}
          {onWhyAction && (
            <button
              type="button"
              className="lnk"
              style={{justifySelf: 'start', fontSize: '12.5px', minHeight: '36px', padding: '4px 0'}}
              onClick={onWhyAction}
            >
              {whyActionLabel || 'Review or edit what Divyantar knows →'}
            </button>
          )}
        </div>
      )}

      {howCalculatedContent && (
        <div
          style={{
            marginTop: '12px',
            paddingTop: '10px',
            borderTop: '1px solid var(--line)',
          }}
        >
          <button
            type="button"
            aria-expanded={howOpen}
            onClick={() => setHowOpen((v) => !v)}
            style={{
              width: '100%',
              minHeight: '44px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '13px',
              fontWeight: 600,
              color: 'var(--ink2)',
            }}
          >
            <span>How this was calculated</span>
            <span style={{fontSize: '12px', color: 'var(--mut)'}}>
              {howOpen ? 'Hide' : 'Show'}
            </span>
          </button>
          {howOpen && (
            <div style={{paddingTop: '8px', fontSize: '13px', color: 'var(--mut)', lineHeight: 1.55}}>
              {howCalculatedContent}
            </div>
          )}
        </div>
      )}

      {footer}
    </article>
  );
};

/* 7. GuideSignatureLine — Guide note signed with delicate SVG handwritten stroke */
export const GuideSignatureLine: React.FC<{
  name?: string;
  role?: string;
  dateLabel?: string;
}> = ({name = BRAND_NAME, role = 'Prepared from your birth chart', dateLabel}) => (
  <div
    style={{
      marginTop: '14px',
      paddingTop: '12px',
      borderTop: '1px solid var(--line)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '12px',
      flexWrap: 'wrap',
    }}
  >
    <div style={{display: 'flex', alignItems: 'center', gap: '10px'}}>
      <svg
        width="82"
        height="24"
        viewBox="0 0 96 28"
        aria-hidden="true"
        style={{color: 'var(--ink)', flex: 'none'}}
      >
        <path
          d="M4 18 C11 6, 17 7, 15 19 C14 23, 21 12, 26 15 C29 17, 29 20, 34 15 C38 11, 41 19, 46 16 C51 13, 55 19, 62 15 C69 11, 78 14, 91 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div>
        <div style={{fontSize: '13.5px', fontWeight: 600, color: 'var(--ink)'}}>
          {name} · {role}
        </div>
        {dateLabel && (
          <div className="tnum" style={{fontSize: '12px', color: 'var(--mut)'}}>
            {dateLabel}
          </div>
        )}
      </div>
    </div>
  </div>
);

/* 8. SanganeriEmptyState — Subtle block-print micro-pattern ONLY in empty states */
export const SanganeriEmptyState: React.FC<{
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}> = ({title, subtitle, action}) => (
  <div
    className="card"
    style={{
      textAlign: 'center',
      padding: '24px 20px',
      display: 'grid',
      justifyItems: 'center',
      gap: '8px',
    }}
  >
    {/* Subtle Sanganeri block-print botanical motif (empty states only) */}
    <svg
      width="132"
      height="28"
      viewBox="0 0 132 28"
      aria-hidden="true"
      style={{color: 'var(--line-strong)', marginBottom: '2px'}}
    >
      <line x1="4" y1="14" x2="40" y2="14" stroke="currentColor" strokeWidth="1" />
      <line x1="92" y1="14" x2="128" y2="14" stroke="currentColor" strokeWidth="1" />
      <g stroke="currentColor" fill="none" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round">
        <path d="M66 5 C69 9, 69 12, 66 14 C63 12, 63 9, 66 5 Z" />
        <path d="M66 23 C69 19, 69 16, 66 14 C63 16, 63 19, 66 23 Z" />
        <path d="M55 14 C59 11, 62 11, 66 14 C62 17, 59 17, 55 14 Z" />
        <path d="M77 14 C73 11, 70 11, 66 14 C70 17, 73 17, 77 14 Z" />
        <circle cx="48" cy="14" r="1.5" fill="var(--p-artha)" stroke="none" />
        <circle cx="84" cy="14" r="1.5" fill="var(--p-artha)" stroke="none" />
      </g>
    </svg>
    <div className="ct" style={{fontSize: '17px'}}>
      {title}
    </div>
    <p className="cs" style={{margin: 0, maxWidth: '34ch'}}>
      {subtitle}
    </p>
    {action && <div style={{marginTop: '6px'}}>{action}</div>}
  </div>
);

/* 9. CompassShareCard — Paper + ink + pillar-accent share card with compass rose mark */
export interface CompassShareCardProps {
  pillar: PillarKey;
  pillarName: string;
  headline: string;
  excerpt: string;
  windowNote?: string;
  onCopySuccess?: () => void;
}

export const CompassShareCard: React.FC<CompassShareCardProps> = ({
  pillar,
  pillarName,
  headline,
  excerpt,
  windowNote,
  onCopySuccess,
}) => {
  const [copied, setCopied] = useState(false);
  const palette = getPillarCssVars(pillar);

  const handleCopyText = async () => {
    const shareText = `${BRAND_NAME} · ${pillarName}\n${headline}\n\n${excerpt}${windowNote ? `\n${windowNote}` : ''}`;
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      onCopySuccess?.();
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restriction
    }
  };

  return (
    <div
      style={{
        borderRadius: '14px',
        background: 'var(--bg-elevated)',
        border: '1px solid var(--line-strong)',
        borderTop: `3px solid ${palette.fg}`,
        padding: '18px 18px 14px',
        display: 'grid',
        gap: '10px',
      }}
      data-testid="compass-share-card"
    >
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
        <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
          <svg width="24" height="24" viewBox="0 0 100 100" aria-hidden="true" style={{color: 'var(--ink)'}}>
            <use href="#logo" />
          </svg>
          <span
            style={{
              fontFamily: 'var(--serif)',
              fontSize: '14px',
              fontWeight: 500,
              color: 'var(--ink)',
              letterSpacing: '0.02em',
            }}
          >
            {BRAND_NAME}
          </span>
        </div>
        <span
          style={{
            fontSize: '11.5px',
            fontWeight: 600,
            color: palette.fg,
            background: palette.bg,
            padding: '2px 8px',
            borderRadius: '6px',
          }}
        >
          {pillarName}
        </span>
      </div>

      <div className="big" style={{fontSize: '19px', lineHeight: 1.32}}>
        {headline}
      </div>
      <p className="cs" style={{margin: 0, color: 'var(--ink)', fontSize: '14px', lineHeight: 1.55}}>
        {excerpt}
      </p>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          paddingTop: '10px',
          borderTop: '1px solid var(--line)',
          flexWrap: 'wrap',
        }}
      >
        <span className="tnum" style={{fontSize: '11.5px', color: 'var(--mut)'}}>
          {windowNote || 'Apni Disha · Timing & practical clarity'}
        </span>
        <button
          type="button"
          className="chip"
          onClick={() => void handleCopyText()}
          style={{minHeight: '36px', cursor: 'pointer'}}
        >
          {copied ? 'Copied note' : 'Copy share note'}
        </button>
      </div>
    </div>
  );
};

/* 10. DishaProgressRing — Calm line-drawn progress ring for the Disha tab and progress header */
export const DishaProgressRing: React.FC<{
  pct: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
}> = ({pct, size = 44, strokeWidth = 3, label}) => {
  const clamped = Math.max(4, Math.min(100, Math.round(pct)));
  const r = (size - strokeWidth * 2) / 2;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-label={label || `Disha progress ${clamped}%`}
      style={{display: 'block', flexShrink: 0}}
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--line-strong)"
        strokeWidth={strokeWidth}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--p-dharma)"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
};

/* 11. TimingRecommendationCard — Logical, data-based timing card with Why this timing + Window Action + Track Record */
export interface TimingRecommendationCardProps {
  pillar: PillarKey;
  pillarName: string;
  strength: SeasonWindowStrength;
  strengthLabel: string;
  userRating: number;
  headline: string;
  guidance: string;
  basisLine: string;
  windowDateRange: string;
  confidence: ConfidenceLevel;
  deterministicFactors: string[];
  ifThenAction: string;
  windowActionTask?: DishaWindowActionTask;
  recordedOutcome?: TrackRecordOutcome | null;
  onCompleteAction?: (task: DishaWindowActionTask) => void;
  onRecordOutcome?: (outcome: TrackRecordOutcome) => void;
  busy?: boolean;
}

export const TimingRecommendationCard: React.FC<TimingRecommendationCardProps> = ({
  pillar,
  pillarName,
  strength,
  strengthLabel,
  userRating,
  headline,
  guidance,
  basisLine,
  windowDateRange,
  confidence,
  deterministicFactors,
  ifThenAction,
  windowActionTask,
  recordedOutcome,
  onCompleteAction,
  onRecordOutcome,
  busy = false,
}) => {
  const [whyOpen, setWhyOpen] = useState(false);
  const palette = getPillarCssVars(pillar);

  return (
    <article
      className="card"
      style={{borderTop: `2px solid ${palette.fg}`, display: 'grid', gap: '8px'}}
      data-testid={`timing-card-${pillar}`}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{display: 'flex', alignItems: 'baseline', gap: '8px'}}>
          <b style={{fontSize: '15.5px', color: 'var(--ink)'}}>{pillarName}</b>
          <span className="tnum" style={{fontSize: '12px', color: 'var(--mut)'}}>
            · {userRating}/5
          </span>
        </div>
        <div style={{display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap'}}>
          <span
            style={{
              fontSize: '11.5px',
              fontWeight: 600,
              color: palette.fg,
              background: palette.bg,
              padding: '2px 8px',
              borderRadius: '6px',
            }}
          >
            {strengthLabel}
          </span>
          <span
            className="tnum"
            style={{
              fontSize: '11.5px',
              fontWeight: 600,
              color: 'var(--ink2)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--line)',
              padding: '2px 8px',
              borderRadius: '6px',
            }}
          >
            {confidence} confidence
          </span>
        </div>
      </div>

      <div style={{fontSize: '12px', color: 'var(--mut)', lineHeight: 1.45}}>{basisLine}</div>

      <div
        className="tnum"
        style={{
          fontSize: '13px',
          fontWeight: 600,
          color: palette.fg,
        }}
      >
        {windowDateRange}
      </div>

      <div style={{fontSize: '15px', fontWeight: 600, color: 'var(--ink)', lineHeight: 1.4}}>
        {headline}
      </div>
      <p className="cs" style={{margin: 0, fontSize: '13.5px', lineHeight: 1.55}}>
        {guidance}
      </p>

      <div
        style={{
          padding: '10px 12px',
          borderRadius: '10px',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--line)',
          fontSize: '13.5px',
          color: 'var(--ink)',
          lineHeight: 1.5,
        }}
      >
        <b>If–then action:</b> {ifThenAction}
      </div>

      {/* Collapsible Why this timing fold */}
      <div style={{borderTop: '1px solid var(--line)', paddingTop: '6px'}}>
        <button
          type="button"
          aria-expanded={whyOpen}
          onClick={() => setWhyOpen((v) => !v)}
          style={{
            width: '100%',
            minHeight: '36px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '12.5px',
            fontWeight: 600,
            color: 'var(--ink2)',
          }}
        >
          <span>Why this timing</span>
          <span style={{fontSize: '11.5px', color: 'var(--mut)'}}>
            {whyOpen ? 'Hide' : 'Show deterministic factors'}
          </span>
        </button>
        {whyOpen && (
          <ul
            style={{
              margin: '4px 0 4px 16px',
              padding: 0,
              display: 'grid',
              gap: '4px',
              fontSize: '12.5px',
              color: 'var(--mut)',
              lineHeight: 1.48,
            }}
          >
            {deterministicFactors.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        )}
      </div>

      {/* Window Action tick for Disha points */}
      {windowActionTask && onCompleteAction && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            paddingTop: '8px',
            borderTop: '1px solid var(--line)',
            flexWrap: 'wrap',
          }}
        >
          <div style={{fontSize: '13px', color: 'var(--ink)', flex: '1 1 200px'}}>
            <b>Window task:</b> {windowActionTask.title}
          </div>
          <button
            type="button"
            disabled={busy || windowActionTask.completed}
            className={windowActionTask.completed ? 'chip' : 'btn soft'}
            style={{minHeight: '36px', width: 'auto', padding: '6px 12px', fontSize: '12.5px'}}
            onClick={() => onCompleteAction(windowActionTask)}
          >
            {windowActionTask.completed
              ? 'Done (+15 Disha pts)'
              : `Mark done (+${windowActionTask.points} pts)`}
          </button>
        </div>
      )}

      {/* Track Record feedback */}
      {onRecordOutcome && (
        <div
          style={{
            paddingTop: '8px',
            borderTop: '1px solid var(--line)',
            display: 'grid',
            gap: '6px',
          }}
        >
          <div style={{fontSize: '12px', color: 'var(--mut)', fontWeight: 600}}>
            Track record — did this window match your week?
          </div>
          <div style={{display: 'flex', gap: '6px', flexWrap: 'wrap'}}>
            {(
              [
                ['happened', 'Happened'],
                ['partly', 'Partly'],
                ['didnt', "Didn't"],
              ] as const
            ).map(([outcome, lbl]) => {
              const active = recordedOutcome === outcome;
              return (
                <button
                  key={outcome}
                  type="button"
                  disabled={busy}
                  aria-pressed={active}
                  className={`chip${active ? ' on' : ''}`}
                  style={{minHeight: '36px', cursor: 'pointer'}}
                  onClick={() => onRecordOutcome(outcome)}
                >
                  {lbl}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </article>
  );
};

/* 12. DishaWeeklyRecapCard — Shareable weekly recap with strictly ZERO birth data */
export const DishaWeeklyRecapCard: React.FC<{
  recap: DishaWeeklyRecap;
  onCopySuccess?: () => void;
}> = ({recap, onCopySuccess}) => {
  const [copied, setCopied] = useState(false);

  const hitRateLabel =
    recap.trackRecordHitRatePct !== null
      ? `${recap.trackRecordHitRatePct}% hit rate (${recap.trackRecordCount})`
      : null;

  const handleCopy = async () => {
    const text = `${BRAND_NAME} · Weekly Disha Recap (${recap.weekKey})\nLevel: ${recap.level} · Balance: ${recap.pillarBalanceScore}/100 · Streak: ${recap.weeklyStreak} wk\nFocus: ${recap.primaryFocusLabel}\n${recap.calmNote}${hitRateLabel ? `\nTrack record: ${hitRateLabel}` : ''}\n\n(No birth details included)`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onCopySuccess?.();
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      style={{
        borderRadius: '14px',
        background: 'var(--bg-elevated)',
        border: '1px solid var(--line-strong)',
        borderTop: '3px solid var(--p-dharma)',
        padding: '16px 18px',
        display: 'grid',
        gap: '10px',
      }}
      data-testid="disha-weekly-recap-card"
    >
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
        <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
          <svg width="22" height="22" viewBox="0 0 100 100" aria-hidden="true" style={{color: 'var(--ink)'}}>
            <use href="#logo" />
          </svg>
          <div>
            <div style={{fontFamily: 'var(--serif)', fontSize: '15px', fontWeight: 600, color: 'var(--ink)'}}>
              Weekly Disha Recap
            </div>
            <div className="tnum" style={{fontSize: '11.5px', color: 'var(--mut)'}}>
              {recap.weekKey} · {recap.level}
            </div>
          </div>
        </div>
        <span
          className="tnum"
          style={{
            fontSize: '12px',
            fontWeight: 600,
            color: 'var(--p-dharma)',
            background: 'var(--p-dharma-bg)',
            padding: '3px 8px',
            borderRadius: '6px',
          }}
        >
          Balance {recap.pillarBalanceScore}/100
        </span>
      </div>

      <p className="cs" style={{margin: 0, color: 'var(--ink)', fontSize: '14px', lineHeight: 1.55}}>
        {recap.calmNote}
      </p>

      <div
        className="tnum"
        style={{
          display: 'flex',
          gap: '12px',
          flexWrap: 'wrap',
          fontSize: '12px',
          color: 'var(--mut)',
        }}
      >
        <span>Focus: {recap.primaryFocusLabel}</span>
        <span>· Weekly streak: {recap.weeklyStreak} wk</span>
        <span>
          · Window tasks: {recap.windowActionsCompletedThisWeek}/{recap.windowActionsTotal}
        </span>
        {hitRateLabel && <span>· {hitRateLabel}</span>}
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '8px',
          paddingTop: '8px',
          borderTop: '1px solid var(--line)',
          flexWrap: 'wrap',
        }}
      >
        <span style={{fontSize: '11.5px', color: 'var(--mut)'}}>
          Private by design · zero birth details on this card
        </span>
        <button
          type="button"
          className="chip"
          onClick={() => void handleCopy()}
          style={{minHeight: '36px', cursor: 'pointer'}}
        >
          {copied ? 'Copied recap' : 'Share weekly recap'}
        </button>
      </div>
    </div>
  );
};

/* 13. FirstSessionTour — Calm 3-card dismissible orientation tour for first session */
const TOUR_CARDS: readonly {step: string; title: string; body: string}[] = [
  {
    step: '1 of 3',
    title: 'Welcome to Apni Disha',
    body: 'See your upcoming timing windows with clear dates, a simple confidence note, and one practical next step — written in everyday language.',
  },
  {
    step: '2 of 3',
    title: 'Your 90-day Disha',
    body: 'Focus on one life area at a time. Each week shows your timing window, one goal, and one concrete step you can actually finish.',
  },
  {
    step: '3 of 3',
    title: 'Ask anytime & check in weekly',
    body: 'Ask a real-life question in chat, spend 20 seconds on a weekly check-in, or request a private call with a human guide whenever a decision feels big.',
  },
];

export const FirstSessionTour: React.FC<{onDismiss: () => void; onComplete?: () => void}> = ({
  onDismiss,
  onComplete,
}) => {
  const [idx, setIdx] = useState(0);
  const current = TOUR_CARDS[idx] ?? TOUR_CARDS[0];
  const isLast = idx === TOUR_CARDS.length - 1;

  return (
    <div
      className="card"
      style={{
        borderTop: '2px solid var(--p-dharma)',
        background: 'var(--bg-elevated)',
        display: 'grid',
        gap: '8px',
      }}
      data-testid="first-session-tour"
    >
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px'}}>
        <span className="lbl2 tnum">Quick tour · {current.step}</span>
        <button
          type="button"
          className="lnk"
          style={{fontSize: '12.5px', minHeight: '32px'}}
          onClick={onDismiss}
        >
          Skip tour
        </button>
      </div>
      <div className="ct" style={{fontSize: '17px'}}>
        {current.title}
      </div>
      <p className="cs" style={{margin: 0, lineHeight: 1.55}}>
        {current.body}
      </p>
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px'}}>
        <div style={{display: 'flex', gap: '6px'}} aria-hidden="true">
          {TOUR_CARDS.map((c, i) => (
            <span
              key={c.step}
              style={{
                width: i === idx ? '18px' : '6px',
                height: '6px',
                borderRadius: '3px',
                background: i === idx ? 'var(--p-dharma)' : 'var(--line-strong)',
                transition: 'width .2s ease',
              }}
            />
          ))}
        </div>
        <button
          type="button"
          className="btn soft"
          style={{width: 'auto', minHeight: '38px', padding: '6px 14px', fontSize: '13px'}}
          onClick={() => (isLast ? (onComplete ?? onDismiss)() : setIdx((v) => v + 1))}
        >
          {isLast ? 'Got it' : 'Next →'}
        </button>
      </div>
    </div>
  );
};
