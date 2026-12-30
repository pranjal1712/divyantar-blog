import React, {useEffect, useState} from 'react';
import {getIstClockParts} from '../../lib/istTime';
import type {DayTimingCell} from '../../types/rooms';

interface TodayRingSvgProps {
  day: DayTimingCell;
  isToday: boolean;
  onTapDetail?: () => void;
  areaLabel?: string;
  compact?: boolean;
  language?: 'en' | 'hi' | 'hinglish';
  now?: Date;
}

export function getCurrentIstMinutes(now: Date = new Date()): number {
  return getIstClockParts(now).totalMinutes;
}

export function polarToCartesian(cx: number, cy: number, r: number, minutesOfDay: number) {
  // 00:00 at top (12 o'clock = -90 deg), 06:00 right (0 deg), 12:00 bottom (90 deg), 18:00 left (180 deg)
  const safeMin = ((minutesOfDay % 1440) + 1440) % 1440;
  const angleDeg = (safeMin / 1440) * 360 - 90;
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
    angleDeg,
  };
}

export function getTodayRingNeedleGeometry(
  now: Date = new Date(),
  cx = 110,
  cy = 110,
  radius = 84
) {
  const minutesOfDay = getCurrentIstMinutes(now);
  const inner = polarToCartesian(cx, cy, radius - 11, minutesOfDay);
  const outer = polarToCartesian(cx, cy, radius + 11, minutesOfDay);
  return {
    minutesOfDay,
    angleDeg: outer.angleDeg,
    inner: {x: inner.x, y: inner.y},
    outer: {x: outer.x, y: outer.y},
  };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startMinutes: number,
  endMinutes: number
): string {
  const safeStart = ((startMinutes % 1440) + 1440) % 1440;
  const safeEnd = ((endMinutes % 1440) + 1440) % 1440;
  const delta = safeEnd >= safeStart ? safeEnd - safeStart : 1440 - safeStart + safeEnd;
  if (delta <= 1) return '';
  const start = polarToCartesian(cx, cy, r, safeStart);
  const end = polarToCartesian(cx, cy, r, safeEnd);
  const largeArcFlag = delta > 720 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

export const TodayRingSvg: React.FC<TodayRingSvgProps> = ({
  day,
  isToday,
  onTapDetail,
  areaLabel,
  compact = false,
  language = 'en',
  now,
}) => {
  const [nowMinutes, setNowMinutes] = useState<number>(() => getCurrentIstMinutes(now));

  useEffect(() => {
    if (now) {
      setNowMinutes(getCurrentIstMinutes(now));
      return;
    }
    if (!isToday) return;
    const timer = window.setInterval(() => {
      setNowMinutes(getCurrentIstMinutes());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [isToday, now]);

  const size = compact ? 168 : 206;
  const cx = 110;
  const cy = 110;
  const radius = 84;
  const strokeWidth = 14;

  const goodPath = describeArc(cx, cy, radius, day.goodArc.startMinutes, day.goodArc.endMinutes);
  const carefulPath = describeArc(
    cx,
    cy,
    radius,
    day.carefulArc.startMinutes,
    day.carefulArc.endMinutes
  );

  const needleOuter = polarToCartesian(cx, cy, radius + 11, nowMinutes);
  const needleInner = polarToCartesian(cx, cy, radius - 11, nowMinutes);

  const levelLabel =
    day.level === 'good'
      ? language === 'hi'
        ? 'अच्छा'
        : 'Good'
      : day.level === 'careful'
        ? language === 'hi'
          ? 'सावधान'
          : 'Careful'
        : language === 'hi'
          ? 'स्थिर'
          : 'Steady';

  const tapHint =
    language === 'hi' ? 'विवरण के लिए टैप करें' : 'Tap ring for details';

  return (
    <button
      type="button"
      onClick={onTapDetail}
      data-testid="v2-today-ring"
      aria-label={`${areaLabel ? `${areaLabel} ` : ''}${day.dateShort} timing ring: ${levelLabel}, next window ${day.nextWindowLabel}`}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        width: '100%',
        background: 'transparent',
        border: 0,
        padding: 0,
        cursor: onTapDetail ? 'pointer' : 'default',
      }}
    >
      <div style={{position: 'relative', width: `${size}px`, height: `${size}px`}}>
        <svg
          width={size}
          height={size}
          viewBox="0 0 220 220"
          role="img"
          aria-hidden="true"
          style={{display: 'block'}}
        >
          {/* Base 24h track */}
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="var(--soft)"
            strokeWidth={strokeWidth}
          />

          {/* Subtle 6h cardinal ticks (00, 06, 12, 18) */}
          {[0, 360, 720, 1080].map((min) => {
            const p1 = polarToCartesian(cx, cy, radius - 12, min);
            const p2 = polarToCartesian(cx, cy, radius - 7, min);
            return (
              <line
                key={min}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="var(--line-strong)"
                strokeWidth={1.5}
                strokeLinecap="round"
              />
            );
          })}

          {/* Careful window arc (Vermilion #E8553A) */}
          {carefulPath && (
            <path
              d={carefulPath}
              fill="none"
              stroke="var(--vermilion)"
              strokeWidth={strokeWidth}
              strokeLinecap="round"
            />
          )}

          {/* Good window arc (Marigold rgb(242,169,59)) */}
          {goodPath && (
            <path
              d={goodPath}
              fill="none"
              stroke="var(--marigold)"
              strokeWidth={strokeWidth}
              strokeLinecap="round"
            />
          )}

          {/* Live IST "now" needle when viewing today */}
          {isToday && (
            <g
              data-testid="v2-today-ring-now-needle"
              data-ist-minutes={nowMinutes}
              data-angle-deg={needleOuter.angleDeg.toFixed(1)}
            >
              <line
                x1={needleInner.x}
                y1={needleInner.y}
                x2={needleOuter.x}
                y2={needleOuter.y}
                stroke="var(--ink)"
                strokeWidth={3}
                strokeLinecap="round"
              />
              <circle cx={needleOuter.x} cy={needleOuter.y} r={3.5} fill="var(--ink)" />
            </g>
          )}
        </svg>

        {/* Centre readout: level badge + next future window */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '22px',
            textAlign: 'center',
            pointerEvents: 'none',
          }}
        >
          <span className={`v2-signal-pill ${day.level}`} data-testid="v2-ring-level-pill">
            <span className={`v2-signal-dot ${day.level}`} />
            {levelLabel}
          </span>
          <div
            data-testid="v2-ring-next-window"
            className="tnum"
            style={{
              marginTop: '6px',
              fontSize: compact ? '13px' : '15px',
              fontWeight: 700,
              color: 'var(--ink)',
              lineHeight: 1.2,
              fontFamily: 'var(--serif)',
            }}
          >
            {day.nextWindowLabel}
          </div>
          <div style={{fontSize: '11px', color: 'var(--mut)', marginTop: '3px'}}>
            {isToday ? (language === 'hi' ? 'अगला अच्छा समय (IST)' : 'Next good slot · IST') : day.dateShort}
          </div>
        </div>
      </div>

      {/* Compact legend row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '12px',
          marginTop: '6px',
          fontSize: '11.5px',
          color: 'var(--mut)',
          flexWrap: 'wrap',
        }}
      >
        <span style={{display: 'inline-flex', alignItems: 'center', gap: '5px'}}>
          <span className="v2-signal-dot good" />
          {day.goodArc.label}
        </span>
        <span style={{display: 'inline-flex', alignItems: 'center', gap: '5px'}}>
          <span className="v2-signal-dot careful" />
          {day.carefulArc.label}
        </span>
      </div>
      {onTapDetail && !compact && (
        <div style={{fontSize: '11px', color: 'var(--saffron-ink)', fontWeight: 600, marginTop: '4px'}}>
          {tapHint} ›
        </div>
      )}
    </button>
  );
};
