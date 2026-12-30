import React, {useState} from 'react';
import type {AskAnswerParts, SafetyResponseUi} from '../../types/dailyAsk';

interface StructuredAnswerViewerProps {
  answer: AskAnswerParts | null;
  redirectMessage?: string | null;
  safetyResponse?: SafetyResponseUi | null;
  safetyKind?: string | null;
}

function getTimelineColor(status: 'good' | 'prepare' | 'careful'): string {
  if (status === 'good') return '#4FCB8A';
  if (status === 'careful') return '#E5484D';
  return '#F0B44C';
}

function getVerdictAccent(verdict?: string): string {
  if (!verdict) return '#F2A93B';
  const lower = verdict.toLowerCase();
  if (lower === 'go' || lower === 'supportive' || lower === 'stable') return '#4FCB8A';
  if (lower === 'avoid' || lower === 'not supportive') return '#E5484D';
  return '#F0B44C';
}

export const StructuredAnswerViewer: React.FC<StructuredAnswerViewerProps> = ({
  answer,
  redirectMessage,
  safetyResponse,
  safetyKind,
}) => {
  const [showBasis, setShowBasis] = useState(false);

  if (safetyResponse) {
    return (
      <div className="rounded-xl border border-[#F0B44C]/35 bg-[#1C2052]/80 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold uppercase tracking-wider text-[#F0B44C]">
            Safety Care Card ({safetyKind || safetyResponse.kind})
          </span>
          <span className="text-[#B9BBDD]">{safetyResponse.language.toUpperCase()}</span>
        </div>
        <p className="text-sm text-[#FBF5E6] leading-relaxed">{safetyResponse.message}</p>
        {safetyResponse.helplines && safetyResponse.helplines.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            {safetyResponse.helplines.map((h) => (
              <div
                key={`${h.name}-${h.number}`}
                className="rounded-lg border border-white/10 bg-[#0E1030]/70 px-3 py-2 text-xs"
              >
                <div className="font-medium text-[#FBF5E6]">{h.name}</div>
                <div className="text-[#F2A93B] font-mono tabular-nums mt-0.5">
                  {h.number}
                  {h.secondaryNumber ? ` / ${h.secondaryNumber}` : ''}
                </div>
                {h.note && <div className="text-[#868AB4] mt-0.5">{h.note}</div>}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (!answer) {
    if (redirectMessage) {
      return (
        <div className="rounded-xl border border-white/10 bg-[#0E1030]/60 p-3.5 text-sm text-[#D6D8F2] leading-relaxed">
          <div className="text-[11px] uppercase tracking-wider text-[#868AB4] mb-1">
            Redirect response
          </div>
          {redirectMessage}
        </div>
      );
    }
    return (
      <div className="text-xs text-[#868AB4] italic">No structured answer stored for this record.</div>
    );
  }

  const elab = answer.elaborateSections;
  const directAnswer = elab?.directAnswer || answer.whatIsHappening || answer.conciseReply || '';
  const verdictAccent = getVerdictAccent(answer.verdictChip);

  return (
    <div className="space-y-3.5 text-sm text-[#D6D8F2]">
      {/* Chart strip + Verdict header */}
      {(answer.chartStripSummary || answer.verdictChip || answer.miniTimingStrip) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/10">
          <div className="flex items-center gap-2.5 flex-wrap">
            {answer.verdictChip && (
              <span
                className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide uppercase"
                style={{color: verdictAccent}}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{backgroundColor: verdictAccent}}
                />
                {answer.verdictChip}
              </span>
            )}
            {answer.miniTimingStrip && (
              <span className="text-xs text-[#B9BBDD] tabular-nums">
                · {answer.miniTimingStrip.label} ({answer.miniTimingStrip.windowRange})
              </span>
            )}
          </div>
          {answer.chartStripSummary && (
            <span className="text-xs text-[#868AB4]">{answer.chartStripSummary}</span>
          )}
        </div>
      )}

      {/* Direct Answer (Seedha jawaab) */}
      {directAnswer && (
        <div className="rounded-xl border border-[#F2A93B]/25 bg-[#0E1030]/65 p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#F2A93B] mb-1">
            Direct Answer
          </div>
          <p className="font-serif text-[15px] text-[#FBF5E6] leading-relaxed">
            {directAnswer}
          </p>
        </div>
      )}

      {/* Colour Timeline */}
      {answer.colorTimeline && answer.colorTimeline.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#868AB4]">
            Timing Windows
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {answer.colorTimeline.map((item, idx) => {
              const color = getTimelineColor(item.status);
              return (
                <div
                  key={`${item.windowLabel}-${idx}`}
                  className="rounded-lg border border-white/10 bg-[#0E1030]/55 p-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#FBF5E6] tabular-nums">
                      {item.windowLabel}
                    </span>
                    <span
                      className="text-[11px] font-semibold"
                      style={{color}}
                    >
                      {item.statusLabel}
                    </span>
                  </div>
                  <p className="text-xs text-[#B9BBDD] leading-snug">{item.why}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Elaborate narrative sections */}
      {elab && (
        <div className="grid grid-cols-1 gap-3">
          {elab.chartReading && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#868AB4] mb-1">
                Chart Reading
              </div>
              <p className="text-[13px] text-[#D6D8F2] leading-relaxed whitespace-pre-line">
                {elab.chartReading}
              </p>
            </div>
          )}

          {elab.whyTiming && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#868AB4] mb-1">
                Why This Timing
              </div>
              <p className="text-[13px] text-[#D6D8F2] leading-relaxed whitespace-pre-line">
                {elab.whyTiming}
              </p>
            </div>
          )}

          {elab.whatItMeansForYou && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#868AB4] mb-1">
                What It Means For You
              </div>
              <p className="text-[13px] text-[#D6D8F2] leading-relaxed whitespace-pre-line">
                {elab.whatItMeansForYou}
              </p>
            </div>
          )}

          {elab.whatToDoSteps && elab.whatToDoSteps.length > 0 && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#868AB4] mb-1.5">
                Practical Steps
              </div>
              <ol className="space-y-2">
                {elab.whatToDoSteps.map((step, idx) => (
                  <li
                    key={idx}
                    className="rounded-lg border border-white/8 bg-[#0E1030]/45 px-3 py-2 text-xs"
                  >
                    <div className="font-medium text-[#FBF5E6]">
                      {idx + 1}. {step.step}
                    </div>
                    {step.why && <p className="text-[#B9BBDD] mt-1 leading-snug">{step.why}</p>}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {elab.watchOutFor && (
            <div className="rounded-lg border border-[#F0B44C]/25 bg-[#F0B44C]/5 px-3 py-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#F0B44C] mb-1">
                Watch Out For
              </div>
              <p className="text-xs text-[#E8E2D4] leading-relaxed">{elab.watchOutFor}</p>
            </div>
          )}
        </div>
      )}

      {/* Legacy fallback fields if elaborateSections not present */}
      {!elab && (answer.oneThingToDo || answer.whatToWatch) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {answer.oneThingToDo && (
            <div className="rounded-lg border border-white/10 bg-[#0E1030]/50 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#4FCB8A] mb-1">
                What To Do
              </div>
              <p className="text-xs text-[#D6D8F2] leading-relaxed">{answer.oneThingToDo}</p>
            </div>
          )}
          {answer.whatToWatch && (
            <div className="rounded-lg border border-white/10 bg-[#0E1030]/50 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#F0B44C] mb-1">
                What To Watch
              </div>
              <p className="text-xs text-[#D6D8F2] leading-relaxed">{answer.whatToWatch}</p>
            </div>
          )}
        </div>
      )}

      {/* Balance Scale */}
      {answer.balanceScale && (
        <div className="rounded-lg border border-white/10 bg-[#0E1030]/55 p-3 space-y-1.5 text-xs">
          <div className="font-semibold text-[#FBF5E6]">
            Balance Scale: {answer.balanceScale.optionA} vs {answer.balanceScale.optionB}
          </div>
          <div className="text-[#B9BBDD]">
            <span className="text-[#F2A93B]">Safety:</span> {answer.balanceScale.lines.suraksha}
          </div>
          <div className="text-[#B9BBDD]">
            <span className="text-[#F2A93B]">Balanced:</span> {answer.balanceScale.lines.balanced}
          </div>
          <div className="text-[#B9BBDD]">
            <span className="text-[#F2A93B]">Growth:</span> {answer.balanceScale.lines.growth}
          </div>
        </div>
      )}

      {/* Kundli Aadhar collapsible */}
      {(answer.kundliAadhar || answer.basedOnLine) && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowBasis((v) => !v)}
            className="text-xs text-[#F2A93B] hover:text-[#FFD27D] font-medium transition-colors"
          >
            {showBasis ? '▾ Hide Kundli Aadhar' : '▸ Show Kundli Aadhar'}
            {answer.kundliAadhar?.summaryLine ? ` — ${answer.kundliAadhar.summaryLine}` : ''}
          </button>
          {showBasis && (
            <div className="mt-2 rounded-lg border border-white/10 bg-[#0E1030]/60 p-3 space-y-1.5 text-xs">
              {answer.basedOnLine && <p className="text-[#B9BBDD]">{answer.basedOnLine}</p>}
              {answer.kundliAadhar?.rows?.map((r, i) => (
                <div key={i} className="flex justify-between gap-3 border-t border-white/5 pt-1.5">
                  <span className="text-[#868AB4]">{r.label}</span>
                  <span className="text-[#FBF5E6] text-right">{r.value}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
