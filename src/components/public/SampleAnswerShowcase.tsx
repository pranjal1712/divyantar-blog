import React, {useMemo} from 'react';
import {getRelativeSampleTimeline} from './sampleTimeline';

export interface SampleAnswerShowcaseProps {
  variant: 'preview' | 'full';
}

interface SamplePhase {
  window: string;
  label: string;
  status: 'good' | 'prepare' | 'careful';
  summary: string;
}

function buildSampleReading(now: Date = new Date()) {
  const t = getRelativeSampleTimeline(now);
  const m1 = t.months[1];
  const m2 = t.months[2];
  const m3 = t.months[3];
  return {
    profileNote: 'Sample answer · Fictional profile (Meera, 31, Bengaluru)',
    question: 'Should I switch jobs in the next 6 months, or wait for a better window?',
    topic: 'Career & Work',
    verdictLabel: 'Supportive window ahead',
    shortAnswer: `A clean role switch is well-supported across ${t.bestRangeFull}. ${t.prepRangeShort} are better used for quiet preparation and shortlisting, while ${t.carefulFull} asks you to pause hasty moves and settle into what you have chosen.`,
    phases: [
      {
        window: t.prepRangeWithYear,
        label: 'Prepare & shortlist',
        status: 'prepare',
        summary:
          'Refine your portfolio, map 5 target teams, and benchmark compensation through quiet exploratory conversations before formal rounds pick up.',
      },
      {
        window: t.bestRangeWithYear,
        label: 'Best window to move',
        status: 'good',
        summary:
          'Clarity and decision support strengthen noticeably. Final interviews, scope alignment, and written offer negotiations are best timed inside these months.',
      },
      {
        window: t.carefulWithYear,
        label: 'Settle in & protect gains',
        status: 'careful',
        summary:
          'Slow down new lateral jumps and focus on onboarding cleanly, documenting expectations, and letting your new rhythm stabilise.',
      },
    ] as SamplePhase[],
    practicalSteps: [
      `Shortlist 5 roles with clear scope and hold quiet exploratory calls during ${t.prepRangeShort} so you enter ${m2.full} with active options.`,
      'If an offer comes through, confirm fixed salary, role scope, and notice-period terms in writing before handing in a resignation.',
      'Review interview feedback every Sunday and filter roles by long-term learning rather than short-term frustration.',
    ],
    whatChartSays: [
      'Your current Mercury main period with the Jupiter sub-period activates the 10th house of career direction and the 11th house of steady gains, pointing to a structured step up rather than a sudden gamble.',
      `Transiting Jupiter lends clear support to interviews and mentorship from ${m2.full} onward, making it easier to articulate your past work and command fair terms.`,
      'Saturn transiting the 6th house rewards methodical preparation and clean documentation — shortcuts or verbal-only promises create unnecessary friction.',
    ],
    milestones: [
      {
        date: `Mid-${m1.shortYear}`,
        note: 'Target shortlist ready and first exploratory conversations complete.',
      },
      {
        date: `${m2.short} – ${m3.shortYear}`,
        note: 'Strongest period for final rounds, role clarity, and compensation negotiation.',
      },
      {
        date: t.carefulWithYear,
        note: 'Consolidation phase — focus on onboarding stability and protecting your gains.',
      },
    ],
    confidence: {
      level: 'High timing clarity',
      note: 'Calculated from full birth date, birth time (within 10 minutes), and birth coordinates using sidereal Vedic planetary positions and dasha periods. Timing windows highlight where momentum helps most; your preparation determines the outcome.',
    },
  };
}

function phaseStyle(status: SamplePhase['status']): {
  dot: string;
  badgeBg: string;
  badgeText: string;
  border: string;
} {
  if (status === 'good') {
    return {
      dot: '#4FCB8A',
      badgeBg: 'rgba(79, 203, 138, 0.16)',
      badgeText: '#6FE3A5',
      border: 'rgba(79, 203, 138, 0.34)',
    };
  }
  if (status === 'careful') {
    return {
      dot: '#E5484D',
      badgeBg: 'rgba(229, 72, 77, 0.16)',
      badgeText: '#FF8A8E',
      border: 'rgba(229, 72, 77, 0.34)',
    };
  }
  return {
    dot: '#F0B44C',
    badgeBg: 'rgba(240, 180, 76, 0.16)',
    badgeText: '#F7B84F',
    border: 'rgba(240, 180, 76, 0.34)',
  };
}

export const SampleAnswerShowcase: React.FC<SampleAnswerShowcaseProps> = ({variant}) => {
  const SAMPLE_READING = useMemo(() => buildSampleReading(), []);
  const isFull = variant === 'full';
  const visibleSteps = isFull
    ? SAMPLE_READING.practicalSteps
    : SAMPLE_READING.practicalSteps.slice(0, 2);

  return (
    <article
      data-testid={isFull ? 'sample-answer-full' : 'sample-answer-preview'}
      className="ns-glass rounded-2xl border border-white/15 bg-[#151842]/85 p-5 shadow-[0_14px_40px_rgba(4,5,22,0.45)] sm:p-7"
    >
      {/* Fictional profile disclosure + Question header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
        <span className="text-xs font-medium tracking-wide text-[#B9BBDD]">
          {SAMPLE_READING.profileNote}
        </span>
        <span className="rounded-md border border-[#F2A93B]/35 bg-[#F2A93B]/15 px-2.5 py-0.5 text-xs font-semibold text-[#F7B84F]">
          {SAMPLE_READING.topic}
        </span>
      </div>

      <div className="mt-4">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#9EA2CC]">
          Question asked
        </p>
        <p className="mt-1.5 text-lg font-semibold leading-snug tracking-tight text-[#FBF5E6] sm:text-xl">
          “{SAMPLE_READING.question}”
        </p>
      </div>

      {/* Short answer */}
      <section className="mt-5 rounded-xl border border-[#4FCB8A]/30 bg-[#4FCB8A]/10 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[#6FE3A5]">
            Short answer
          </h3>
          <span className="text-xs font-semibold text-[#6FE3A5]">
            {SAMPLE_READING.verdictLabel}
          </span>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[#F4F2FA] sm:text-[15px]">
          {SAMPLE_READING.shortAnswer}
        </p>
      </section>

      {/* Road ahead — 3 phases */}
      <section className="mt-6">
        <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[#F2A93B]">
          Road ahead (3 phases)
        </h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {SAMPLE_READING.phases.map((phase) => {
            const tone = phaseStyle(phase.status);
            return (
              <div
                key={phase.window}
                className="rounded-xl bg-white/[0.04] p-4"
                style={{border: `1px solid ${tone.border}`}}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{backgroundColor: tone.dot}}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold tracking-wide text-[#FBF5E6]">
                    {phase.window}
                  </span>
                </div>
                <div
                  className="mt-2 inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold"
                  style={{backgroundColor: tone.badgeBg, color: tone.badgeText}}
                >
                  {phase.label}
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-[#D4D5EE] sm:text-[13px]">
                  {phase.summary}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Full-only: What the chart says */}
      {isFull && (
        <section className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
          <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[#F2A93B]">
            What the chart says
          </h3>
          <ul className="mt-3 space-y-2.5 pl-4 text-sm leading-relaxed text-[#E4E5F5]">
            {SAMPLE_READING.whatChartSays.map((point) => (
              <li key={point} className="list-disc">
                {point}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Practical steps */}
      <section className="mt-6">
        <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[#F2A93B]">
          Practical steps
        </h3>
        <ol className="mt-3 space-y-2.5">
          {visibleSteps.map((step, index) => (
            <li
              key={step}
              className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm leading-relaxed text-[#E6E2F0]"
            >
              <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#F2A93B]/20 text-xs font-bold text-[#F7B84F]">
                {index + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </section>

      {/* Full-only: Milestones & Confidence */}
      {isFull && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
            <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[#F2A93B]">
              Key milestones
            </h3>
            <ul className="mt-3 space-y-2.5 text-sm text-[#E4E5F5]">
              {SAMPLE_READING.milestones.map((m) => (
                <li key={m.date} className="flex flex-col gap-0.5 border-l-2 border-[#F2A93B]/50 pl-3">
                  <span className="text-xs font-semibold text-[#F7B84F]">{m.date}</span>
                  <span className="text-[13.5px] leading-snug text-[#D4D5EE]">{m.note}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
            <h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[#F2A93B]">
              How sure is this
            </h3>
            <p className="mt-2.5 text-sm font-semibold text-[#FBF5E6]">
              {SAMPLE_READING.confidence.level}
            </p>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#D4D5EE]">
              {SAMPLE_READING.confidence.note}
            </p>
          </section>
        </div>
      )}

      {!isFull && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
          <span className="text-xs text-[#B9BBDD]">
            Want to see the full chart reasoning, milestones, and confidence breakdown?
          </span>
          <a
            href="/sample"
            className="text-sm font-semibold text-[#F7B84F] no-underline hover:underline"
          >
            Read the full sample answer →
          </a>
        </div>
      )}
    </article>
  );
};
