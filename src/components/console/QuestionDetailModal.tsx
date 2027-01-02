import React, {useEffect, useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  PlusCircle,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ConsoleAskFeedbackPayload,
  ConsoleAskFeedbackResponse,
  ConsoleAskThreadItem,
  ConsoleRole,
} from '../../types/consoleData';
import type {AskTraceMatchedRule, ConsoleAskRuleFeedbackItem} from '../../types/dailyAsk';
import {StructuredAnswerViewer} from './StructuredAnswerViewer';
import {getUserFacingAreaLabel} from '../../lib/i18n';

export type QuestionDetailTab = 'answer' | 'why' | 'tech';

interface QuestionDetailModalProps {
  item: ConsoleAskThreadItem;
  role: ConsoleRole;
  canSubmitFeedback: boolean;
  initialTab?: QuestionDetailTab;
  onClose: () => void;
  onOpenUser?: (uid: string, sourceDb: ConsoleAskThreadItem['sourceDb']) => void;
  onSubmitFeedback: (
    askId: string,
    payload: ConsoleAskFeedbackPayload
  ) => Promise<ConsoleAskFeedbackResponse>;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  }).format(new Date(ts));
}

function formatLatency(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

const INR_PER_USD = 84;

function formatCostInr(inr: number | null | undefined, usdFallback?: number | null): string {
  if (inr !== null && inr !== undefined && Number.isFinite(inr)) {
    return `₹${inr.toFixed(2)}`;
  }
  if (usdFallback !== null && usdFallback !== undefined && Number.isFinite(usdFallback)) {
    return `₹${(usdFallback * INR_PER_USD).toFixed(2)}`;
  }
  return '—';
}

function formatLanguageShort(code: string): string {
  const c = code.trim().toLowerCase();
  if (c === 'hi') return 'Hindi';
  if (c === 'hinglish') return 'Hinglish';
  if (c === 'en') return 'English';
  return c || '—';
}

function formatRatingLabel(rating: ConsoleAskThreadItem['userRating']): string {
  if (rating === 'accurate') return 'Accurate';
  if (rating === 'partly') return 'Partly';
  if (rating === 'not_really') return 'Not really';
  return 'Unrated';
}

function getRatingColor(rating: ConsoleAskThreadItem['userRating']): string {
  if (rating === 'accurate') return '#4FCB8A';
  if (rating === 'partly') return '#F0B44C';
  if (rating === 'not_really') return '#E5484D';
  return '#868AB4';
}

export const QuestionDetailModal: React.FC<QuestionDetailModalProps> = ({
  item,
  role,
  canSubmitFeedback,
  initialTab = 'answer',
  onClose,
  onOpenUser,
  onSubmitFeedback,
}) => {
  const [activeTab, setActiveTab] = useState<QuestionDetailTab>(initialTab);
  const [answerNoteDraft, setAnswerNoteDraft] = useState(item.consoleFeedback?.answerNote ?? '');
  const [savingAnswerNote, setSavingAnswerNote] = useState(false);
  const [busyRuleKey, setBusyRuleKey] = useState<string | null>(null);
  const [showMissingForm, setShowMissingForm] = useState(false);
  const [missingNote, setMissingNote] = useState('');
  const [missingSchool, setMissingSchool] = useState<'Vedic' | 'KP'>('Vedic');
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [item.id, initialTab]);

  useEffect(() => {
    setAnswerNoteDraft(item.consoleFeedback?.answerNote ?? '');
    setFeedbackNotice(null);
    setFeedbackError(null);
    setShowMissingForm(false);
    setMissingNote('');
  }, [item.id, item.consoleFeedback?.answerNote]);

  const trace = item.answerTrace;
  const feedbackRules: Record<string, ConsoleAskRuleFeedbackItem> =
    item.consoleFeedback?.rules ?? {};
  const isReadOnlyRecord = item.sourceDb === 'beta1';
  const editableFeedback = canSubmitFeedback && !isReadOnlyRecord;

  const handleRuleVerdict = async (
    rule: AskTraceMatchedRule,
    verdict: 'right' | 'wrong' | 'missing_rule'
  ) => {
    if (!editableFeedback) return;
    setBusyRuleKey(`${rule.id}:${verdict}`);
    setFeedbackError(null);
    setFeedbackNotice(null);
    try {
      const res = await onSubmitFeedback(item.id, {
        sourceDb: item.sourceDb,
        ruleId: rule.id,
        ruleName: rule.name,
        ruleSchool: rule.school,
        verdict,
      });
      if (verdict === 'right') {
        setFeedbackNotice(`Marked "${rule.name}" as Right.`);
      } else if (verdict === 'wrong') {
        setFeedbackNotice(
          `Marked "${rule.name}" as Wrong — sent to Rules Studio exception queue${
            res.exceptionRuleId ? ` (${res.exceptionRuleId})` : ''
          }.`
        );
      } else {
        setFeedbackNotice(
          `Flagged missing rule near "${rule.name}" — sent to Rules Studio exception queue${
            res.exceptionRuleId ? ` (${res.exceptionRuleId})` : ''
          }.`
        );
      }
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : 'Failed to save rule feedback.');
    } finally {
      setBusyRuleKey(null);
    }
  };

  const handleSaveMissingRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editableFeedback || !missingNote.trim()) return;
    setBusyRuleKey('missing_form');
    setFeedbackError(null);
    setFeedbackNotice(null);
    try {
      const res = await onSubmitFeedback(item.id, {
        sourceDb: item.sourceDb,
        verdict: 'missing_rule',
        ruleSchool: missingSchool,
        note: missingNote.trim(),
      });
      setMissingNote('');
      setShowMissingForm(false);
      setFeedbackNotice(
        `Missing rule queued in Rules Studio${
          res.exceptionRuleId ? ` (${res.exceptionRuleId})` : ''
        }.`
      );
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : 'Failed to flag missing rule.');
    } finally {
      setBusyRuleKey(null);
    }
  };

  const handleSaveAnswerNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editableFeedback) return;
    setSavingAnswerNote(true);
    setFeedbackError(null);
    setFeedbackNotice(null);
    try {
      await onSubmitFeedback(item.id, {
        sourceDb: item.sourceDb,
        answerNote: answerNoteDraft,
      });
      setFeedbackNotice('Saved astrologer note on this answer.');
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : 'Failed to save note.');
    } finally {
      setSavingAnswerNote(false);
    }
  };

  return (
    <div
      className="dv-console-dark [position:fixed] inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Question detail"
    >
      <div
        className="w-full sm:max-w-4xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-white/15 bg-[#14173D] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="shrink-0 px-4 sm:px-6 pt-4 sm:pt-5 pb-3 border-b border-white/10 bg-[#12153A] space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#F2A93B] font-medium">
                <span>
                  {item.userName} ({item.userPhone})
                </span>
                <span className="text-[#868AB4]">·</span>
                <span>For: {item.forProfileName}</span>
                {item.verdictAgreement === false && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#E5484D]/20 border border-[#E5484D]/40 text-[10px] font-semibold uppercase tracking-wide text-[#F9B4B6]">
                    Disagreement
                  </span>
                )}
              </div>
              <h2 className="font-serif text-base sm:text-lg text-[#FBF5E6] leading-snug break-words">
                {item.question || '(Empty question)'}
              </h2>
              <div className="text-[11px] text-[#868AB4] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>{formatDateTime(item.createdAt)}</span>
                <span>·</span>
                <span>{getUserFacingAreaLabel(item.area, 'en')}</span>
                <span>·</span>
                <span>{formatLanguageShort(item.language)}</span>
                <span>·</span>
                <span className="font-mono">{item.id}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg border border-white/10 text-[#B9BBDD] hover:text-[#FBF5E6] hover:bg-white/5 shrink-0 cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 3-Tab Switcher: Answer | Why | Tech */}
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Question inspection tabs">
            {(
              [
                {id: 'answer', label: 'Answer'},
                {
                  id: 'why',
                  label:
                    trace && trace.rules.matchedCount > 0
                      ? `Why (${trace.rules.matchedCount} rules)`
                      : 'Why',
                },
                {id: 'tech', label: 'Tech'},
              ] as const
            ).map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#F2A93B] text-[#0E1030]'
                      : 'bg-[#1A1E4D] text-[#B9BBDD] border border-white/10 hover:text-[#FBF5E6]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-6 py-4 space-y-4">
          {/* =============================================================== */}
          {/* TAB 1: ANSWER                                                   */}
          {/* =============================================================== */}
          {activeTab === 'answer' && (
            <div className="space-y-4">
              <StructuredAnswerViewer
                answer={item.answer}
                redirectMessage={item.redirectMessage}
                safetyResponse={item.safetyResponse}
                safetyKind={item.safetyKind}
              />
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 2: WHY (Chart facts, Rules, Verdicts, Validation, Feedback) */}
          {/* =============================================================== */}
          {activeTab === 'why' && (
            <div className="space-y-4">
              {feedbackNotice && (
                <div className="rounded-lg border border-[#4FCB8A]/40 bg-[#4FCB8A]/10 px-3.5 py-2.5 text-xs text-[#B9F5D4]">
                  {feedbackNotice}
                </div>
              )}
              {feedbackError && (
                <div className="rounded-lg border border-[#E5484D]/40 bg-[#E5484D]/10 px-3.5 py-2.5 text-xs text-[#F9B4B6]">
                  {feedbackError}
                </div>
              )}

              {!trace ? (
                <div className="rounded-xl border border-white/10 bg-[#101336] p-5 space-y-1.5">
                  <div className="text-sm font-semibold text-[#FBF5E6]">
                    Trace not recorded (before 18 Dec)
                  </div>
                  <p className="text-xs text-[#868AB4] leading-relaxed">
                    This question was answered before compact answer traces were enabled. Older
                    answers are never back-filled with LLM calls.
                  </p>
                </div>
              ) : (
                <>
                  {/* 1) Engine vs LLM Verdict Banner + Route Strip */}
                  <div
                    className={`rounded-xl border p-4 space-y-3 ${
                      trace.rules.agreement === false
                        ? 'border-[#E5484D]/55 bg-[#2A1426]/70'
                        : 'border-white/10 bg-[#101336]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#B9BBDD]">
                        Verdict Alignment · Mode:{' '}
                        <span className="text-[#F2A93B]">{trace.rules.mode}</span>
                      </div>
                      {trace.rules.agreement === false ? (
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F9B4B6]">
                          <AlertTriangle className="w-3.5 h-3.5 text-[#E5484D]" />
                          Disagreement: Engine vs LLM differ
                        </div>
                      ) : trace.rules.agreement === true ? (
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4FCB8A]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Engine & LLM agree
                        </div>
                      ) : (
                        <div className="text-xs text-[#868AB4]">No directional comparison</div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3">
                        <div className="text-[11px] text-[#868AB4]">Rules Engine Verdict</div>
                        <div className="mt-1 text-base font-semibold text-[#FBF5E6]">
                          {trace.rules.engineVerdict}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#B9BBDD] tabular-nums">
                          {trace.rules.matchedCount} matched of {trace.rules.totalEvaluated} active
                          rules
                        </div>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3">
                        <div className="text-[11px] text-[#868AB4]">LLM Answer Verdict</div>
                        <div className="mt-1 text-base font-semibold text-[#F2A93B]">
                          {trace.rules.llmVerdict}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#B9BBDD] break-words">
                          Route: {trace.route.intent} · {getUserFacingAreaLabel(trace.route.area, 'en')} · {trace.route.method}
                          {trace.route.questionBankId ? ` · ${trace.route.questionBankId}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#868AB4] pt-1 border-t border-white/5">
                      <span>
                        Reading method:{' '}
                        <span className="text-[#D6D8F2]">{trace.route.readingMethod}</span>
                      </span>
                      <span>
                        Profile:{' '}
                        <span className="text-[#D6D8F2] font-mono">{trace.route.forProfileId}</span>{' '}
                        ({trace.route.relation})
                      </span>
                      {trace.route.pillar && (
                        <span>
                          Pillar: <span className="text-[#D6D8F2]">{trace.route.pillar}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 2) Chart Facts Sent to Model */}
                  <div className="rounded-xl border border-white/10 bg-[#101336] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F2A93B]">
                        Chart Facts Sent to Model
                      </h3>
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="px-2 py-0.5 rounded border border-white/15 bg-[#161942] text-[#FBF5E6] font-medium">
                          Chart: {trace.chartFacts.chartUsed}
                        </span>
                        {trace.chartFacts.birthTimeUnknown && (
                          <span className="px-2 py-0.5 rounded border border-[#F0B44C]/40 bg-[#F0B44C]/10 text-[#F0B44C] font-medium">
                            Birth time unknown
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3 space-y-1">
                        <div className="text-[11px] text-[#868AB4]">Active Dasha / Antardasha</div>
                        {trace.chartFacts.dasha ? (
                          <>
                            <div className="text-[#FBF5E6] font-medium">
                              {trace.chartFacts.dasha.mahadasha}
                              {trace.chartFacts.dasha.antardasha
                                ? ` / ${trace.chartFacts.dasha.antardasha}`
                                : ''}
                              {trace.chartFacts.dasha.approx ? ' (approx)' : ''}
                            </div>
                            <div className="text-[11px] text-[#B9BBDD] tabular-nums">
                              {trace.chartFacts.dasha.startDate || '—'} →{' '}
                              {trace.chartFacts.dasha.endDate || '—'}
                            </div>
                          </>
                        ) : (
                          <div className="text-[#868AB4]">Not computed</div>
                        )}
                      </div>

                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3 space-y-1">
                        <div className="text-[11px] text-[#868AB4]">Relevant Houses & Lords</div>
                        {trace.chartFacts.birthTimeUnknown ? (
                          <div className="text-[#F0B44C]">
                            Omitted (birth time unknown — Moon chart only)
                          </div>
                        ) : trace.chartFacts.relevantHouses.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {trace.chartFacts.relevantHouses.map((h) => (
                              <span
                                key={h.house}
                                className="px-2 py-0.5 rounded bg-[#0E1030] border border-white/10 text-[11px] text-[#D6D8F2] tabular-nums"
                              >
                                H{h.house} {h.sign} ({h.lord})
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[#868AB4]">None recorded</div>
                        )}
                      </div>

                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3 space-y-1">
                        <div className="text-[11px] text-[#868AB4]">Planets Used</div>
                        {trace.chartFacts.planetsUsed.length > 0 ? (
                          <div className="text-[#D6D8F2] leading-relaxed break-words">
                            {trace.chartFacts.planetsUsed.join(' · ')}
                          </div>
                        ) : (
                          <div className="text-[#868AB4]">None recorded</div>
                        )}
                      </div>

                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3 space-y-1">
                        <div className="text-[11px] text-[#868AB4]">Transits Used</div>
                        {trace.chartFacts.transitsUsed.length > 0 ? (
                          <div className="text-[#D6D8F2] leading-relaxed break-words">
                            {trace.chartFacts.transitsUsed.join(' · ')}
                          </div>
                        ) : (
                          <div className="text-[#868AB4]">None recorded</div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 3) Rules Engine Matches + Astrologer Feedback */}
                  <div className="rounded-xl border border-white/10 bg-[#101336] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F2A93B]">
                          Matched Rules ({trace.rules.matched.length})
                        </h3>
                        <p className="text-[11px] text-[#868AB4] mt-0.5">
                          Click any rule name to inspect or edit it in Rules Studio.
                          {!editableFeedback && role === 'analyst'
                            ? ' Analyst role is view-only.'
                            : ''}
                        </p>
                      </div>

                      {editableFeedback && (
                        <button
                          type="button"
                          onClick={() => setShowMissingForm((v) => !v)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#F2A93B]/35 bg-[#F2A93B]/10 text-[11px] font-semibold text-[#F2A93B] hover:bg-[#F2A93B]/20 cursor-pointer"
                        >
                          <PlusCircle className="w-3.5 h-3.5" />
                          Flag missing rule
                        </button>
                      )}
                    </div>

                    {showMissingForm && editableFeedback && (
                      <form
                        onSubmit={handleSaveMissingRule}
                        className="rounded-lg border border-[#F2A93B]/35 bg-[#161942] p-3 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#FBF5E6]">
                            Send missing rule to Rules Studio exception queue
                          </span>
                          <select
                            value={missingSchool}
                            onChange={(e) =>
                              setMissingSchool(e.target.value === 'KP' ? 'KP' : 'Vedic')
                            }
                            className="px-2 py-1 rounded border border-white/15 bg-[#0E1030] text-xs text-[#FBF5E6]"
                          >
                            <option value="Vedic">Vedic</option>
                            <option value="KP">KP</option>
                          </select>
                        </div>
                        <textarea
                          rows={2}
                          required
                          value={missingNote}
                          onChange={(e) => setMissingNote(e.target.value)}
                          placeholder="Describe the missing yoga, transit, or KP significator rule…"
                          className="w-full px-3 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6] placeholder-[#A6ABD4] focus:outline-none focus:border-[#F2A93B]/60"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setShowMissingForm(false)}
                            className="px-3 py-1.5 rounded-lg border border-white/10 text-xs text-[#B9BBDD] cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={busyRuleKey === 'missing_form'}
                            className="px-3 py-1.5 rounded-lg bg-[#F2A93B] text-[#0E1030] text-xs font-semibold disabled:opacity-50 cursor-pointer"
                          >
                            {busyRuleKey === 'missing_form' ? 'Queueing…' : 'Queue in Rules Studio'}
                          </button>
                        </div>
                      </form>
                    )}

                    {trace.rules.matched.length === 0 ? (
                      <div className="text-xs text-[#868AB4] py-2">
                        No active rules matched this chart & area.
                      </div>
                    ) : (
                      <>
                        {/* Desktop Rules Table */}
                        <div className="hidden md:block overflow-x-auto rounded-lg border border-white/10">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-white/10 bg-[#161942] text-[10px] uppercase tracking-wider text-[#868AB4]">
                                <th className="py-2.5 px-3 font-medium">Rule</th>
                                <th className="py-2.5 px-2.5 font-medium">School</th>
                                <th className="py-2.5 px-2.5 font-medium text-right">Wt</th>
                                <th className="py-2.5 px-2.5 font-medium">Fired Conditions</th>
                                <th className="py-2.5 px-2.5 font-medium">Contribution</th>
                                <th className="py-2.5 px-3 font-medium text-right">Review</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/5 bg-[#12153A]/60">
                              {trace.rules.matched.map((rule) => {
                                const saved = feedbackRules[rule.id];
                                const ruleHref = `/console/rules?ruleId=${encodeURIComponent(rule.id)}`;
                                return (
                                  <tr key={rule.id} className="align-top">
                                    <td className="py-2.5 px-3 max-w-[210px]">
                                      <a
                                        href={ruleHref}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[#F2A93B] hover:underline font-medium inline-flex items-start gap-1 leading-snug"
                                      >
                                        <span>{rule.name}</span>
                                        <ExternalLink className="w-3 h-3 shrink-0 mt-0.5 opacity-80" />
                                      </a>
                                      <div className="text-[10px] font-mono text-[#868AB4] mt-0.5 truncate">
                                        {rule.id}
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-2.5 whitespace-nowrap">
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                          rule.school === 'KP'
                                            ? 'bg-[#7A6BFF]/20 text-[#C7BFFF]'
                                            : 'bg-[#F2A93B]/15 text-[#F2A93B]'
                                        }`}
                                      >
                                        {rule.school}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-[#FBF5E6]">
                                      {rule.weight}
                                    </td>
                                    <td className="py-2.5 px-2.5 text-[#D6D8F2] max-w-[220px] leading-snug">
                                      {rule.conditionsFired}
                                    </td>
                                    <td
                                      className={`py-2.5 px-2.5 whitespace-nowrap font-medium tabular-nums ${
                                        rule.polarity === 'positive'
                                          ? 'text-[#4FCB8A]'
                                          : rule.polarity === 'caution'
                                            ? 'text-[#E5484D]'
                                            : 'text-[#F0B44C]'
                                      }`}
                                    >
                                      {rule.contribution}
                                    </td>
                                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                      {editableFeedback ? (
                                        <div className="inline-flex items-center gap-1">
                                          {(
                                            [
                                              {v: 'right', label: 'Right', activeCls: 'bg-[#4FCB8A] text-[#0E1030] border-[#4FCB8A]'},
                                              {v: 'wrong', label: 'Wrong', activeCls: 'bg-[#E5484D] text-white border-[#E5484D]'},
                                              {v: 'missing_rule', label: 'Missing', activeCls: 'bg-[#F0B44C] text-[#0E1030] border-[#F0B44C]'},
                                            ] as const
                                          ).map((btn) => {
                                            const isChosen = saved?.verdict === btn.v;
                                            const isBusy = busyRuleKey === `${rule.id}:${btn.v}`;
                                            return (
                                              <button
                                                key={btn.v}
                                                type="button"
                                                disabled={busyRuleKey !== null}
                                                onClick={() => void handleRuleVerdict(rule, btn.v)}
                                                className={`px-2 py-1 rounded border text-[10px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                                                  isChosen
                                                    ? btn.activeCls
                                                    : 'border-white/15 bg-[#161942] text-[#B9BBDD] hover:text-[#FBF5E6]'
                                                }`}
                                              >
                                                {isBusy ? '…' : btn.label}
                                              </button>
                                            );
                                          })}
                                        </div>
                                      ) : saved ? (
                                        <span className="text-[11px] text-[#B9BBDD] capitalize">
                                          {saved.verdict.replace('_', ' ')}
                                        </span>
                                      ) : (
                                        <span className="text-[11px] text-[#A6ABD4]">View only</span>
                                      )}
                                      {saved?.exceptionRuleId && (
                                        <div className="mt-1 text-[10px] text-[#F0B44C]">
                                          <a
                                            href={`/console/rules?ruleId=${encodeURIComponent(saved.exceptionRuleId)}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="hover:underline"
                                          >
                                            In Rules Studio queue →
                                          </a>
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {/* Mobile Rules Cards (< 768px — zero horizontal overflow) */}
                        <div className="md:hidden space-y-2.5">
                          {trace.rules.matched.map((rule) => {
                            const saved = feedbackRules[rule.id];
                            const ruleHref = `/console/rules?ruleId=${encodeURIComponent(rule.id)}`;
                            return (
                              <div
                                key={rule.id}
                                className="rounded-lg border border-white/10 bg-[#161942] p-3 space-y-2 text-xs"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <a
                                    href={ruleHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#F2A93B] hover:underline font-medium leading-snug inline-flex items-start gap-1 min-w-0 break-words"
                                  >
                                    <span>{rule.name}</span>
                                    <ExternalLink className="w-3 h-3 shrink-0 mt-0.5" />
                                  </a>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                                      rule.school === 'KP'
                                        ? 'bg-[#7A6BFF]/20 text-[#C7BFFF]'
                                        : 'bg-[#F2A93B]/15 text-[#F2A93B]'
                                    }`}
                                  >
                                    {rule.school} · w{rule.weight}
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#D6D8F2] leading-snug break-words">
                                  {rule.conditionsFired}
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/5">
                                  <span
                                    className={`text-[11px] font-semibold tabular-nums ${
                                      rule.polarity === 'positive'
                                        ? 'text-[#4FCB8A]'
                                        : rule.polarity === 'caution'
                                          ? 'text-[#E5484D]'
                                          : 'text-[#F0B44C]'
                                    }`}
                                  >
                                    {rule.contribution}
                                  </span>

                                  {editableFeedback ? (
                                    <div className="flex items-center gap-1">
                                      {(
                                        [
                                          {v: 'right', label: 'Right', activeCls: 'bg-[#4FCB8A] text-[#0E1030] border-[#4FCB8A]'},
                                          {v: 'wrong', label: 'Wrong', activeCls: 'bg-[#E5484D] text-white border-[#E5484D]'},
                                          {v: 'missing_rule', label: 'Missing', activeCls: 'bg-[#F0B44C] text-[#0E1030] border-[#F0B44C]'},
                                        ] as const
                                      ).map((btn) => {
                                        const isChosen = saved?.verdict === btn.v;
                                        return (
                                          <button
                                            key={btn.v}
                                            type="button"
                                            disabled={busyRuleKey !== null}
                                            onClick={() => void handleRuleVerdict(rule, btn.v)}
                                            className={`px-2 py-1 rounded border text-[10px] font-semibold cursor-pointer ${
                                              isChosen
                                                ? btn.activeCls
                                                : 'border-white/15 bg-[#0E1030] text-[#B9BBDD]'
                                            }`}
                                          >
                                            {btn.label}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  ) : saved ? (
                                    <span className="text-[11px] text-[#B9BBDD] capitalize">
                                      {saved.verdict.replace('_', ' ')}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>

                  {/* 4) Validation Stages (4 stages + Auto-fixes) */}
                  <div className="rounded-xl border border-white/10 bg-[#101336] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F2A93B]">
                        Validation Pipeline (4 Stages)
                      </h3>
                      <span
                        className={`text-xs font-semibold ${
                          trace.validation.allPassed ? 'text-[#4FCB8A]' : 'text-[#E5484D]'
                        }`}
                      >
                        {trace.validation.allPassed ? 'All passed' : 'Stage warning / failure'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {trace.validation.stages.map((st) => (
                        <div
                          key={st.stage}
                          className="rounded-lg border border-white/10 bg-[#161942] p-3 flex items-start gap-2.5 text-xs"
                        >
                          {st.passed ? (
                            <CheckCircle2 className="w-4 h-4 text-[#4FCB8A] shrink-0 mt-0.5" />
                          ) : (
                            <XCircle className="w-4 h-4 text-[#E5484D] shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-[#FBF5E6]">{st.label}</div>
                            <div className="text-[11px] text-[#B9BBDD] mt-0.5 leading-snug break-words">
                              {st.reason}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {trace.validation.autoFixes.length > 0 && (
                      <div className="pt-2 border-t border-white/5 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="text-[#868AB4] mr-1">Auto-fixes applied:</span>
                        {trace.validation.autoFixes.map((fix) => (
                          <span
                            key={fix}
                            className="px-2 py-0.5 rounded border border-[#F0B44C]/35 bg-[#F0B44C]/10 text-[#F0B44C] font-mono text-[10px]"
                          >
                            {fix}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* 5) Whole-Answer Astrologer Note (Owner & Astrologer edit; Analyst read-only) */}
              <div className="rounded-xl border border-white/10 bg-[#101336] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#B9BBDD]">
                    Astrologer Note on Whole Answer
                  </h3>
                  {item.consoleFeedback?.updatedBy && (
                    <span className="text-[11px] text-[#868AB4] truncate">
                      Updated by {item.consoleFeedback.updatedBy}
                    </span>
                  )}
                </div>

                {editableFeedback ? (
                  <form onSubmit={handleSaveAnswerNote} className="space-y-2">
                    <textarea
                      rows={2}
                      value={answerNoteDraft}
                      onChange={(e) => setAnswerNoteDraft(e.target.value)}
                      placeholder="Add an astrologer review note for this answer…"
                      className="w-full px-3 py-2 rounded-lg border border-white/10 bg-[#0E1030] text-xs text-[#FBF5E6] placeholder-[#A6ABD4] focus:outline-none focus:border-[#F2A93B]/60"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingAnswerNote}
                        className="px-3.5 py-1.5 rounded-lg bg-[#1C2052] border border-[#F2A93B]/40 text-xs font-semibold text-[#F2A93B] hover:bg-[#F2A93B]/15 disabled:opacity-50 cursor-pointer"
                      >
                        {savingAnswerNote ? 'Saving…' : 'Save note'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="text-xs text-[#D6D8F2] leading-relaxed">
                    {item.consoleFeedback?.answerNote || (
                      <span className="text-[#868AB4]">No astrologer note recorded.</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 3: TECH (Model, Fallback, Tokens, Cost, Latency, Safety)    */}
          {/* =============================================================== */}
          {activeTab === 'tech' && (
            <div className="space-y-4">
              {!trace ? (
                <div className="rounded-xl border border-white/10 bg-[#101336] p-4 space-y-3">
                  <div className="text-sm font-semibold text-[#FBF5E6]">
                    Trace not recorded (before 18 Dec)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="rounded-lg border border-white/10 bg-[#161942] p-3">
                      <div className="text-[11px] text-[#868AB4]">Model</div>
                      <div className="mt-1 font-mono text-[#FBF5E6] break-all">{item.model}</div>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#161942] p-3">
                      <div className="text-[11px] text-[#868AB4]">Latency</div>
                      <div className="mt-1 font-mono tabular-nums text-[#FBF5E6]">
                        {formatLatency(item.latencyMs)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#161942] p-3">
                      <div className="text-[11px] text-[#868AB4]">Cost (₹)</div>
                      <div className="mt-1 font-mono tabular-nums text-[#FBF5E6]">
                        {formatCostInr(item.costInr, item.costUsd)}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="rounded-xl border border-white/10 bg-[#101336] p-4 space-y-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F2A93B]">
                      Generation Telemetry
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3 col-span-2">
                        <div className="text-[11px] text-[#868AB4]">Model</div>
                        <div className="mt-1 font-mono text-[#FBF5E6] break-all">
                          {trace.generation.model}
                        </div>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3">
                        <div className="text-[11px] text-[#868AB4]">Fallback Used</div>
                        <div
                          className={`mt-1 font-semibold ${
                            trace.generation.fallbackUsed ? 'text-[#F0B44C]' : 'text-[#4FCB8A]'
                          }`}
                        >
                          {trace.generation.fallbackUsed ? 'Yes' : 'No'}
                        </div>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3">
                        <div className="text-[11px] text-[#868AB4]">Prompt Version</div>
                        <div className="mt-1 font-mono text-[#D6D8F2] break-all">
                          {trace.generation.promptVersion}
                        </div>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3">
                        <div className="text-[11px] text-[#868AB4]">Tokens In / Out</div>
                        <div className="mt-1 font-mono tabular-nums text-[#FBF5E6]">
                          {trace.generation.tokensIn.toLocaleString('en-IN')} /{' '}
                          {trace.generation.tokensOut.toLocaleString('en-IN')}
                        </div>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3">
                        <div className="text-[11px] text-[#868AB4]">Cost (₹)</div>
                        <div className="mt-1 font-mono tabular-nums text-[#FBF5E6]">
                          {formatCostInr(trace.generation.costInr, trace.generation.costUsd)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3">
                        <div className="text-[11px] text-[#868AB4]">First-Chunk Latency</div>
                        <div className="mt-1 font-mono tabular-nums text-[#FBF5E6]">
                          {formatLatency(trace.generation.firstChunkMs)}
                        </div>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3">
                        <div className="text-[11px] text-[#868AB4]">Total Latency</div>
                        <div className="mt-1 font-mono tabular-nums text-[#FBF5E6]">
                          {formatLatency(trace.generation.totalLatencyMs)}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-[#101336] p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-[#F2A93B]" />
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#F2A93B]">
                        Safety & Redirect Status
                      </h3>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3">
                        <div className="text-[11px] text-[#868AB4]">Off-topic</div>
                        <div
                          className={`mt-1 font-semibold ${
                            trace.safety.offTopic ? 'text-[#F0B44C]' : 'text-[#4FCB8A]'
                          }`}
                        >
                          {trace.safety.offTopic ? 'Yes' : 'No'}
                        </div>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3">
                        <div className="text-[11px] text-[#868AB4]">Safety Redirect</div>
                        <div
                          className={`mt-1 font-semibold ${
                            trace.safety.safetyRedirect ? 'text-[#E5484D]' : 'text-[#4FCB8A]'
                          }`}
                        >
                          {trace.safety.safetyRedirect
                            ? trace.safety.safetyKind || 'Yes'
                            : 'None'}
                        </div>
                      </div>
                      <div className="rounded-lg border border-white/10 bg-[#161942] p-3 col-span-2 sm:col-span-1">
                        <div className="text-[11px] text-[#868AB4]">Redirect Reason</div>
                        <div className="mt-1 text-[#D6D8F2] break-words">
                          {trace.safety.redirectReason || trace.safety.offTopicReason || '—'}
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 px-4 sm:px-6 py-3 border-t border-white/10 bg-[#12153A] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3">
            <span style={{color: getRatingColor(item.userRating)}}>
              User rating: {formatRatingLabel(item.userRating)}
            </span>
            {item.userRatingComment && (
              <span className="text-[#868AB4] truncate max-w-[240px]">
                “{item.userRatingComment}”
              </span>
            )}
          </div>
          {onOpenUser && (
            <button
              type="button"
              onClick={() => onOpenUser(item.uid, item.sourceDb)}
              className="text-[#F2A93B] hover:text-[#FFD27D] font-medium cursor-pointer"
            >
              Open user profile →
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
