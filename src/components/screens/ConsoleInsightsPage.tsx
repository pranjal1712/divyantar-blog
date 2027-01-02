import React, {useCallback, useEffect, useState} from 'react';
import type {User} from 'firebase/auth';
import {api} from '../../lib/api';
import type {
  InsightSummaryReportRecord,
  RealityScoreBucket,
  TestingInsightsFilters,
  TestingInsightsResponse,
} from '../../types/insights';
import type {V2MeasuresAdminSummary} from '../../types/rooms';
import {ConsoleLayout} from '../console/ConsoleLayout';

const DEFAULT_FILTERS: TestingInsightsFilters = {
  situation: 'all',
  pillar: 'all',
  level: 'all',
  cohort: 'all',
  ageBand: 'all',
  language: 'all',
  birthTimeConfidence: 'all',
  risingSign: 'all',
  currentLifePeriod: 'all',
};

const RealityBar: React.FC<{label: string; bucket: RealityScoreBucket}> = ({label, bucket}) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="font-medium text-[#1B1917] truncate">{label}</span>
      <span className="tabular-nums text-[#5A5248] whitespace-nowrap">
        Score <b className="text-[#1B1917]">{bucket.realityScorePct}%</b> · {bucket.accuratePct}% Acc /{' '}
        {bucket.partlyPct}% Part / {bucket.notReallyPct}% Off ({bucket.total})
      </span>
    </div>
    <div className="h-2.5 rounded-full bg-[#EFE8DA] overflow-hidden flex">
      {bucket.total > 0 && (
        <>
          <div className="bg-emerald-600 h-full" style={{width: `${bucket.accuratePct}%`}} />
          <div className="bg-amber-500 h-full" style={{width: `${bucket.partlyPct}%`}} />
          <div className="bg-rose-500 h-full" style={{width: `${bucket.notReallyPct}%`}} />
        </>
      )}
    </div>
  </div>
);

const InsightsInner: React.FC<{user: User | null}> = ({user}) => {
  const [filters, setFilters] = useState<TestingInsightsFilters>(DEFAULT_FILTERS);
  const [data, setData] = useState<TestingInsightsResponse | null>(null);
  const [reports, setReports] = useState<InsightSummaryReportRecord[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [summarising, setSummarising] = useState(false);
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [v2Measures, setV2Measures] = useState<V2MeasuresAdminSummary | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const idToken = user ? await user.getIdToken() : null;
      const [insightsRes, reportsRes, measuresRes] = await Promise.all([
        api.consoleGetInsights(filters, idToken),
        api.consoleListInsightReports(idToken).catch(() => ({reports: []})),
        api.consoleGetV2Measures(idToken).catch(() => null),
      ]);
      setData(insightsRes);
      setReports(reportsRes.reports);
      if (measuresRes?.summary) {
        setV2Measures(measuresRes.summary);
      }
      if (!selectedReportId && reportsRes.reports.length > 0) {
        setSelectedReportId(reportsRes.reports[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load testing insights.');
    } finally {
      setLoading(false);
    }
  }, [filters, user, selectedReportId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSummarise = async () => {
    setSummarising(true);
    setSummaryError(null);
    try {
      const idToken = user ? await user.getIdToken() : null;
      const res = await api.consoleSummariseInsights(filters, idToken);
      setReports((prev) => [res.report, ...prev.filter((r) => r.id !== res.report.id)]);
      setSelectedReportId(res.report.id);
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Unable to summarise feedback right now.');
    } finally {
      setSummarising(false);
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    setExporting(format);
    try {
      const idToken = user ? await user.getIdToken() : null;
      await api.consoleDownloadTestingReport(filters, format, idToken);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(null);
    }
  };

  const activeReport =
    reports.find((r) => r.id === selectedReportId) ??
    reports[0] ??
    data?.latestSummaryReport ??
    null;

  const aiHealth = data?.aiHealth ?? data?.cost?.aiHealth ?? null;

  return (
    <div className="space-y-6">
      {/* Product v2 Measures (Admin-only summary) */}
      {v2Measures && (
        <section
          data-testid="console-v2-measures-card"
          className="rounded-2xl border border-[#E2DBD4] bg-white p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#151D45]">
              Product v2 Measures (Rooms &amp; Open Loops)
            </h2>
            <span className="text-[11px] text-[#4F5670]">Admin-only · Live counters</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="rounded-xl bg-[#F8F5F3] border border-[#E2DBD4] p-3">
              <div className="text-[#4F5670]">Loops created / settled</div>
              <div className="text-lg font-bold text-[#151D45] tabular-nums mt-0.5">
                {v2Measures.loopsCreated} / {v2Measures.loopsSettled}
              </div>
            </div>
            <div className="rounded-xl bg-[#F8F5F3] border border-[#E2DBD4] p-3">
              <div className="text-[#4F5670]">Decisions / check-ins</div>
              <div className="text-lg font-bold text-[#151D45] tabular-nums mt-0.5">
                {v2Measures.decisionsLogged} / {v2Measures.decisionCheckIns}
              </div>
            </div>
            <div className="rounded-xl bg-[#F8F5F3] border border-[#E2DBD4] p-3">
              <div className="text-[#4F5670]">7-day room return</div>
              <div className="text-lg font-bold text-[#151D45] tabular-nums mt-0.5">
                {v2Measures.returnedWithin7DaysUsers} / {v2Measures.firstRoomUsers}
              </div>
            </div>
            <div className="rounded-xl bg-[#F8F5F3] border border-[#E2DBD4] p-3">
              <div className="text-[#4F5670]">Tool opens</div>
              <div className="text-lg font-bold text-[#151D45] tabular-nums mt-0.5">
                {Object.values(v2Measures.toolOpensByKey).reduce((a, b) => a + b, 0)}
              </div>
            </div>
          </div>
          {Object.keys(v2Measures.toolOpensByKey).length > 0 && (
            <div className="flex flex-wrap gap-1.5 text-[11px] text-[#151D45]">
              {Object.entries(v2Measures.toolOpensByKey).map(([k, count]) => (
                <span
                  key={k}
                  className="px-2 py-0.5 rounded-full bg-[#F2EDE9] border border-[#E2DBD4] tabular-nums"
                >
                  {k}: <b>{count}</b>
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {/* AI Health Banner */}
      {aiHealth && (
        <section
          data-testid="ai-health-banner"
          className={`rounded-2xl border p-4 space-y-3 ${
            aiHealth.status === 'unavailable'
              ? 'bg-rose-50 border-rose-300 text-rose-950'
              : aiHealth.status === 'degraded'
                ? 'bg-amber-50 border-amber-300 text-amber-950'
                : 'bg-emerald-50 border-emerald-200 text-emerald-950'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider">AI health</span>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                  aiHealth.status === 'unavailable'
                    ? 'bg-rose-600 text-white'
                    : aiHealth.status === 'degraded'
                      ? 'bg-amber-600 text-white'
                      : 'bg-emerald-700 text-white'
                }`}
              >
                {aiHealth.status === 'unavailable'
                  ? 'Model unavailable'
                  : aiHealth.status === 'degraded'
                    ? 'Degraded'
                    : 'Healthy'}
              </span>
            </div>
            <span className="text-xs opacity-80">
              {aiHealth.lastErrorAt
                ? `Last error: ${new Date(aiHealth.lastErrorAt).toLocaleString('en-IN')}`
                : 'No recent model errors'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-white/80 border border-black/10 px-3 py-2">
              <p className="font-semibold text-[#1B1917]">
                Gemini · Astrology &amp; Timing ({aiHealth.providers.gemini.model})
              </p>
              <p className="text-[11px] text-[#5A5248] mt-0.5">
                Fast retry: {aiHealth.providers.gemini.fastModel} · Status:{' '}
                <strong className="capitalize">{aiHealth.providers.gemini.status}</strong>
                {aiHealth.providers.gemini.lastErrorAt
                  ? ` · Last error: ${new Date(aiHealth.providers.gemini.lastErrorAt).toLocaleString('en-IN')}`
                  : ''}
              </p>
            </div>
            <div className="rounded-xl bg-white/80 border border-black/10 px-3 py-2">
              <p className="font-semibold text-[#1B1917]">
                Claude · Practical Layer ({aiHealth.providers.claude.model})
              </p>
              <p className="text-[11px] text-[#5A5248] mt-0.5">
                Fast retry: {aiHealth.providers.claude.fastModel} · Status:{' '}
                <strong className="capitalize">{aiHealth.providers.claude.status}</strong>
                {aiHealth.providers.claude.lastErrorAt
                  ? ` · Last error: ${new Date(aiHealth.providers.claude.lastErrorAt).toLocaleString('en-IN')}`
                  : ''}
              </p>
            </div>
          </div>

          {aiHealth.recentAlerts.length > 0 && (
            <div className="space-y-1">
              {aiHealth.recentAlerts.slice(0, 3).map((alert, idx) => (
                <p
                  key={`${alert.timestamp}_${idx}`}
                  className="text-xs font-mono bg-white/85 border border-black/10 rounded-lg px-2.5 py-1.5 text-rose-900"
                >
                  {alert.alertLine}{' '}
                  <span className="text-[10px] text-[#6B6258] font-sans">
                    ({new Date(alert.timestamp).toLocaleString('en-IN')})
                  </span>
                </p>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Filter Bar + Export Controls */}
      <section className="bg-white border border-[#E5DCCB] rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
              Cohort Filters
            </p>
            <p className="text-xs text-[#6B6258] mt-0.5">
              Slice all 8 testing-phase metric groups by user &amp; chart attributes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFilters(DEFAULT_FILTERS)}
              className="px-3 py-1.5 rounded-lg border border-[#DDD3C1] bg-white hover:bg-[#FAF6F0] text-xs font-medium"
            >
              Reset filters
            </button>
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() => void handleExport('csv')}
              className="px-3 py-1.5 rounded-lg bg-[#1B1917] text-white hover:bg-[#332E29] text-xs font-medium disabled:opacity-60"
            >
              {exporting === 'csv' ? 'Preparing CSV…' : 'Download full testing report (CSV)'}
            </button>
            <button
              type="button"
              disabled={exporting !== null}
              onClick={() => void handleExport('json')}
              className="px-3 py-1.5 rounded-lg border border-[#1B1917] bg-white hover:bg-[#FAF6F0] text-[#1B1917] text-xs font-medium disabled:opacity-60"
            >
              {exporting === 'json' ? 'Preparing JSON…' : 'JSON bundle'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-8 gap-2.5">
          <label className="text-[11px] font-medium text-[#6B6258] flex flex-col gap-1">
            Life Area
            <select
              className="rounded-lg border border-[#DDD3C1] bg-[#FAF6F0] px-2.5 py-1.5 text-xs text-[#1B1917]"
              value={filters.pillar ?? 'all'}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  pillar: e.target.value as TestingInsightsFilters['pillar'],
                }))
              }
            >
              <option value="all">All areas</option>
              <option value="dharma">Career &amp; Work</option>
              <option value="artha">Money</option>
              <option value="kama">Love &amp; Family</option>
              <option value="moksha">Peace of Mind</option>
              <option value="swasthya">Health</option>
            </select>
          </label>

          <label className="text-[11px] font-medium text-[#6B6258] flex flex-col gap-1">
            Cohort
            <select
              className="rounded-lg border border-[#DDD3C1] bg-[#FAF6F0] px-2.5 py-1.5 text-xs text-[#1B1917]"
              value={filters.cohort ?? 'all'}
              onChange={(e) => setFilters((f) => ({...f, cohort: e.target.value}))}
            >
              <option value="all">All cohorts</option>
              {(data?.availableFilters.cohorts ?? []).map((coh) => (
                <option key={coh} value={coh}>
                  {coh}
                </option>
              ))}
            </select>
          </label>

          <label className="text-[11px] font-medium text-[#6B6258] flex flex-col gap-1">
            Situation
            <select
              className="rounded-lg border border-[#DDD3C1] bg-[#FAF6F0] px-2.5 py-1.5 text-xs text-[#1B1917]"
              value={filters.situation ?? 'all'}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  situation: e.target.value as TestingInsightsFilters['situation'],
                }))
              }
            >
              <option value="all">All situations</option>
              <option value="career">Career</option>
              <option value="love">Relationships</option>
              <option value="money">Money</option>
              <option value="family">Family</option>
              <option value="decision">Decision</option>
              <option value="stuck">Feeling stuck</option>
            </select>
          </label>

          <label className="text-[11px] font-medium text-[#6B6258] flex flex-col gap-1">
            Age band
            <select
              className="rounded-lg border border-[#DDD3C1] bg-[#FAF6F0] px-2.5 py-1.5 text-xs text-[#1B1917]"
              value={filters.ageBand ?? 'all'}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  ageBand: e.target.value as TestingInsightsFilters['ageBand'],
                }))
              }
            >
              <option value="all">All ages</option>
              <option value="18-24">18–24</option>
              <option value="25-34">25–34</option>
              <option value="35-44">35–44</option>
              <option value="45+">45+</option>
            </select>
          </label>

          <label className="text-[11px] font-medium text-[#6B6258] flex flex-col gap-1">
            Language
            <select
              className="rounded-lg border border-[#DDD3C1] bg-[#FAF6F0] px-2.5 py-1.5 text-xs text-[#1B1917]"
              value={filters.language ?? 'all'}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  language: e.target.value as TestingInsightsFilters['language'],
                }))
              }
            >
              <option value="all">All languages</option>
              <option value="en">English</option>
              <option value="hinglish">Hinglish</option>
              <option value="hi">Hindi</option>
            </select>
          </label>

          <label className="text-[11px] font-medium text-[#6B6258] flex flex-col gap-1">
            Birth time confidence
            <select
              className="rounded-lg border border-[#DDD3C1] bg-[#FAF6F0] px-2.5 py-1.5 text-xs text-[#1B1917]"
              value={filters.birthTimeConfidence ?? 'all'}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  birthTimeConfidence: e.target
                    .value as TestingInsightsFilters['birthTimeConfidence'],
                }))
              }
            >
              <option value="all">All confidences</option>
              <option value="exact">Exact</option>
              <option value="approximate">Approximate</option>
              <option value="unknown">Unknown</option>
            </select>
          </label>

          <label className="text-[11px] font-medium text-[#6B6258] flex flex-col gap-1">
            Rising sign
            <select
              className="rounded-lg border border-[#DDD3C1] bg-[#FAF6F0] px-2.5 py-1.5 text-xs text-[#1B1917]"
              value={filters.risingSign ?? 'all'}
              onChange={(e) => setFilters((f) => ({...f, risingSign: e.target.value}))}
            >
              <option value="all">All rising signs</option>
              {(data?.availableFilters.risingSigns ?? []).map((sign) => (
                <option key={sign} value={sign}>
                  {sign}
                </option>
              ))}
            </select>
          </label>

          <label className="text-[11px] font-medium text-[#6B6258] flex flex-col gap-1">
            Current life period
            <select
              className="rounded-lg border border-[#DDD3C1] bg-[#FAF6F0] px-2.5 py-1.5 text-xs text-[#1B1917]"
              value={filters.currentLifePeriod ?? 'all'}
              onChange={(e) => setFilters((f) => ({...f, currentLifePeriod: e.target.value}))}
            >
              <option value="all">All life periods</option>
              {(data?.availableFilters.currentLifePeriods ?? []).map((period) => (
                <option key={period} value={period}>
                  {period}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {loading && !data ? (
        <div className="p-8 text-center text-sm text-[#6B6258] bg-white rounded-2xl border border-[#E5DCCB]">
          Computing testing analytics…
        </div>
      ) : data ? (
        <>
          {/* 1. Funnel */}
          <section className="bg-white border border-[#E5DCCB] rounded-2xl p-5 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                  1 · Tester Funnel
                </p>
                <p className="text-sm font-semibold text-[#1B1917]">
                  {data.cohortCount} matching tester{data.cohortCount === 1 ? '' : 's'} in cohort slice
                </p>
              </div>
            </div>
            {data.firstReadingMetrics && (
              <div
                className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                data-testid="console-first-reading-metrics"
              >
                <div className="rounded-xl bg-[#FAF6F0] border border-[#E5DCCB] p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7A5119]">
                      Time to first reading
                    </p>
                    <p className="text-xs text-[#6B6258] mt-0.5">
                      Median from onboarding start to real First Reading shown
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="text-xl font-semibold text-[#1B1917]">
                      {data.firstReadingMetrics.medianTimeToFirstReadingSec !== null
                        ? `${data.firstReadingMetrics.medianTimeToFirstReadingSec}s`
                        : '—'}
                    </p>
                    <p className="text-[11px] text-[#6B6258]">
                      {data.firstReadingMetrics.avgTimeToFirstReadingSec !== null
                        ? `avg ${data.firstReadingMetrics.avgTimeToFirstReadingSec}s`
                        : `${data.firstReadingMetrics.firstReadingCount} readings`}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl bg-[#FAF6F0] border border-[#E5DCCB] p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#7A5119]">
                      First reading → first question
                    </p>
                    <p className="text-xs text-[#6B6258] mt-0.5">
                      Testers who saw First Reading and asked their first question
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="text-xl font-semibold text-emerald-700">
                      {data.firstReadingMetrics.firstReadingToFirstQuestionPct}%
                    </p>
                    <p className="text-[11px] text-[#6B6258]">
                      {data.firstReadingMetrics.firstReadingToFirstQuestionCount} /{' '}
                      {data.firstReadingMetrics.firstReadingCount}
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-5 gap-2.5">
              {data.funnel.map((step) => (
                <div
                  key={step.key}
                  className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3 flex flex-col justify-between"
                >
                  <span className="text-[11px] text-[#6B6258] leading-snug">{step.label}</span>
                  <div className="mt-2">
                    <span className="text-xl font-semibold tabular-nums text-[#1B1917]">
                      {step.count}
                    </span>
                    <span className="block text-[11px] font-semibold text-[#7A5119] tabular-nums">
                      {step.pctOfBase}%
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Homepage conversion funnel by day */}
            <div
              data-testid="console-homepage-funnel-card"
              className="rounded-xl bg-[#FAF6F0] border border-[#E5DCCB] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                    Homepage conversion funnel (by day · IST)
                  </p>
                  <p className="text-xs text-[#6B6258]">
                    Unique visitors moving from Hero → Input / Chip → Submit → Birth details → OTP → First answer
                  </p>
                </div>
                <span className="text-[11px] font-semibold text-[#6B6258] tabular-nums">
                  {(data.homepageFunnelByDay ?? []).length} day(s)
                </span>
              </div>

              {!data.homepageFunnelByDay || data.homepageFunnelByDay.length === 0 ? (
                <p className="text-xs text-[#6B6258]">
                  No homepage funnel events recorded yet. Events populate automatically as visitors interact with the landing hero.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="border-b border-[#E5DCCB] text-[11px] text-[#6B6258]">
                        <th className="py-2 pr-3 font-semibold">Date (IST)</th>
                        <th className="py-2 px-2 font-semibold text-right">Hero</th>
                        <th className="py-2 px-2 font-semibold text-right">Focus</th>
                        <th className="py-2 px-2 font-semibold text-right">Chip</th>
                        <th className="py-2 px-2 font-semibold text-right">Submit</th>
                        <th className="py-2 px-2 font-semibold text-right">Birth</th>
                        <th className="py-2 px-2 font-semibold text-right">OTP sent</th>
                        <th className="py-2 px-2 font-semibold text-right">OTP ok</th>
                        <th className="py-2 px-2 font-semibold text-right">1st answer</th>
                        <th className="py-2 pl-2 font-semibold text-right">Hero→Ans</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE8DA]">
                      {data.homepageFunnelByDay.map((row) => (
                        <tr key={row.dateIst} className="text-[#1B1917]">
                          <td className="py-2 pr-3 font-medium whitespace-nowrap">{row.dateIst}</td>
                          <td className="py-2 px-2 text-right">{row.hero_view}</td>
                          <td className="py-2 px-2 text-right">{row.hero_input_focus}</td>
                          <td className="py-2 px-2 text-right">{row.chip_tap}</td>
                          <td className="py-2 px-2 text-right">{row.hero_submit}</td>
                          <td className="py-2 px-2 text-right">{row.birth_details_done}</td>
                          <td className="py-2 px-2 text-right">{row.otp_sent}</td>
                          <td className="py-2 px-2 text-right">{row.otp_verified}</td>
                          <td className="py-2 px-2 text-right font-semibold text-emerald-700">
                            {row.first_answer_shown}
                          </td>
                          <td className="py-2 pl-2 text-right font-semibold text-[#7A5119]">
                            {row.heroToAnswerPct}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Monthly Attribution by Landing Page */}
            <div
              data-testid="console-landing-attribution-card"
              className="rounded-xl bg-[#FAF6F0] border border-[#E5DCCB] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                    Monthly attribution by landing page
                  </p>
                  <p className="text-xs text-[#6B6258]">
                    First-touch landing path (no query params) → visits, questions started, and first answers shown
                  </p>
                </div>
                <span className="text-[11px] font-semibold text-[#6B6258] tabular-nums">
                  {(data.landingAttributionByMonth ?? []).length} row(s)
                </span>
              </div>

              {!data.landingAttributionByMonth || data.landingAttributionByMonth.length === 0 ? (
                <p className="text-xs text-[#6B6258]">
                  No landing-page attribution events recorded yet. Counts populate automatically on first page view.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="border-b border-[#E5DCCB] text-[11px] text-[#6B6258]">
                        <th className="py-2 pr-3 font-semibold">Month</th>
                        <th className="py-2 px-2 font-semibold">Landing page</th>
                        <th className="py-2 px-2 font-semibold text-right">Visits</th>
                        <th className="py-2 px-2 font-semibold text-right">Questions started</th>
                        <th className="py-2 px-2 font-semibold text-right">First answers shown</th>
                        <th className="py-2 pl-2 font-semibold text-right">Top referrer</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE8DA]">
                      {data.landingAttributionByMonth.map((row) => (
                        <tr key={`${row.month}-${row.landingPath}`} className="text-[#1B1917]">
                          <td className="py-2 pr-3 font-medium whitespace-nowrap">{row.month}</td>
                          <td className="py-2 px-2 font-mono text-[11px] text-[#4A3B28]">
                            {row.landingPath}
                          </td>
                          <td className="py-2 px-2 text-right">{row.visits}</td>
                          <td className="py-2 px-2 text-right">{row.questionsStarted}</td>
                          <td className="py-2 px-2 text-right font-semibold text-emerald-700">
                            {row.firstAnswersShown}
                          </td>
                          <td className="py-2 pl-2 text-right text-[#6B6258]">
                            {row.topReferrer}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Conversion by utm_campaign */}
            <div
              data-testid="console-utm-campaign-card"
              className="rounded-xl bg-[#FAF6F0] border border-[#E5DCCB] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                    Conversion by utm_campaign
                  </p>
                  <p className="text-xs text-[#6B6258]">
                    First-touch campaign attribution → free starts, first answers, purchases, revenue, and free-to-paid %
                  </p>
                </div>
                <span className="text-[11px] font-semibold text-[#6B6258] tabular-nums">
                  {(data.conversionByUtmCampaign ?? []).length} campaign(s)
                </span>
              </div>

              {!data.conversionByUtmCampaign || data.conversionByUtmCampaign.length === 0 ? (
                <p className="text-xs text-[#6B6258]">
                  No utm_campaign traffic recorded yet. First-touch campaign tags populate automatically from ad links.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="border-b border-[#E5DCCB] text-[11px] text-[#6B6258]">
                        <th className="py-2 pr-3 font-semibold">Campaign</th>
                        <th className="py-2 px-2 font-semibold text-right">Free starts</th>
                        <th className="py-2 px-2 font-semibold text-right">First answers</th>
                        <th className="py-2 px-2 font-semibold text-right">Purchases</th>
                        <th className="py-2 px-2 font-semibold text-right">Revenue</th>
                        <th className="py-2 pl-2 font-semibold text-right">Free-to-paid %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE8DA]">
                      {data.conversionByUtmCampaign.map((row) => (
                        <tr key={row.utmCampaign} className="text-[#1B1917]">
                          <td className="py-2 pr-3 font-mono text-[11px] text-[#4A3B28]">
                            {row.utmCampaign}
                          </td>
                          <td className="py-2 px-2 text-right">{row.freeStarts}</td>
                          <td className="py-2 px-2 text-right">{row.firstAnswers}</td>
                          <td className="py-2 px-2 text-right font-semibold">{row.purchases}</td>
                          <td className="py-2 px-2 text-right font-semibold text-emerald-700">
                            ₹{row.revenueInr.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2 pl-2 text-right font-semibold text-[#7A5119]">
                            {row.freeToPaidPct}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          {/* 2. Accuracy & Reality Score */}
          <section className="bg-white border border-[#E5DCCB] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                  2 · Accuracy &amp; Reality Score
                </p>
                <p className="text-xs text-[#6B6258]">
                  Formula: Accurate = 1, Partly = 0.5, Not really = 0
                </p>
              </div>
              <div className="flex gap-3 text-xs tabular-nums">
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 font-semibold">
                  Report: {data.accuracy.overallReport.realityScorePct}%
                </span>
                <span className="px-2.5 py-1 rounded-full bg-[#FAF6F0] text-[#1B1917] font-semibold border border-[#E5DCCB]">
                  Ask: {data.accuracy.askAnswers.realityScorePct}%
                </span>
                <span className="px-2.5 py-1 rounded-full bg-[#FAF6F0] text-[#1B1917] font-semibold border border-[#E5DCCB]">
                  Daily note: {data.accuracy.dailyNotes.realityScorePct}%
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-[#4E463D]">Report sections</p>
                {data.accuracy.bySection.map((sec) => (
                  <RealityBar key={sec.section} label={sec.label} bucket={sec} />
                ))}
              </div>
              <div className="space-y-3">
                <p className="text-xs font-semibold text-[#4E463D]">Surfaces comparison</p>
                <RealityBar label="Overall Clarity Pack report" bucket={data.accuracy.overallReport} />
                <RealityBar label="Ask Divyantar answers" bucket={data.accuracy.askAnswers} />
                <RealityBar label="Daily notes" bucket={data.accuracy.dailyNotes} />
              </div>
            </div>
          </section>

          {/* 3. Usefulness & 4. Engagement */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="bg-white border border-[#E5DCCB] rounded-2xl p-5 space-y-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                3 · Usefulness
              </p>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3">
                  <p className="text-[11px] text-[#6B6258]">Ticked 1+ step</p>
                  <p className="text-xl font-semibold tabular-nums text-[#1B1917] mt-1">
                    {data.usefulness.tickedOnePlusPct}%
                  </p>
                  <p className="text-[11px] text-[#6B6258] tabular-nums">
                    {data.usefulness.tickedOnePlusCount} / {data.usefulness.packHoldersCount}
                  </p>
                </div>
                <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3">
                  <p className="text-[11px] text-[#6B6258]">Avg steps ticked</p>
                  <p className="text-xl font-semibold tabular-nums text-[#1B1917] mt-1">
                    {data.usefulness.avgStepsCompleted}
                  </p>
                  <p className="text-[11px] text-[#6B6258] tabular-nums">
                    {data.usefulness.totalStepsCompleted} total
                  </p>
                </div>
                <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3">
                  <p className="text-[11px] text-[#6B6258]">Would act: Yes</p>
                  <p className="text-xl font-semibold tabular-nums text-emerald-700 mt-1">
                    {data.usefulness.wouldAct.yesPct}%
                  </p>
                  <p className="text-[11px] text-[#6B6258] tabular-nums">
                    Y:{data.usefulness.wouldAct.yes} M:{data.usefulness.wouldAct.maybe} N:
                    {data.usefulness.wouldAct.no}
                  </p>
                </div>
              </div>
            </section>

            <section className="bg-white border border-[#E5DCCB] rounded-2xl p-5 space-y-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                4 · Engagement &amp; Retention
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3">
                  <p className="text-[11px] text-[#6B6258]">Asks / tester</p>
                  <p className="text-xl font-semibold tabular-nums text-[#1B1917] mt-1">
                    {data.engagement.asksPerTester}
                  </p>
                  <p className="text-[11px] text-[#6B6258] tabular-nums">
                    {data.engagement.totalAsks} total
                  </p>
                </div>
                <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3">
                  <p className="text-[11px] text-[#6B6258]">Chip vs Typed</p>
                  <p className="text-xl font-semibold tabular-nums text-[#1B1917] mt-1">
                    {data.engagement.chipVsTyped.chipPct}%
                  </p>
                  <p className="text-[11px] text-[#6B6258] tabular-nums">
                    {data.engagement.chipVsTyped.chip}c / {data.engagement.chipVsTyped.typed}t
                  </p>
                </div>
                <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3">
                  <p className="text-[11px] text-[#6B6258]">Daily note open</p>
                  <p className="text-xl font-semibold tabular-nums text-[#1B1917] mt-1">
                    {data.engagement.dailyNoteOpenRatePct}%
                  </p>
                  <p className="text-[11px] text-[#6B6258] tabular-nums">
                    {data.engagement.dailyNotesOpened} opened
                  </p>
                </div>
                <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3">
                  <p className="text-[11px] text-[#6B6258]">D1 / D3 / D7</p>
                  <p className="text-base font-semibold tabular-nums text-[#1B1917] mt-1">
                    {data.engagement.retention.d1Pct}% / {data.engagement.retention.d3Pct}% /{' '}
                    {data.engagement.retention.d7Pct}%
                  </p>
                  <p className="text-[11px] text-[#6B6258] tabular-nums">
                    Redirect: {data.engagement.redirectRatePct}%
                  </p>
                </div>
              </div>
            </section>
          </div>

          {/* Top Topics, Top 10 Questions, Language split, Life Area split */}
          <section className="grid grid-cols-1 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#E5DCCB] rounded-2xl p-4 space-y-2.5">
              <p className="text-xs font-semibold text-[#4E463D]">Focus area split</p>
              {(data.engagement.pillarSplit ?? []).length > 0 ? (
                (data.engagement.pillarSplit ?? []).map((p) => (
                  <div key={p.pillar} className="flex items-center justify-between text-xs">
                    <span className="text-[#1B1917]">{p.label}</span>
                    <span className="tabular-nums text-[#5A5248] font-semibold">
                      {p.count} ({p.pct}%)
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-xs text-[#5C5348]">No focus area data yet.</p>
              )}
            </div>
            <div className="bg-white border border-[#E5DCCB] rounded-2xl p-4 space-y-2.5">
              <p className="text-xs font-semibold text-[#4E463D]">Top Ask topics</p>
              {data.engagement.topTopics.length > 0 ? (
                data.engagement.topTopics.map((t) => (
                  <div key={t.topic} className="flex items-center justify-between text-xs">
                    <span className="text-[#1B1917] capitalize">{t.topic}</span>
                    <span className="tabular-nums text-[#5A5248] font-semibold">
                      {t.count} ({t.pct}%)
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-xs text-[#5C5348]">No Ask topics recorded yet.</p>
              )}
            </div>

            <div className="bg-white border border-[#E5DCCB] rounded-2xl p-4 space-y-2">
              <p className="text-xs font-semibold text-[#4E463D]">Top 10 questions asked</p>
              {data.engagement.topQuestions.length > 0 ? (
                <ol className="space-y-1.5 text-xs">
                  {data.engagement.topQuestions.map((q, idx) => (
                    <li key={`${q.question}-${idx}`} className="flex items-start justify-between gap-2">
                      <span className="text-[#3F3932]">
                        {idx + 1}. {q.question}
                      </span>
                      <span className="tabular-nums font-semibold text-[#7A5119] shrink-0">
                        {q.count}×
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-[#5C5348]">No questions yet in this slice.</p>
              )}
            </div>

            <div className="bg-white border border-[#E5DCCB] rounded-2xl p-4 space-y-2.5">
              <p className="text-xs font-semibold text-[#4E463D]">Language split</p>
              {data.engagement.languageSplit.map((lang) => (
                <div key={lang.language} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#1B1917]">{lang.label}</span>
                    <span className="tabular-nums text-[#5A5248] font-semibold">
                      {lang.count} ({lang.pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#EFE8DA] overflow-hidden">
                    <div
                      className="h-full bg-[#B47B34] rounded-full"
                      style={{width: `${lang.pct}%`}}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 4b. Push & Timing Accuracy */}
          {data.phase2Metrics && (
            <section className="bg-white border border-[#E5DCCB] rounded-2xl p-5 space-y-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                  Push Reminders &amp; Timing Track Record
                </p>
                <p className="text-xs text-[#6B6258] mt-0.5">
                  Push sent/open rates by reminder type and honest timing accuracy.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Push sent & open rate by type (excluding removed check-in nudges) */}
                <div className="rounded-xl border border-[#EFE8DA] bg-[#FAF6F0]/60 p-3.5 space-y-2">
                  <p className="text-xs font-semibold text-[#4E463D]">Push sent / open rate by type</p>
                  <div className="space-y-1.5 text-xs">
                    {data.phase2Metrics.pushByType
                      .filter(
                        (pt) =>
                          pt.type !== 'weekly_checkin_due' &&
                          pt.type !== 'weekly_checkin_overdue',
                      )
                      .map((pt) => (
                        <div key={pt.type} className="flex items-center justify-between gap-2">
                          <span className="text-[#1B1917] truncate">{pt.label}</span>
                          <span className="tabular-nums text-[#5A5248] whitespace-nowrap">
                            {pt.opened}/{pt.sent} (<b className="text-[#1B1917]">{pt.openRatePct}%</b>)
                          </span>
                        </div>
                      ))}
                  </div>
                </div>

                {/* Track record hit-rate */}
                <div className="rounded-xl border border-[#EFE8DA] bg-[#FAF6F0]/60 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-[#4E463D]">
                      Timing track record hit-rate
                    </p>
                    <span className="text-sm font-semibold tabular-nums text-[#1B1917]">
                      {data.phase2Metrics.trackRecordDistribution.overallHitRatePct !== null
                        ? `${data.phase2Metrics.trackRecordDistribution.overallHitRatePct}%`
                        : '—'}
                    </span>
                  </div>
                  {data.phase2Metrics.trackRecordDistribution.buckets.map((b) => (
                    <div key={b.label} className="flex items-center justify-between text-xs tabular-nums">
                      <span className="text-[#1B1917]">{b.label}</span>
                      <span className="text-[#5A5248]">
                        {b.count} users ({b.pct}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* 5. Trust & Decision Usefulness + 6. Quality & Safety + 7. Cost */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <section className="bg-white border border-[#E5DCCB] rounded-2xl p-5 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                5 · Trust &amp; Decision Usefulness (Exit Survey)
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3">
                  <p className="text-[11px] text-[#6B6258]">NPS score</p>
                  <p className="text-2xl font-semibold tabular-nums text-[#1B1917] mt-1">
                    {data.trustWtp.npsScore !== null ? data.trustWtp.npsScore : '—'}
                  </p>
                  <p className="text-[11px] text-[#6B6258] tabular-nums">
                    {data.trustWtp.responsesCount} response{data.trustWtp.responsesCount === 1 ? '' : 's'}
                    {data.trustWtp.avgNpsRating !== null ? ` · avg ${data.trustWtp.avgNpsRating}` : ''}
                  </p>
                </div>
                <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3">
                  <p className="text-[11px] text-[#6B6258]">Decision usefulness (1–5)</p>
                  <p className="text-2xl font-semibold tabular-nums text-emerald-700 mt-1">
                    {data.trustWtp.decisionUsefulness.avgRating !== null
                      ? `${data.trustWtp.decisionUsefulness.avgRating}/5`
                      : '—'}
                  </p>
                  <p className="text-[11px] text-[#6B6258] tabular-nums">
                    {data.trustWtp.decisionUsefulness.highPct}% rated 4–5 ({data.trustWtp.responsesCount} total)
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-[#6B6258]">
                Promoters: {data.trustWtp.promoters} · Passives: {data.trustWtp.passives} ·
                Detractors: {data.trustWtp.detractors}
              </p>
            </section>

            <section className="bg-white border border-[#E5DCCB] rounded-2xl p-5 space-y-2.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                6 · Quality &amp; Safety
              </p>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#5A5248]">Safety flags triggered</span>
                  <span className="font-semibold tabular-nums">{data.qualitySafety.safetyFlagsTotal}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A5248]">Generic-phrase blocks</span>
                  <span className="font-semibold tabular-nums">
                    {data.qualitySafety.genericPhraseBlocksTotal}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A5248]">Claude → Gemini fallback rate</span>
                  <span className="font-semibold tabular-nums">
                    {data.qualitySafety.claudeFallbackRatePct}% ({data.qualitySafety.claudeFallbackCount}/
                    {data.qualitySafety.claudeAttemptCount})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A5248]">Placeholder text rate</span>
                  <span className="font-semibold tabular-nums">
                    {data.qualitySafety.placeholderTextRatePct}% ({data.qualitySafety.placeholderTextCount})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A5248]">Guide edits saved</span>
                  <span className="font-semibold tabular-nums">{data.qualitySafety.guideEditsCount}</span>
                </div>
              </div>

              {/* Category-only Safety Gate trigger counter (zero question text or PII) */}
              <div
                data-testid="console-safety-triggers-card"
                className="pt-2.5 mt-2 border-t border-[#EFE8DA] space-y-1.5 text-xs"
              >
                <div className="flex justify-between items-baseline">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8A5F24]">
                    Safety gate triggers
                  </span>
                  <span className="font-semibold tabular-nums text-[#1B1917]">
                    {data.qualitySafety.safetyTriggers?.total ?? 0} total
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A5248]">Medical emergencies</span>
                  <span className="font-semibold tabular-nums text-rose-700">
                    {data.qualitySafety.safetyTriggers?.medical_emergency ?? 0}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A5248]">Self-harm / crisis</span>
                  <span className="font-semibold tabular-nums text-rose-700">
                    {data.qualitySafety.safetyTriggers?.self_harm ?? 0}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A5248]">Health disclaimers</span>
                  <span className="font-semibold tabular-nums">
                    {data.qualitySafety.safetyTriggers?.health_disclaimer ?? 0}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A5248]">Legal / financial disclaimers</span>
                  <span className="font-semibold tabular-nums">
                    {data.qualitySafety.safetyTriggers?.legal_financial_disclaimer ?? 0}
                  </span>
                </div>
              </div>
            </section>

            <section className="bg-white border border-[#E5DCCB] rounded-2xl p-5 space-y-2.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                7 · AI Cost Economics
              </p>
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#5A5248]">Today ({data.cost.dateIst})</span>
                  <span className="font-semibold tabular-nums">
                    ₹{data.cost.todayCostInr.toFixed(2)} ({data.cost.todayCalls}/{data.cost.dailyCap})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A5248]">Last 7 days</span>
                  <span className="font-semibold tabular-nums">
                    ₹{data.cost.last7DaysCostInr.toFixed(2)} ({data.cost.last7DaysCalls} calls)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A5248]">Cost per tester</span>
                  <span className="font-semibold tabular-nums">
                    ₹{data.cost.costPerTesterInr.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A5248]">Cost per active day</span>
                  <span className="font-semibold tabular-nums">
                    ₹{data.cost.costPerActiveDayInr.toFixed(2)} ({data.cost.activeDaysCount}d)
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#5A5248]">Total tracked spend</span>
                  <span className="font-semibold tabular-nums">
                    ₹{data.cost.totalCostInr.toFixed(2)} ({data.cost.totalCalls} calls)
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* 8. Comments & Gemini Flash-Lite Feedback Summary */}
          <section className="bg-white border border-[#E5DCCB] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                  8 · Anonymised Comments &amp; Theme Synthesis
                </p>
                <p className="text-xs text-[#6B6258] mt-0.5">
                  {data.commentsCount} anonymised tester comment{data.commentsCount === 1 ? '' : 's'} in
                  this slice. Zero names, phones, or birth data are ever sent to Gemini Flash-Lite.
                </p>
              </div>
              <button
                type="button"
                disabled={summarising}
                onClick={() => void handleSummarise()}
                className="px-4 py-2 rounded-xl bg-[#7A5119] hover:bg-[#5E3D12] text-white text-xs font-semibold disabled:opacity-60"
              >
                {summarising ? 'Summarising via Gemini Flash-Lite…' : 'Summarise feedback'}
              </button>
            </div>

            {summaryError && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                {summaryError}
              </div>
            )}

            {reports.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-[#6B6258]">Saved runs:</span>
                {reports.map((rep) => {
                  const active = activeReport?.id === rep.id;
                  const dt = new Date(rep.generatedAt).toLocaleString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: 'Asia/Kolkata',
                  });
                  return (
                    <button
                      key={rep.id}
                      type="button"
                      onClick={() => setSelectedReportId(rep.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                        active
                          ? 'bg-[#1B1917] text-white border-[#1B1917]'
                          : 'bg-[#FAF6F0] text-[#3F3932] border-[#E5DCCB] hover:border-[#B47B34]'
                      }`}
                    >
                      {dt} ({rep.sampleSize.commentsIncluded} notes)
                    </button>
                  );
                })}
              </div>
            )}

            {activeReport ? (
              <div className="space-y-4 pt-2 border-t border-[#EFE8DA]">
                <div className="rounded-xl bg-[#FAF6F0] border border-[#EFE8DA] p-3.5 text-xs text-[#1B1917]">
                  <div className="flex flex-wrap justify-between gap-2 text-[11px] text-[#786E62] mb-1">
                    <span>
                      Model: <b>{activeReport.model}</b> · Testers: {activeReport.sampleSize.testers} ·
                      Comments: {activeReport.sampleSize.commentsIncluded} · Surveys:{' '}
                      {activeReport.sampleSize.surveysIncluded}
                    </span>
                    <span>{new Date(activeReport.generatedAt).toLocaleString('en-IN', {timeZone: 'Asia/Kolkata'})} IST</span>
                  </div>
                  <p className="leading-relaxed">{activeReport.executiveNote}</p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 space-y-2.5">
                    <p className="text-xs font-semibold text-emerald-900">Top 5 Accurate Themes</p>
                    {activeReport.topAccurateThemes.length > 0 ? (
                      activeReport.topAccurateThemes.map((t, idx) => (
                        <div key={`acc-${idx}`} className="text-xs space-y-1">
                          <div className="flex justify-between gap-2 font-semibold text-[#1B1917]">
                            <span>{t.theme}</span>
                            <span className="tabular-nums text-emerald-800">{t.count}×</span>
                          </div>
                          {t.quotes.map((q, qi) => (
                            <p key={qi} className="text-[11px] text-[#5A5248] italic">
                              “{q}”
                            </p>
                          ))}
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-[#6B6258]">No themes yet.</p>
                    )}
                  </div>

                  <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3.5 space-y-2.5">
                    <p className="text-xs font-semibold text-rose-900">Top 5 Off / Generic Themes</p>
                    {activeReport.topOffThemes.length > 0 ? (
                      activeReport.topOffThemes.map((t, idx) => (
                        <div key={`off-${idx}`} className="text-xs space-y-1">
                          <div className="flex justify-between gap-2 font-semibold text-[#1B1917]">
                            <span>{t.theme}</span>
                            <span className="tabular-nums text-rose-800">{t.count}×</span>
                          </div>
                          {t.quotes.map((q, qi) => (
                            <p key={qi} className="text-[11px] text-[#5A5248] italic">
                              “{q}”
                            </p>
                          ))}
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-[#6B6258]">No off-target themes yet.</p>
                    )}
                  </div>

                  <div className="rounded-xl border border-[#E5DCCB] bg-[#FAF6F0]/70 p-3.5 space-y-2.5">
                    <p className="text-xs font-semibold text-[#1B1917]">Top Missing / Requests</p>
                    {activeReport.topRequests.length > 0 ? (
                      activeReport.topRequests.map((t, idx) => (
                        <div key={`req-${idx}`} className="text-xs space-y-1">
                          <div className="flex justify-between gap-2 font-semibold text-[#1B1917]">
                            <span>{t.theme}</span>
                            <span className="tabular-nums text-[#8A5F24]">{t.count}×</span>
                          </div>
                          {t.quotes.map((q, qi) => (
                            <p key={qi} className="text-[11px] text-[#5A5248] italic">
                              “{q}”
                            </p>
                          ))}
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-[#6B6258]">No feature requests yet.</p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#786E62]">
                Click “Summarise feedback” to generate and save a dated theme summary in{' '}
                <code>insightReports</code>.
              </p>
            )}
          </section>

          {/* 9. Phase 3 — Pricing Placement Test Panel */}
          {data.pricingTest && (
            <section
              className="bg-white border border-[#E5DCCB] rounded-2xl p-5 space-y-4"
              data-testid="console-pricing-test-panel"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#7A5119]">
                    Pricing test · Simulated placements (no real charge)
                  </p>
                  <p className="text-xs text-[#6B6258] mt-0.5">
                    View → simulated unlock conversion across placement, plan, A/B price variant, cohort, and pillar.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 text-xs tabular-nums">
                  <span className="px-2.5 py-1 rounded-lg bg-[#FAF6F0] border border-[#E5DCCB] text-[#1B1917]">
                    Views: <b>{data.pricingTest.totalViews}</b>
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
                    Unlocks: <b>{data.pricingTest.totalUnlockClicks}</b> ({data.pricingTest.overallConversionPct}%)
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#FAF6F0] border border-[#E5DCCB] text-[#5A5248]">
                    Dismissed: <b>{data.pricingTest.totalDismissals}</b>
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#FAF6F0] border border-[#E5DCCB] text-[#5A5248]">
                    Median decision:{' '}
                    <b>
                      {data.pricingTest.medianTimeToDecisionMs !== null
                        ? `${(data.pricingTest.medianTimeToDecisionMs / 1000).toFixed(1)}s`
                        : '—'}
                    </b>
                  </span>
                </div>
              </div>

              {data.pricingTest.totalViews === 0 && data.pricingTest.totalUnlockClicks === 0 ? (
                <p className="text-xs text-[#786E62]">
                  No pricing placement events recorded for this filter slice yet. Events appear automatically when testers encounter Ask &gt;3/day, Week 2+, Full detailed report, or Guide call placements.
                </p>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {(
                    [
                      ['By placement', data.pricingTest.byPlacement],
                      ['By plan', data.pricingTest.byPlan],
                      ['By price variant', data.pricingTest.byVariant],
                      ['By cohort', data.pricingTest.byCohort],
                      ['By pillar', data.pricingTest.byPillar],
                    ] as const
                  ).map(([heading, rows]) => (
                    <div
                      key={heading}
                      className="rounded-xl border border-[#EFE8DA] bg-[#FAF6F0]/60 p-3.5 space-y-2"
                    >
                      <p className="text-xs font-semibold text-[#1B1917]">{heading}</p>
                      {rows.length === 0 ? (
                        <p className="text-[11px] text-[#786E62]">No data yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {rows.map((r) => (
                            <div key={`${heading}-${r.key}`} className="space-y-1 text-xs">
                              <div className="flex justify-between gap-2">
                                <span className="font-medium text-[#1B1917] truncate">{r.label}</span>
                                <span className="tabular-nums text-[#5A5248] whitespace-nowrap">
                                  <b className="text-[#1B1917]">{r.conversionPct}%</b> ({r.unlockClicks}/{r.views}) ·{' '}
                                  {r.dismissals} dismissed
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-[#EFE8DA] overflow-hidden">
                                <div
                                  className="h-full bg-[#2E4A7D]"
                                  style={{width: `${Math.min(100, r.conversionPct)}%`}}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      ) : null}
    </div>
  );
};

export const ConsoleInsightsPage: React.FC = () => {
  return (
    <ConsoleLayout
      activeNav="insights"
      title="Testing Insights"
      subtitle="Cohort funnel, Time to first reading, Reality Scores, Pricing Test, safety, AI cost, and theme summaries."
    >
      {({user}) => <InsightsInner user={user} />}
    </ConsoleLayout>
  );
};
