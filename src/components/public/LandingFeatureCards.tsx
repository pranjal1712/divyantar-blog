import React, {useEffect, useMemo, useRef, useState} from 'react';
import {usePrefersReducedMotion} from './CosmicVisuals';
import {getRelativeSampleTimeline} from './sampleTimeline';

/* ============================================================================
 * 01 / YOUR YEAR AT A GLANCE — Morphing 3-tab SVG chart (Career / Money / Relationships)
 * ============================================================================ */

type GlanceTab = 'career' | 'money' | 'relationships';
type MonthStatus = 'Supportive' | 'Prepare' | 'Careful';

interface GlanceMonthTemplate {
  score: number;
  status: MonthStatus;
  reason: string;
}

const GLANCE_TEMPLATES: Record<GlanceTab, {label: string; accent: string; points: GlanceMonthTemplate[]}> = {
  career: {
    label: 'Career',
    accent: '#F7B84F',
    points: [
      {score: 54, status: 'Prepare', reason: 'Refine your shortlist and benchmark roles quietly.'},
      {score: 62, status: 'Prepare', reason: 'Exploratory calls give you a sharper picture of role scope.'},
      {score: 82, status: 'Supportive', reason: 'Strong opening for formal interviews and outreach.'},
      {score: 92, status: 'Supportive', reason: 'Peak window to negotiate role and compensation.'},
      {score: 40, status: 'Careful', reason: 'Avoid rushed jumps; focus on settling cleanly.'},
      {score: 58, status: 'Prepare', reason: 'Steady workflow returns; document milestones.'},
      {score: 66, status: 'Prepare', reason: 'Review progress and align mentors.'},
      {score: 77, status: 'Supportive', reason: 'Visibility increases for leadership initiatives.'},
      {score: 70, status: 'Prepare', reason: 'Deliver consistently without over-promising.'},
      {score: 83, status: 'Supportive', reason: 'Second supportive window for role expansion.'},
      {score: 74, status: 'Supportive', reason: 'Good support to finalise written commitments.'},
      {score: 68, status: 'Prepare', reason: 'Protect focus and avoid scattered commitments.'},
    ],
  },
  money: {
    label: 'Money',
    accent: '#6FE3A5',
    points: [
      {score: 60, status: 'Prepare', reason: 'Review recurring expenses and build cash buffer.'},
      {score: 52, status: 'Careful', reason: 'Hold off impulsive big-ticket purchases.'},
      {score: 78, status: 'Supportive', reason: 'Favourable period for compensation or fee discussions.'},
      {score: 88, status: 'Supportive', reason: 'Peak window for disciplined long-term allocation.'},
      {score: 64, status: 'Prepare', reason: 'Keep liquidity steady and pace discretionary spends.'},
      {score: 45, status: 'Careful', reason: 'Double-check fine print before lending or co-signing.'},
      {score: 63, status: 'Prepare', reason: 'Rebalance savings targets for the coming quarter.'},
      {score: 74, status: 'Supportive', reason: 'Clean momentum for structured financial planning.'},
      {score: 85, status: 'Supportive', reason: 'Strong window for steady gains and renewals.'},
      {score: 78, status: 'Supportive', reason: 'Close portfolio housekeeping smoothly.'},
      {score: 68, status: 'Prepare', reason: 'Compare terms carefully before locking commitments.'},
      {score: 66, status: 'Prepare', reason: 'Maintain calm pacing and avoid leverage.'},
    ],
  },
  relationships: {
    label: 'Relationships',
    accent: '#F4C9B8',
    points: [
      {score: 72, status: 'Supportive', reason: 'Warm energy for honest, unhurried conversations.'},
      {score: 84, status: 'Supportive', reason: 'Strong alignment for shared plans and family time.'},
      {score: 66, status: 'Prepare', reason: 'Listen first while work schedules stay busy.'},
      {score: 58, status: 'Prepare', reason: 'Protect quiet weekends to stay connected.'},
      {score: 46, status: 'Careful', reason: 'Pause sensitive debates when both sides feel tired.'},
      {score: 69, status: 'Prepare', reason: 'Patience eases misunderstandings naturally.'},
      {score: 87, status: 'Supportive', reason: 'Peak window for harmony and important commitments.'},
      {score: 90, status: 'Supportive', reason: 'Deep warmth across family and close partnerships.'},
      {score: 75, status: 'Supportive', reason: 'Clear shared priorities for the year ahead.'},
      {score: 64, status: 'Prepare', reason: 'Keep expectations spoken rather than assumed.'},
      {score: 71, status: 'Supportive', reason: 'Supportive rhythm for travel or family milestones.'},
      {score: 81, status: 'Supportive', reason: 'Steady mutual trust and emotional ease.'},
    ],
  },
};

function pointsToCurvePath(scores: number[], width: number, height: number, padX: number, padTop: number, padBottom: number): string {
  const pts = scores.map((score, idx) => ({
    x: padX + (idx / (scores.length - 1)) * (width - padX * 2),
    y: height - padBottom - ((score - 25) / 75) * (height - padTop - padBottom),
  }));
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export const YearAtAGlanceCard: React.FC = () => {
  const timeline = useMemo(() => getRelativeSampleTimeline(), []);
  const reducedMotion = usePrefersReducedMotion();
  const [activeTab, setActiveTab] = useState<GlanceTab>('career');
  const [selectedMonthIdx, setSelectedMonthIdx] = useState<number>(timeline.peakIndex);
  const [animatedScores, setAnimatedScores] = useState<number[]>(
    GLANCE_TEMPLATES.career.points.map((p) => p.score)
  );
  const currentScoresRef = useRef<number[]>(animatedScores);
  currentScoresRef.current = animatedScores;

  useEffect(() => {
    const target = GLANCE_TEMPLATES[activeTab].points.map((p) => p.score);
    if (reducedMotion || typeof window === 'undefined') {
      setAnimatedScores(target);
      return;
    }

    const start = [...currentScoresRef.current];
    const duration = 380;
    let startTime = 0;
    let rafId = 0;

    const tick = (now: number) => {
      if (!startTime) startTime = now;
      const progress = Math.min(1, (now - startTime) / duration);
      // Ease-out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = start.map((s, i) => s + (target[i] - s) * eased);
      setAnimatedScores(next);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [activeTab, reducedMotion]);

  const width = 440;
  const height = 188;
  const padX = 20;
  const padTop = 24;
  const padBottom = 28;

  const activeSet = GLANCE_TEMPLATES[activeTab];
  const selectedDatum = activeSet.points[selectedMonthIdx] ?? activeSet.points[0];
  const selectedMonth = timeline.months[selectedMonthIdx] ?? timeline.months[0];
  const activePath = pointsToCurvePath(animatedScores, width, height, padX, padTop, padBottom);

  const tabs: GlanceTab[] = ['career', 'money', 'relationships'];

  const handleSelectTab = (tab: GlanceTab) => {
    setActiveTab(tab);
    const bestIdx = GLANCE_TEMPLATES[tab].points.reduce(
      (best, cur, idx, arr) => (cur.score > arr[best].score ? idx : best),
      0
    );
    setSelectedMonthIdx(bestIdx);
  };

  return (
    <div
      data-testid="feature-year-at-a-glance"
      className="dv-card-lift dv-data-grid rounded-[22px] border border-white/14 bg-[#12163D]/90 p-5 shadow-[0_22px_54px_rgba(4,5,24,0.5)] sm:p-7"
    >
      {/* Top row: Tabs + Sample label */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Life areas"
          className="inline-flex gap-2 rounded-xl border border-white/10 bg-[#0D0F30]/80 p-1"
        >
          {tabs.map((tab) => {
            const isSelected = tab === activeTab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => handleSelectTab(tab)}
                className={`min-h-[44px] whitespace-nowrap rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                  isSelected
                    ? 'bg-[#F2A93B] text-[#0E1030]'
                    : 'text-[#B9BBDD] hover:text-[#FBF5E6]'
                }`}
              >
                {GLANCE_TEMPLATES[tab].label}
              </button>
            );
          })}
        </div>
        <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#9EA2CC]">
          Sample
        </span>
      </div>

      {/* Multi-line morphing chart */}
      <div className="mt-4">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full overflow-visible"
          role="img"
          aria-label={`Sample 12-month ${activeSet.label} chart`}
        >
          {[0.25, 0.55, 0.85].map((r) => {
            const gy = padTop + (height - padTop - padBottom) * r;
            return (
              <line
                key={r}
                x1={padX}
                y1={gy}
                x2={width - padX}
                y2={gy}
                stroke="rgba(255,255,255,0.07)"
                strokeDasharray="3 5"
              />
            );
          })}

          {/* Inactive lines faded to 20% opacity */}
          {tabs
            .filter((t) => t !== activeTab)
            .map((inactiveTab) => (
              <path
                key={inactiveTab}
                d={pointsToCurvePath(
                  GLANCE_TEMPLATES[inactiveTab].points.map((p) => p.score),
                  width,
                  height,
                  padX,
                  padTop,
                  padBottom
                )}
                fill="none"
                stroke={GLANCE_TEMPLATES[inactiveTab].accent}
                strokeOpacity="0.2"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            ))}

          {/* Active morphed bright line */}
          <path
            d={activePath}
            fill="none"
            stroke={activeSet.accent}
            strokeWidth="2.8"
            strokeLinecap="round"
          />

          {/* Interactive month points */}
          {animatedScores.map((score, idx) => {
            const rm = timeline.months[idx];
            const x = padX + (idx / (timeline.months.length - 1)) * (width - padX * 2);
            const y = height - padBottom - ((score - 25) / 75) * (height - padTop - padBottom);
            const isSel = idx === selectedMonthIdx;
            return (
              <g key={`${rm.short}-${rm.year}`}>
                <circle
                  cx={x}
                  cy={y}
                  r={isSel ? 5.5 : 3.2}
                  fill={isSel ? activeSet.accent : '#1A1E52'}
                  stroke={activeSet.accent}
                  strokeWidth={isSel ? 2.2 : 1.5}
                  className="cursor-pointer"
                  onClick={() => setSelectedMonthIdx(idx)}
                />
                <circle
                  cx={x}
                  cy={y}
                  r="14"
                  fill="transparent"
                  className="cursor-pointer"
                  onClick={() => setSelectedMonthIdx(idx)}
                />
                <text
                  x={x}
                  y={height - 6}
                  textAnchor="middle"
                  fill={isSel ? '#FBF5E6' : '#8E92BC'}
                  fontSize="10"
                  fontWeight={isSel ? '600' : '400'}
                >
                  {rm.short}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Month Tooltip Readout */}
      <div
        data-testid="glance-month-tooltip"
        className="mt-3 rounded-xl border border-white/10 bg-[#0D0F30]/75 px-4 py-3 text-sm"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-[#FBF5E6] tabular-nums">
            {selectedMonth.shortYear} · {activeSet.label}
          </span>
          <span aria-hidden="true" className="text-white/30">
            ·
          </span>
          <span
            className={
              selectedDatum.status === 'Supportive'
                ? 'font-semibold text-[#6FE3A5]'
                : selectedDatum.status === 'Careful'
                  ? 'font-semibold text-[#FF8A8E]'
                  : 'font-semibold text-[#F7B84F]'
            }
          >
            {selectedDatum.status}
          </span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-[#D4D5EE] sm:text-[13px]">
          {selectedDatum.reason}
        </p>
      </div>
    </div>
  );
};

/* ============================================================================
 * 02 / DECISION CALENDAR — Interactive month grid with best & avoid dates
 * ============================================================================ */

interface HighlightedDate {
  day: number;
  kind: 'best' | 'avoid';
  label: string;
  note: string;
}

const CALENDAR_HIGHLIGHTS: Record<number, HighlightedDate> = {
  6: {
    day: 6,
    kind: 'best',
    label: 'Best day',
    note: 'Good day to sign or start a new agreement.',
  },
  14: {
    day: 14,
    kind: 'best',
    label: 'Best day',
    note: 'Strong day for compensation or scope conversations.',
  },
  19: {
    day: 19,
    kind: 'avoid',
    label: 'Avoid',
    note: 'Pause major commitments; review terms twice before replying.',
  },
  27: {
    day: 27,
    kind: 'best',
    label: 'Best day',
    note: 'Supportive day for family milestones and shared planning.',
  },
};

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export const DecisionCalendarCard: React.FC = () => {
  const timeline = useMemo(() => getRelativeSampleTimeline(), []);
  const [selectedDay, setSelectedDay] = useState<number>(6);
  const activeInfo = CALENDAR_HIGHLIGHTS[selectedDay] ?? CALENDAR_HIGHLIGHTS[6];
  const calDays = Array.from({length: timeline.calendarDaysInMonth}, (_, i) => i + 1);
  const calMonth = timeline.calendarMonth;

  return (
    <div
      data-testid="feature-decision-calendar"
      className="dv-card-lift dv-data-grid rounded-[22px] border border-white/14 bg-[#12163D]/90 p-5 shadow-[0_22px_54px_rgba(4,5,24,0.5)] sm:p-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9EA2CC]">
            Sample calendar
          </p>
          <p className="mt-0.5 text-lg font-semibold tracking-tight text-[#FBF5E6] sm:text-xl">
            {calMonth.fullYear}
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-[#B9BBDD]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#F2A93B]" aria-hidden="true" />
            Best day
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#E5484D]" aria-hidden="true" />
            Avoid
          </span>
        </div>
      </div>

      {/* Weekday headers */}
      <div className="mt-4 grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-[#8E92BC]">
        {WEEKDAYS.map((w, idx) => (
          <div key={`${w}-${idx}`} className="py-1">
            {w}
          </div>
        ))}
      </div>

      {/* Days grid */}
      <div className="mt-1 grid grid-cols-7 gap-1.5 text-center tabular-nums">
        {Array.from({length: timeline.calendarFirstWeekday}).map((_, idx) => (
          <div key={`empty-${idx}`} aria-hidden="true" />
        ))}
        {calDays.map((day) => {
          const info = CALENDAR_HIGHLIGHTS[day];
          const isSelected = selectedDay === day;

          if (!info) {
            return (
              <div
                key={day}
                className="flex min-h-[38px] items-center justify-center rounded-lg text-xs text-[#9EA2CC]/80"
              >
                {day}
              </div>
            );
          }

          const isBest = info.kind === 'best';
          return (
            <button
              key={day}
              type="button"
              onClick={() => setSelectedDay(day)}
              aria-pressed={isSelected}
              aria-label={`${calMonth.full} ${day}, ${info.label}: ${info.note}`}
              className={`flex min-h-[44px] w-full items-center justify-center rounded-xl text-xs font-semibold transition-all ${
                isBest
                  ? isSelected
                    ? 'bg-[#F2A93B] text-[#0E1030] shadow-[0_0_0_2px_rgba(247,184,79,0.45)]'
                    : 'border border-[#F2A93B]/45 bg-[#F2A93B]/15 text-[#F7B84F] hover:bg-[#F2A93B]/25'
                  : isSelected
                    ? 'bg-[#E5484D] text-[#FBF5E6] shadow-[0_0_0_2px_rgba(229,72,77,0.45)]'
                    : 'border border-[#E5484D]/45 bg-[#E5484D]/15 text-[#FF8A8E] hover:bg-[#E5484D]/25'
              }`}
            >
              {day}
            </button>
          );
        })}
      </div>

      {/* Selected date note */}
      <div
        data-testid="calendar-date-note"
        className="mt-4 rounded-xl border border-white/10 bg-[#0D0F30]/75 px-4 py-3"
      >
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-[#FBF5E6] tabular-nums">
            {calMonth.short} {activeInfo.day}
          </span>
          <span aria-hidden="true" className="text-white/30">
            ·
          </span>
          <span
            className={
              activeInfo.kind === 'best'
                ? 'font-semibold text-[#F7B84F]'
                : 'font-semibold text-[#FF8A8E]'
            }
          >
            {activeInfo.label}
          </span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-[#D4D5EE] sm:text-[13px]">
          {activeInfo.note}
        </p>
      </div>
    </div>
  );
};

/* ============================================================================
 * 03 / ASK ANYTHING — Animated mock chat (question types -> answer -> phases)
 * ============================================================================ */

const MOCK_QUESTION = 'Should I switch roles in the next few months, or wait for a stronger window?';

export const AskAnythingMockCard: React.FC = () => {
  const timeline = useMemo(() => getRelativeSampleTimeline(), []);
  const mockShortAnswer = `A clean switch is strongly supported across ${timeline.bestRangeFull}. Use ${timeline.prepRangeShort} for quiet preparation, and pause hasty changes in ${timeline.carefulFull}.`;
  const mockPhases = [
    {
      window: timeline.prepRangeShort,
      status: 'Prepare',
      color: '#F7B84F',
      text: 'Shortlist target teams & benchmark quietly.',
    },
    {
      window: timeline.bestRangeShort,
      status: 'Best window',
      color: '#6FE3A5',
      text: 'Strongest stretch for final rounds & written offers.',
    },
    {
      window: timeline.carefulShort,
      status: 'Careful',
      color: '#FF8A8E',
      text: 'Settle in cleanly and protect your gains.',
    },
  ];
  const reducedMotion = usePrefersReducedMotion();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const hasPlayedRef = useRef<boolean>(false);

  // Default to full complete state for SSR & instant accessibility
  const [typedLen, setTypedLen] = useState<number>(MOCK_QUESTION.length);
  const [showAnswer, setShowAnswer] = useState<boolean>(true);
  const [visiblePhases, setVisiblePhases] = useState<number>(mockPhases.length);

  const runSequence = () => {
    if (reducedMotion || typeof window === 'undefined') {
      setTypedLen(MOCK_QUESTION.length);
      setShowAnswer(true);
      setVisiblePhases(mockPhases.length);
      return () => {};
    }

    setTypedLen(0);
    setShowAnswer(false);
    setVisiblePhases(0);

    const timers: number[] = [];
    let charIdx = 0;

    const intervalId = window.setInterval(() => {
      charIdx += 2;
      if (charIdx >= MOCK_QUESTION.length) {
        setTypedLen(MOCK_QUESTION.length);
        window.clearInterval(intervalId);

        timers.push(window.setTimeout(() => setShowAnswer(true), 220));
        timers.push(window.setTimeout(() => setVisiblePhases(1), 540));
        timers.push(window.setTimeout(() => setVisiblePhases(2), 820));
        timers.push(window.setTimeout(() => setVisiblePhases(3), 1100));
      } else {
        setTypedLen(charIdx);
      }
    }, 24);

    return () => {
      window.clearInterval(intervalId);
      timers.forEach((t) => window.clearTimeout(t));
    };
  };

  useEffect(() => {
    const el = cardRef.current;
    if (!el || reducedMotion || typeof IntersectionObserver === 'undefined') return;

    let cleanupSequence: (() => void) | undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !hasPlayedRef.current) {
          hasPlayedRef.current = true;
          cleanupSequence = runSequence();
          io.disconnect();
        }
      },
      {threshold: 0.35}
    );
    io.observe(el);

    return () => {
      io.disconnect();
      cleanupSequence?.();
    };
  }, [reducedMotion]);

  return (
    <div
      ref={cardRef}
      data-testid="feature-ask-anything"
      className="dv-card-lift dv-data-grid rounded-[22px] border border-white/14 bg-[#12163D]/90 p-5 shadow-[0_22px_54px_rgba(4,5,24,0.5)] sm:p-7"
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F2A93B]">
          Sample Q&amp;A · Fictional chart
        </span>
        <button
          type="button"
          onClick={() => {
            hasPlayedRef.current = true;
            runSequence();
          }}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-3 text-xs font-medium text-[#B9BBDD] transition-colors hover:text-[#F7B84F]"
        >
          Replay
        </button>
      </div>

      {/* User question bubble */}
      <div className="mt-4 flex justify-end">
        <div className="max-w-[92%] rounded-2xl rounded-br-sm border border-[#F2A93B]/30 bg-[#F2A93B]/14 px-4 py-3 text-sm leading-relaxed text-[#FBF5E6]">
          {MOCK_QUESTION.slice(0, typedLen)}
          {typedLen < MOCK_QUESTION.length && (
            <span className="ml-0.5 inline-block h-3.5 w-0.5 bg-[#F7B84F] align-middle" aria-hidden="true" />
          )}
        </div>
      </div>

      {/* Short answer card */}
      <div
        className={`mt-4 rounded-xl border border-white/10 bg-[#0D0F30]/80 p-4 transition-all duration-500 ${
          showAnswer ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
        }`}
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6FE3A5]">
          Short answer
        </p>
        <p className="mt-1.5 text-sm leading-relaxed text-[#E6E2F0]">{mockShortAnswer}</p>
      </div>

      {/* Road ahead phases appearing sequentially */}
      <div className="mt-3 space-y-2">
        {mockPhases.map((phase, idx) => {
          const isVisible = idx < visiblePhases;
          return (
            <div
              key={phase.window}
              className={`flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs transition-all duration-400 ${
                isVisible ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#FBF5E6] tabular-nums">{phase.window}</span>
                <span style={{color: phase.color}} className="font-semibold">
                  {phase.status}
                </span>
              </div>
              <span className="text-[#D4D5EE]">{phase.text}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ============================================================================
 * 04 / DISHA — YOUR NEXT 15 DAYS — Sequential glowing day dots
 * ============================================================================ */

type DishaStatus = 'Good' | 'Steady' | 'Careful';

interface DishaDay {
  day: number;
  dateLabel: string;
  status: DishaStatus;
  note: string;
}

const DISHA_15_SAMPLE: DishaDay[] = [
  {day: 1, dateLabel: 'Day 1', status: 'Steady', note: 'Clear small admin tasks before starting new threads.'},
  {day: 2, dateLabel: 'Day 2', status: 'Good', note: 'Good momentum for outreach and structured calls.'},
  {day: 3, dateLabel: 'Day 3', status: 'Good', note: 'Strong focus for decisions and writing proposals.'},
  {day: 4, dateLabel: 'Day 4', status: 'Steady', note: 'Keep meetings short and protect afternoon focus.'},
  {day: 5, dateLabel: 'Day 5', status: 'Careful', note: 'Avoid rushed replies; double-check numbers.'},
  {day: 6, dateLabel: 'Day 6', status: 'Steady', note: 'Quiet pace, good for family check-ins.'},
  {day: 7, dateLabel: 'Day 7', status: 'Good', note: 'Supportive flow for mentorship and alignment.'},
  {day: 8, dateLabel: 'Day 8', status: 'Good', note: 'Strongest day of the fortnight to pitch or close.'},
  {day: 9, dateLabel: 'Day 9', status: 'Good', note: 'Carry forward conversations started yesterday.'},
  {day: 10, dateLabel: 'Day 10', status: 'Steady', note: 'Steady execution; review budget and priorities.'},
  {day: 11, dateLabel: 'Day 11', status: 'Careful', note: 'Hold back emotional reactions in tense discussions.'},
  {day: 12, dateLabel: 'Day 12', status: 'Steady', note: 'Reset energy and tidy up pending commitments.'},
  {day: 13, dateLabel: 'Day 13', status: 'Good', note: 'Warm support for partnerships and teamwork.'},
  {day: 14, dateLabel: 'Day 14', status: 'Good', note: 'Good window to schedule travel or next-month plans.'},
  {day: 15, dateLabel: 'Day 15', status: 'Steady', note: 'Close the cycle calmly and note what worked.'},
];

function dishaColor(status: DishaStatus): {bg: string; ring: string; text: string} {
  if (status === 'Good') return {bg: '#4FCB8A', ring: 'rgba(79,203,138,0.45)', text: '#6FE3A5'};
  if (status === 'Careful') return {bg: '#E5484D', ring: 'rgba(229,72,77,0.45)', text: '#FF8A8E'};
  return {bg: '#F0B44C', ring: 'rgba(240,180,76,0.45)', text: '#F7B84F'};
}

export const Disha15DaysCard: React.FC = () => {
  const reducedMotion = usePrefersReducedMotion();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const hasPlayedRef = useRef<boolean>(false);

  const [litCount, setLitCount] = useState<number>(15);
  const [selectedDay, setSelectedDay] = useState<number>(8);

  useEffect(() => {
    const el = cardRef.current;
    if (!el || reducedMotion || typeof IntersectionObserver === 'undefined') return;

    let timerId = 0;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !hasPlayedRef.current) {
          hasPlayedRef.current = true;
          setLitCount(0);
          let n = 0;
          timerId = window.setInterval(() => {
            n += 1;
            setLitCount(n);
            if (n >= 15) {
              window.clearInterval(timerId);
            }
          }, 70);
          io.disconnect();
        }
      },
      {threshold: 0.35}
    );
    io.observe(el);

    return () => {
      io.disconnect();
      if (timerId) window.clearInterval(timerId);
    };
  }, [reducedMotion]);

  const activeDay = DISHA_15_SAMPLE.find((d) => d.day === selectedDay) ?? DISHA_15_SAMPLE[7];
  const activeTone = dishaColor(activeDay.status);

  return (
    <div
      ref={cardRef}
      data-testid="feature-disha-15-days"
      className="dv-card-lift dv-data-grid rounded-[22px] border border-white/14 bg-[#12163D]/90 p-5 shadow-[0_22px_54px_rgba(4,5,24,0.5)] sm:p-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#9EA2CC]">
            Sample 15-day rhythm
          </p>
          <p className="mt-0.5 text-lg font-semibold tracking-tight text-[#FBF5E6] sm:text-xl">
            Disha daily compass
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-[#B9BBDD]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#4FCB8A]" aria-hidden="true" />
            Good
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#F0B44C]" aria-hidden="true" />
            Steady
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-[#E5484D]" aria-hidden="true" />
            Careful
          </span>
        </div>
      </div>

      {/* 15 sequential day dots */}
      <div className="mt-5 grid grid-cols-5 gap-2 sm:grid-cols-5">
        {DISHA_15_SAMPLE.map((item, idx) => {
          const lit = idx < litCount;
          const isSelected = item.day === selectedDay;
          const tone = dishaColor(item.status);
          return (
            <button
              key={item.day}
              type="button"
              onClick={() => setSelectedDay(item.day)}
              aria-pressed={isSelected}
              aria-label={`${item.dateLabel}, ${item.status}: ${item.note}`}
              className={`flex min-h-[46px] flex-col items-center justify-center gap-1.5 rounded-xl border transition-all duration-300 ${
                isSelected
                  ? 'border-white/35 bg-white/10'
                  : 'border-white/8 bg-[#0D0F30]/60 hover:border-white/20'
              }`}
              style={{
                opacity: lit ? 1 : 0.25,
                transform: lit ? 'scale(1)' : 'scale(0.92)',
              }}
            >
              <span
                className="h-3 w-3 rounded-full transition-shadow"
                style={{
                  backgroundColor: tone.bg,
                  boxShadow: isSelected ? `0 0 0 4px ${tone.ring}` : `0 0 8px ${tone.ring}`,
                }}
              />
              <span className="text-[11px] font-medium text-[#D4D5EE] tabular-nums">
                D{item.day}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected day readout */}
      <div
        data-testid="disha-day-note"
        className="mt-4 rounded-xl border border-white/10 bg-[#0D0F30]/75 px-4 py-3"
      >
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-[#FBF5E6] tabular-nums">{activeDay.dateLabel}</span>
          <span aria-hidden="true" className="text-white/30">
            ·
          </span>
          <span className="font-semibold" style={{color: activeTone.text}}>
            {activeDay.status}
          </span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-[#D4D5EE] sm:text-[13px]">
          {activeDay.note}
        </p>
      </div>
    </div>
  );
};

/* ============================================================================
 * VISUAL 3-STEP STRIP — Icon + 2-3 word label + thin animated connector lines
 * ============================================================================ */

const VISUAL_STEPS = [
  {
    num: '01',
    label: 'Birth details',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" stroke="#F7B84F" strokeWidth="1.5" />
        <path
          d="M12 7.5V12L15 13.8"
          stroke="#F7B84F"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    num: '02',
    label: 'Ask anything',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M5.5 6.5H18.5C19.6 6.5 20.5 7.4 20.5 8.5V15.5C20.5 16.6 19.6 17.5 18.5 17.5H10L6 20.5V17.5H5.5C4.4 17.5 3.5 16.6 3.5 15.5V8.5C3.5 7.4 4.4 6.5 5.5 6.5Z"
          stroke="#F7B84F"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M8.5 11.5H15.5M8.5 14H12.5" stroke="#F7B84F" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    num: '03',
    label: 'Timed next steps',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="4" y="5" width="16" height="15" rx="3" stroke="#6FE3A5" strokeWidth="1.5" />
        <path
          d="M8.5 12.5L11 15L15.8 10"
          stroke="#6FE3A5"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
];

export const VisualThreeStepStrip: React.FC = () => {
  return (
    <div
      data-testid="visual-three-step-strip"
      className="flex flex-col items-center justify-between gap-4 rounded-[22px] border border-white/12 bg-[#12163D]/75 px-5 py-6 sm:flex-row sm:gap-2 sm:px-8"
    >
      {VISUAL_STEPS.map((item, idx) => (
        <React.Fragment key={item.num}>
          <div className="flex items-center gap-3.5">
            <div className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/12 bg-[#0C0F2E]">
              {item.icon}
            </div>
            <div>
              <span className="block text-[11px] font-semibold tracking-[0.14em] text-[#9EA2CC] tabular-nums">
                {item.num}
              </span>
              <span className="text-sm font-semibold tracking-tight text-[#FBF5E6] sm:text-base">
                {item.label}
              </span>
            </div>
          </div>

          {idx < VISUAL_STEPS.length - 1 && (
            <div aria-hidden="true" className="hidden flex-1 items-center px-3 sm:flex">
              <svg viewBox="0 0 120 12" className="h-3 w-full" preserveAspectRatio="none">
                <line
                  x1="2"
                  y1="6"
                  x2="112"
                  y2="6"
                  stroke="#F2A93B"
                  strokeOpacity="0.45"
                  strokeWidth="1.5"
                  className="dv-dash-flow"
                />
                <path
                  d="M110 2.5L116 6L110 9.5"
                  fill="none"
                  stroke="#F7B84F"
                  strokeOpacity="0.65"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          )}
        </React.Fragment>
      ))}
    </div>
  );
};

/* ============================================================================
 * PHONE MOCKUP — Styled render of the real Divyantar app Home screen
 * ============================================================================ */

export const AppPhoneMockup: React.FC = () => {
  const timeline = useMemo(() => getRelativeSampleTimeline(), []);
  const peak = timeline.months[timeline.peakIndex];
  const miniDays = [
    {d: 'M', color: '#F0B44C'},
    {d: 'T', color: '#4FCB8A'},
    {d: 'W', color: '#4FCB8A'},
    {d: 'T', color: '#F0B44C'},
    {d: 'F', color: '#E5484D'},
    {d: 'S', color: '#4FCB8A'},
    {d: 'S', color: '#4FCB8A'},
  ];

  return (
    <div
      data-testid="app-phone-mockup"
      className="dv-phone-float relative mx-auto w-full max-w-[310px]"
    >
      {/* Soft ambient back-glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-6 rounded-[46px]"
        style={{
          background:
            'radial-gradient(ellipse 68% 60% at 50% 45%, rgba(242, 169, 59, 0.16), transparent 72%)',
        }}
      />

      {/* Sleek phone hardware bezel */}
      <div className="relative rounded-[38px] border border-white/18 bg-[#080A21] p-2.5 shadow-[0_28px_70px_rgba(3,4,18,0.75)]">
        {/* Top earpiece notch */}
        <div
          aria-hidden="true"
          className="mx-auto mb-2 h-4 w-24 rounded-full bg-[#12163D] border border-white/8"
        />

        {/* Inner App Home Screen */}
        <div className="overflow-hidden rounded-[28px] border border-white/10 bg-[#0E1030] px-4 pb-3 pt-3.5 text-left">
          {/* App Top Header */}
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-[#9EA2CC]">
                Sample · Home
              </p>
              <p className="text-sm font-semibold text-[#FBF5E6]">Good morning, Meera</p>
            </div>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#F2A93B]/35 bg-[#F2A93B]/14 text-xs font-semibold text-[#F7B84F]">
              M
            </span>
          </div>

          {/* Today's Timing Score Dial Card */}
          <div className="mt-3.5 flex items-center gap-3.5 rounded-2xl border border-white/12 bg-[#151946]/90 p-3.5">
            <svg width="56" height="56" viewBox="0 0 60 60" className="shrink-0" aria-hidden="true">
              <circle cx="30" cy="30" r="24" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="5" />
              <circle
                cx="30"
                cy="30"
                r="24"
                fill="none"
                stroke="#4FCB8A"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray="151"
                strokeDashoffset="26"
                transform="rotate(-90 30 30)"
              />
              <text
                x="30"
                y="34"
                textAnchor="middle"
                fill="#FBF5E6"
                fontSize="14"
                fontWeight="700"
              >
                84
              </text>
            </svg>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#6FE3A5]">Supportive day</p>
              <p className="mt-0.5 text-xs font-medium text-[#FBF5E6]">
                Clear focus for career outreach
              </p>
              <p className="mt-0.5 text-[10px] text-[#9EA2CC] tabular-nums">
                Peak window · {peak.shortYear}
              </p>
            </div>
          </div>

          {/* Mini Disha 7-day strip */}
          <div className="mt-3 rounded-2xl border border-white/10 bg-[#131740]/80 p-3">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-semibold uppercase tracking-[0.12em] text-[#9EA2CC]">
                Disha rhythm
              </span>
              <span className="font-medium text-[#F7B84F] tabular-nums">
                {timeline.bestRangeShort}
              </span>
            </div>
            <div className="mt-2.5 grid grid-cols-7 gap-1 text-center">
              {miniDays.map((item, i) => (
                <div key={`${item.d}-${i}`} className="flex flex-col items-center gap-1">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{backgroundColor: item.color}}
                  />
                  <span className="text-[9px] text-[#9EA2CC]">{item.d}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Quick Ask Prompt Row */}
          <div className="mt-3 flex items-center justify-between rounded-xl border border-[#F2A93B]/30 bg-[#F2A93B]/10 px-3 py-2.5">
            <span className="truncate text-[11px] font-medium text-[#FBF5E6]">
              Ask a career or timing question…
            </span>
            <span className="ml-2 shrink-0 rounded-lg bg-[#F2A93B] px-2 py-0.5 text-[10px] font-semibold text-[#0E1030]">
              Ask
            </span>
          </div>

          {/* Bottom App Nav Bar */}
          <div className="mt-3.5 grid grid-cols-5 border-t border-white/10 pt-2.5 text-center text-[9.5px] font-medium text-[#8E92BC]">
            <span className="font-semibold text-[#F7B84F]">Home</span>
            <span>Ask</span>
            <span>Disha</span>
            <span>Reports</span>
            <span>You</span>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * PRACTICAL STEPS — 3 checklist items that tick themselves on scroll
 * ============================================================================ */

export const PracticalStepsCard: React.FC = () => {
  const timeline = useMemo(() => getRelativeSampleTimeline(), []);
  const reducedMotion = usePrefersReducedMotion();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const hasPlayedRef = useRef<boolean>(false);

  const steps = useMemo(
    () => [
      {
        id: 'prep',
        text: 'Update profile this week',
        tag: 'Now · Prepare',
        tone: '#F7B84F',
      },
      {
        id: 'act',
        text: `Talk to manager in ${timeline.months[2].short}`,
        tag: `${timeline.months[2].short} · Best window`,
        tone: '#6FE3A5',
      },
      {
        id: 'guard',
        text: `Avoid big commitments in ${timeline.carefulShort}`,
        tag: `${timeline.carefulShort} · Careful`,
        tone: '#FF8A8E',
      },
    ],
    [timeline]
  );

  // Start ticked for SSR & instant accessibility
  const [checkedCount, setCheckedCount] = useState<number>(3);

  const playChecklist = () => {
    if (reducedMotion || typeof window === 'undefined') {
      setCheckedCount(3);
      return () => {};
    }
    setCheckedCount(0);
    const t1 = window.setTimeout(() => setCheckedCount(1), 240);
    const t2 = window.setTimeout(() => setCheckedCount(2), 640);
    const t3 = window.setTimeout(() => setCheckedCount(3), 1040);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  };

  useEffect(() => {
    const el = cardRef.current;
    if (!el || reducedMotion || typeof IntersectionObserver === 'undefined') return;

    let cleanup: (() => void) | undefined;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !hasPlayedRef.current) {
          hasPlayedRef.current = true;
          cleanup = playChecklist();
          io.disconnect();
        }
      },
      {threshold: 0.35}
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cleanup?.();
    };
  }, [reducedMotion]);

  return (
    <div
      ref={cardRef}
      data-testid="feature-practical-steps"
      className="dv-card-lift dv-data-grid rounded-[22px] border border-white/14 bg-[#12163D]/90 p-5 shadow-[0_22px_54px_rgba(4,5,24,0.5)] sm:p-7"
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3.5">
        <div className="flex items-center gap-2 text-[11px] font-medium text-[#9EA2CC]">
          <span className="uppercase tracking-[0.14em] text-[#F2A93B]">Action checklist</span>
          <span aria-hidden="true">·</span>
          <span>Sample</span>
        </div>
        <button
          type="button"
          onClick={() => {
            hasPlayedRef.current = true;
            playChecklist();
          }}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-3 text-xs font-medium text-[#B9BBDD] transition-colors hover:text-[#F7B84F]"
        >
          Replay
        </button>
      </div>

      <ul className="mt-4 space-y-3">
        {steps.map((item, idx) => {
          const isChecked = idx < checkedCount;
          return (
            <li
              key={item.id}
              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3.5 transition-all duration-300 ${
                isChecked
                  ? 'border-white/16 bg-[#0D1032]/85'
                  : 'border-white/8 bg-[#0D1032]/45 opacity-75'
              }`}
            >
              <div className="flex items-center gap-3.5">
                <span
                  aria-hidden="true"
                  className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition-all duration-300 ${
                    isChecked
                      ? 'border-[#4FCB8A] bg-[#4FCB8A]/20 text-[#6FE3A5] scale-100'
                      : 'border-white/20 bg-transparent text-transparent scale-90'
                  }`}
                >
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                    <path
                      d="M3.5 8.5L6.5 11.5L12.5 5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <span className="text-sm font-semibold text-[#FBF5E6] sm:text-[15px]">
                  {item.text}
                </span>
              </div>
              <span
                className="shrink-0 text-xs font-semibold tabular-nums"
                style={{color: item.tone}}
              >
                {item.tag}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
