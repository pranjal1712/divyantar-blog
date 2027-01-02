import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Copy,
  Download,
  Filter,
  IndianRupee,
  Info,
  RefreshCw,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import {consoleDataApi} from '../../lib/consoleDataApi';
import type {
  ConsoleAnalyticsCohortRow,
  ConsoleAnalyticsDailyPoint,
  ConsoleAnalyticsDashboardResponse,
  ConsoleAnalyticsInsightItem,
  ConsoleAnalyticsLandingPageRow,
  ConsoleAnalyticsRangePreset,
  ConsoleAnalyticsSectionId,
  ConsoleAnalyticsSourceRow,
  ConsoleKpiMetric,
} from '../../types/consoleData';

// ---------------------------------------------------------------------------
// Constants & Formatting Helpers (Indian numbering, IST time, CSV export)
// ---------------------------------------------------------------------------

const PRESET_OPTIONS: Array<{key: ConsoleAnalyticsRangePreset; label: string}> = [
  {key: 'today', label: 'Today'},
  {key: '7d', label: '7d'},
  {key: '30d', label: '30d'},
  {key: '90d', label: '90d'},
  {key: 'custom', label: 'Custom'},
];

export const DASHBOARD_SECTIONS: Array<{id: ConsoleAnalyticsSectionId; label: string}> = [
  {id: 'overview', label: 'Overview'},
  {id: 'funnel', label: 'Funnel'},
  {id: 'acquisition', label: 'Acquisition'},
  {id: 'revenue', label: 'Revenue'},
  {id: 'engagement', label: 'Engagement'},
  {id: 'quality', label: 'Quality & Safety'},
];

export function formatInr(amount: number, decimals = 0): string {
  if (!Number.isFinite(amount)) return '₹0';
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  return `${sign}₹${abs.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatCompactNumber(n: number, decimals = 0): string {
  if (!Number.isFinite(n)) return '0';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 100000) {
    return `${sign}${(abs / 100000).toFixed(abs >= 1000000 ? 0 : 1)}L`;
  }
  if (abs >= 10000) {
    return `${sign}${(abs / 1000).toFixed(1)}K`;
  }
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatCompactInr(amount: number, decimals = 0): string {
  if (!Number.isFinite(amount)) return '₹0';
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 10000000) {
    return `${sign}₹${(abs / 10000000).toFixed(1)}Cr`;
  }
  if (abs >= 100000) {
    return `${sign}₹${(abs / 100000).toFixed(1)}L`;
  }
  return formatInr(amount, decimals);
}

export function formatNumber(n: number, decimals = 0): string {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatIstTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Just now';
  try {
    const formatted = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
    return `${formatted} IST`;
  } catch {
    return iso.slice(0, 16).replace('T', ' ') + ' UTC';
  }
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${csvLines.join('\n')}`], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function buildWhatsappSummaryText(data: ConsoleAnalyticsDashboardResponse): string {
  const {kpis} = data;
  const items = getResolvedInsightItems(data);
  const scope = data.excludeInternal ? 'External users only' : 'Includes internal & test';
  const lines = [
    `Divyantar Analytics (${data.fromIst} to ${data.toIst}, IST)`,
    `Scope: ${scope}`,
    '',
    'Key numbers:',
    `• New users: ${formatNumber(kpis.newUsers.current)} | Avg daily active: ${formatNumber(kpis.dau.current, 1)} (WAU ${formatNumber(kpis.wau.current)}, MAU ${formatNumber(kpis.mau.current)})`,
    `• Sessions: ${formatNumber(kpis.sessions.current)} | Questions: ${formatNumber(kpis.freeQuestions.current + kpis.paidQuestions.current)} (${formatNumber(kpis.freeQuestions.current)} free, ${formatNumber(kpis.paidQuestions.current)} paid)`,
    `• Net revenue: ${formatInr(kpis.netRevenueInr.current)} (${formatNumber(kpis.purchases.current)} purchases) | Free-to-paid: ${kpis.freeToPaidConversionPct.current}%`,
    `• Active subs: ${formatNumber(kpis.activeSubscriptionsTotal.current)} | MRR: ${formatInr(kpis.mrrInr.current)} | Gross margin: ${formatInr(kpis.grossMarginInr.current)} (${kpis.grossMarginPct.current}%)`,
    '',
    'What stands out:',
    ...items.map((item) => `• ${item.text}`),
  ];
  return lines.join('\n');
}

function getResolvedInsightItems(data: ConsoleAnalyticsDashboardResponse): ConsoleAnalyticsInsightItem[] {
  if (Array.isArray(data.insightItems) && data.insightItems.length > 0) {
    return data.insightItems;
  }
  return (data.insights || []).map((text, idx): ConsoleAnalyticsInsightItem => ({
    id: `fallback-${idx}`,
    text,
    tone: text.toLowerCase().includes('leak') || text.toLowerCase().includes('drop')
      ? 'bad'
      : text.toLowerCase().includes('grew') || text.toLowerCase().includes('margin')
        ? 'good'
        : 'neutral',
    icon: idx === 0 ? 'funnel' : 'spark',
    targetSection: idx === 0 ? 'funnel' : 'overview',
  }));
}

// ---------------------------------------------------------------------------
// Below-the-Fold Lazy Mount Wrapper (SSR-safe + jump-override safe)
// ---------------------------------------------------------------------------

const LazySection: React.FC<{
  id: ConsoleAnalyticsSectionId;
  forceMount?: boolean;
  minHeight?: number;
  highlighted?: boolean;
  children: React.ReactNode;
}> = ({id, forceMount = false, minHeight = 240, highlighted = false, children}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canObserve = typeof window !== 'undefined' && typeof IntersectionObserver !== 'undefined';
  const [visible, setVisible] = useState<boolean>(forceMount || !canObserve);

  useEffect(() => {
    if (forceMount) {
      setVisible(true);
      return;
    }
    if (visible || !canObserve) return;
    const node = containerRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      {rootMargin: '280px 0px'}
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [forceMount, visible, canObserve]);

  return (
    <div
      ref={containerRef}
      id={`analytics-section-${id}`}
      data-section-id={id}
      className={`scroll-mt-36 transition-shadow duration-300 rounded-2xl ${
        highlighted ? 'ring-2 ring-[#B47B34] ring-offset-4 ring-offset-[#FAF6F0]' : ''
      }`}
    >
      {visible ? (
        children
      ) : (
        <div
          style={{minHeight}}
          className="bg-white border border-[#E3D8C6] rounded-2xl p-6 animate-pulse flex flex-col justify-between"
          aria-busy="true"
        >
          <div className="space-y-2">
            <div className="h-4 w-44 rounded bg-[#EFE8DC]" />
            <div className="h-3 w-72 rounded bg-[#F4EFE6]" />
          </div>
          <div className="h-36 w-full rounded-xl bg-[#F4EFE6] mt-4" />
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Small UI Building Blocks (Sparkline, Delta Chip, Info Tooltip, Empty State)
// ---------------------------------------------------------------------------

const InsightIcon: React.FC<{icon: ConsoleAnalyticsInsightItem['icon']; tone: ConsoleAnalyticsInsightItem['tone']}> = ({
  icon,
  tone,
}) => {
  const colorClass =
    tone === 'good'
      ? 'text-[#156F40] bg-[#E8F6EE]'
      : tone === 'bad'
        ? 'text-[#B42318] bg-[#FCECEB]'
        : 'text-[#7A5119] bg-[#F5ECDE]';

  const props = {className: 'w-4 h-4', 'aria-hidden': true as const};
  let glyph: React.ReactNode = <Sparkles {...props} />;
  if (icon === 'funnel') glyph = <Filter {...props} />;
  else if (icon === 'trend_up') glyph = <TrendingUp {...props} />;
  else if (icon === 'trend_down') glyph = <TrendingDown {...props} />;
  else if (icon === 'users') glyph = <Users {...props} />;
  else if (icon === 'revenue') glyph = <IndianRupee {...props} />;
  else if (icon === 'alert' || tone === 'bad') glyph = <AlertTriangle {...props} />;

  return (
    <span className={`w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0 ${colorClass}`}>
      {glyph}
    </span>
  );
};

const KpiSparkline: React.FC<{
  values?: number[];
  stroke: string;
}> = ({values, stroke}) => {
  const series = values && values.length >= 2 ? values : [0, 0];
  const width = 86;
  const height = 26;
  const pad = 2.5;
  const max = Math.max(...series, 0);
  const min = Math.min(...series, 0);
  const range = max - min;
  const hasVariance = range > 0;

  const points = series.map((v, i) => {
    const x = pad + (i / Math.max(1, series.length - 1)) * (width - pad * 2);
    const y = hasVariance
      ? pad + (height - pad * 2) - ((v - min) / range) * (height - pad * 2)
      : height - pad - 2;
    return {x, y};
  });

  const linePath = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const last = points[points.length - 1];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <path
        d={linePath}
        fill="none"
        stroke={hasVariance ? stroke : '#D5C9B6'}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {hasVariance && last && <circle cx={last.x} cy={last.y} r="2.2" fill={stroke} />}
    </svg>
  );
};

const DeltaChip: React.FC<{
  metric: ConsoleKpiMetric;
  invertGood?: boolean;
}> = ({metric, invertGood = false}) => {
  if (metric.deltaPct === null) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#F4EFE6] text-[#5C5348] tabular-nums">
        No prior
      </span>
    );
  }
  const positive = metric.deltaPct > 0;
  const zero = metric.deltaPct === 0;
  const isGood = zero ? null : invertGood ? !positive : positive;

  const badgeClass =
    isGood === null
      ? 'bg-[#F4EFE6] text-[#5C5348]'
      : isGood
        ? 'bg-[#E8F6EE] text-[#156F40]'
        : 'bg-[#FCECEB] text-[#B42318]';

  const prefix = positive ? '+' : '';
  return (
    <span
      className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[11px] font-semibold tabular-nums ${badgeClass}`}
    >
      {!zero && (positive ? <ArrowUp className="w-3 h-3" aria-hidden="true" /> : <ArrowDown className="w-3 h-3" aria-hidden="true" />)}
      {prefix}
      {metric.deltaPct}%
    </span>
  );
};

const MetricInfoTip: React.FC<{label: string; description: string}> = ({label, description}) => {
  const [open, setOpen] = useState(false);

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={`About ${label}`}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        onBlur={() => setOpen(false)}
        className="w-5 h-5 rounded-full inline-flex items-center justify-center text-[#5C5348] hover:text-[#1B1917] hover:bg-[#F4EFE6] cursor-pointer"
      >
        <Info className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute z-40 bottom-full right-0 mb-2 w-56 rounded-lg bg-[#1B1917] text-[#FAF6F0] text-[11px] leading-relaxed p-2.5 shadow-lg pointer-events-none font-normal text-left"
        >
          {description}
        </span>
      )}
    </span>
  );
};

interface KpiCardProps {
  label: string;
  value: string;
  fullValueTitle?: string;
  metric: ConsoleKpiMetric;
  subline?: string;
  tooltip: string;
  targetSection: ConsoleAnalyticsSectionId;
  showCompare: boolean;
  invertGood?: boolean;
  onJump: (section: ConsoleAnalyticsSectionId) => void;
}

const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  fullValueTitle,
  metric,
  subline,
  tooltip,
  targetSection,
  showCompare,
  invertGood = false,
  onJump,
}) => {
  const positive = (metric.deltaPct ?? 0) > 0;
  const zero = metric.deltaPct === null || metric.deltaPct === 0;
  const isGood = zero ? null : invertGood ? !positive : positive;
  const sparkStroke =
    isGood === null ? '#B47B34' : isGood ? '#156F40' : '#B42318';

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onJump(targetSection)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onJump(targetSection);
        }
      }}
      className="group bg-white border border-[#E3D8C6] hover:border-[#B47B34] rounded-2xl p-4 flex flex-col justify-between gap-2.5 text-left transition-colors shadow-[0_1px_2px_rgba(27,25,23,0.04)] cursor-pointer"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold text-[#5C5348] group-hover:text-[#1B1917] leading-snug">
          {label}
        </span>
        <MetricInfoTip label={label} description={tooltip} />
      </div>

      <div className="flex items-end justify-between gap-2">
        <p
          title={fullValueTitle}
          className="text-2xl font-bold tracking-tight tabular-nums text-[#1B1917] leading-none"
        >
          {value}
        </p>
        <KpiSparkline values={metric.sparkline} stroke={sparkStroke} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5 min-h-[20px]">
        {showCompare ? (
          <DeltaChip metric={metric} invertGood={invertGood} />
        ) : (
          <span className="text-[11px] font-medium text-[#5C5348]">Period total</span>
        )}
        {subline && (
          <span className="text-[11px] font-medium text-[#5C5348] tabular-nums truncate">
            {subline}
          </span>
        )}
      </div>
    </div>
  );
};

const ChartEmptyState: React.FC<{
  title?: string;
  subtitle?: string;
  summaryPills?: Array<{label: string; value: string}>;
}> = ({
  title = 'Not enough data yet, needs 7 days',
  subtitle = 'Select 7d, 30d, or 90d once a full week of IST activity is recorded to view multi-day trends.',
  summaryPills,
}) => (
  <div className="rounded-xl border border-dashed border-[#DFD4C0] bg-[#FAF6F0]/70 px-5 py-8 text-center space-y-3">
    <p className="text-sm font-semibold text-[#1B1917]">{title}</p>
    <p className="text-xs text-[#5C5348] max-w-md mx-auto">{subtitle}</p>
    {summaryPills && summaryPills.length > 0 && (
      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
        {summaryPills.map((pill) => (
          <span
            key={pill.label}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-[#E3D8C6] text-xs text-[#3F3932] tabular-nums"
          >
            <span className="text-[#5C5348]">{pill.label}:</span>
            <strong className="text-[#1B1917]">{pill.value}</strong>
          </span>
        ))}
      </div>
    )}
  </div>
);

// ---------------------------------------------------------------------------
// Chart 1: Interactive Daily Activity Line Chart
// ---------------------------------------------------------------------------

const DailyActivityLineChart: React.FC<{points: ConsoleAnalyticsDailyPoint[]}> = ({points}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 640;
  const height = 240;
  const padL = 44;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const totalSessions = points.reduce((s, p) => s + p.sessions, 0);
  const totalQuestions = points.reduce((s, p) => s + p.questions, 0);
  const totalNewUsers = points.reduce((s, p) => s + p.newUsers, 0);
  const hasAnyData = totalSessions + totalQuestions + totalNewUsers > 0;
  const hasEnoughDays = points.length >= 7 && hasAnyData;

  const maxVal = Math.max(
    1,
    ...points.flatMap((p) => [p.newUsers, p.sessions, p.questions])
  );
  const yTicks = [0, Math.round(maxVal / 2), maxVal];

  const xFor = (idx: number): number => {
    if (points.length <= 1) return padL + plotW / 2;
    return padL + (idx / (points.length - 1)) * plotW;
  };
  const yFor = (val: number): number => padT + plotH - (val / maxVal) * plotH;

  const buildPath = (accessor: (p: ConsoleAnalyticsDailyPoint) => number): string =>
    points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(accessor(pt)).toFixed(1)}`)
      .join(' ');

  const xLabelStep = Math.max(1, Math.ceil(points.length / 7));
  const hoveredPoint = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="bg-white border border-[#E3D8C6] rounded-2xl p-5 space-y-4 shadow-[0_1px_2px_rgba(27,25,23,0.04)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#1B1917]">
            Daily new users, sessions &amp; questions
          </h3>
          <p className="text-xs font-medium text-[#5C5348] mt-0.5">
            IST calendar days · 30-min deduplicated visitor sessions
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-[#3F3932]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 rounded-full bg-[#1B1917] inline-block" />
            Sessions ({formatNumber(totalSessions)})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 rounded-full bg-[#B47B34] inline-block" />
            Questions ({formatNumber(totalQuestions)})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 rounded-full bg-[#156F40] inline-block" />
            New users ({formatNumber(totalNewUsers)})
          </span>
        </div>
      </div>

      {!hasEnoughDays ? (
        <ChartEmptyState
          summaryPills={
            hasAnyData
              ? [
                  {label: 'Sessions', value: formatNumber(totalSessions)},
                  {label: 'Questions', value: formatNumber(totalQuestions)},
                  {label: 'New users', value: formatNumber(totalNewUsers)},
                ]
              : undefined
          }
        />
      ) : (
        <div className="relative w-full overflow-x-auto">
          {hoveredPoint && hoverIdx !== null && (
            <div
              className="pointer-events-none absolute top-1 right-2 z-10 rounded-xl bg-[#1B1917] text-[#FAF6F0] px-3 py-2 text-[11px] shadow-lg space-y-0.5 tabular-nums"
              role="status"
            >
              <div className="font-semibold text-[#F4EFE6]">{hoveredPoint.label} (IST)</div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#D8CFC0]">Sessions</span>
                <span className="font-semibold">{formatNumber(hoveredPoint.sessions)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#F0C27B]">Questions</span>
                <span className="font-semibold">{formatNumber(hoveredPoint.questions)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#7EE0A8]">New users</span>
                <span className="font-semibold">{formatNumber(hoveredPoint.newUsers)}</span>
              </div>
            </div>
          )}

          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto min-w-[300px]"
            role="img"
            aria-label="Daily new users, sessions, and questions line chart"
            onMouseLeave={() => setHoverIdx(null)}
          >
            {yTicks.map((t, i) => {
              const y = yFor(t);
              return (
                <g key={i}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={width - padR}
                    y2={y}
                    stroke="#EFE8DA"
                    strokeDasharray={i === 0 ? undefined : '3 3'}
                    strokeWidth="1"
                  />
                  <text
                    x={padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize="10.5"
                    fill="#5C5348"
                    className="tabular-nums"
                  >
                    {formatCompactNumber(t)}
                  </text>
                </g>
              );
            })}

            {hoverIdx !== null && (
              <line
                x1={xFor(hoverIdx)}
                y1={padT}
                x2={xFor(hoverIdx)}
                y2={padT + plotH}
                stroke="#B47B34"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
            )}

            <path
              d={buildPath((p) => p.sessions)}
              fill="none"
              stroke="#1B1917"
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d={buildPath((p) => p.questions)}
              fill="none"
              stroke="#B47B34"
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d={buildPath((p) => p.newUsers)}
              fill="none"
              stroke="#156F40"
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {hoverIdx !== null && hoveredPoint && (
              <g>
                <circle cx={xFor(hoverIdx)} cy={yFor(hoveredPoint.sessions)} r="4" fill="#1B1917" stroke="#FFFFFF" strokeWidth="1.5" />
                <circle cx={xFor(hoverIdx)} cy={yFor(hoveredPoint.questions)} r="4" fill="#B47B34" stroke="#FFFFFF" strokeWidth="1.5" />
                <circle cx={xFor(hoverIdx)} cy={yFor(hoveredPoint.newUsers)} r="4" fill="#156F40" stroke="#FFFFFF" strokeWidth="1.5" />
              </g>
            )}

            {/* Invisible interactive hover bands */}
            {points.map((pt, i) => {
              const stepW = points.length > 1 ? plotW / (points.length - 1) : plotW;
              const rx = Math.max(padL, xFor(i) - stepW / 2);
              const rw = Math.min(width - padR - rx, stepW);
              return (
                <rect
                  key={`band-${pt.dateIst}`}
                  x={rx}
                  y={padT}
                  width={Math.max(4, rw)}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoverIdx(i)}
                >
                  <title>{`${pt.label}: ${pt.sessions} sessions, ${pt.questions} questions, ${pt.newUsers} new users`}</title>
                </rect>
              );
            })}

            {points.map((pt, i) => {
              if (i % xLabelStep !== 0 && i !== points.length - 1) return null;
              return (
                <text
                  key={`x-${pt.dateIst}`}
                  x={xFor(i)}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="10.5"
                  fill="#5C5348"
                >
                  {pt.label}
                </text>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Chart 2: Interactive Daily Revenue Stacked Bar Chart
// ---------------------------------------------------------------------------

const DailyRevenueStackedChart: React.FC<{points: ConsoleAnalyticsDailyPoint[]}> = ({points}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 640;
  const height = 240;
  const padL = 52;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const totals = points.map((p) => p.packsInr + p.reportsInr + p.subscriptionsInr);
  const sumPacks = points.reduce((s, p) => s + p.packsInr, 0);
  const sumReports = points.reduce((s, p) => s + p.reportsInr, 0);
  const sumSubs = points.reduce((s, p) => s + p.subscriptionsInr, 0);
  const totalRevenue = sumPacks + sumReports + sumSubs;
  const hasEnoughDays = points.length >= 7 && totalRevenue > 0;

  const maxVal = Math.max(100, ...totals);
  const yTicks = [0, Math.round(maxVal / 2), Math.round(maxVal)];

  const barStep = points.length > 0 ? plotW / points.length : plotW;
  const barW = Math.max(5, Math.min(28, barStep * 0.62));
  const yFor = (val: number): number => padT + plotH - (val / maxVal) * plotH;
  const xLabelStep = Math.max(1, Math.ceil(points.length / 7));
  const hoveredPoint = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="bg-white border border-[#E3D8C6] rounded-2xl p-5 space-y-4 shadow-[0_1px_2px_rgba(27,25,23,0.04)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#1B1917]">Revenue by day</h3>
          <p className="text-xs font-medium text-[#5C5348] tabular-nums mt-0.5">
            Packs {formatInr(sumPacks)} · Reports {formatInr(sumReports)} · Subscriptions{' '}
            {formatInr(sumSubs)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-[#3F3932]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#B47B34] inline-block" />
            Packs
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#1B1917] inline-block" />
            Reports
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#156F40] inline-block" />
            Subscriptions
          </span>
        </div>
      </div>

      {!hasEnoughDays ? (
        <ChartEmptyState
          summaryPills={
            totalRevenue > 0
              ? [
                  {label: 'Packs', value: formatInr(sumPacks)},
                  {label: 'Reports', value: formatInr(sumReports)},
                  {label: 'Subscriptions', value: formatInr(sumSubs)},
                ]
              : undefined
          }
        />
      ) : (
        <div className="relative w-full overflow-x-auto">
          {hoveredPoint && (
            <div
              className="pointer-events-none absolute top-1 right-2 z-10 rounded-xl bg-[#1B1917] text-[#FAF6F0] px-3 py-2 text-[11px] shadow-lg space-y-0.5 tabular-nums"
              role="status"
            >
              <div className="font-semibold text-[#F4EFE6]">{hoveredPoint.label} (IST)</div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#F0C27B]">Packs</span>
                <span className="font-semibold">{formatInr(hoveredPoint.packsInr)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#D8CFC0]">Reports</span>
                <span className="font-semibold">{formatInr(hoveredPoint.reportsInr)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-[#7EE0A8]">Subscriptions</span>
                <span className="font-semibold">{formatInr(hoveredPoint.subscriptionsInr)}</span>
              </div>
            </div>
          )}

          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto min-w-[300px]"
            role="img"
            aria-label="Daily revenue stacked bar chart split by packs, reports, and subscriptions"
            onMouseLeave={() => setHoverIdx(null)}
          >
            {yTicks.map((t, i) => {
              const y = yFor(t);
              return (
                <g key={i}>
                  <line
                    x1={padL}
                    y1={y}
                    x2={width - padR}
                    y2={y}
                    stroke="#EFE8DA"
                    strokeDasharray={i === 0 ? undefined : '3 3'}
                    strokeWidth="1"
                  />
                  <text
                    x={padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize="10.5"
                    fill="#5C5348"
                    className="tabular-nums"
                  >
                    {formatCompactInr(t)}
                  </text>
                </g>
              );
            })}

            {points.map((pt, i) => {
              const cx = padL + i * barStep + barStep / 2;
              const x = cx - barW / 2;
              const hPacks = (pt.packsInr / maxVal) * plotH;
              const hReports = (pt.reportsInr / maxVal) * plotH;
              const hSubs = (pt.subscriptionsInr / maxVal) * plotH;

              const yPacks = padT + plotH - hPacks;
              const yReports = yPacks - hReports;
              const ySubs = yReports - hSubs;
              const totalDay = pt.packsInr + pt.reportsInr + pt.subscriptionsInr;
              const isHovered = hoverIdx === i;

              return (
                <g
                  key={pt.dateIst}
                  onMouseEnter={() => setHoverIdx(i)}
                  className="cursor-pointer"
                >
                  {isHovered && (
                    <rect
                      x={cx - barStep / 2}
                      y={padT}
                      width={barStep}
                      height={plotH}
                      fill="#F4EFE6"
                      opacity="0.7"
                    />
                  )}
                  {totalDay === 0 ? (
                    <rect
                      x={x}
                      y={padT + plotH - 2}
                      width={barW}
                      height={2}
                      fill="#E5DCCB"
                    />
                  ) : (
                    <>
                      {hPacks > 0 && (
                        <rect x={x} y={yPacks} width={barW} height={hPacks} rx="1" fill="#B47B34">
                          <title>{`${pt.label} · Packs: ${formatInr(pt.packsInr)}`}</title>
                        </rect>
                      )}
                      {hReports > 0 && (
                        <rect x={x} y={yReports} width={barW} height={hReports} rx="1" fill="#1B1917">
                          <title>{`${pt.label} · Reports: ${formatInr(pt.reportsInr)}`}</title>
                        </rect>
                      )}
                      {hSubs > 0 && (
                        <rect x={x} y={ySubs} width={barW} height={hSubs} rx="1" fill="#156F40">
                          <title>{`${pt.label} · Subscriptions: ${formatInr(pt.subscriptionsInr)}`}</title>
                        </rect>
                      )}
                    </>
                  )}
                  {(i % xLabelStep === 0 || i === points.length - 1) && (
                    <text
                      x={cx}
                      y={height - 10}
                      textAnchor="middle"
                      fontSize="10.5"
                      fill="#5C5348"
                    >
                      {pt.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Cohort Retention Heatmap Cell
// ---------------------------------------------------------------------------

function cohortCellClasses(pct: number | null): string {
  if (pct === null) return 'bg-[#F4EFE6] text-[#5C5348]';
  if (pct >= 45) return 'bg-[#156F40] text-white font-semibold';
  if (pct >= 25) return 'bg-[#2C8E59] text-white font-semibold';
  if (pct >= 12) return 'bg-[#BCE6CE] text-[#0F4D2C] font-semibold';
  if (pct > 0) return 'bg-[#E8F6EE] text-[#156F40] font-medium';
  return 'bg-[#FAF6F0] text-[#5C5348]';
}

// ---------------------------------------------------------------------------
// Loading Skeleton
// ---------------------------------------------------------------------------

const DashboardSkeleton: React.FC = () => (
  <div className="animate-pulse space-y-6" aria-busy="true" aria-label="Loading analytics dashboard">
    <div className="bg-[#FAF6F0] border-b border-[#E3D8C6] px-5 lg:px-8 py-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1.5">
          <div className="h-6 w-36 rounded bg-[#E5DCCB]" />
          <div className="h-3 w-56 rounded bg-[#EFE8DC]" />
        </div>
        <div className="h-9 w-80 rounded-xl bg-[#E5DCCB]" />
      </div>
      <div className="flex gap-2">
        {DASHBOARD_SECTIONS.map((s) => (
          <div key={s.id} className="h-7 w-20 rounded-lg bg-[#EFE8DC]" />
        ))}
      </div>
    </div>

    <div className="px-5 lg:px-8 pb-12 space-y-6 max-w-[1440px]">
      <div className="bg-white border border-[#E3D8C6] rounded-2xl p-5 space-y-3">
        <div className="h-4 w-36 rounded bg-[#E5DCCB]" />
        <div className="h-10 w-full rounded-xl bg-[#F4EFE6]" />
        <div className="h-10 w-full rounded-xl bg-[#F4EFE6]" />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5">
        {Array.from({length: 10}).map((_, i) => (
          <div key={i} className="bg-white border border-[#E3D8C6] rounded-2xl p-4 h-28 space-y-3">
            <div className="h-3 w-24 rounded bg-[#EFE8DC]" />
            <div className="h-7 w-20 rounded bg-[#E5DCCB]" />
            <div className="h-4 w-16 rounded bg-[#F4EFE6]" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="bg-white border border-[#E3D8C6] rounded-2xl p-5 h-64" />
        <div className="bg-white border border-[#E3D8C6] rounded-2xl p-5 h-64" />
      </div>
    </div>
  </div>
);

// ---------------------------------------------------------------------------
// Sort Helpers
// ---------------------------------------------------------------------------

type AcquisitionSortKey = 'source' | 'visits' | 'signups' | 'firstAnswers' | 'purchases' | 'revenueInr' | 'conversionPct';
type LandingSortKey = 'landingPath' | 'visits' | 'signups' | 'firstAnswers' | 'purchases' | 'conversionPct';

// ---------------------------------------------------------------------------
// Presentational Dashboard View (pure, SSR-safe, easily testable)
// ---------------------------------------------------------------------------

export interface OwnerAnalyticsDashboardViewProps {
  data: ConsoleAnalyticsDashboardResponse;
  preset: ConsoleAnalyticsRangePreset;
  customFrom: string;
  customTo: string;
  excludeInternal?: boolean;
  compareEnabled?: boolean;
  loading?: boolean;
  refreshing?: boolean;
  onSelectPreset?: (preset: ConsoleAnalyticsRangePreset) => void;
  onCustomFromChange?: (value: string) => void;
  onCustomToChange?: (value: string) => void;
  onApplyCustom?: () => void;
  onToggleExcludeInternal?: (next: boolean) => void;
  onToggleCompare?: (next: boolean) => void;
  onRefresh?: () => void;
}

export const OwnerAnalyticsDashboardView: React.FC<OwnerAnalyticsDashboardViewProps> = ({
  data,
  preset,
  customFrom,
  customTo,
  excludeInternal = data.excludeInternal ?? true,
  compareEnabled,
  loading = false,
  refreshing = false,
  onSelectPreset,
  onCustomFromChange,
  onCustomToChange,
  onApplyCustom,
  onToggleExcludeInternal,
  onToggleCompare,
  onRefresh,
}) => {
  const [localCompare, setLocalCompare] = useState(true);
  const showCompare = compareEnabled !== undefined ? compareEnabled : localCompare;
  const handleToggleCompare = (next: boolean) => {
    setLocalCompare(next);
    onToggleCompare?.(next);
  };

  const [activeSection, setActiveSection] = useState<ConsoleAnalyticsSectionId>('overview');
  const [highlightedSection, setHighlightedSection] = useState<ConsoleAnalyticsSectionId | null>(null);
  const [forcedMountSection, setForcedMountSection] = useState<ConsoleAnalyticsSectionId | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const [acqSort, setAcqSort] = useState<{key: AcquisitionSortKey; dir: 'asc' | 'desc'}>({
    key: 'signups',
    dir: 'desc',
  });
  const [landingSort, setLandingSort] = useState<{key: LandingSortKey; dir: 'asc' | 'desc'}>({
    key: 'visits',
    dir: 'desc',
  });

  const {kpis} = data;
  const insightItems = useMemo(() => getResolvedInsightItems(data), [data]);

  const jumpToSection = useCallback((sectionId: ConsoleAnalyticsSectionId) => {
    setActiveSection(sectionId);
    setForcedMountSection(sectionId);
    setHighlightedSection(sectionId);
    if (typeof document !== 'undefined') {
      requestAnimationFrame(() => {
        const target = document.getElementById(`analytics-section-${sectionId}`);
        if (target && typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({behavior: 'smooth', block: 'start'});
        }
      });
    }
    window.setTimeout(() => {
      setHighlightedSection((prev) => (prev === sectionId ? null : prev));
    }, 1800);
  }, []);

  const handleCopySummary = useCallback(async () => {
    const text = buildWhatsappSummaryText(data);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2400);
    } catch {
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2400);
    }
  }, [data]);

  // Identify biggest funnel drop-off
  let maxDropKey: string | null = null;
  let maxDropVal = 0;
  for (const step of data.funnel) {
    if (step.dropOffPct !== null && step.dropOffPct > maxDropVal) {
      maxDropVal = step.dropOffPct;
      maxDropKey = step.key;
    }
  }

  // Sorted Acquisition rows
  const sortedAcquisition = useMemo(() => {
    const copy = [...data.acquisitionBySource];
    copy.sort((a, b) => {
      const av = a[acqSort.key];
      const bv = b[acqSort.key];
      if (typeof av === 'string' && typeof bv === 'string') {
        return acqSort.dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      const diff = Number(av) - Number(bv);
      return acqSort.dir === 'asc' ? diff : -diff;
    });
    return copy;
  }, [data.acquisitionBySource, acqSort]);

  const sortedLandingPages = useMemo(() => {
    const copy = [...data.topLandingPages];
    copy.sort((a, b) => {
      const av = a[landingSort.key];
      const bv = b[landingSort.key];
      if (typeof av === 'string' && typeof bv === 'string') {
        return landingSort.dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      }
      const diff = Number(av) - Number(bv);
      return landingSort.dir === 'asc' ? diff : -diff;
    });
    return copy;
  }, [data.topLandingPages, landingSort]);

  const toggleAcqSort = (key: AcquisitionSortKey) => {
    setAcqSort((prev) =>
      prev.key === key ? {key, dir: prev.dir === 'desc' ? 'asc' : 'desc'} : {key, dir: 'desc'}
    );
  };

  const toggleLandingSort = (key: LandingSortKey) => {
    setLandingSort((prev) =>
      prev.key === key ? {key, dir: prev.dir === 'desc' ? 'asc' : 'desc'} : {key, dir: 'desc'}
    );
  };

  const maxSourceVisits = Math.max(1, ...data.acquisitionBySource.map((s) => s.visits));
  const maxSourceSignups = Math.max(1, ...data.acquisitionBySource.map((s) => s.signups));
  const maxSourceRev = Math.max(1, ...data.acquisitionBySource.map((s) => s.revenueInr));
  const maxLandingVisits = Math.max(1, ...data.topLandingPages.map((p) => p.visits));
  const maxTopicCount = Math.max(1, ...data.questionTopics.map((t) => t.count));
  const maxSafetyCount = Math.max(1, ...data.safetyTriggers.map((s) => s.count));

  const exportAcquisitionCsv = () => {
    downloadCsvFile(
      `divyantar-acquisition-${data.fromIst}-to-${data.toIst}.csv`,
      ['Source', 'Visits', 'Signups', 'First answers', 'Purchases', 'Revenue (INR)', 'Conv %'],
      sortedAcquisition.map((r: ConsoleAnalyticsSourceRow) => [
        r.source,
        r.visits,
        r.signups,
        r.firstAnswers,
        r.purchases,
        r.revenueInr,
        `${r.conversionPct}%`,
      ])
    );
  };

  const exportLandingCsv = () => {
    downloadCsvFile(
      `divyantar-landing-pages-${data.fromIst}-to-${data.toIst}.csv`,
      ['Landing page', 'Visits', 'Signups', 'First answers', 'Purchases', 'Conv %'],
      sortedLandingPages.map((r: ConsoleAnalyticsLandingPageRow) => [
        r.landingPath,
        r.visits,
        r.signups,
        r.firstAnswers,
        r.purchases,
        `${r.conversionPct}%`,
      ])
    );
  };

  const exportCohortsCsv = () => {
    downloadCsvFile(
      `divyantar-cohort-retention-${data.fromIst}-to-${data.toIst}.csv`,
      ['Signup cohort', 'Cohort size', 'Week 1 %', 'Week 1 count', 'Week 2 %', 'Week 2 count', 'Week 4 %', 'Week 4 count'],
      data.cohortRetention.map((r: ConsoleAnalyticsCohortRow) => [
        r.cohortWeekLabel,
        r.cohortSize,
        r.week1Pct === null ? '' : `${r.week1Pct}%`,
        r.week1Count,
        r.week2Pct === null ? '' : `${r.week2Pct}%`,
        r.week2Count,
        r.week4Pct === null ? '' : `${r.week4Pct}%`,
        r.week4Count,
      ])
    );
  };

  const updatedLabel = formatIstTimestamp(data.generatedAt);

  return (
    <div className="w-full" data-testid="owner-analytics-dashboard">
      {/* Sticky Header Bar (sticky on tablet/desktop; flows naturally on narrow mobile under pinned top bar) */}
      <header className="md:sticky md:top-0 z-20 bg-[#FAF6F0]/95 backdrop-blur border-b border-[#DFD4C0]">
        <div className="px-5 lg:px-8 pt-4 pb-3 max-w-[1440px] space-y-3">
          {/* Top Row: Title + Primary Controls */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1B1917]">
                  Dashboard
                </h1>
                <span className="text-xs font-semibold text-[#7A5119] bg-[#F2E6D2] px-2 py-0.5 rounded-md">
                  Operations Console
                </span>
              </div>
              <p className="text-xs font-medium text-[#5C5348] tabular-nums mt-1">
                IST: <strong className="text-[#1B1917]">{data.fromIst}</strong> to{' '}
                <strong className="text-[#1B1917]">{data.toIst}</strong> ({data.daysCount}{' '}
                {data.daysCount === 1 ? 'day' : 'days'})
                {showCompare && (
                  <>
                    {' '}
                    · vs {data.previousFromIst} – {data.previousToIst}
                  </>
                )}{' '}
                · Last updated {updatedLabel}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* IST Date-Range Segmented Control */}
              <div
                role="group"
                aria-label="Date range"
                className="inline-flex rounded-xl bg-[#EAE2D3] p-0.5 border border-[#DFD4C0]"
              >
                {PRESET_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={preset === opt.key}
                    onClick={() => onSelectPreset?.(opt.key)}
                    className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      preset === opt.key
                        ? 'bg-[#1B1917] text-white shadow-xs'
                        : 'text-[#3F3932] hover:text-[#1B1917]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={loading || refreshing}
                onClick={() => onRefresh?.()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl border border-[#D8CCB8] bg-white text-xs font-semibold text-[#1B1917] hover:bg-[#F4EFE6] disabled:opacity-55 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {refreshing ? 'Refreshing…' : 'Refresh'}
              </button>

              <a
                href="/console/users"
                className="inline-flex items-center px-3 py-1.5 min-h-[36px] rounded-xl border border-[#D8CCB8] bg-white text-xs font-semibold text-[#1B1917] hover:bg-[#F4EFE6]"
              >
                Users →
              </a>
            </div>
          </div>

          {/* Custom Date Inputs Row */}
          {preset === 'custom' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onApplyCustom?.();
              }}
              className="flex flex-wrap items-center gap-2 pt-0.5"
            >
              <label className="text-xs font-semibold text-[#5C5348]" htmlFor="analytics-from-ist">
                From (IST)
              </label>
              <input
                id="analytics-from-ist"
                type="date"
                aria-label="From date IST"
                value={customFrom}
                onChange={(e) => onCustomFromChange?.(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-[#D8CCB8] bg-white text-xs font-medium text-[#1B1917]"
              />
              <label className="text-xs font-semibold text-[#5C5348]" htmlFor="analytics-to-ist">
                to
              </label>
              <input
                id="analytics-to-ist"
                type="date"
                aria-label="To date IST"
                value={customTo}
                onChange={(e) => onCustomToChange?.(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-[#D8CCB8] bg-white text-xs font-medium text-[#1B1917]"
              />
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-[#1B1917] text-white text-xs font-semibold hover:bg-[#332E2A] cursor-pointer"
              >
                Apply
              </button>
            </form>
          )}

          {/* Second Row: Section Anchor Nav + Filter Toggles */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
            <nav
              aria-label="Dashboard sections"
              className="flex items-center gap-1 overflow-x-auto pb-0.5 -mb-0.5"
            >
              {DASHBOARD_SECTIONS.map((sec) => {
                const isActive = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => jumpToSection(sec.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#1B1917] text-white'
                        : 'text-[#3F3932] hover:bg-[#EAE2D3] hover:text-[#1B1917]'
                    }`}
                  >
                    {sec.label}
                  </button>
                );
              })}
            </nav>

            <div className="flex flex-wrap items-center gap-4">
              {/* Compare Toggle */}
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#3F3932] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showCompare}
                  onChange={(e) => handleToggleCompare(e.target.checked)}
                  className="h-4 w-4 rounded border-[#CBBBA3] accent-[#1B1917] cursor-pointer"
                />
                <span>Compare to previous</span>
              </label>

              {/* Exclude Internal & Test Users Toggle (default ON) */}
              <label
                className="inline-flex items-center gap-2 text-xs font-semibold text-[#3F3932] cursor-pointer select-none"
                data-testid="exclude-internal-toggle-label"
              >
                <input
                  type="checkbox"
                  data-testid="exclude-internal-toggle"
                  checked={excludeInternal}
                  onChange={(e) => onToggleExcludeInternal?.(e.target.checked)}
                  className="h-4 w-4 rounded border-[#CBBBA3] accent-[#7A5119] cursor-pointer"
                />
                <span>Exclude internal &amp; test users</span>
              </label>
            </div>
          </div>
        </div>
      </header>

      {/* Main Scrollable Dashboard Body */}
      <div className="px-5 lg:px-8 py-6 max-w-[1440px] space-y-8 pb-16">
        {!excludeInternal && (
          <div
            role="status"
            className="rounded-xl border border-[#DFC293] bg-[#FDF6E9] px-4 py-2.5 text-xs font-medium text-[#5C3D12] flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              Showing all accounts including internal staff and test phone numbers. Turn{' '}
              <strong>Exclude internal &amp; test users</strong> back on for clean customer numbers.
            </span>
            <button
              type="button"
              onClick={() => onToggleExcludeInternal?.(true)}
              className="text-xs font-bold text-[#7A5119] underline underline-offset-2 cursor-pointer"
            >
              Re-enable filter
            </button>
          </div>
        )}

        {/* ================================================================ */}
        {/* SECTION 1: OVERVIEW (What Stands Out + KPI Grid + Activity Chart) */}
        {/* ================================================================ */}
        <div
          id="analytics-section-overview"
          data-section-id="overview"
          className={`scroll-mt-36 space-y-6 rounded-2xl transition-shadow duration-300 ${
            highlightedSection === 'overview'
              ? 'ring-2 ring-[#B47B34] ring-offset-4 ring-offset-[#FAF6F0]'
              : ''
          }`}
        >
          {/* Top "What stands out" Insights Card */}
          <section
            aria-label="What stands out"
            data-testid="analytics-insights-section"
            className="bg-white border border-[#E3D8C6] rounded-2xl p-5 shadow-[0_1px_2px_rgba(27,25,23,0.04)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3.5">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#7A5119]">
                  What stands out
                </h2>
                <p className="text-xs font-medium text-[#5C5348] mt-0.5">
                  Click any callout to jump to its chart · Aggregates only
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopySummary()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-xl border border-[#D8CCB8] bg-[#FAF6F0] hover:bg-[#EFE8DC] text-xs font-semibold text-[#1B1917] cursor-pointer"
              >
                {copiedSummary ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#156F40]" aria-hidden="true" />
                    Copied summary
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#5C5348]" aria-hidden="true" />
                    Copy summary
                  </>
                )}
              </button>
            </div>

            <div className="space-y-2">
              {insightItems.map((item) => {
                const borderColor =
                  item.tone === 'good'
                    ? 'border-l-[#156F40] hover:bg-[#F5FBF7]'
                    : item.tone === 'bad'
                      ? 'border-l-[#B42318] hover:bg-[#FEF6F5]'
                      : 'border-l-[#B47B34] hover:bg-[#FAF6F0]';
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => jumpToSection(item.targetSection)}
                    className={`w-full text-left flex items-center gap-3 px-3.5 py-2.5 rounded-xl border border-[#EFE8DA] border-l-4 ${borderColor} transition-colors cursor-pointer`}
                  >
                    <InsightIcon icon={item.icon} tone={item.tone} />
                    <span className="text-sm font-medium text-[#1B1917] leading-snug flex-1">
                      {item.text}
                    </span>
                    <span className="hidden sm:inline text-[11px] font-semibold text-[#7A5119] shrink-0">
                      View →
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* KPI Grid */}
          <section aria-label="Key performance metrics" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#5C5348]">
                Growth, engagement &amp; unit economics
              </h2>
              <span className="text-xs font-medium text-[#5C5348]">
                Click any KPI to jump to its breakdown
              </span>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3.5">
              <KpiCard
                label="New users"
                value={formatCompactNumber(kpis.newUsers.current)}
                fullValueTitle={formatNumber(kpis.newUsers.current)}
                metric={kpis.newUsers}
                tooltip="Unique accounts created during this IST window."
                targetSection="overview"
                showCompare={showCompare}
                onJump={jumpToSection}
              />
              <KpiCard
                label="Avg daily active"
                value={formatNumber(kpis.dau.current, 1)}
                fullValueTitle={`Average daily active users: ${formatNumber(kpis.dau.current, 1)}`}
                metric={kpis.dau}
                subline={`WAU ${formatNumber(kpis.wau.current)} · MAU ${formatNumber(kpis.mau.current)}`}
                tooltip="Mean unique active users per IST day across the selected window (1 decimal)."
                targetSection="engagement"
                showCompare={showCompare}
                onJump={jumpToSection}
              />
              <KpiCard
                label="Sessions"
                value={formatCompactNumber(kpis.sessions.current)}
                fullValueTitle={formatNumber(kpis.sessions.current)}
                metric={kpis.sessions}
                tooltip="Deduplicated visitor sessions: 1 per visitor per 30 minutes of inactivity, excluding bots and prerenders."
                targetSection="overview"
                showCompare={showCompare}
                onJump={jumpToSection}
              />
              <KpiCard
                label="Free questions"
                value={formatCompactNumber(kpis.freeQuestions.current)}
                fullValueTitle={formatNumber(kpis.freeQuestions.current)}
                metric={kpis.freeQuestions}
                tooltip="First-time and free-tier questions submitted during the window."
                targetSection="engagement"
                showCompare={showCompare}
                onJump={jumpToSection}
              />
              <KpiCard
                label="Paid questions"
                value={formatCompactNumber(kpis.paidQuestions.current)}
                fullValueTitle={formatNumber(kpis.paidQuestions.current)}
                metric={kpis.paidQuestions}
                tooltip="Questions answered using paid question packs or active subscriptions."
                targetSection="engagement"
                showCompare={showCompare}
                onJump={jumpToSection}
              />
              <KpiCard
                label="First answers shown"
                value={formatCompactNumber(kpis.firstAnswersShown.current)}
                fullValueTitle={formatNumber(kpis.firstAnswersShown.current)}
                metric={kpis.firstAnswersShown}
                tooltip="Members who received and viewed their first complete answer."
                targetSection="funnel"
                showCompare={showCompare}
                onJump={jumpToSection}
              />
              <KpiCard
                label="Free-to-paid conv."
                value={`${kpis.freeToPaidConversionPct.current}%`}
                metric={kpis.freeToPaidConversionPct}
                tooltip="Share of users who saw a first answer (or signed up) and completed a paid purchase."
                targetSection="funnel"
                showCompare={showCompare}
                onJump={jumpToSection}
              />
              <KpiCard
                label="Purchases"
                value={formatCompactNumber(kpis.purchases.current)}
                fullValueTitle={formatNumber(kpis.purchases.current)}
                metric={kpis.purchases}
                tooltip="Verified Razorpay orders across question packs, reports, and subscriptions."
                targetSection="revenue"
                showCompare={showCompare}
                onJump={jumpToSection}
              />
              <KpiCard
                label="Net revenue (INR)"
                value={formatCompactInr(kpis.netRevenueInr.current)}
                fullValueTitle={formatInr(kpis.netRevenueInr.current)}
                metric={kpis.netRevenueInr}
                subline="Net of refunds"
                tooltip="Total verified INR collected minus refunded amounts in this IST window."
                targetSection="revenue"
                showCompare={showCompare}
                onJump={jumpToSection}
              />
              <KpiCard
                label="ARPU"
                value={formatInr(kpis.arpuInr.current, 0)}
                metric={kpis.arpuInr}
                tooltip="Net revenue divided by unique active users (or new signups when active users is 0)."
                targetSection="revenue"
                showCompare={showCompare}
                onJump={jumpToSection}
              />
              <KpiCard
                label="Active subscriptions"
                value={formatNumber(kpis.activeSubscriptionsTotal.current)}
                metric={kpis.activeSubscriptionsTotal}
                subline={`Plus ${kpis.activeSubscriptionsPlus} · Family ${kpis.activeSubscriptionsFamily}`}
                tooltip="Current active Plus and Family recurring subscriptions."
                targetSection="revenue"
                showCompare={showCompare}
                onJump={jumpToSection}
              />
              <KpiCard
                label="MRR (INR)"
                value={formatCompactInr(kpis.mrrInr.current)}
                fullValueTitle={formatInr(kpis.mrrInr.current)}
                metric={kpis.mrrInr}
                tooltip="Monthly recurring revenue from active Plus and Family plans."
                targetSection="revenue"
                showCompare={showCompare}
                onJump={jumpToSection}
              />
              <KpiCard
                label="Refunds"
                value={`${formatNumber(kpis.refundsCount.current)}`}
                fullValueTitle={`${formatNumber(kpis.refundsCount.current)} refunds (${formatInr(kpis.refundsInr.current)})`}
                metric={kpis.refundsInr}
                subline={formatInr(kpis.refundsInr.current)}
                tooltip="Count and INR total of refunded orders in this IST window. Lower is better."
                targetSection="revenue"
                showCompare={showCompare}
                invertGood
                onJump={jumpToSection}
              />
              <KpiCard
                label="AI cost (INR)"
                value={formatInr(kpis.aiCostInr.current, 2)}
                metric={kpis.aiCostInr}
                tooltip="Estimated Gemini model inference cost in INR across answers and reports. Lower is better."
                targetSection="revenue"
                showCompare={showCompare}
                invertGood
                onJump={jumpToSection}
              />
              <KpiCard
                label="Gross margin after AI"
                value={`${formatCompactInr(kpis.grossMarginInr.current)}`}
                fullValueTitle={`${formatInr(kpis.grossMarginInr.current)} (${kpis.grossMarginPct.current}%)`}
                metric={kpis.grossMarginInr}
                subline={`${kpis.grossMarginPct.current}% margin`}
                tooltip="Net INR revenue minus estimated AI inference cost."
                targetSection="revenue"
                showCompare={showCompare}
                onJump={jumpToSection}
              />
            </div>
          </section>

          {/* Daily Activity Line Chart */}
          <DailyActivityLineChart points={data.dailySeries} />
        </div>

        {/* ================================================================ */}
        {/* SECTION 2: FUNNEL                                                */}
        {/* ================================================================ */}
        <LazySection
          id="funnel"
          forceMount={forcedMountSection === 'funnel'}
          highlighted={highlightedSection === 'funnel'}
        >
          <section
            aria-label="Conversion funnel"
            className="bg-white border border-[#E3D8C6] rounded-2xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(27,25,23,0.04)]"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#1B1917]">Conversion funnel</h2>
                <p className="text-xs font-medium text-[#5C5348] mt-0.5">
                  Landing visit through verified payment with step-to-step drop-off %
                </p>
              </div>
              {maxDropKey && maxDropVal > 0 && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FCECEB] text-[#B42318] text-xs font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  Biggest leak: -{maxDropVal}%
                </span>
              )}
            </div>

            <div className="space-y-3">
              {data.funnel.map((step, idx) => {
                const isBiggestLeak = maxDropKey === step.key && maxDropVal > 0;
                return (
                  <div
                    key={step.key}
                    className={`rounded-xl p-2.5 -mx-2.5 transition-colors ${
                      isBiggestLeak ? 'bg-[#FEF6F5] border border-[#F5C6C2]' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs mb-1.5">
                      <span className="font-semibold text-[#1B1917] inline-flex items-center gap-2">
                        <span className="w-5 h-5 rounded-md bg-[#F4EFE6] text-[#5C5348] text-[11px] font-bold inline-flex items-center justify-center tabular-nums">
                          {idx + 1}
                        </span>
                        {step.label}
                      </span>
                      <span className="tabular-nums text-[#3F3932] flex flex-wrap items-center gap-2">
                        <strong className="text-[#1B1917] text-sm">
                          {formatNumber(step.count)}
                        </strong>
                        <span className="text-[#5C5348]">({step.pctOfTop}% of top)</span>
                        {step.dropOffPct !== null && (
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                              isBiggestLeak
                                ? 'bg-[#B42318] text-white'
                                : 'bg-[#F4EFE6] text-[#5C5348]'
                            }`}
                          >
                            -{step.dropOffPct}% drop{isBiggestLeak ? ' · Biggest leak' : ''}
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="h-3 w-full rounded-md bg-[#F4EFE6] overflow-hidden">
                      <div
                        className={`h-full rounded-md transition-all ${
                          isBiggestLeak ? 'bg-[#B42318]' : 'bg-[#B47B34]'
                        }`}
                        style={{width: `${step.count > 0 ? Math.max(2, step.pctOfTop) : 0}%`}}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {data.bookingFunnel && (
              <div
                data-testid="dashboard-booking-funnel-card"
                className="pt-5 mt-5 border-t border-[#EFE8DA] space-y-4"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#1B1917]">
                      Astrologer call booking funnel
                    </h3>
                    <p className="text-xs font-medium text-[#5C5348] mt-0.5">
                      Booking view through verified INR 1,000 payment plus WhatsApp doubt &amp;
                      hand-off taps
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tabular-nums">
                    <span className="px-2.5 py-1 rounded-lg bg-[#FCECEB] text-[#B42318]">
                      Payment failed: {formatNumber(data.bookingFunnel.paymentFailed)}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#F4EFE6] text-[#3F3932]">
                      Pre-booking WhatsApp: {formatNumber(data.bookingFunnel.preBookingWhatsapp)}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#E8F6EE] text-[#156F40]">
                      Post-booking WhatsApp: {formatNumber(data.bookingFunnel.postBookingWhatsapp)}
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {data.bookingFunnel.steps.map((step, idx) => (
                    <div key={step.key} className="space-y-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#1B1917] inline-flex items-center gap-2">
                          <span className="w-5 h-5 rounded-md bg-[#F4EFE6] text-[#5C5348] text-[11px] font-bold inline-flex items-center justify-center tabular-nums">
                            {idx + 1}
                          </span>
                          {step.label}
                        </span>
                        <span className="tabular-nums text-[#3F3932] flex items-center gap-2">
                          <strong className="text-[#1B1917] text-sm">
                            {formatNumber(step.count)}
                          </strong>
                          <span className="text-[#5C5348]">({step.pctOfTop}%)</span>
                          {step.dropOffPct !== null && (
                            <span className="px-2 py-0.5 rounded-md bg-[#F4EFE6] text-[#5C5348] text-[11px] font-semibold">
                              -{step.dropOffPct}% drop
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-md bg-[#F4EFE6] overflow-hidden">
                        <div
                          className="h-full rounded-md bg-[#156F40] transition-all"
                          style={{width: `${step.count > 0 ? Math.max(2, step.pctOfTop) : 0}%`}}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </LazySection>

        {/* ================================================================ */}
        {/* SECTION 3: ACQUISITION (Sortable Tables + Mini Bars + CSV)       */}
        {/* ================================================================ */}
        <LazySection
          id="acquisition"
          forceMount={forcedMountSection === 'acquisition'}
          highlighted={highlightedSection === 'acquisition'}
        >
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* Acquisition by Source */}
            <section
              aria-label="Acquisition by source"
              className="xl:col-span-7 bg-white border border-[#E3D8C6] rounded-2xl p-5 space-y-4 shadow-[0_1px_2px_rgba(27,25,23,0.04)]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#1B1917]">Acquisition by source</h2>
                  <p className="text-xs font-medium text-[#5C5348] mt-0.5">
                    Click any column header to sort · Visits, signups, answers, purchases &amp; INR
                  </p>
                </div>
                <button
                  type="button"
                  onClick={exportAcquisitionCsv}
                  disabled={sortedAcquisition.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D8CCB8] bg-[#FAF6F0] hover:bg-[#EFE8DC] text-xs font-semibold text-[#1B1917] disabled:opacity-45 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Download CSV
                </button>
              </div>

              {sortedAcquisition.length === 0 ? (
                <p className="text-xs font-medium text-[#5C5348] py-8 text-center">
                  No attributed traffic in this window yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="border-b border-[#E3D8C6] text-[#5C5348]">
                      <tr>
                        {(
                          [
                            ['source', 'Source', 'left'],
                            ['visits', 'Visits', 'right'],
                            ['signups', 'Signups', 'right'],
                            ['firstAnswers', 'First answers', 'right'],
                            ['purchases', 'Purchases', 'right'],
                            ['revenueInr', 'Revenue', 'right'],
                            ['conversionPct', 'Conv %', 'right'],
                          ] as Array<[AcquisitionSortKey, string, 'left' | 'right']>
                        ).map(([colKey, colLabel, align]) => (
                          <th
                            key={colKey}
                            className={`py-2.5 px-2 first:pl-0 last:pr-0 font-semibold whitespace-nowrap ${
                              align === 'right' ? 'text-right' : 'text-left'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => toggleAcqSort(colKey)}
                              className={`inline-flex items-center gap-1 hover:text-[#1B1917] cursor-pointer ${
                                acqSort.key === colKey ? 'text-[#1B1917] font-bold' : ''
                              }`}
                            >
                              {colLabel}
                              <ArrowUpDown className="w-3 h-3 opacity-60" aria-hidden="true" />
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F4EFE6]">
                      {sortedAcquisition.map((row) => {
                        const visitsPct = Math.round((row.visits / maxSourceVisits) * 100);
                        const signupsPct = Math.round((row.signups / maxSourceSignups) * 100);
                        const revPct = Math.round((row.revenueInr / maxSourceRev) * 100);
                        return (
                          <tr key={row.source} className="hover:bg-[#FAF6F0]/70">
                            <td className="py-2.5 pr-3 font-semibold text-[#1B1917]">
                              <div className="whitespace-nowrap">{row.source}</div>
                              {row.topAdNames && row.topAdNames.length > 0 && (
                                <div className="text-[11px] font-normal text-[#5C5348] mt-0.5 truncate max-w-[220px]">
                                  Ads: {row.topAdNames.join(', ')}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums text-[#3F3932]">
                              <div>{formatNumber(row.visits)}</div>
                              <div className="h-1 w-14 ml-auto bg-[#F4EFE6] rounded-full overflow-hidden mt-1">
                                <div
                                  className="h-full bg-[#9C8F7E]"
                                  style={{width: `${row.visits > 0 ? Math.max(6, visitsPct) : 0}%`}}
                                />
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums text-[#1B1917] font-semibold">
                              <div>{formatNumber(row.signups)}</div>
                              <div className="h-1 w-14 ml-auto bg-[#F4EFE6] rounded-full overflow-hidden mt-1">
                                <div
                                  className="h-full bg-[#B47B34]"
                                  style={{width: `${row.signups > 0 ? Math.max(6, signupsPct) : 0}%`}}
                                />
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums text-[#3F3932]">
                              {formatNumber(row.firstAnswers)}
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums text-[#1B1917] font-medium">
                              {formatNumber(row.purchases)}
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums text-[#1B1917] font-semibold">
                              <div>{formatInr(row.revenueInr)}</div>
                              <div className="h-1 w-16 ml-auto bg-[#F4EFE6] rounded-full overflow-hidden mt-1">
                                <div
                                  className="h-full bg-[#156F40]"
                                  style={{width: `${row.revenueInr > 0 ? Math.max(6, revPct) : 0}%`}}
                                />
                              </div>
                            </td>
                            <td className="py-2.5 pl-2 text-right tabular-nums text-[#156F40] font-bold">
                              {row.conversionPct}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {data.acquisitionByAd && data.acquisitionByAd.length > 0 && (
                <div
                  data-testid="dashboard-acquisition-by-ad"
                  className="pt-4 mt-4 border-t border-[#EFE8DA] space-y-2.5"
                >
                  <div>
                    <h3 className="text-sm font-bold text-[#1B1917]">Ad performance (utm_content)</h3>
                    <p className="text-xs font-medium text-[#5C5348] mt-0.5">
                      Decoded campaign &amp; ad creative names from Meta / paid traffic
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="border-b border-[#E3D8C6] text-[#5C5348]">
                        <tr>
                          <th className="py-2 pr-2 font-semibold">Source</th>
                          <th className="py-2 px-2 font-semibold">Campaign</th>
                          <th className="py-2 px-2 font-semibold">Ad name</th>
                          <th className="py-2 px-2 text-right font-semibold">Visits</th>
                          <th className="py-2 px-2 text-right font-semibold">Signups</th>
                          <th className="py-2 px-2 text-right font-semibold">Purchases</th>
                          <th className="py-2 pl-2 text-right font-semibold">Revenue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F4EFE6]">
                        {data.acquisitionByAd.slice(0, 15).map((ad) => (
                          <tr
                            key={`${ad.source}-${ad.campaign}-${ad.adName}`}
                            className="hover:bg-[#FAF6F0]/70"
                          >
                            <td className="py-2 pr-2 font-semibold text-[#1B1917] whitespace-nowrap">
                              {ad.source}
                            </td>
                            <td className="py-2 px-2 text-[#3F3932] max-w-[160px] truncate" title={ad.campaign}>
                              {ad.campaign}
                            </td>
                            <td className="py-2 px-2 font-medium text-[#1B1917] max-w-[180px] truncate" title={ad.adName}>
                              {ad.adName}
                            </td>
                            <td className="py-2 px-2 text-right tabular-nums text-[#3F3932]">
                              {formatNumber(ad.visits)}
                            </td>
                            <td className="py-2 px-2 text-right tabular-nums font-semibold text-[#1B1917]">
                              {formatNumber(ad.signups)}
                            </td>
                            <td className="py-2 px-2 text-right tabular-nums text-[#1B1917]">
                              {formatNumber(ad.purchases)}
                            </td>
                            <td className="py-2 pl-2 text-right tabular-nums font-semibold text-[#156F40]">
                              {formatInr(ad.revenueInr)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>

            {/* Top Landing Pages */}
            <section
              aria-label="Top landing pages"
              className="xl:col-span-5 bg-white border border-[#E3D8C6] rounded-2xl p-5 space-y-4 shadow-[0_1px_2px_rgba(27,25,23,0.04)]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#1B1917]">Top landing pages</h2>
                  <p className="text-xs font-medium text-[#5C5348] mt-0.5">
                    Entry paths ranked by visits &amp; conversion
                  </p>
                </div>
                <button
                  type="button"
                  onClick={exportLandingCsv}
                  disabled={sortedLandingPages.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D8CCB8] bg-[#FAF6F0] hover:bg-[#EFE8DC] text-xs font-semibold text-[#1B1917] disabled:opacity-45 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Download CSV
                </button>
              </div>

              {sortedLandingPages.length === 0 ? (
                <p className="text-xs font-medium text-[#5C5348] py-8 text-center">
                  No landing page paths recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="border-b border-[#E3D8C6] text-[#5C5348]">
                      <tr>
                        {(
                          [
                            ['landingPath', 'Landing page', 'left'],
                            ['visits', 'Visits', 'right'],
                            ['signups', 'Signups', 'right'],
                            ['purchases', 'Orders', 'right'],
                            ['conversionPct', 'Conv %', 'right'],
                          ] as Array<[LandingSortKey, string, 'left' | 'right']>
                        ).map(([colKey, colLabel, align]) => (
                          <th
                            key={colKey}
                            className={`py-2.5 px-2 first:pl-0 last:pr-0 font-semibold whitespace-nowrap ${
                              align === 'right' ? 'text-right' : 'text-left'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => toggleLandingSort(colKey)}
                              className={`inline-flex items-center gap-1 hover:text-[#1B1917] cursor-pointer ${
                                landingSort.key === colKey ? 'text-[#1B1917] font-bold' : ''
                              }`}
                            >
                              {colLabel}
                              <ArrowUpDown className="w-3 h-3 opacity-60" aria-hidden="true" />
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F4EFE6]">
                      {sortedLandingPages.map((row) => {
                        const pct = Math.round((row.visits / maxLandingVisits) * 100);
                        return (
                          <tr key={row.landingPath} className="hover:bg-[#FAF6F0]/70">
                            <td className="py-2.5 pr-3 font-mono text-[11px] font-medium text-[#1B1917] max-w-[180px] truncate" title={row.landingPath}>
                              {row.landingPath}
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums text-[#1B1917] font-semibold">
                              <div>{formatNumber(row.visits)}</div>
                              <div className="h-1 w-12 ml-auto bg-[#F4EFE6] rounded-full overflow-hidden mt-1">
                                <div
                                  className="h-full bg-[#B47B34]"
                                  style={{width: `${row.visits > 0 ? Math.max(6, pct) : 0}%`}}
                                />
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums text-[#3F3932]">
                              {formatNumber(row.signups)}
                            </td>
                            <td className="py-2.5 px-2 text-right tabular-nums text-[#1B1917]">
                              {formatNumber(row.purchases)}
                            </td>
                            <td className="py-2.5 pl-2 text-right tabular-nums text-[#156F40] font-bold">
                              {row.conversionPct}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </LazySection>

        {/* ================================================================ */}
        {/* SECTION 4: REVENUE (Stacked Bar + Report Sales + Unit Economics) */}
        {/* ================================================================ */}
        <LazySection
          id="revenue"
          forceMount={forcedMountSection === 'revenue'}
          highlighted={highlightedSection === 'revenue'}
        >
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-8">
              <DailyRevenueStackedChart points={data.dailySeries} />
            </div>

            <section
              aria-label="Report sales and margins"
              className="xl:col-span-4 bg-white border border-[#E3D8C6] rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-[0_1px_2px_rgba(27,25,23,0.04)]"
            >
              <div className="space-y-3">
                <div>
                  <h2 className="text-sm font-bold text-[#1B1917]">Report sales</h2>
                  <p className="text-xs font-medium text-[#5C5348] mt-0.5">
                    Annual, monthly &amp; couple breakdown
                  </p>
                </div>
                <div className="divide-y divide-[#F4EFE6]">
                  {data.reportSales.map((rep) => (
                    <div
                      key={rep.key}
                      className="py-2.5 flex items-baseline justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#1B1917]">{rep.label}</p>
                        <p className="text-[11px] font-medium text-[#5C5348] tabular-nums">
                          {formatNumber(rep.count)} sold
                        </p>
                      </div>
                      <span className="font-bold tabular-nums text-[#1B1917]">
                        {formatInr(rep.revenueInr)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-[#FAF6F0] border border-[#E3D8C6] p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#5C5348]">Net revenue</span>
                  <span className="font-bold tabular-nums text-[#1B1917]">
                    {formatInr(kpis.netRevenueInr.current)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#5C5348]">AI inference cost</span>
                  <span className="font-semibold tabular-nums text-[#3F3932]">
                    -{formatInr(kpis.aiCostInr.current, 2)}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1.5 border-t border-[#E3D8C6]">
                  <span className="font-bold text-[#1B1917]">Gross margin</span>
                  <span className="font-bold tabular-nums text-[#156F40]">
                    {formatInr(kpis.grossMarginInr.current)} ({kpis.grossMarginPct.current}%)
                  </span>
                </div>
              </div>
            </section>
          </div>
        </LazySection>

        {/* ================================================================ */}
        {/* SECTION 5: ENGAGEMENT (Topics, Language, Device, Cohort Heatmap) */}
        {/* ================================================================ */}
        <LazySection
          id="engagement"
          forceMount={forcedMountSection === 'engagement'}
          highlighted={highlightedSection === 'engagement'}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Question Topics */}
              <section className="bg-white border border-[#E3D8C6] rounded-2xl p-5 space-y-3.5 shadow-[0_1px_2px_rgba(27,25,23,0.04)]">
                <div>
                  <h2 className="text-sm font-bold text-[#1B1917]">Question topics</h2>
                  <p className="text-xs font-medium text-[#5C5348] mt-0.5">
                    Aggregate category share (zero question text)
                  </p>
                </div>
                {data.questionTopics.length === 0 ? (
                  <p className="text-xs font-medium text-[#5C5348] py-4">
                    No questions asked in this window.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {data.questionTopics.map((topic) => (
                      <div key={topic.key} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[#1B1917] font-semibold">{topic.label}</span>
                          <span className="tabular-nums text-[#3F3932]">
                            {formatNumber(topic.count)} ({topic.pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#F4EFE6] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#B47B34]"
                            style={{
                              width: `${Math.max(4, Math.round((topic.count / maxTopicCount) * 100))}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Language Split */}
              <section className="bg-white border border-[#E3D8C6] rounded-2xl p-5 space-y-3.5 shadow-[0_1px_2px_rgba(27,25,23,0.04)]">
                <div>
                  <h2 className="text-sm font-bold text-[#1B1917]">Language split</h2>
                  <p className="text-xs font-medium text-[#5C5348] mt-0.5">
                    English · Hinglish · Hindi
                  </p>
                </div>
                <div className="h-3 w-full rounded-full bg-[#F4EFE6] overflow-hidden flex">
                  {data.languageSplit.map((lang) => {
                    const color =
                      lang.key === 'en'
                        ? 'bg-[#1B1917]'
                        : lang.key === 'hinglish'
                          ? 'bg-[#B47B34]'
                          : 'bg-[#156F40]';
                    return (
                      <div
                        key={lang.key}
                        className={`h-full ${color}`}
                        style={{width: `${lang.pct}%`}}
                        title={`${lang.label}: ${lang.pct}%`}
                      />
                    );
                  })}
                </div>
                <div className="divide-y divide-[#F4EFE6]">
                  {data.languageSplit.map((lang) => {
                    const dot =
                      lang.key === 'en'
                        ? 'bg-[#1B1917]'
                        : lang.key === 'hinglish'
                          ? 'bg-[#B47B34]'
                          : 'bg-[#156F40]';
                    return (
                      <div
                        key={lang.key}
                        className="py-2 flex items-center justify-between text-xs"
                      >
                        <span className="inline-flex items-center gap-2 text-[#1B1917] font-semibold">
                          <span className={`w-2 h-2 rounded-full ${dot}`} />
                          {lang.label}
                        </span>
                        <span className="tabular-nums text-[#3F3932]">
                          {formatNumber(lang.count)} ·{' '}
                          <strong className="text-[#1B1917]">{lang.pct}%</strong>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Device Split (Mobile, Tablet, Desktop separately) */}
              <section className="bg-white border border-[#E3D8C6] rounded-2xl p-5 space-y-3.5 shadow-[0_1px_2px_rgba(27,25,23,0.04)]">
                <div>
                  <h2 className="text-sm font-bold text-[#1B1917]">Device split</h2>
                  <p className="text-xs font-medium text-[#5C5348] mt-0.5">
                    Mobile, Tablet &amp; Desktop sessions (bots excluded)
                  </p>
                </div>
                <div className="h-3 w-full rounded-full bg-[#F4EFE6] overflow-hidden flex">
                  {data.deviceSplit.map((dev) => {
                    const color =
                      dev.key === 'mobile'
                        ? 'bg-[#B47B34]'
                        : dev.key === 'tablet'
                          ? 'bg-[#156F40]'
                          : dev.key === 'desktop'
                            ? 'bg-[#1B1917]'
                            : 'bg-[#B6AA98]';
                    return (
                      <div
                        key={dev.key}
                        className={`h-full ${color}`}
                        style={{width: `${dev.pct}%`}}
                        title={`${dev.label}: ${dev.pct}%`}
                      />
                    );
                  })}
                </div>
                <div className="divide-y divide-[#F4EFE6]">
                  {data.deviceSplit.map((dev) => {
                    const dot =
                      dev.key === 'mobile'
                        ? 'bg-[#B47B34]'
                        : dev.key === 'tablet'
                          ? 'bg-[#156F40]'
                          : dev.key === 'desktop'
                            ? 'bg-[#1B1917]'
                            : 'bg-[#B6AA98]';
                    return (
                      <div key={dev.key} className="py-2 flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-2 text-[#1B1917] font-semibold">
                          <span className={`w-2 h-2 rounded-full ${dot}`} />
                          {dev.label}
                        </span>
                        <span className="tabular-nums text-[#3F3932]">
                          {formatNumber(dev.count)} ·{' '}
                          <strong className="text-[#1B1917]">{dev.pct}%</strong>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Cohort Retention Heatmap Grid */}
            <section
              aria-label="Cohort retention heatmap"
              className="bg-white border border-[#E3D8C6] rounded-2xl p-5 space-y-4 shadow-[0_1px_2px_rgba(27,25,23,0.04)]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#1B1917]">Cohort retention</h2>
                  <p className="text-xs font-medium text-[#5C5348] mt-0.5">
                    Weekly signup cohorts returning in Week 1, Week 2, and Week 4
                  </p>
                </div>
                <button
                  type="button"
                  onClick={exportCohortsCsv}
                  disabled={data.cohortRetention.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D8CCB8] bg-[#FAF6F0] hover:bg-[#EFE8DC] text-xs font-semibold text-[#1B1917] disabled:opacity-45 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Download CSV
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-separate border-spacing-y-1.5 border-spacing-x-1.5">
                  <thead className="text-[#5C5348]">
                    <tr>
                      <th className="py-1.5 pr-3 font-semibold">Signup cohort</th>
                      <th className="py-1.5 px-2 font-semibold text-right">Users</th>
                      <th className="py-1.5 px-2 font-semibold text-center">Week 1</th>
                      <th className="py-1.5 px-2 font-semibold text-center">Week 2</th>
                      <th className="py-1.5 px-2 font-semibold text-center">Week 4</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.cohortRetention.map((row) => (
                      <tr key={row.cohortStartIst}>
                        <td className="py-2 pr-3 font-semibold text-[#1B1917] whitespace-nowrap">
                          {row.cohortWeekLabel}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums font-semibold text-[#3F3932]">
                          {formatNumber(row.cohortSize)}
                        </td>
                        <td className="p-0">
                          <div
                            className={`rounded-lg py-2 px-3 text-center tabular-nums ${cohortCellClasses(row.week1Pct)}`}
                          >
                            {row.week1Pct === null ? '—' : `${row.week1Pct}% (${row.week1Count})`}
                          </div>
                        </td>
                        <td className="p-0">
                          <div
                            className={`rounded-lg py-2 px-3 text-center tabular-nums ${cohortCellClasses(row.week2Pct)}`}
                          >
                            {row.week2Pct === null ? '—' : `${row.week2Pct}% (${row.week2Count})`}
                          </div>
                        </td>
                        <td className="p-0">
                          <div
                            className={`rounded-lg py-2 px-3 text-center tabular-nums ${cohortCellClasses(row.week4Pct)}`}
                          >
                            {row.week4Pct === null ? '—' : `${row.week4Pct}% (${row.week4Count})`}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </LazySection>

        {/* ================================================================ */}
        {/* SECTION 6: QUALITY & SAFETY                                      */}
        {/* ================================================================ */}
        <LazySection
          id="quality"
          forceMount={forcedMountSection === 'quality'}
          highlighted={highlightedSection === 'quality'}
        >
          <section
            aria-label="Quality and safety"
            data-testid="analytics-quality-section"
            className="bg-white border border-[#E3D8C6] rounded-2xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(27,25,23,0.04)]"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#1B1917]">Quality &amp; Safety</h2>
                <p className="text-xs font-medium text-[#5C5348] mt-0.5">
                  Aggregate safety-gate triggers by category (zero raw text stored or displayed)
                </p>
              </div>
              <span className="text-xs font-semibold text-[#5C5348] tabular-nums">
                Total triggers:{' '}
                <strong className="text-[#1B1917]">
                  {formatNumber(data.safetyTriggers.reduce((s, t) => s + t.count, 0))}
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {data.safetyTriggers.map((item) => (
                <div
                  key={item.key}
                  className="rounded-xl border border-[#EFE8DA] bg-[#FAF6F0]/60 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#1B1917]">{item.label}</span>
                    <span className="tabular-nums font-bold text-[#1B1917]">
                      {formatNumber(item.count)}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#EFE8DA] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#B42318]"
                      style={{
                        width: `${
                          item.count > 0
                            ? Math.max(6, Math.round((item.count / maxSafetyCount) * 100))
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {data.otpHealth && (
              <div
                data-testid="analytics-msg91-otp-panel"
                className="pt-4 border-t border-[#EFE8DA] space-y-4"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#1B1917]">
                      MSG91 OTP Delivery &amp; Abuse Protection (+91)
                    </h3>
                    <p className="text-xs font-medium text-[#5C5348] mt-0.5">
                      Per-day Indian OTP sends, verifications, success rate, Firebase fallbacks, and
                      rate-limit blocks (IST)
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[#5C5348] tabular-nums">
                    Today’s MSG91 sends:{' '}
                    <strong className="text-[#1B1917]">
                      {formatNumber(data.otpHealth.todaySends)} /{' '}
                      {formatNumber(data.otpHealth.dailyCap)}
                    </strong>
                  </span>
                </div>

                {data.otpHealth.capHitToday && (
                  <div
                    role="alert"
                    data-testid="msg91-cap-alert"
                    className="rounded-xl border border-[#F3B4A8] bg-[#FDF2F0] px-4 py-3 text-xs text-[#7F1D1D] flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="font-semibold">
                      Global daily MSG91 cap reached ({formatNumber(data.otpHealth.todaySends)} /{' '}
                      {formatNumber(data.otpHealth.dailyCap)} today IST). New +91 OTP requests are
                      automatically routed to Firebase fallback.
                    </span>
                    <span className="tabular-nums font-bold">
                      Cap hits: {formatNumber(data.otpHealth.todayCapHits)}
                    </span>
                  </div>
                )}

                {!data.otpHealth.capHitToday && data.otpHealth.nearCapToday && (
                  <div
                    role="status"
                    className="rounded-xl border border-[#E9D19E] bg-[#FDF8EC] px-4 py-3 text-xs text-[#6B4411]"
                  >
                    <span className="font-semibold">
                      Approaching daily MSG91 cap ({formatNumber(data.otpHealth.todaySends)} /{' '}
                      {formatNumber(data.otpHealth.dailyCap)} today IST). Firebase fallback will
                      engage automatically if the cap is hit.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="rounded-xl border border-[#EFE8DA] bg-[#FAF6F0]/60 p-3">
                    <div className="text-[11px] font-semibold text-[#5C5348]">MSG91 sends</div>
                    <div className="text-lg font-bold text-[#1B1917] tabular-nums mt-0.5">
                      {formatNumber(data.otpHealth.totals.totalSends)}
                    </div>
                    <div className="text-[11px] text-[#5C5348] tabular-nums">
                      {formatNumber(data.otpHealth.totals.sends)} initial ·{' '}
                      {formatNumber(data.otpHealth.totals.resends)} resend
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#EFE8DA] bg-[#FAF6F0]/60 p-3">
                    <div className="text-[11px] font-semibold text-[#5C5348]">Verifies</div>
                    <div className="text-lg font-bold text-[#1B1917] tabular-nums mt-0.5">
                      {formatNumber(data.otpHealth.totals.verifiesSucceeded)}
                    </div>
                    <div className="text-[11px] text-[#5C5348] tabular-nums">
                      {formatNumber(data.otpHealth.totals.verifiesFailed)} failed
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#EFE8DA] bg-[#FAF6F0]/60 p-3">
                    <div className="text-[11px] font-semibold text-[#5C5348]">Success rate</div>
                    <div className="text-lg font-bold text-[#156F40] tabular-nums mt-0.5">
                      {data.otpHealth.totals.verifySuccessRatePct === null
                        ? '—'
                        : `${data.otpHealth.totals.verifySuccessRatePct}%`}
                    </div>
                    <div className="text-[11px] text-[#5C5348]">of verify attempts</div>
                  </div>
                  <div className="rounded-xl border border-[#EFE8DA] bg-[#FAF6F0]/60 p-3">
                    <div className="text-[11px] font-semibold text-[#5C5348]">
                      Firebase fallbacks
                    </div>
                    <div className="text-lg font-bold text-[#9A5B13] tabular-nums mt-0.5">
                      {formatNumber(data.otpHealth.totals.fallbacksToFirebase)}
                    </div>
                    <div className="text-[11px] text-[#5C5348]">auto-failover</div>
                  </div>
                  <div className="rounded-xl border border-[#EFE8DA] bg-[#FAF6F0]/60 p-3">
                    <div className="text-[11px] font-semibold text-[#5C5348]">
                      Rate-limit blocks
                    </div>
                    <div className="text-lg font-bold text-[#B42318] tabular-nums mt-0.5">
                      {formatNumber(data.otpHealth.totals.rateLimitBlocks)}
                    </div>
                    <div className="text-[11px] text-[#5C5348]">cooldown &amp; abuse</div>
                  </div>
                </div>

                {data.otpHealth.daily.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-[#EFE8DA] text-[#5C5348]">
                          <th className="py-2 pr-3 font-semibold">Date (IST)</th>
                          <th className="py-2 px-2 font-semibold text-right">Sends</th>
                          <th className="py-2 px-2 font-semibold text-right">Resends</th>
                          <th className="py-2 px-2 font-semibold text-right">Verifies</th>
                          <th className="py-2 px-2 font-semibold text-right">Success %</th>
                          <th className="py-2 px-2 font-semibold text-right">Fallbacks</th>
                          <th className="py-2 pl-2 font-semibold text-right">Rate blocks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F4EFE6]">
                        {data.otpHealth.daily
                          .slice()
                          .reverse()
                          .slice(0, 14)
                          .map((row) => (
                            <tr key={row.dateIst} className="text-[#1B1917]">
                              <td className="py-2 pr-3 font-semibold whitespace-nowrap">
                                {row.label}
                              </td>
                              <td className="py-2 px-2 text-right tabular-nums">
                                {formatNumber(row.sends)}
                              </td>
                              <td className="py-2 px-2 text-right tabular-nums text-[#5C5348]">
                                {formatNumber(row.resends)}
                              </td>
                              <td className="py-2 px-2 text-right tabular-nums">
                                {formatNumber(row.verifiesSucceeded)}
                                {row.verifiesFailed > 0 ? (
                                  <span className="text-[#5C5348]">
                                    {' '}
                                    / {formatNumber(row.verifiesSucceeded + row.verifiesFailed)}
                                  </span>
                                ) : null}
                              </td>
                              <td className="py-2 px-2 text-right tabular-nums font-semibold">
                                {row.verifySuccessRatePct === null
                                  ? '—'
                                  : `${row.verifySuccessRatePct}%`}
                              </td>
                              <td className="py-2 px-2 text-right tabular-nums">
                                {formatNumber(row.fallbacksToFirebase)}
                              </td>
                              <td className="py-2 pl-2 text-right tabular-nums">
                                {formatNumber(row.rateLimitBlocks)}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <p className="text-[11px] font-medium text-[#5C5348] pt-1 border-t border-[#F4EFE6]">
              Data hygiene: Sessions count 1 visit per unique visitor per 30 minutes of inactivity.
              Bots, crawlers, and prerendered headless browsers are excluded automatically.
            </p>
          </section>
        </LazySection>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Stateful Container (fetches owner-only /api/console/data/analytics)
// ---------------------------------------------------------------------------

export const OwnerAnalyticsDashboard: React.FC<{
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
}> = ({getIdToken}) => {
  const [preset, setPreset] = useState<ConsoleAnalyticsRangePreset>('7d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [appliedCustom, setAppliedCustom] = useState<{from: string; to: string} | null>(null);
  const [excludeInternal, setExcludeInternal] = useState<boolean>(true);
  const [compareEnabled, setCompareEnabled] = useState<boolean>(true);
  const [data, setData] = useState<ConsoleAnalyticsDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAnalytics = useCallback(
    async (opts?: {forceRefresh?: boolean}) => {
      const isRefresh = opts?.forceRefresh === true;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setErrorMsg(null);
      try {
        const token = await getIdToken();
        if (!token) {
          setErrorMsg('Sign in with an owner/admin account to load analytics.');
          return;
        }
        const query = {
          preset,
          excludeInternal,
          ...(preset === 'custom' && appliedCustom
            ? {from: appliedCustom.from, to: appliedCustom.to}
            : {}),
        };
        const res = isRefresh
          ? await consoleDataApi.refreshAnalytics(token, query)
          : await consoleDataApi.getAnalytics(token, query);
        setData(res);
        if (!customFrom && res.fromIst) setCustomFrom(res.fromIst);
        if (!customTo && res.toIst) setCustomTo(res.toIst);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load analytics dashboard.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [getIdToken, preset, appliedCustom, excludeInternal, customFrom, customTo]
  );

  useEffect(() => {
    if (preset === 'custom' && !appliedCustom) return;
    void loadAnalytics();
  }, [preset, appliedCustom, excludeInternal, loadAnalytics]);

  if (loading && !data) {
    return <DashboardSkeleton />;
  }

  if (errorMsg && !data) {
    return (
      <div className="p-5 lg:p-8 max-w-xl">
        <div className="bg-white border border-[#E3D8C6] rounded-2xl p-6 space-y-3 shadow-xs">
          <h1 className="text-lg font-bold text-[#1B1917]">Unable to load Dashboard</h1>
          <p className="text-sm font-medium text-[#B42318]">{errorMsg}</p>
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            className="px-4 py-2 rounded-xl bg-[#1B1917] text-white text-xs font-semibold hover:bg-[#332E2A] cursor-pointer"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="w-full">
      {errorMsg && (
        <div className="mx-5 lg:mx-8 mt-4 rounded-xl border border-[#F5C6C2] bg-[#FEF6F5] px-4 py-2.5 text-xs font-medium text-[#B42318]">
          {errorMsg}
        </div>
      )}
      <OwnerAnalyticsDashboardView
        data={data}
        preset={preset}
        customFrom={customFrom}
        customTo={customTo}
        excludeInternal={excludeInternal}
        compareEnabled={compareEnabled}
        loading={loading}
        refreshing={refreshing}
        onSelectPreset={(next) => {
          setPreset(next);
          if (next === 'custom' && customFrom && customTo) {
            setAppliedCustom({from: customFrom, to: customTo});
          }
        }}
        onCustomFromChange={setCustomFrom}
        onCustomToChange={setCustomTo}
        onApplyCustom={() => {
          if (customFrom && customTo) {
            setAppliedCustom({from: customFrom, to: customTo});
          }
        }}
        onToggleExcludeInternal={(next) => setExcludeInternal(next)}
        onToggleCompare={(next) => setCompareEnabled(next)}
        onRefresh={() => void loadAnalytics({forceRefresh: true})}
      />
    </div>
  );
};
