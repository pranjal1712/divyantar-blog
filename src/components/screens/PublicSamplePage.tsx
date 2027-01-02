import React from 'react';
import {RevealOnScroll} from '../public/CosmicVisuals';
import {PublicSiteLayout} from '../public/PublicSiteLayout';
import {SampleAnswerShowcase} from '../public/SampleAnswerShowcase';

export const PublicSamplePage: React.FC = () => {
  return (
    <PublicSiteLayout activePath="/sample" testId="public-sample-page">
      <div className="mx-auto max-w-4xl space-y-8">
        <section className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#F2A93B]">
            Sample Reading
          </p>
          <h1 className="text-3xl font-semibold leading-tight tracking-[-0.025em] text-[#FBF5E6] sm:text-4xl">
            Sample kundli reading: see a full answer
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-[#D4D5EE]">
            Here is a full sample reading from a fictional profile: the straight answer, the timing
            phases, what the chart shows, and what to do next.
          </p>
        </section>

        <RevealOnScroll tiltIn>
          <SampleAnswerShowcase variant="full" />
        </RevealOnScroll>

        <RevealOnScroll delayMs={90}>
          <section className="flex flex-col justify-between gap-4 rounded-2xl border border-[#F2A93B]/30 bg-[#F2A93B]/10 p-6 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-[#FBF5E6]">
                Ask a question from your own birth chart
              </h2>
              <p className="mt-1 text-sm text-[#D4D5EE]">
                Your first question is free, in English, Hindi, or Hinglish.
              </p>
            </div>
            <a
              href="/start"
              className="dv-btn-sheen inline-flex min-h-[46px] shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-6 py-2.5 text-sm font-semibold text-[#0E1030] no-underline shadow-[0_8px_24px_rgba(242,169,59,0.28)] transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0"
            >
              Ask your first question free
            </a>
          </section>
        </RevealOnScroll>
      </div>
    </PublicSiteLayout>
  );
};
