import React, {useEffect, useMemo, useRef, useState} from 'react';
import {usePrefersReducedMotion} from './CosmicVisuals';
import {getRelativeSampleTimeline} from './sampleTimeline';

export const LIVE_SAMPLE_QUESTION = 'Should I switch jobs this year?';

const SAMPLE_CURVE_SCORES = [54, 62, 80, 91, 42, 58, 67, 74, 69, 81, 76, 68] as const;

function buildSmoothPath(points: Array<{x: number; y: number}>): string {
  if (points.length < 2) return '';
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export interface LiveSampleAnswerCardProps {
  onGetYoursClick?: () => void;
  now?: Date;
}

/**
 * Animated live sample answer card (~8s calm loop, pauses off-screen or when tab hidden):
 * 1) Thin gold measurement corner brackets draw in around the card
 * 2) Sample question types in ("Should I switch jobs this year?")
 * 3) Timing curve strokes left→right + 12 data points light up sequentially
 * 4) Vertical scan line sweeps across; "Best window" band fades in with soft gold glow + gentle pulse
 * 5) Result card slides up smoothly (cubic-bezier(0.2, 0.8, 0.2, 1))
 * Static complete view on SSR and under prefers-reduced-motion (CLS 0).
 */
export const LiveSampleAnswerCard: React.FC<LiveSampleAnswerCardProps> = ({
  onGetYoursClick,
  now,
}) => {
  const timeline = useMemo(() => getRelativeSampleTimeline(now), [now]);
  const reducedMotion = usePrefersReducedMotion();
  const containerRef = useRef<HTMLDivElement | null>(null);

  // SSR & reduced-motion default: complete static state (zero layout shift)
  const [cycle, setCycle] = useState(0);
  const [bracketsDrawn, setBracketsDrawn] = useState(true);
  const [typedChars, setTypedChars] = useState(LIVE_SAMPLE_QUESTION.length);
  const [curveDrawn, setCurveDrawn] = useState(true);
  const [scanActive, setScanActive] = useState(false);
  const [bestBandVisible, setBestBandVisible] = useState(true);
  const [resultVisible, setResultVisible] = useState(true);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined') {
      setBracketsDrawn(true);
      setTypedChars(LIVE_SAMPLE_QUESTION.length);
      setCurveDrawn(true);
      setScanActive(false);
      setBestBandVisible(true);
      setResultVisible(true);
      setIsPaused(true);
      return;
    }

    let inView = false;
    let tabVisible = typeof document === 'undefined' ? true : !document.hidden;
    let timers: number[] = [];
    let typeInterval: number | null = null;
    let loopInterval: number | null = null;

    const clearTimers = () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers = [];
      if (typeInterval !== null) {
        window.clearInterval(typeInterval);
        typeInterval = null;
      }
    };

    const canRun = () => inView && tabVisible;

    const runSequence = () => {
      clearTimers();
      if (!canRun()) return;

      setBracketsDrawn(true);
      setCycle((c) => c + 1);
      setTypedChars(0);
      setCurveDrawn(false);
      setScanActive(false);
      setBestBandVisible(false);
      setResultVisible(false);

      let chars = 0;
      typeInterval = window.setInterval(() => {
        chars += 2;
        if (chars >= LIVE_SAMPLE_QUESTION.length) {
          setTypedChars(LIVE_SAMPLE_QUESTION.length);
          if (typeInterval !== null) {
            window.clearInterval(typeInterval);
            typeInterval = null;
          }
        } else {
          setTypedChars(chars);
        }
      }, 44);

      // Curve draws left -> right + sequential points light up
      timers.push(
        window.setTimeout(() => {
          setTypedChars(LIVE_SAMPLE_QUESTION.length);
          setCurveDrawn(true);
        }, 980)
      );

      // Vertical scan line sweeps across chart
      timers.push(
        window.setTimeout(() => {
          setScanActive(true);
        }, 1680)
      );

      // Best window band fades in with soft gold glow + pulse
      timers.push(
        window.setTimeout(() => {
          setBestBandVisible(true);
        }, 2250)
      );

      // Result card slides up smoothly
      timers.push(
        window.setTimeout(() => {
          setResultVisible(true);
        }, 2750)
      );
    };

    const syncRunning = () => {
      const active = canRun();
      setIsPaused(!active);
      if (active) {
        runSequence();
      } else {
        clearTimers();
      }
    };

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined' && containerRef.current) {
      io = new IntersectionObserver(
        (entries) => {
          inView = Boolean(entries[0]?.isIntersecting);
          syncRunning();
        },
        {threshold: 0.16}
      );
      io.observe(containerRef.current);
    } else {
      inView = true;
      syncRunning();
    }

    const onVisibility = () => {
      tabVisible = !document.hidden;
      syncRunning();
    };
    document.addEventListener('visibilitychange', onVisibility);

    loopInterval = window.setInterval(() => {
      if (canRun()) runSequence();
    }, 8200);

    return () => {
      clearTimers();
      if (loopInterval !== null) window.clearInterval(loopInterval);
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [reducedMotion]);

  const width = 480;
  const height = 186;
  const padX = 20;
  const padTop = 32;
  const padBottom = 26;

  const coords = SAMPLE_CURVE_SCORES.map((score, idx) => {
    const rm = timeline.months[idx];
    const x = padX + (idx / (SAMPLE_CURVE_SCORES.length - 1)) * (width - padX * 2);
    const y = height - padBottom - ((score - 25) / 75) * (height - padTop - padBottom);
    const status =
      idx === 2 || idx === 3 || idx === 7 || idx === 9 || idx === 10
        ? 'Supportive'
        : idx === 4
          ? 'Careful'
          : 'Prepare';
    return {x, y, month: rm.short, monthYear: rm.shortYear, fullMonth: rm.full, status};
  });

  const linePath = buildSmoothPath(coords);
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - padBottom).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padBottom).toFixed(1)} Z`;
  const bestStartIdx = Math.max(0, timeline.peakIndex - 1);
  const peak = coords[timeline.peakIndex];
  const bestBandLeft = coords[bestStartIdx].x - 10;
  const bestBandWidth = peak.x - coords[bestStartIdx].x + 20;
  const displayedQuestion = LIVE_SAMPLE_QUESTION.slice(0, typedChars);
  const isTyping = !reducedMotion && typedChars < LIVE_SAMPLE_QUESTION.length;
  const pauseClass = isPaused || reducedMotion ? 'dv-anim-paused' : '';

  return (
    <div ref={containerRef} className={`relative mx-auto w-full max-w-[680px] ${pauseClass}`}>
      {/* Thin gold observatory measurement corner brackets drawing in around the card */}
      <svg
        data-testid="live-sample-brackets"
        aria-hidden="true"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute -inset-2 z-20 h-[calc(100%+16px)] w-[calc(100%+16px)] overflow-visible"
      >
        <g
          fill="none"
          stroke="#F7B84F"
          strokeOpacity="0.62"
          strokeWidth="1.2"
          vectorEffect="non-scaling-stroke"
          className={bracketsDrawn ? 'dv-bracket-draw' : ''}
        >
          <path d="M 0 9 L 0 0 L 9 0" />
          <path d="M 91 0 L 100 0 L 100 9" />
          <path d="M 0 91 L 0 100 L 9 100" />
          <path d="M 91 100 L 100 100 L 100 91" />
        </g>
      </svg>

      <div
        data-testid="live-sample-answer-card"
        className="dv-data-grid relative overflow-hidden rounded-[22px] border border-white/14 bg-[#12163D]/92 p-4 shadow-[0_24px_60px_rgba(4,5,24,0.6)] backdrop-blur-md sm:p-6"
      >
        {/* Clean unboxed top metadata line */}
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#9EA2CC]">
          <div className="flex items-center gap-2">
            <span className="uppercase tracking-[0.14em] text-[#F2A93B]">Live sample answer</span>
            <span aria-hidden="true">·</span>
            <span>Sample</span>
          </div>
          <span className="font-mono tabular-nums text-[#B9BBDD]">
            {timeline.months[0].shortYear} – {timeline.months[11].shortYear}
          </span>
        </div>

        {/* Step 1: Typing question bar (fixed min-height for zero layout shift) */}
        <div
          data-testid="live-sample-question"
          className="mt-3 flex min-h-[44px] items-center gap-2.5 rounded-xl border border-white/12 bg-[#0B0E2B]/85 px-3.5 py-2.5"
        >
          <span className="font-mono text-xs font-semibold text-[#F7B84F]" aria-hidden="true">
            Q
          </span>
          <p className="m-0 text-sm font-medium text-[#FBF5E6] sm:text-[15px]">
            <span>{displayedQuestion}</span>
            {isTyping && (
              <span
                aria-hidden="true"
                className="dv-live-caret ml-0.5 inline-block h-4 w-[2px] align-middle bg-[#F7B84F]"
              />
            )}
          </p>
        </div>

        {/* Step 2: Living timing chart */}
        <div className="mt-3.5">
          <svg
            key={reducedMotion ? 'static' : `curve-${cycle}`}
            viewBox={`0 0 ${width} ${height}`}
            className="h-auto w-full overflow-visible"
            role="img"
            aria-label={`Sample 12-month timing chart highlighting ${timeline.bestRangeWithYear} as the best window`}
          >
            <defs>
              <linearGradient id="dvLiveAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#F2A93B" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#F2A93B" stopOpacity="0.0" />
              </linearGradient>
              <linearGradient id="dvLiveLineGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#B9BBDD" />
                <stop offset="28%" stopColor="#4FCB8A" />
                <stop offset="65%" stopColor="#F2A93B" />
                <stop offset="100%" stopColor="#6FE3A5" />
              </linearGradient>
              <linearGradient id="dvLiveBestBandGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#F7B84F" stopOpacity="0.24" />
                <stop offset="55%" stopColor="#6FE3A5" stopOpacity="0.14" />
                <stop offset="100%" stopColor="#F7B84F" stopOpacity="0.02" />
              </linearGradient>
              <linearGradient id="dvLiveScanGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#F7B84F" stopOpacity="0.05" />
                <stop offset="50%" stopColor="#6FE3A5" stopOpacity="0.72" />
                <stop offset="100%" stopColor="#F7B84F" stopOpacity="0.05" />
              </linearGradient>
            </defs>

            {[0.2, 0.5, 0.8].map((ratio) => {
              const gy = padTop + (height - padTop - padBottom) * ratio;
              return (
                <line
                  key={ratio}
                  x1={padX}
                  y1={gy}
                  x2={width - padX}
                  y2={gy}
                  stroke="rgba(255,255,255,0.08)"
                  strokeDasharray="3 5"
                />
              );
            })}

            {/* Soft gold/teal "Best window" shaded band fading in with gentle pulse */}
            <g
              data-testid="live-sample-best-band"
              style={{
                opacity: bestBandVisible ? 1 : 0,
                transition: reducedMotion ? 'none' : 'opacity 460ms cubic-bezier(0.2, 0.8, 0.2, 1)',
              }}
            >
              <rect
                x={bestBandLeft.toFixed(1)}
                y={padTop - 4}
                width={bestBandWidth.toFixed(1)}
                height={height - padBottom - padTop + 4}
                rx="8"
                fill="url(#dvLiveBestBandGrad)"
                stroke="rgba(247, 184, 79, 0.34)"
                strokeWidth="0.9"
                className={bestBandVisible ? 'dv-best-band-pulse' : ''}
              />
            </g>

            <path
              d={areaPath}
              fill="url(#dvLiveAreaGrad)"
              style={{
                opacity: curveDrawn ? 1 : 0,
                transition: reducedMotion ? 'none' : 'opacity 420ms ease',
              }}
            />

            {curveDrawn && (
              <path
                d={linePath}
                fill="none"
                stroke="url(#dvLiveLineGrad)"
                strokeWidth="2.6"
                strokeLinecap="round"
                className="dv-line-draw"
              />
            )}

            {/* Vertical scan line sweeping smoothly left -> right across the chart */}
            <g
              data-testid="live-sample-scan-line"
              className={scanActive && !reducedMotion ? 'dv-chart-scan' : ''}
              style={{opacity: scanActive && !reducedMotion ? 1 : 0}}
            >
              <line
                x1={padX}
                y1={padTop - 6}
                x2={padX}
                y2={height - padBottom}
                stroke="url(#dvLiveScanGrad)"
                strokeWidth="1.4"
              />
              <circle cx={padX} cy={padTop - 6} r="2.2" fill="#F7B84F" />
            </g>

            {/* 12 data points lighting up one by one along the curve */}
            {coords.map((pt, idx) => {
              const isPeak = idx === timeline.peakIndex;
              const pointColor =
                pt.status === 'Supportive'
                  ? '#6FE3A5'
                  : pt.status === 'Careful'
                    ? '#FF8A8E'
                    : '#F7B84F';
              return (
                <circle
                  key={`pt-${pt.month}`}
                  data-testid={`live-sample-point-${idx}`}
                  cx={pt.x.toFixed(1)}
                  cy={pt.y.toFixed(1)}
                  r={isPeak ? 4.4 : 2.6}
                  fill={pointColor}
                  stroke="#0E1030"
                  strokeWidth={isPeak ? 1.8 : 1.1}
                  style={{
                    opacity: curveDrawn ? 1 : 0,
                    transform: curveDrawn ? 'scale(1)' : 'scale(0.35)',
                    transformBox: 'fill-box',
                    transformOrigin: 'center',
                    transition: reducedMotion
                      ? 'none'
                      : `opacity 240ms cubic-bezier(0.2, 0.8, 0.2, 1) ${90 + idx * 75}ms, transform 240ms cubic-bezier(0.2, 0.8, 0.2, 1) ${90 + idx * 75}ms`,
                  }}
                />
              );
            })}

            {/* Peak highlight marker + label */}
            <g
              style={{
                opacity: bestBandVisible ? 1 : 0,
                transition: reducedMotion ? 'none' : 'opacity 380ms cubic-bezier(0.2, 0.8, 0.2, 1)',
              }}
            >
              <line
                x1={peak.x}
                y1={peak.y + 8}
                x2={peak.x}
                y2={height - padBottom}
                stroke="rgba(247, 184, 79, 0.48)"
                strokeDasharray="2 4"
              />
              <g transform={`translate(${peak.x.toFixed(1)}, ${peak.y.toFixed(1)})`}>
                <circle r="11" fill="rgba(247, 184, 79, 0.26)" className="dv-peak-ring" />
                <circle r="5" fill="#4FCB8A" stroke="#0E1030" strokeWidth="2" />
              </g>
              <g transform={`translate(${(peak.x - 44).toFixed(1)}, ${(peak.y - 26).toFixed(1)})`}>
                <rect
                  width="88"
                  height="19"
                  rx="6"
                  fill="rgba(14,18,52,0.94)"
                  stroke="rgba(247,184,79,0.52)"
                  strokeWidth="1"
                />
                <text
                  x="44"
                  y="13"
                  textAnchor="middle"
                  fill="#F7B84F"
                  fontSize="9.8"
                  fontWeight="600"
                >
                  Best window
                </text>
              </g>
            </g>

            {coords.map((pt, idx) =>
              idx % 2 === 0 || idx === 3 || idx === 11 ? (
                <text
                  key={pt.month}
                  x={pt.x}
                  y={height - 6}
                  textAnchor="middle"
                  fill={idx === timeline.peakIndex ? '#FBF5E6' : '#8E92BC'}
                  fontSize="10"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  fontWeight={idx === timeline.peakIndex ? '600' : '400'}
                >
                  {pt.month}
                </text>
              ) : null
            )}
          </svg>
        </div>

        {/* Step 3: Result card (reserved space to guarantee zero CLS) */}
        <div
          data-testid="live-sample-result"
          className="mt-3 rounded-2xl border border-[#4FCB8A]/30 bg-[#0B0E2B]/90 p-4"
          style={{
            opacity: resultVisible ? 1 : 0,
            transform: resultVisible ? 'translate3d(0, 0, 0)' : 'translate3d(0, 10px, 0)',
            transition: reducedMotion
              ? 'none'
              : 'opacity 400ms cubic-bezier(0.2, 0.8, 0.2, 1), transform 400ms cubic-bezier(0.2, 0.8, 0.2, 1)',
          }}
        >
          <p className="m-0 text-sm font-semibold text-[#FBF5E6] tabular-nums sm:text-[15px]">
            Best window:{' '}
            <span className="text-[#6FE3A5]">{timeline.bestRangeWithYear}</span>
            <span aria-hidden="true" className="mx-1.5 text-[#8E92BC]">
              ·
            </span>
            <span className="text-[#6FE3A5]">Supportive</span>
          </p>

          <ul className="mt-2.5 space-y-1.5 pl-0 text-xs leading-relaxed text-[#D4D5EE] sm:text-[13.5px]">
            <li className="flex items-start gap-2 list-none">
              <span className="mt-0.5 text-[#F7B84F]" aria-hidden="true">
                ✓
              </span>
              <span>Update resume before it</span>
            </li>
            <li className="flex items-start gap-2 list-none">
              <span className="mt-0.5 text-[#FF8A8E]" aria-hidden="true">
                !
              </span>
              <span>
                Avoid signing offers in the weak month after ({timeline.carefulShort})
              </span>
            </li>
          </ul>
        </div>
      </div>

      {/* CTA directly under live sample card */}
      <div className="mt-5 flex justify-center">
        <a
          href="/start"
          data-testid="live-sample-cta"
          onClick={(e) => {
            if (onGetYoursClick) {
              e.preventDefault();
              onGetYoursClick();
            }
          }}
          className="dv-btn-sheen inline-flex min-h-[48px] items-center justify-center whitespace-nowrap rounded-full bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-7 py-3 text-[15px] font-semibold text-[#0E1030] no-underline shadow-[0_12px_28px_rgba(242,169,59,0.3)] transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0"
        >
          Get yours free →
        </a>
      </div>
    </div>
  );
};
