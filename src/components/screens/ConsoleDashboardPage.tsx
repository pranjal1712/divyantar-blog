import React, {useCallback, useEffect, useState} from 'react';
import type {User} from 'firebase/auth';
import {api} from '../../lib/api';
import type {DashboardDailyPoint, DashboardResponse, DashboardWindowMetrics} from '../../types/console';
import type {ReportFeedbackSection} from '../../types/pack';
import {ConsoleLayout} from '../console/ConsoleLayout';
import {OwnerAnalyticsDashboard} from '../console/OwnerAnalyticsDashboard';

type WindowTab = 'today' | 'last7Days';

const SECTION_LABELS: Record<ReportFeedbackSection, string> = {
  chart_in_brief: 'Your chart in brief',
  what_is_happening: '1 · What is happening',
  option_1: 'Option 1',
  option_2: 'Option 2',
  option_3: 'Option 3',
  seven_day_plan: '7-day plan',
};

interface BarChartProps {
  title: string;
  points: DashboardDailyPoint[];
  accessor: (p: DashboardDailyPoint) => number;
  barColor?: string;
}

const MiniBarChart: React.FC<BarChartProps> = ({
  title,
  points,
  accessor,
  barColor = '#B47B34',
}) => {
  const values = points.map(accessor);
  const maxVal = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);

  return (
    <div className="bg-white border border-[#E5DCCB] rounded-2xl p-4">
      <div className="flex items-baseline justify-between mb-3">
        <h3 className="text-xs font-semibold text-[#4E463D]">{title}</h3>
        <span className="text-xs font-semibold tabular-nums text-[#7A5119]">7d total: {total}</span>
      </div>
      <div className="grid grid-cols-7 gap-2 items-end h-28 pt-2">
        {points.map((pt) => {
          const val = accessor(pt);
          const heightPct = val === 0 ? 4 : Math.max(12, Math.round((val / maxVal) * 100));
          return (
            <div key={pt.dateIst} className="flex flex-col items-center gap-1 h-full justify-end">
              <span className="text-[10px] font-medium tabular-nums text-[#5A5248]">{val}</span>
              <div className="w-full flex items-end justify-center h-16">
                <div
                  className="w-full max-w-[26px] rounded-t-md transition-all"
                  style={{
                    height: `${heightPct}%`,
                    backgroundColor: val === 0 ? '#EAE2D3' : barColor,
                  }}
                />
              </div>
              <span className="text-[10px] text-[#5C5348] truncate max-w-full">{pt.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface MetricCardProps {
  label: string;
  value: string | number;
  sub?: string;
}

const MetricCard: React.FC<MetricCardProps> = ({label, value, sub}) => (
  <div className="bg-white border border-[#E5DCCB] rounded-2xl p-4">
    <p className="text-xs font-medium text-[#5C5348]">{label}</p>
    <p className="text-2xl font-semibold tabular-nums text-[#1B1917] mt-1">{value}</p>
    {sub && <p className="text-[11px] text-[#6B6258] mt-1">{sub}</p>}
  </div>
);

const DashboardInner: React.FC<{user: User | null}> = ({user}) => {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [windowTab, setWindowTab] = useState<WindowTab>('last7Days');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const idToken = user ? await user.getIdToken() : null;
      const res = await api.consoleGetDashboard(idToken);
      setData(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="p-8 text-center text-sm text-[#6B6258] bg-white rounded-2xl border border-[#E5DCCB]">
        Loading IST dashboard metrics…
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
        {errorMsg}
      </div>
    );
  }

  if (!data) return null;

  const w: DashboardWindowMetrics = windowTab === 'today' ? data.today : data.last7Days;
  const fitTotal = w.fitYes + w.fitNotQuite;
  const fitYesPct = fitTotal > 0 ? Math.round((w.fitYes / fitTotal) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Window switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-[#EAE2D3] p-1">
          <button
            type="button"
            onClick={() => setWindowTab('today')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              windowTab === 'today'
                ? 'bg-[#1B1917] text-white'
                : 'text-[#5A5248] hover:text-[#1B1917]'
            }`}
          >
            Today (IST · {data.todayIst})
          </button>
          <button
            type="button"
            onClick={() => setWindowTab('last7Days')}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              windowTab === 'last7Days'
                ? 'bg-[#1B1917] text-white'
                : 'text-[#5A5248] hover:text-[#1B1917]'
            }`}
          >
            Last 7 days (IST)
          </button>
        </div>

        <button
          type="button"
          onClick={() => void load()}
          className="px-3 py-1.5 rounded-lg border border-[#DDD3C1] bg-white text-xs font-medium hover:bg-[#FAF6F0]"
        >
          Refresh
        </button>
      </div>

      {/* Cohort summary (beta-1) */}
      {data.cohortSummary && (
        <section className="bg-white border border-[#E5DCCB] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                Cohort summary · {data.cohortSummary.cohort}
              </p>
              <p className="text-sm font-semibold text-[#1B1917] mt-0.5">
                Live tester funnel, accuracy per section, top questions, and language split
              </p>
            </div>
            <a
              href="/console/testers"
              className="px-3 py-1.5 rounded-lg border border-[#DDD3C1] bg-[#FAF6F0] hover:bg-[#EFE8DA] text-xs font-medium text-[#1B1917]"
            >
              Open Beta testers &amp; CSV exports →
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3.5">
              <p className="text-[11px] font-medium text-[#5C5348]">Testers signed up</p>
              <p className="text-2xl font-semibold tabular-nums text-[#1B1917] mt-1">
                {data.cohortSummary.testersSignedUp}
              </p>
            </div>
            <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3.5">
              <p className="text-[11px] font-medium text-[#5C5348]">Completed onboarding</p>
              <p className="text-2xl font-semibold tabular-nums text-[#1B1917] mt-1">
                {data.cohortSummary.onboardingCompletedPct}%
              </p>
              <p className="text-[11px] text-[#6B6258] mt-0.5 tabular-nums">
                {data.cohortSummary.onboardingCompletedCount} of {data.cohortSummary.testersSignedUp}
              </p>
            </div>
            <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3.5">
              <p className="text-[11px] font-medium text-[#5C5348]">Filled deeper intake</p>
              <p className="text-2xl font-semibold tabular-nums text-[#1B1917] mt-1">
                {data.cohortSummary.intakeFilledPct}%
              </p>
              <p className="text-[11px] text-[#6B6258] mt-0.5 tabular-nums">
                {data.cohortSummary.intakeFilledCount} of {data.cohortSummary.testersSignedUp}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* % Accurate per section */}
            <div className="rounded-xl border border-[#EFE8DA] p-3.5">
              <p className="text-xs font-semibold text-[#4E463D] mb-2">
                % Accurate per report section
              </p>
              <div className="space-y-1.5">
                {data.cohortSummary.sectionAccuracy.map((sec) => (
                  <div key={sec.section} className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#3F3932] truncate">
                      {SECTION_LABELS[sec.section] ?? sec.label}
                    </span>
                    <span className="tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                      {sec.total > 0 ? `${sec.accuratePct}% (${sec.accurate}/${sec.total})` : '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Top 5 questions asked */}
            <div className="rounded-xl border border-[#EFE8DA] p-3.5">
              <p className="text-xs font-semibold text-[#4E463D] mb-2">Top 5 questions asked</p>
              {data.cohortSummary.topQuestions.length > 0 ? (
                <ol className="space-y-1.5 text-xs">
                  {data.cohortSummary.topQuestions.map((q, idx) => (
                    <li key={`${q.question}-${idx}`} className="flex items-start justify-between gap-2">
                      <span className="text-[#3F3932] line-clamp-2">
                        {idx + 1}. {q.question}
                      </span>
                      <span className="tabular-nums font-semibold text-[#7A5119] shrink-0">
                        {q.count}×
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-[#5C5348]">No Ask questions from beta-1 testers yet.</p>
              )}
            </div>

            {/* Language split */}
            <div className="rounded-xl border border-[#EFE8DA] p-3.5">
              <p className="text-xs font-semibold text-[#4E463D] mb-2">Language split</p>
              <div className="space-y-2.5">
                {data.cohortSummary.languageSplit.map((item) => (
                  <div key={item.language} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#3F3932] font-medium">{item.label}</span>
                      <span className="tabular-nums text-[#5A5248] font-semibold">
                        {item.count} ({item.pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#EFE8DA] overflow-hidden">
                      <div
                        className="h-full bg-[#B47B34] rounded-full"
                        style={{width: `${item.pct}%`}}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* AI Cost & Cap Summary */}
      {data.aiCost && (
        <section className="bg-white border border-[#E5DCCB] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                AI Cost &amp; Daily Cap ({data.aiCost.dateIst} IST)
              </p>
              <p className="text-sm font-semibold text-[#1B1917] mt-0.5">
                Estimated INR spend across Claude &amp; Gemini using editable <code className="text-xs bg-[#FAF6F0] px-1.5 py-0.5 rounded">ai_pricing</code> rates
              </p>
            </div>
            <div className="flex items-center gap-2">
              <a
                href="/admin/content"
                className="px-3 py-1.5 rounded-lg border border-[#DDD3C1] bg-white hover:bg-[#FAF6F0] text-xs font-medium text-[#1B1917]"
              >
                Edit AI pricing
              </a>
              <a
                href="/console/insights"
                className="px-3 py-1.5 rounded-lg border border-[#DDD3C1] bg-[#FAF6F0] hover:bg-[#EFE8DA] text-xs font-medium text-[#1B1917]"
              >
                Full Insights →
              </a>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3.5">
              <p className="text-[11px] font-medium text-[#5C5348]">AI cost today</p>
              <p className="text-2xl font-semibold tabular-nums text-[#1B1917] mt-1">
                ₹{data.aiCost.todayCostInr.toFixed(2)}
              </p>
              <p className="text-[11px] text-[#6B6258] mt-0.5 tabular-nums">
                {data.aiCost.todayCalls} / {data.aiCost.dailyCap} cap calls
              </p>
            </div>
            <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3.5">
              <p className="text-[11px] font-medium text-[#5C5348]">AI cost last 7 days</p>
              <p className="text-2xl font-semibold tabular-nums text-[#1B1917] mt-1">
                ₹{data.aiCost.last7DaysCostInr.toFixed(2)}
              </p>
              <p className="text-[11px] text-[#6B6258] mt-0.5 tabular-nums">
                {data.aiCost.last7DaysCalls} model calls
              </p>
            </div>
            <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3.5">
              <p className="text-[11px] font-medium text-[#5C5348]">AI cost per tester</p>
              <p className="text-2xl font-semibold tabular-nums text-[#1B1917] mt-1">
                ₹{data.aiCost.costPerTesterInr.toFixed(2)}
              </p>
              <p className="text-[11px] text-[#6B6258] mt-0.5 tabular-nums">
                ₹{data.aiCost.costPerActiveDayInr.toFixed(2)} / active day
              </p>
            </div>
            <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3.5">
              <p className="text-[11px] font-medium text-[#5C5348]">Daily cap remaining</p>
              <p className="text-2xl font-semibold tabular-nums text-[#1B1917] mt-1">
                {data.aiCost.remainingToday}
              </p>
              <div className="h-1.5 rounded-full bg-[#EFE8DA] overflow-hidden mt-1.5">
                <div
                  className="h-full bg-[#B47B34] rounded-full"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((data.aiCost.todayCalls / Math.max(1, data.aiCost.dailyCap)) * 100)
                    )}%`,
                  }}
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Core Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <MetricCard
          label="Signups"
          value={w.signups}
          sub={`${w.onboardingCompleted} onboarded (${w.onboardingCompletionPct}%)`}
        />
        <MetricCard label="Free summaries" value={w.freeSummaries} sub="Validated summaries created" />
        <MetricCard
          label="Daily notes opened"
          value={w.dailyNotesOpened}
          sub={`Avg active streak: ${w.avgStreak}d`}
        />
        <MetricCard
          label="Ask questions"
          value={w.asksTotal}
          sub={`${w.asksRedirected} redirected (${w.asksRedirectedPct}%)`}
        />

        <MetricCard
          label="Test unlocks"
          value={w.testUnlocksTotal}
          sub={`Pack ${w.testUnlocksByProduct.clarity_pack} · Pack+Call ${w.testUnlocksByProduct.clarity_pack_call} · Call ${w.testUnlocksByProduct.guide_call}`}
        />
        <MetricCard
          label="Packs in review / released"
          value={`${w.packsInReview} / ${w.packsReleased}`}
          sub={
            w.medianReviewTimeMinutes !== null
              ? `Median review: ${w.medianReviewTimeMinutes} min`
              : 'Median review: —'
          }
        />
        <MetricCard
          label="Guide calls"
          value={`${w.callsRequested} req · ${w.callsScheduled} sch · ${w.callsCompleted} done`}
          sub="Requested / Scheduled / Completed"
        />
        <MetricCard
          label="Reminders channel"
          value="Web Push + In-app"
          sub="Quiet hours 9 PM – 8 AM IST"
        />
      </div>

      {/* Does this fit? */}
      <div className="bg-white border border-[#E5DCCB] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#5C5348]">
            “Does this fit your life?” feedback
          </p>
          <p className="text-lg font-semibold text-[#1B1917] mt-1 tabular-nums">
            {w.fitYes} Yes vs {w.fitNotQuite} Not quite
            {fitTotal > 0 ? ` (${fitYesPct}% positive)` : ''}
          </p>
        </div>
        <div className="w-60 h-3 rounded-full bg-[#EFE8DA] overflow-hidden flex">
          {fitTotal > 0 && (
            <>
              <div
                className="h-full bg-emerald-600"
                style={{width: `${(w.fitYes / fitTotal) * 100}%`}}
              />
              <div
                className="h-full bg-amber-500"
                style={{width: `${(w.fitNotQuite / fitTotal) * 100}%`}}
              />
            </>
          )}
        </div>
      </div>

      {/* Reality testing — Report section ratings */}
      <div className="bg-white border border-[#E5DCCB] rounded-2xl p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#5C5348]">
              Reality testing — “Does this match your real life?”
            </p>
            <p className="text-sm font-semibold text-[#1B1917] mt-0.5 tabular-nums">
              {w.reportFeedbackTotal} section rating{w.reportFeedbackTotal === 1 ? '' : 's'} in window
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#EFE8DA] text-[#5C5348]">
              <tr>
                <th className="py-2 pr-3 font-semibold">Report section</th>
                <th className="py-2 px-3 font-semibold text-right text-emerald-700">Accurate</th>
                <th className="py-2 px-3 font-semibold text-right text-amber-700">Partly</th>
                <th className="py-2 px-3 font-semibold text-right text-rose-700">Not really</th>
                <th className="py-2 pl-3 font-semibold text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F4EFE6]">
              {w.reportFeedbackBySection.map((row) => (
                <tr key={row.section}>
                  <td className="py-2 pr-3 font-medium text-[#1B1917]">
                    {SECTION_LABELS[row.section] ?? row.section}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-emerald-700 font-semibold">
                    {row.accurate}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-amber-700 font-semibold">
                    {row.partly}
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums text-rose-700 font-semibold">
                    {row.notReally}
                  </td>
                  <td className="py-2 pl-3 text-right tabular-nums font-semibold text-[#1B1917]">
                    {row.total}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Top clicked suggested Ask chips */}
      <div className="bg-white border border-[#E5DCCB] rounded-2xl p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#5C5348]">
              Ask Bank — Top clicked suggested chips
            </p>
            <p className="text-sm font-semibold text-[#1B1917] mt-0.5 tabular-nums">
              {w.askChipClicksTotal ?? 0} chip click{(w.askChipClicksTotal ?? 0) === 1 ? '' : 's'} in window
            </p>
          </div>
        </div>
        {w.topAskChips && w.topAskChips.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#EFE8DA] text-[#5C5348]">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Suggested question</th>
                  <th className="py-2 px-3 font-semibold">Topic</th>
                  <th className="py-2 pl-3 font-semibold text-right">Clicks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4EFE6]">
                {w.topAskChips.map((chip) => (
                  <tr key={chip.chipId}>
                    <td className="py-2 pr-3 font-medium text-[#1B1917]">{chip.chipText}</td>
                    <td className="py-2 px-3 text-[#6B6258]">{chip.topic}</td>
                    <td className="py-2 pl-3 text-right tabular-nums font-semibold text-[#7A5119]">
                      {chip.clicks}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-[#5C5348]">No suggested chip clicks recorded in this window yet.</p>
        )}
      </div>

      {/* 7-Day IST Bar Charts */}
      <section>
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#5C5348] mb-3">
          Last 7 days (IST daily trend)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <MiniBarChart
            title="Daily notes opened"
            points={data.dailySeries}
            accessor={(p) => p.dailyNotes}
            barColor="#B47B34"
          />
          <MiniBarChart
            title="Ask Divyantar questions"
            points={data.dailySeries}
            accessor={(p) => p.asks}
            barColor="#1B1917"
          />
          <MiniBarChart
            title="Free summaries"
            points={data.dailySeries}
            accessor={(p) => p.summaries}
            barColor="#6E5A3E"
          />
          <MiniBarChart
            title="Test unlocks"
            points={data.dailySeries}
            accessor={(p) => p.testUnlocks}
            barColor="#2F7A57"
          />
        </div>
      </section>
    </div>
  );
};

export const ConsoleDashboardPage: React.FC = () => {
  const [viewMode, setViewMode] = useState<'analytics' | 'ops'>('analytics');

  return (
    <ConsoleLayout
      activeNav="dashboard"
      title="Dashboard"
      subtitle="Growth, revenue, conversion funnel, acquisition sources, and IST operational metrics."
    >
      {({user, isOwnerOrAdmin, getIdToken}) =>
        isOwnerOrAdmin ? (
          <div className="space-y-4">
            <div className="inline-flex rounded-lg bg-[#EAE2D3] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('analytics')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  viewMode === 'analytics'
                    ? 'bg-[#1B1917] text-white'
                    : 'text-[#5A5248] hover:text-[#1B1917]'
                }`}
              >
                Analytics Dashboard
              </button>
              <button
                type="button"
                onClick={() => setViewMode('ops')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  viewMode === 'ops'
                    ? 'bg-[#1B1917] text-white'
                    : 'text-[#5A5248] hover:text-[#1B1917]'
                }`}
              >
                Beta-1 Ops Metrics
              </button>
            </div>
            {viewMode === 'analytics' ? (
              <OwnerAnalyticsDashboard getIdToken={getIdToken} />
            ) : (
              <DashboardInner user={user} />
            )}
          </div>
        ) : (
          <DashboardInner user={user} />
        )
      }
    </ConsoleLayout>
  );
};
