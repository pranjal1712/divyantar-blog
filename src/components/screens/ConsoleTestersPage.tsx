import React, {useCallback, useEffect, useState} from 'react';
import type {User} from 'firebase/auth';
import {api} from '../../lib/api';
import {getPillarLabel} from '../../lib/pillars';
import type {ConsoleTestersResponse, CsvExportKind, TesterRow} from '../../types/console';
import {ConsoleLayout} from '../console/ConsoleLayout';

const SITUATION_OPTIONS = [
  {value: 'all', label: 'All situations'},
  {value: 'career', label: 'Career'},
  {value: 'love', label: 'Love & marriage'},
  {value: 'money', label: 'Money'},
  {value: 'family', label: 'Family'},
  {value: 'decision', label: 'Big decision'},
  {value: 'stuck', label: 'Feeling stuck'},
];

const PILLAR_OPTIONS = [
  {value: 'all', label: 'All areas'},
  {value: 'dharma', label: 'Career & Work'},
  {value: 'artha', label: 'Money'},
  {value: 'kama', label: 'Love & Family'},
  {value: 'moksha', label: 'Peace of Mind'},
  {value: 'swasthya', label: 'Health'},
];

const LANGUAGE_OPTIONS = [
  {value: 'all', label: 'All languages'},
  {value: 'en', label: 'English'},
  {value: 'hinglish', label: 'Hinglish'},
  {value: 'hi', label: 'Hindi'},
];

const RATING_OPTIONS = [
  {value: 'all', label: 'All ratings'},
  {value: 'accurate', label: 'Has Accurate'},
  {value: 'partly', label: 'Has Partly'},
  {value: 'not_really', label: 'Has Not really'},
  {value: 'unrated', label: 'Not rated yet'},
];

const EXPORT_BUTTONS: {kind: CsvExportKind; label: string}[] = [
  {kind: 'testers', label: 'Testers summary CSV'},
  {kind: 'reportFeedback', label: 'Report feedback CSV'},
  {kind: 'asks', label: 'Asks CSV'},
  {kind: 'askChipClicks', label: 'Chip clicks CSV'},
];

function formatShortTime(iso: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

function langBadgeLabel(lang: TesterRow['language']): string {
  if (lang === 'hinglish') return 'Hinglish';
  if (lang === 'hi') return 'हिन्दी';
  return 'EN';
}

const TestersInner: React.FC<{user: User | null}> = ({user}) => {
  const [data, setData] = useState<ConsoleTestersResponse | null>(null);
  const [pillar, setPillar] = useState('all');
  const [situation, setSituation] = useState('all');
  const [language, setLanguage] = useState('all');
  const [rating, setRating] = useState('all');
  const [loading, setLoading] = useState(false);
  const [exportingKind, setExportingKind] = useState<CsvExportKind | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadTesters = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const idToken = user ? await user.getIdToken() : null;
      const res = await api.consoleGetTesters({pillar, situation, language, rating}, idToken);
      setData(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load beta testers.');
    } finally {
      setLoading(false);
    }
  }, [user, pillar, situation, language, rating]);

  useEffect(() => {
    void loadTesters();
  }, [loadTesters]);

  const handleExport = async (kind: CsvExportKind) => {
    setExportingKind(kind);
    setErrorMsg(null);
    try {
      const idToken = user ? await user.getIdToken() : null;
      await api.consoleDownloadCsv(kind, idToken);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not export CSV.');
    } finally {
      setExportingKind(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* CSV Export Bar */}
      <div className="bg-white border border-[#E5DCCB] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#8A8075]">
            Export cohort data
          </p>
          <p className="text-xs text-[#6B6258] mt-0.5">
            Cohort <span className="font-semibold text-[#1B1917]">{data?.cohort ?? 'beta-1'}</span>
            {data ? ` · ${data.total} tester${data.total === 1 ? '' : 's'} shown` : ''}
            {data?.phoneMasked ? ' · Phone numbers masked for guide role' : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {EXPORT_BUTTONS.map((btn) => (
            <button
              key={btn.kind}
              type="button"
              disabled={exportingKind !== null}
              onClick={() => void handleExport(btn.kind)}
              className="px-3 py-1.5 rounded-lg border border-[#DDD3C1] bg-[#FAF6F0] hover:bg-[#EFE8DA] text-xs font-medium text-[#1B1917] disabled:opacity-50"
            >
              {exportingKind === btn.kind ? 'Exporting…' : `Export ${btn.label}`}
            </button>
          ))}
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-[#E5DCCB] rounded-2xl p-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-[#5A5248]">
          Life Area
          <select
            value={pillar}
            onChange={(e) => setPillar(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[#DDD3C1] bg-white text-xs text-[#1B1917]"
          >
            {PILLAR_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-[#5A5248]">
          Situation
          <select
            value={situation}
            onChange={(e) => setSituation(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[#DDD3C1] bg-white text-xs text-[#1B1917]"
          >
            {SITUATION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-[#5A5248]">
          Language
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[#DDD3C1] bg-white text-xs text-[#1B1917]"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-[#5A5248]">
          Section rating
          <select
            value={rating}
            onChange={(e) => setRating(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[#DDD3C1] bg-white text-xs text-[#1B1917]"
          >
            {RATING_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={() => void loadTesters()}
          disabled={loading}
          className="px-3.5 py-1.5 rounded-lg bg-[#1B1917] text-white text-xs font-medium hover:bg-[#332E29] disabled:opacity-50"
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Testers Table */}
      <div className="bg-white border border-[#E5DCCB] rounded-2xl overflow-hidden">
        {loading && !data ? (
          <div className="p-8 text-center text-sm text-[#6B6258]">Loading beta-1 testers…</div>
        ) : !data || data.testers.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#6B6258]">
            No beta-1 testers match the current filters yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F4EFE6] border-b border-[#E5DCCB] text-[#5A5248]">
                <tr>
                  <th className="py-3 px-4 font-semibold">Tester</th>
                  <th className="py-3 px-3 font-semibold">Situation / Lang</th>
                  <th className="py-3 px-3 font-semibold">Intake / Report</th>
                  <th className="py-3 px-3 font-semibold">Section ratings &amp; comments</th>
                  <th className="py-3 px-3 font-semibold text-right">Asks (Redir)</th>
                  <th className="py-3 px-3 font-semibold text-right">Daily notes</th>
                  <th className="py-3 px-3 font-semibold">Guide call</th>
                  <th className="py-3 px-4 font-semibold text-right">Last active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DA]">
                {data.testers.map((row) => (
                  <tr
                    key={row.uid}
                    onClick={() => {
                      window.location.href = `/console/clients/${encodeURIComponent(row.uid)}`;
                    }}
                    className="hover:bg-[#FAF6F0] cursor-pointer transition-colors align-top"
                  >
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#1B1917]">{row.name}</div>
                      <div className="text-[11px] text-[#6B6258] tabular-nums">
                        {row.phone || 'No phone'}
                      </div>
                      {row.city && <div className="text-[11px] text-[#8A8075]">{row.city}</div>}
                    </td>

                    <td className="py-3 px-3">
                      <div className="font-medium text-[#1B1917]">
                        {getPillarLabel(row.pillar ?? 'dharma', 'en')} · {row.situationLabel}
                      </div>
                      <span className="inline-block mt-1 px-2 py-0.5 rounded bg-[#F0EAE0] text-[#5A5248] text-[10px] font-semibold">
                        {langBadgeLabel(row.language)}
                      </span>
                    </td>

                    <td className="py-3 px-3 space-y-1">
                      <div>
                        <span className="text-[#786E62]">Intake: </span>
                        <span
                          className={
                            row.intakeFilled
                              ? 'font-semibold text-emerald-700'
                              : 'text-[#8A8075]'
                          }
                        >
                          {row.intakeFilled ? 'Yes' : 'No'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#786E62]">Report: </span>
                        <span
                          className={
                            row.reportOpened
                              ? 'font-semibold text-emerald-700'
                              : 'text-[#8A8075]'
                          }
                        >
                          {row.reportOpened ? 'Opened' : 'Pending'}
                        </span>
                      </div>
                    </td>

                    <td className="py-3 px-3 max-w-[260px]">
                      {row.sectionRatings.length === 0 ? (
                        <span className="text-[#8A8075]">No ratings yet</span>
                      ) : (
                        <div className="space-y-1">
                          <div className="flex flex-wrap gap-1">
                            {row.ratingsSummary.accurate > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-semibold">
                                {row.ratingsSummary.accurate} Accurate
                              </span>
                            )}
                            {row.ratingsSummary.partly > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold">
                                {row.ratingsSummary.partly} Partly
                              </span>
                            )}
                            {row.ratingsSummary.notReally > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-800 text-[10px] font-semibold">
                                {row.ratingsSummary.notReally} Not really
                              </span>
                            )}
                          </div>
                          {row.sectionRatings
                            .filter((r) => r.comment.trim().length > 0)
                            .slice(0, 2)
                            .map((r) => (
                              <div
                                key={`${row.uid}-${r.section}`}
                                className="text-[11px] text-[#5A5248] truncate"
                                title={`${r.label}: ${r.comment}`}
                              >
                                <span className="font-medium">{r.label}:</span> {r.comment}
                              </div>
                            ))}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3 text-right tabular-nums">
                      <span className="font-semibold text-[#1B1917]">{row.asksCount}</span>
                      {row.redirectsCount > 0 && (
                        <span className="text-amber-700 ml-1">({row.redirectsCount} redir)</span>
                      )}
                    </td>

                    <td className="py-3 px-3 text-right tabular-nums">
                      <div className="font-semibold text-[#1B1917]">{row.dailyNotesOpened} notes</div>
                    </td>

                    <td className="py-3 px-3">
                      {row.guideCallRequested ? (
                        <span className="px-2 py-0.5 rounded bg-[#EFE8DA] text-[#5A4220] text-[11px] font-medium">
                          {row.guideCallStatus ?? 'requested'}
                        </span>
                      ) : (
                        <span className="text-[#8A8075]">No</span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-right text-[11px] text-[#6B6258] whitespace-nowrap">
                      {formatShortTime(row.lastActiveAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export const ConsoleTestersPage: React.FC = () => {
  return (
    <ConsoleLayout
      activeNav="testers"
      title="Beta Testers (beta-1)"
      subtitle="Live cohort progress, per-section accuracy ratings, Ask activity, and CSV exports. Click any row to open the full client view."
    >
      {({user}) => <TestersInner user={user} />}
    </ConsoleLayout>
  );
};
