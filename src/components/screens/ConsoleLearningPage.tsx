import React, {useCallback, useEffect, useState} from 'react';
import {api} from '../../lib/api';
import {formatIstDateTime} from '../../lib/ics';
import type {GuideEditRecord, TrainingExampleRecord} from '../../types/console';
import {useConsoleAuth} from '../console/ConsoleLayout';

export const ConsoleLearningPage: React.FC = () => {
  const {user, authReady, canAccess} = useConsoleAuth();
  const [trainingExamples, setTrainingExamples] = useState<TrainingExampleRecord[]>([]);
  const [guideEdits, setGuideEdits] = useState<GuideEditRecord[]>([]);
  const [fewShotCount, setFewShotCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'examples' | 'edits'>('examples');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [savingOutcomeId, setSavingOutcomeId] = useState<string | null>(null);
  const [outcomeDrafts, setOutcomeDrafts] = useState<
    Record<string, {day7CheckIn: string; day30CheckIn: string}>
  >({});
  const [banner, setBanner] = useState<{kind: 'ok' | 'err'; text: string} | null>(null);

  const loadData = useCallback(async () => {
    if (!canAccess) return;
    setLoading(true);
    try {
      const idToken = user ? await user.getIdToken() : null;
      const res = await api.consoleGetLearning(idToken);
      setTrainingExamples(res.trainingExamples);
      setGuideEdits(res.guideEdits);
      setFewShotCount(res.fewShotCount);
      setOutcomeDrafts((prev) => {
        const next = {...prev};
        for (const ex of res.trainingExamples) {
          if (!next[ex.id]) {
            next[ex.id] = {
              day7CheckIn: ex.outcome.day7CheckIn ?? '',
              day30CheckIn: ex.outcome.day30CheckIn ?? '',
            };
          }
        }
        return next;
      });
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to load learning loop data.',
      });
    } finally {
      setLoading(false);
    }
  }, [canAccess, user]);

  useEffect(() => {
    if (authReady && canAccess) {
      void loadData();
    }
  }, [authReady, canAccess, loadData]);

  const handlePromote = async (exampleId: string) => {
    setPromotingId(exampleId);
    setBanner(null);
    try {
      const idToken = user ? await user.getIdToken() : null;
      const res = await api.consolePromoteTrainingExample(exampleId, idToken);
      setTrainingExamples((prev) =>
        prev.map((ex) => (ex.id === exampleId ? res.trainingExample : ex))
      );
      setFewShotCount((c) => c + 1);
      setBanner({
        kind: 'ok',
        text: `Promoted "${res.guideExample.title}" into guide_examples (${res.guideExample.id}). It will now be selected as a few-shot example.`,
      });
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not promote example.',
      });
    } finally {
      setPromotingId(null);
    }
  };

  const handleSaveOutcome = async (exampleId: string) => {
    const draft = outcomeDrafts[exampleId];
    if (!draft) return;
    setSavingOutcomeId(exampleId);
    setBanner(null);
    try {
      const idToken = user ? await user.getIdToken() : null;
      const res = await api.consoleSaveTrainingOutcome(exampleId, draft, idToken);
      setTrainingExamples((prev) =>
        prev.map((ex) => (ex.id === exampleId ? res.trainingExample : ex))
      );
      setBanner({kind: 'ok', text: 'Saved 7-day / 30-day check-in outcome.'});
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not save check-in outcome.',
      });
    } finally {
      setSavingOutcomeId(null);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FAF6F0] flex items-center justify-center text-sm text-[#5A5248]">
        Loading learning loop…
      </div>
    );
  }

  if (!canAccess) {
    return (
      <div className="min-h-screen bg-[#FAF6F0] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#E7DEC8] rounded-2xl p-6 shadow-sm">
          <h1 className="text-lg font-semibold text-[#1B1917]">Guide or admin access required</h1>
          <p className="text-sm text-[#6B6258] mt-2">
            Sign in with a guide or admin account to view training examples and guide edits.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF6F0] text-[#1B1917]">
      <header className="bg-white/85 backdrop-blur border-b border-[#E5DCCB] px-5 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#1B1917]">
            Learning Loop &amp; Few-Shot Library
          </h1>
          <p className="text-xs text-[#6B6258] mt-0.5">
            Best-rated Clarity Packs combined with guide edits, section ratings, and 7/30-day
            check-in outcomes.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/admin/content?col=guide_examples"
            className="px-3 py-1.5 rounded-xl border border-[#DCD2C0] bg-white text-xs font-medium hover:bg-[#F5EFE6]"
          >
            Few-shot library ({fewShotCount})
          </a>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData()}
            className="px-3.5 py-1.5 rounded-xl bg-[#1B1917] text-white text-xs font-medium disabled:opacity-50"
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      <main className="p-5 lg:p-8 max-w-6xl space-y-5">
        {banner && (
          <div
            className={`px-4 py-3 rounded-xl text-sm border ${
              banner.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {banner.text}
          </div>
        )}

        {/* View Toggle */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab('examples')}
            className={`px-4 py-2 rounded-xl text-sm font-medium border ${
              tab === 'examples'
                ? 'bg-[#1B1917] text-white border-[#1B1917]'
                : 'bg-white text-[#3F3932] border-[#E5DCCB] hover:bg-[#F4EFE6]'
            }`}
          >
            Best-rated training examples ({trainingExamples.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('edits')}
            className={`px-4 py-2 rounded-xl text-sm font-medium border ${
              tab === 'edits'
                ? 'bg-[#1B1917] text-white border-[#1B1917]'
                : 'bg-white text-[#3F3932] border-[#E5DCCB] hover:bg-[#F4EFE6]'
            }`}
          >
            Recent guide edits ({guideEdits.length})
          </button>
        </div>

        {tab === 'examples' ? (
          trainingExamples.length === 0 ? (
            <div className="bg-white border border-[#E5DCCB] rounded-2xl p-8 text-center text-sm text-[#6B6258]">
              No training examples captured yet. When Clarity Packs are released, edited, or rated
              by users, they appear here automatically ready to promote into{' '}
              <code>guide_examples</code>.
            </div>
          ) : (
            <div className="space-y-4">
              {trainingExamples.map((ex) => {
                const isExpanded = expandedId === ex.id;
                const draft = outcomeDrafts[ex.id] ?? {
                  day7CheckIn: ex.outcome.day7CheckIn ?? '',
                  day30CheckIn: ex.outcome.day30CheckIn ?? '',
                };
                const intakeEntries = Object.entries(ex.intakeAnswers ?? {});
                return (
                  <article
                    key={ex.id}
                    className="bg-white border border-[#E5DCCB] rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#F4EFE6] text-[#4E463D] capitalize">
                            {ex.situation}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#EFE8DA] text-[#6E4D1E] tabular-nums">
                            Score: {ex.qualityScore}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full text-xs bg-white border border-[#DCD2C0] text-[#5A5248] font-mono">
                            Writer: {ex.writerProvider}
                          </span>
                          {ex.promotedToExampleId && (
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
                              In few-shot library ({ex.promotedToExampleId})
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-[#5A5248]">
                          <span className="text-emerald-700 font-semibold">
                            Accurate: {ex.ratings.accurate}
                          </span>
                          <span className="text-amber-700 font-semibold">
                            Partly: {ex.ratings.partly}
                          </span>
                          <span className="text-rose-700 font-semibold">
                            Not really: {ex.ratings.notReally}
                          </span>
                          <span>· Steps completed: {ex.outcome.stepCompletionPct}%</span>
                          <span>· Guide edits: {ex.guideEditedCount}</span>
                        </div>
                        <p className="text-[11px] text-[#8A8075] mt-1 font-mono">
                          Pack {ex.packId} · Updated {formatIstDateTime(ex.updatedAt)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedId(isExpanded ? null : ex.id)}
                          className="px-3 py-2 rounded-xl border border-[#DCD2C0] text-xs font-medium hover:bg-[#FAF6F0]"
                        >
                          {isExpanded ? 'Hide full plan' : 'Inspect plan'}
                        </button>
                        <button
                          type="button"
                          disabled={promotingId === ex.id}
                          onClick={() => void handlePromote(ex.id)}
                          className="px-4 py-2 rounded-xl bg-[#B47B34] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                        >
                          {promotingId === ex.id
                            ? 'Adding…'
                            : ex.promotedToExampleId
                              ? 'Update few-shot example'
                              : 'Use as few-shot example'}
                        </button>
                      </div>
                    </div>

                    {intakeEntries.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {intakeEntries.map(([k, v]) => (
                          <span
                            key={k}
                            className="text-xs px-2.5 py-1 rounded-lg bg-[#FAF6F0] border border-[#EAE2D3] text-[#3F3932]"
                          >
                            <b>{k.replace(/_/g, ' ')}:</b> {v}
                          </span>
                        ))}
                      </div>
                    )}

                    {ex.chartFactIds.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {ex.chartFactIds.slice(0, 8).map((fid) => (
                          <code
                            key={fid}
                            className="text-[11px] px-2 py-0.5 rounded bg-[#F4EFE6] text-[#5A5248]"
                          >
                            {fid}
                          </code>
                        ))}
                      </div>
                    )}

                    {isExpanded && (
                      <div className="space-y-3 pt-2 border-t border-[#EFE8DA]">
                        <pre className="whitespace-pre-wrap text-xs leading-relaxed bg-[#FCFBF8] border border-[#EAE2D3] rounded-xl p-4 text-[#1B1917] font-sans">
                          {ex.finalText}
                        </pre>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B6258] mb-1">
                              7-day check-in answer
                            </label>
                            <textarea
                              rows={2}
                              value={draft.day7CheckIn}
                              onChange={(e) =>
                                setOutcomeDrafts((prev) => ({
                                  ...prev,
                                  [ex.id]: {...draft, day7CheckIn: e.target.value},
                                }))
                              }
                              placeholder="What happened after 7 days?"
                              className="w-full rounded-xl border border-[#DDD3C1] bg-white px-3 py-2 text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B6258] mb-1">
                              30-day check-in answer
                            </label>
                            <textarea
                              rows={2}
                              value={draft.day30CheckIn}
                              onChange={(e) =>
                                setOutcomeDrafts((prev) => ({
                                  ...prev,
                                  [ex.id]: {...draft, day30CheckIn: e.target.value},
                                }))
                              }
                              placeholder="What outcome landed at day 30?"
                              className="w-full rounded-xl border border-[#DDD3C1] bg-white px-3 py-2 text-xs"
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={savingOutcomeId === ex.id}
                          onClick={() => void handleSaveOutcome(ex.id)}
                          className="px-3.5 py-1.5 rounded-xl bg-[#1B1917] text-white text-xs font-medium disabled:opacity-50"
                        >
                          {savingOutcomeId === ex.id ? 'Saving…' : 'Save check-in outcome'}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )
        ) : guideEdits.length === 0 ? (
          <div className="bg-white border border-[#E5DCCB] rounded-2xl p-8 text-center text-sm text-[#6B6258]">
            No guide edits logged yet. Whenever a guide edits a Clarity Pack in{' '}
            <a href="/console/review" className="underline font-medium">
              Review queue
            </a>
            , each before/after diff is captured here.
          </div>
        ) : (
          <div className="space-y-3">
            {guideEdits.map((ed) => (
              <div
                key={ed.id}
                className="bg-white border border-[#E5DCCB] rounded-2xl p-4 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-[#F4EFE6] font-semibold text-[#1B1917]">
                      {ed.section}
                    </span>
                    <span className="text-[#6B6258] font-mono">Pack {ed.packId}</span>
                  </div>
                  <span className="text-[#786E62]">
                    Edited by <b>{ed.editedBy}</b> · {formatIstDateTime(ed.createdAt)}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-rose-50/60 border border-rose-200/70">
                    <div className="text-[11px] font-semibold text-rose-800 mb-1">Before</div>
                    <p className="whitespace-pre-wrap text-[#3F3932]">{ed.before || '—'}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200/70">
                    <div className="text-[11px] font-semibold text-emerald-800 mb-1">After</div>
                    <p className="whitespace-pre-wrap text-[#1B1917]">{ed.after || '—'}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};
