import React, {useCallback, useEffect, useState} from 'react';
import {ConsoleSidebarShell, useConsoleAuth} from '../console/ConsoleLayout';
import {
  ASTRO_RULE_AREAS,
  type AreaGateState,
  type AstroRule,
  type AstroRuleArea,
  type AstroRulePolarity,
  type AstroRuleStatus,
  type AstroRuleSystem,
  type AstroRuleVersion,
  type RulesEvaluationResult,
  type WeeklySpotCheckSample,
} from '../../types/astroRules';

type StudioTab = 'exceptions' | 'all' | 'gates' | 'tester' | 'spotcheck';

interface StudioSummary {
  total: number;
  active: number;
  needsReview: number;
  off: number;
  astrologerAuthored: number;
  autoTuned: number;
  vedicCount: number;
  kpCount: number;
  cacheVersion: number;
}

interface QaChartOption {
  id: string;
  label: string;
  birthDate: string;
  birthTime?: string;
  placeName: string;
}

interface TestChartResponse {
  chart: {
    id: string;
    label: string;
    ascendant: string;
    moonSign: string;
    moonNakshatra: string;
    dasha: string;
    kpDasha: string | null;
  };
  evaluation: RulesEvaluationResult;
  draftConditionResult: {
    matched: boolean;
    evidence: string[];
    backtestFireRate: number;
  } | null;
}

export const ConsoleRulesStudioPage: React.FC = () => {
  const {authReady, canAccess, getIdToken} = useConsoleAuth();
  const [activeTab, setActiveTab] = useState<StudioTab>('exceptions');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [summary, setSummary] = useState<StudioSummary | null>(null);
  const [exceptionQueue, setExceptionQueue] = useState<AstroRule[]>([]);
  const [areaGates, setAreaGates] = useState<AreaGateState[]>([]);
  const [qaCharts, setQaCharts] = useState<QaChartOption[]>([]);

  // All rules filter state
  const [allRules, setAllRules] = useState<AstroRule[]>([]);
  const [filterSystem, setFilterSystem] = useState<string>('');
  const [filterArea, setFilterArea] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [filterSource, setFilterSource] = useState<string>('');
  const [searchText, setSearchText] = useState('');

  // Edit drawer + version history
  const [editingRule, setEditingRule] = useState<AstroRule | null>(null);
  const [editConditionJson, setEditConditionJson] = useState('');
  const [editHinglish, setEditHinglish] = useState('');
  const [editEn, setEditEn] = useState('');
  const [editPolarity, setEditPolarity] = useState<AstroRulePolarity>('positive');
  const [editWeight, setEditWeight] = useState<number>(3);
  const [editTimingHint, setEditTimingHint] = useState('');
  const [editClassicalBasis, setEditClassicalBasis] = useState('');
  const [editStatus, setEditStatus] = useState<AstroRuleStatus>('active');
  const [editChangeNote, setEditChangeNote] = useState('');
  const [editVersions, setEditVersions] = useState<AstroRuleVersion[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  // Test on qa_ chart state
  const [testChartId, setTestChartId] = useState('qa_chart_01');
  const [testArea, setTestArea] = useState<AstroRuleArea>('career');
  const [draftCondText, setDraftCondText] = useState('');
  const [testResult, setTestResult] = useState<TestChartResponse | null>(null);
  const [testingChart, setTestingChart] = useState(false);

  // Seed / Nightly eval busy flags
  const [seedSystem, setSeedSystem] = useState<AstroRuleSystem>('vedic');
  const [seedArea, setSeedArea] = useState<AstroRuleArea>('career');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Spot check state
  const [spotSamples, setSpotSamples] = useState<WeeklySpotCheckSample[]>([]);
  const [loadingSpot, setLoadingSpot] = useState(false);

  const authFetch = useCallback(
    async <T,>(url: string, init?: RequestInit): Promise<T> => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...((init?.headers as Record<string, string> | undefined) ?? {}),
      };
      const token = await getIdToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(url, {...init, headers});
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as {error?: string}).error || `Request failed (${res.status})`);
      }
      return data as T;
    },
    [getIdToken]
  );

  const loadStudio = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await authFetch<{
        summary: StudioSummary;
        exceptionQueue: AstroRule[];
        areaGates: AreaGateState[];
        qaCharts: QaChartOption[];
      }>('/api/rules/studio');
      setSummary(data.summary);
      setExceptionQueue(data.exceptionQueue);
      setAreaGates(data.areaGates);
      setQaCharts(data.qaCharts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load Rules Studio.');
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  const loadAllRules = useCallback(async () => {
    const params = new URLSearchParams();
    if (filterSystem) params.set('system', filterSystem);
    if (filterArea) params.set('area', filterArea);
    if (filterStatus) params.set('status', filterStatus);
    if (filterSource) params.set('source', filterSource);
    if (searchText.trim()) params.set('q', searchText.trim());
    try {
      const data = await authFetch<{rules: AstroRule[]}>(`/api/rules?${params.toString()}`);
      setAllRules(data.rules);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to filter rules.');
    }
  }, [authFetch, filterSystem, filterArea, filterStatus, filterSource, searchText]);

  const loadSpotCheck = useCallback(async () => {
    setLoadingSpot(true);
    try {
      const data = await authFetch<{samples: WeeklySpotCheckSample[]}>('/api/rules/spot-check');
      setSpotSamples(data.samples);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load spot-check sample.');
    } finally {
      setLoadingSpot(false);
    }
  }, [authFetch]);

  useEffect(() => {
    if (authReady && canAccess) {
      void loadStudio();
    }
  }, [authReady, canAccess, loadStudio]);

  // Deep-link support from Console Why tab: /console/rules?ruleId=<id>
  const [handledDeepLinkRuleId, setHandledDeepLinkRuleId] = useState<string | null>(null);
  useEffect(() => {
    if (!authReady || !canAccess || typeof window === 'undefined') return;
    const ruleIdParam = new URLSearchParams(window.location.search).get('ruleId')?.trim();
    if (!ruleIdParam || handledDeepLinkRuleId === ruleIdParam) return;
    setHandledDeepLinkRuleId(ruleIdParam);
    setSearchText(ruleIdParam);
    setActiveTab('all');
    void authFetch<{rules: AstroRule[]}>(`/api/rules?q=${encodeURIComponent(ruleIdParam)}`)
      .then((res) => {
        setAllRules(res.rules);
        const exact = res.rules.find((r) => r.id === ruleIdParam) ?? res.rules[0];
        if (exact) {
          void openEditor(exact);
        }
      })
      .catch(() => {});
  }, [authReady, canAccess, handledDeepLinkRuleId, authFetch]);

  useEffect(() => {
    if (authReady && canAccess && activeTab === 'all') {
      void loadAllRules();
    }
  }, [authReady, canAccess, activeTab, loadAllRules]);

  useEffect(() => {
    if (authReady && canAccess && activeTab === 'spotcheck') {
      void loadSpotCheck();
    }
  }, [authReady, canAccess, activeTab, loadSpotCheck]);

  const openEditor = async (rule: AstroRule) => {
    setEditingRule(rule);
    setEditConditionJson(JSON.stringify(rule.condition, null, 2));
    setEditHinglish(rule.effect.hinglish);
    setEditEn(rule.effect.en);
    setEditPolarity(rule.polarity);
    setEditWeight(rule.weight);
    setEditTimingHint(rule.timingHint);
    setEditClassicalBasis(rule.classicalBasis);
    setEditStatus(rule.status);
    setEditChangeNote('');
    setEditVersions([]);
    try {
      const res = await authFetch<{versions: AstroRuleVersion[]}>(
        `/api/rules/${encodeURIComponent(rule.id)}/versions`
      );
      setEditVersions(res.versions);
    } catch {
      // Ignore version fetch error
    }
  };

  const quickSetStatus = async (rule: AstroRule, status: AstroRuleStatus) => {
    setBusyAction(`status:${rule.id}`);
    setError(null);
    setStatusMessage(null);
    try {
      await authFetch(`/api/rules/${encodeURIComponent(rule.id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          status,
          changeNote: `Quick status update -> ${status}`,
        }),
      });
      setStatusMessage(`Rule "${rule.id}" updated to ${status} (astrologer priority applied).`);
      await loadStudio();
      if (activeTab === 'all') await loadAllRules();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update rule.');
    } finally {
      setBusyAction(null);
    }
  };

  const saveEditedRule = async () => {
    if (!editingRule) return;
    setSavingEdit(true);
    setError(null);
    setStatusMessage(null);
    try {
      const parsedCondition = JSON.parse(editConditionJson);
      await authFetch(`/api/rules/${encodeURIComponent(editingRule.id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          condition: parsedCondition,
          effect: {hinglish: editHinglish, en: editEn},
          polarity: editPolarity,
          weight: Number(editWeight),
          timingHint: editTimingHint,
          classicalBasis: editClassicalBasis,
          status: editStatus,
          changeNote: editChangeNote || 'Edited in Rules Studio',
        }),
      });
      setStatusMessage(`Saved "${editingRule.id}" (source=astrologer, cache invalidated).`);
      setEditingRule(null);
      await loadStudio();
      if (activeTab === 'all') await loadAllRules();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid rule JSON or save error.');
    } finally {
      setSavingEdit(false);
    }
  };

  const toggleGateMode = async (gate: AreaGateState, nextMode: 'shadow' | 'hybrid') => {
    setBusyAction(`gate:${gate.area}`);
    setError(null);
    try {
      await authFetch(`/api/rules/gates/${gate.area}`, {
        method: 'POST',
        body: JSON.stringify({mode: nextMode, manualOverride: true}),
      });
      setStatusMessage(`Area "${gate.area}" switched to ${nextMode} (admin override).`);
      await loadStudio();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update area mode.');
    } finally {
      setBusyAction(null);
    }
  };

  const triggerNightlyEval = async (area: AstroRuleArea) => {
    setBusyAction(`eval:${area}`);
    setError(null);
    try {
      const res = await authFetch<{report: {coverageRate: number; hybridWinOrTieRate: number; appliedMode: string}}>(
        `/api/rules/nightly-eval/${area}`,
        {method: 'POST'}
      );
      setStatusMessage(
        `Nightly eval for "${area}" complete: coverage ${Math.round(res.report.coverageRate * 100)}%, win+tie ${Math.round(res.report.hybridWinOrTieRate * 100)}% -> mode=${res.report.appliedMode}.`
      );
      await loadStudio();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nightly eval failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const triggerSeedJob = async () => {
    setBusyAction('seed');
    setError(null);
    try {
      const res = await authFetch<{result: {generated: number; activated: number; needsReview: number}}>(
        '/api/rules/seed',
        {
          method: 'POST',
          body: JSON.stringify({system: seedSystem, area: seedArea, count: 4}),
        }
      );
      setStatusMessage(
        `Seeding (${seedSystem}/${seedArea}) done: ${res.result.generated} generated, ${res.result.activated} active, ${res.result.needsReview} needs_review.`
      );
      await loadStudio();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Seeding failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const runTestOnQaChart = async () => {
    setTestingChart(true);
    setError(null);
    try {
      let draftCondition: unknown = undefined;
      if (draftCondText.trim()) {
        draftCondition = JSON.parse(draftCondText);
      }
      const res = await authFetch<TestChartResponse>('/api/rules/test-chart', {
        method: 'POST',
        body: JSON.stringify({chartId: testChartId, area: testArea, draftCondition}),
      });
      setTestResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chart evaluation failed.');
    } finally {
      setTestingChart(false);
    }
  };

  return (
    <ConsoleSidebarShell activeNav="rules">
      <div className="p-6 max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-700">
              Admin &amp; Astrologer Studio
            </p>
            <h1 className="text-2xl font-serif font-semibold text-stone-900 mt-1">
              Astro Rules Studio
            </h1>
            <p className="text-sm text-stone-600 mt-1">
              Review by exception only. Default view shows flagged, conflicted, or low-rated rules sorted by affected users.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadStudio()}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-stone-900 text-white hover:bg-stone-800"
          >
            Refresh
          </button>
        </div>

        {summary && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            <div className="bg-white border border-stone-200 rounded-xl p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-stone-600">Total rules</div>
              <div className="text-xl font-semibold text-stone-900 mt-0.5">{summary.total}</div>
              <div className="text-[11px] text-stone-600">{summary.vedicCount} Vedic · {summary.kpCount} KP</div>
            </div>
            <div className="bg-white border border-stone-200 rounded-xl p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-stone-600">Active</div>
              <div className="text-xl font-semibold text-emerald-700 mt-0.5">{summary.active}</div>
              <div className="text-[11px] text-stone-600">Cache v{summary.cacheVersion}</div>
            </div>
            <div className="bg-white border border-amber-200 rounded-xl p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-amber-700">Exception Queue</div>
              <div className="text-xl font-semibold text-amber-800 mt-0.5">{exceptionQueue.length}</div>
              <div className="text-[11px] text-stone-600">{summary.needsReview} needs_review</div>
            </div>
            <div className="bg-white border border-stone-200 rounded-xl p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-stone-600">Astrologer Owned</div>
              <div className="text-xl font-semibold text-indigo-700 mt-0.5">{summary.astrologerAuthored}</div>
              <div className="text-[11px] text-stone-600">Outranks auto rules</div>
            </div>
            <div className="bg-white border border-stone-200 rounded-xl p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-stone-600">Auto-tuned</div>
              <div className="text-xl font-semibold text-stone-800 mt-0.5">{summary.autoTuned}</div>
              <div className="text-[11px] text-stone-600">From user ratings</div>
            </div>
            <div className="bg-white border border-stone-200 rounded-xl p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-stone-600">Hybrid Areas</div>
              <div className="text-xl font-semibold text-stone-900 mt-0.5">
                {areaGates.filter((g) => g.mode === 'hybrid').length} / {areaGates.length}
              </div>
              <div className="text-[11px] text-stone-600">Default: shadow</div>
            </div>
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3 text-sm">
            {error}
          </div>
        )}
        {statusMessage && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-sm">
            {statusMessage}
          </div>
        )}

        {/* Navigation tabs */}
        <div className="flex flex-wrap gap-2 border-b border-stone-200 pb-2">
          {(
            [
              {id: 'exceptions', label: `Exception Queue (${exceptionQueue.length})`},
              {id: 'all', label: 'All Rules'},
              {id: 'gates', label: 'Shadow & Quality Gates'},
              {id: 'tester', label: 'Test on qa_ Chart'},
              {id: 'spotcheck', label: 'Weekly 10-Answer Spot Check'},
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === t.id
                  ? 'bg-stone-900 text-white'
                  : 'bg-white text-stone-700 border border-stone-200 hover:bg-stone-50'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* TAB 1: EXCEPTION QUEUE (DEFAULT) */}
        {activeTab === 'exceptions' && (
          <div className="space-y-3">
            {loading ? (
              <div className="text-sm text-stone-600 py-8 text-center">Loading exception queue…</div>
            ) : exceptionQueue.length === 0 ? (
              <div className="bg-white border border-stone-200 rounded-2xl p-8 text-center">
                <p className="text-base font-medium text-stone-900">Exception Queue is clear</p>
                <p className="text-sm text-stone-600 mt-1">
                  Zero rules currently need astrologer review, have conflicts, or fell below rating thresholds.
                </p>
              </div>
            ) : (
              exceptionQueue.map((rule) => (
                <div
                  key={rule.id}
                  className="bg-white border border-amber-200 rounded-xl p-4 flex flex-col md:flex-row md:items-start justify-between gap-4"
                >
                  <div className="space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-stone-900">{rule.id}</span>
                      <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-700 uppercase font-semibold">
                        {rule.system}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-700">
                        {rule.area}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                        {rule.status}
                      </span>
                      <span className="text-stone-600">
                        Affected users: <strong>{rule.affectedUsersCount ?? 0}</strong>
                      </span>
                      <span className="text-stone-600">Weight: {rule.weight}/5</span>
                    </div>
                    {rule.reviewReason && (
                      <p className="text-xs font-medium text-amber-800">{rule.reviewReason}</p>
                    )}
                    <p className="text-sm text-stone-800">{rule.effect.hinglish}</p>
                    <p className="text-xs text-stone-600">{rule.classicalBasis}</p>
                    <pre className="text-[11px] bg-stone-50 border border-stone-200 rounded-lg p-2 overflow-x-auto text-stone-700">
                      {JSON.stringify(rule.condition)}
                    </pre>
                  </div>
                  <div className="flex flex-row md:flex-col gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyAction === `status:${rule.id}`}
                      onClick={() => void quickSetStatus(rule, 'active')}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 text-white hover:bg-emerald-800"
                    >
                      Approve &amp; Activate
                    </button>
                    <button
                      type="button"
                      onClick={() => void openEditor(rule)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-stone-900 text-white hover:bg-stone-800"
                    >
                      Edit / Versions
                    </button>
                    <button
                      type="button"
                      disabled={busyAction === `status:${rule.id}`}
                      onClick={() => void quickSetStatus(rule, 'off')}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-stone-300 text-stone-700 hover:bg-stone-100"
                    >
                      Turn Off
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 2: ALL RULES SEARCH/FILTER */}
        {activeTab === 'all' && (
          <div className="space-y-4">
            <div className="bg-white border border-stone-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search id, text, classical basis…"
                className="px-3 py-2 border border-stone-300 rounded-lg text-xs"
              />
              <select
                value={filterSystem}
                onChange={(e) => setFilterSystem(e.target.value)}
                className="px-3 py-2 border border-stone-300 rounded-lg text-xs bg-white"
              >
                <option value="">All Systems</option>
                <option value="vedic">Vedic</option>
                <option value="kp">KP</option>
              </select>
              <select
                value={filterArea}
                onChange={(e) => setFilterArea(e.target.value)}
                className="px-3 py-2 border border-stone-300 rounded-lg text-xs bg-white"
              >
                <option value="">All Areas</option>
                {ASTRO_RULE_AREAS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="px-3 py-2 border border-stone-300 rounded-lg text-xs bg-white"
              >
                <option value="">All Statuses</option>
                <option value="active">active</option>
                <option value="needs_review">needs_review</option>
                <option value="candidate">candidate</option>
                <option value="off">off</option>
              </select>
              <select
                value={filterSource}
                onChange={(e) => setFilterSource(e.target.value)}
                className="px-3 py-2 border border-stone-300 rounded-lg text-xs bg-white"
              >
                <option value="">All Sources</option>
                <option value="astrologer">astrologer</option>
                <option value="gemini-seed">gemini-seed</option>
                <option value="auto-tuned">auto-tuned</option>
              </select>
            </div>

            <div className="text-xs text-stone-600">Showing {allRules.length} rules</div>

            <div className="bg-white border border-stone-200 rounded-xl divide-y divide-stone-100 max-h-[560px] overflow-y-auto">
              {allRules.slice(0, 120).map((rule) => (
                <div key={rule.id} className="p-3.5 flex items-start justify-between gap-4 hover:bg-stone-50">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-stone-900">{rule.id}</span>
                      <span className="px-1.5 py-0.5 rounded bg-stone-100 uppercase font-semibold text-[10px]">
                        {rule.system}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-stone-100 text-[10px]">{rule.area}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          rule.status === 'active'
                            ? 'bg-emerald-100 text-emerald-800'
                            : rule.status === 'needs_review'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-stone-200 text-stone-600'
                        }`}
                      >
                        {rule.status}
                      </span>
                      <span className="text-[11px] text-stone-600">
                        {rule.source} · w={rule.weight} · conf={rule.confidence} · v{rule.version}
                      </span>
                    </div>
                    <p className="text-xs text-stone-700 truncate">{rule.effect.hinglish}</p>
                    <p className="text-[11px] text-stone-600">{rule.classicalBasis}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openEditor(rule)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-stone-300 text-stone-800 hover:bg-stone-100 shrink-0"
                  >
                    Edit
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: SHADOW METRICS, QUALITY GATES & SEEDING */}
        {activeTab === 'gates' && (
          <div className="space-y-5">
            <div className="bg-white border border-stone-200 rounded-xl p-4 flex flex-wrap items-end gap-3">
              <div>
                <div className="text-xs font-semibold text-stone-800 mb-1">
                  Background Rule Seeding + Auto-Validation
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={seedSystem}
                    onChange={(e) => setSeedSystem(e.target.value as AstroRuleSystem)}
                    className="px-3 py-2 border border-stone-300 rounded-lg text-xs bg-white"
                  >
                    <option value="vedic">Vedic</option>
                    <option value="kp">KP</option>
                  </select>
                  <select
                    value={seedArea}
                    onChange={(e) => setSeedArea(e.target.value as AstroRuleArea)}
                    className="px-3 py-2 border border-stone-300 rounded-lg text-xs bg-white"
                  >
                    {ASTRO_RULE_AREAS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={busyAction === 'seed'}
                    onClick={() => void triggerSeedJob()}
                    className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-50"
                  >
                    {busyAction === 'seed' ? 'Seeding & Validating…' : 'Generate & Validate Rules'}
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-stone-50 border-b border-stone-200 text-stone-600 uppercase text-[11px]">
                  <tr>
                    <th className="px-4 py-3">Area</th>
                    <th className="px-4 py-3">Mode</th>
                    <th className="px-4 py-3">Shadow Coverage</th>
                    <th className="px-4 py-3">Last Nightly Eval</th>
                    <th className="px-4 py-3 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {areaGates.map((gate) => (
                    <tr key={gate.area} className="hover:bg-stone-50">
                      <td className="px-4 py-3 font-semibold text-stone-900">{gate.area}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            gate.mode === 'hybrid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-stone-200 text-stone-700'
                          }`}
                        >
                          {gate.mode}
                        </span>
                        {gate.manualOverride && (
                          <span className="ml-1.5 text-[10px] text-amber-700 font-semibold">
                            pinned
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-stone-700">
                        {gate.shadowMetrics.totalAsks > 0
                          ? `${Math.round(gate.shadowMetrics.coverageRate * 100)}% (${gate.shadowMetrics.coveredAsks}/${gate.shadowMetrics.totalAsks}, avg ${gate.shadowMetrics.avgMatchedRules} rules)`
                          : 'No asks logged yet'}
                      </td>
                      <td className="px-4 py-3 text-stone-700">
                        {gate.lastNightlyEval
                          ? `Cov ${Math.round(gate.lastNightlyEval.coverageRate * 100)}% · Win+Tie ${Math.round(gate.lastNightlyEval.hybridWinOrTieRate * 100)}%`
                          : 'Not run yet'}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        <button
                          type="button"
                          disabled={busyAction === `gate:${gate.area}`}
                          onClick={() =>
                            void toggleGateMode(gate, gate.mode === 'hybrid' ? 'shadow' : 'hybrid')
                          }
                          className="px-2.5 py-1 rounded border border-stone-300 text-stone-800 hover:bg-stone-100 font-medium"
                        >
                          Switch to {gate.mode === 'hybrid' ? 'shadow' : 'hybrid'}
                        </button>
                        <button
                          type="button"
                          disabled={busyAction === `eval:${gate.area}`}
                          onClick={() => void triggerNightlyEval(gate.area)}
                          className="px-2.5 py-1 rounded bg-stone-900 text-white hover:bg-stone-800 font-medium disabled:opacity-50"
                        >
                          {busyAction === `eval:${gate.area}` ? 'Running…' : 'Run Eval'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: TEST ON QA CHART */}
        {activeTab === 'tester' && (
          <div className="space-y-4">
            <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                    QA Benchmark Chart
                  </label>
                  <select
                    value={testChartId}
                    onChange={(e) => setTestChartId(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs bg-white"
                  >
                    {qaCharts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                    Life Area
                  </label>
                  <select
                    value={testArea}
                    onChange={(e) => setTestArea(e.target.value as AstroRuleArea)}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs bg-white"
                  >
                    {ASTRO_RULE_AREAS.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={testingChart}
                    onClick={() => void runTestOnQaChart()}
                    className="w-full px-4 py-2 rounded-lg text-xs font-semibold bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-50"
                  >
                    {testingChart ? 'Evaluating…' : 'Evaluate Pure-TS Rules'}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                  Optional Draft Condition JSON (tests single condition + 12-chart backtest)
                </label>
                <textarea
                  rows={2}
                  value={draftCondText}
                  onChange={(e) => setDraftCondText(e.target.value)}
                  placeholder='{"kpCusp": 10, "kpSubLordSignifiesAny": [2, 6, 10, 11]}'
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono text-xs"
                />
              </div>
            </div>

            {testResult && (
              <div className="bg-white border border-stone-200 rounded-xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
                  <div>
                    <div className="text-sm font-semibold text-stone-900">{testResult.chart.label}</div>
                    <div className="text-xs text-stone-600">
                      Lagna: {testResult.chart.ascendant} · Moon: {testResult.chart.moonSign} ({testResult.chart.moonNakshatra}) · Dasha: {testResult.chart.dasha}
                    </div>
                  </div>
                  <div className="text-xs font-semibold text-stone-800">
                    Matched: {testResult.evaluation.activeMatchCount} · Direction: {testResult.evaluation.direction} ({testResult.evaluation.score}) · {testResult.evaluation.durationMs}ms
                  </div>
                </div>

                {testResult.draftConditionResult && (
                  <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-indigo-950">
                    <strong>Draft Condition:</strong>{' '}
                    {testResult.draftConditionResult.matched ? 'MATCHED' : 'Did not match'} ·
                    12-chart fire rate: {Math.round(testResult.draftConditionResult.backtestFireRate * 100)}%
                    {testResult.draftConditionResult.evidence.length > 0 && (
                      <div className="mt-1 font-mono text-[11px]">
                        Evidence: {testResult.draftConditionResult.evidence.join('; ')}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-2 max-h-[420px] overflow-y-auto">
                  {testResult.evaluation.matchedRules.map((m) => (
                    <div key={m.rule.id} className="p-3 rounded-lg border border-stone-200 text-xs space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-stone-900">{m.rule.id}</span>
                        <span className="px-1.5 py-0.5 rounded bg-stone-100 uppercase font-semibold text-[10px]">
                          {m.rule.system}
                        </span>
                        <span className="text-stone-600">
                          effWeight={m.effectiveWeight} · polarity={m.rule.polarity}
                        </span>
                      </div>
                      <p className="text-stone-800">{m.rule.effect.hinglish}</p>
                      <p className="text-[11px] text-stone-600">
                        Evidence: {m.matchedEvidence} · Basis: {m.rule.classicalBasis}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: WEEKLY 10-ANSWER SPOT CHECK */}
        {activeTab === 'spotcheck' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs text-stone-600">
                Weekly random sample of up to 10 recent Ask answers for calm astrologer spot-checking.
              </p>
              <button
                type="button"
                disabled={loadingSpot}
                onClick={() => void loadSpotCheck()}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-stone-300 bg-white hover:bg-stone-50"
              >
                {loadingSpot ? 'Sampling…' : 'Draw 10 Random Answers'}
              </button>
            </div>
            {spotSamples.length === 0 ? (
              <div className="bg-white border border-stone-200 rounded-xl p-6 text-center text-sm text-stone-600">
                No recent Ask answers available in the current environment yet.
              </div>
            ) : (
              spotSamples.map((s) => (
                <div key={s.askId} className="bg-white border border-stone-200 rounded-xl p-4 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-stone-600">{s.askId}</span>
                    <span className="px-2 py-0.5 rounded bg-stone-100 font-semibold">{s.area}</span>
                    <span className="px-2 py-0.5 rounded bg-stone-100">{s.rulesModeUsed}</span>
                    <span className="text-stone-600">Matched rules: {s.matchedRuleCount}</span>
                    {s.rating && (
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                        Rating: {s.rating}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-medium text-stone-900">Q: {s.question}</p>
                  <p className="text-stone-700">{s.shortAnswer}</p>
                </div>
              ))
            )}
          </div>
        )}

        {/* EDIT & VERSION HISTORY MODAL DRAWER */}
        {editingRule && (
          <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
            <div className="w-full max-w-xl bg-white h-full overflow-y-auto p-6 space-y-4 shadow-xl">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-serif font-semibold text-stone-900">
                    Edit Rule · {editingRule.id}
                  </h2>
                  <p className="text-xs text-stone-600">
                    Saving marks source = astrologer (outranks auto rules), creates v{editingRule.version + 1}, and invalidates cache immediately.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingRule(null)}
                  className="text-xs font-semibold text-stone-600 hover:text-stone-900"
                >
                  Close
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">Status</label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as AstroRuleStatus)}
                      className="w-full px-2.5 py-2 border border-stone-300 rounded-lg bg-white"
                    >
                      <option value="active">active</option>
                      <option value="needs_review">needs_review</option>
                      <option value="off">off</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">Polarity</label>
                    <select
                      value={editPolarity}
                      onChange={(e) => setEditPolarity(e.target.value as AstroRulePolarity)}
                      className="w-full px-2.5 py-2 border border-stone-300 rounded-lg bg-white"
                    >
                      <option value="positive">positive</option>
                      <option value="mixed">mixed</option>
                      <option value="caution">caution</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-stone-700 mb-1">Weight (1–5)</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      step={0.5}
                      value={editWeight}
                      onChange={(e) => setEditWeight(Number(e.target.value))}
                      className="w-full px-2.5 py-2 border border-stone-300 rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-stone-700 mb-1">
                    Structured Condition JSON
                  </label>
                  <textarea
                    rows={6}
                    value={editConditionJson}
                    onChange={(e) => setEditConditionJson(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono text-[11px]"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Effect (Hinglish)</label>
                  <textarea
                    rows={2}
                    value={editHinglish}
                    onChange={(e) => setEditHinglish(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Effect (English)</label>
                  <textarea
                    rows={2}
                    value={editEn}
                    onChange={(e) => setEditEn(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Timing Hint</label>
                  <input
                    type="text"
                    value={editTimingHint}
                    onChange={(e) => setEditTimingHint(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Classical Basis</label>
                  <input
                    type="text"
                    value={editClassicalBasis}
                    onChange={(e) => setEditClassicalBasis(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-stone-700 mb-1">Change Note</label>
                  <input
                    type="text"
                    value={editChangeNote}
                    onChange={(e) => setEditChangeNote(e.target.value)}
                    placeholder="Reason for astrologer edit"
                    className="w-full px-3 py-2 border border-stone-300 rounded-lg"
                  />
                </div>

                <div className="flex gap-2 pt-2">
                  <button
                    type="button"
                    disabled={savingEdit}
                    onClick={() => void saveEditedRule()}
                    className="px-4 py-2 rounded-lg font-semibold bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-50"
                  >
                    {savingEdit ? 'Saving…' : 'Save Astrologer Edit'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingRule(null)}
                    className="px-4 py-2 rounded-lg font-semibold border border-stone-300 text-stone-700 hover:bg-stone-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>

              <div className="border-t border-stone-200 pt-4 space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                  Version History ({editVersions.length})
                </h3>
                {editVersions.length === 0 ? (
                  <p className="text-xs text-stone-500">Seed version v{editingRule.version} (no edits yet).</p>
                ) : (
                  <div className="space-y-2">
                    {editVersions.map((v) => (
                      <div key={v.version} className="p-2.5 rounded-lg bg-stone-50 border border-stone-200 text-[11px]">
                        <div className="font-semibold text-stone-800">
                          v{v.version} · {v.changedBy} · {new Date(v.changedAt).toLocaleString()}
                        </div>
                        <div className="text-stone-600">{v.changeNote}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </ConsoleSidebarShell>
  );
};
