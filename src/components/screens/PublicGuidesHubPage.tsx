import React from 'react';
import {RASHI_PAGES, TOPIC_PAGES_EN, TOPIC_PAGES_HI} from '../../../config/contentPages';
import {shouldIndexRashiAndHindi} from '../../../config/publicSeo';
import {PublicSiteLayout} from '../public/PublicSiteLayout';

export const PublicGuidesHubPage: React.FC = () => {
  return (
    <PublicSiteLayout activePath="/guides" testId="public-guides-hub-page">
      <div className="mx-auto max-w-[1000px] space-y-10">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-[#9EA2CC]">
          <a href="/" className="text-[#B9BBDD] no-underline hover:text-[#F7B84F]">
            Home
          </a>
          <span aria-hidden="true">/</span>
          <span className="text-[#F7B84F]">Timing Guides</span>
        </nav>

        {/* Hero */}
        <section className="max-w-3xl space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
            VEDIC TIMING GUIDES · ENGLISH &amp; HINDI
          </p>
          <h1 className="text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-[#FBF5E6] sm:text-5xl">
            Vedic Astrology Timing Guides for Real Decisions
          </h1>
          <p className="text-base leading-relaxed text-[#D4D5EE]">
            Practical, fear-free guides explaining how exact Lahiri birth-chart math, Vimshottari
            Dasha, and planetary transits pinpoint windows for career switches, marriage, business
            launches, and foreign travel.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <a
              href="/start"
              className="dv-btn-sheen inline-flex min-h-[44px] items-center justify-center rounded-full bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-6 py-2.5 text-sm font-semibold text-[#0E1030] no-underline shadow-[0_8px_22px_rgba(242,169,59,0.28)]"
            >
              Try a free question →
            </a>
            <a
              href="/sample"
              className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-white/15 bg-white/[0.04] px-5 text-sm font-medium text-[#D4D5EE] no-underline hover:border-[#F7B84F]/45 hover:text-[#FBF5E6]"
            >
              See a sample answer →
            </a>
          </div>
        </section>

        {/* English Timing Guides */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold tracking-tight text-[#FBF5E6]">
            English Timing Guides
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {TOPIC_PAGES_EN.map((topic) => (
              <a
                key={topic.path}
                href={topic.path}
                data-testid={`guides-hub-en-${topic.slug}`}
                className="dv-card-lift group flex flex-col justify-between rounded-[20px] border border-white/12 bg-[#12163D]/80 p-6 no-underline transition-colors hover:border-[#F7B84F]/45"
              >
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F2A93B]">
                    {topic.eyebrow}
                  </p>
                  <h3 className="mt-2 text-lg font-semibold leading-snug text-[#FBF5E6] group-hover:text-[#F7B84F]">
                    {topic.h1}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#D4D5EE]">
                    {topic.subheadline}
                  </p>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-white/8 pt-3 text-xs font-medium text-[#6FE3A5]">
                  <span>Read timing guide</span>
                  <span aria-hidden="true">→</span>
                </div>
              </a>
            ))}
          </div>
        </section>

        {/* Hindi Timing Guides */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold tracking-tight text-[#FBF5E6]">
              हिन्दी वैदिक समय गाइड (Hindi Guides)
            </h2>
            <a
              href="/hi"
              hrefLang={shouldIndexRashiAndHindi() ? 'hi' : undefined}
              className="text-xs font-medium text-[#F7B84F] no-underline hover:underline"
            >
              दिव्यांतर हिन्दी होम →
            </a>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {TOPIC_PAGES_HI.map((topic) => (
              <a
                key={topic.path}
                href={topic.path}
                hrefLang={shouldIndexRashiAndHindi() ? 'hi' : undefined}
                data-testid={`guides-hub-hi-${topic.slug}`}
                className="dv-card-lift group flex flex-col justify-between rounded-[20px] border border-white/12 bg-[#12163D]/75 p-6 no-underline transition-colors hover:border-[#F7B84F]/45"
              >
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F2A93B]">
                    {topic.eyebrow}
                  </p>
                  <h3 className="mt-2 text-lg font-semibold leading-snug text-[#FBF5E6] group-hover:text-[#F7B84F]">
                    {topic.h1}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#D4D5EE]">
                    {topic.subheadline}
                  </p>
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-white/8 pt-3 text-xs font-medium text-[#F7B84F]">
                  <span>हिन्दी गाइड पढ़ें</span>
                  <span aria-hidden="true">→</span>
                </div>
              </a>
            ))}
          </div>
        </section>

        {/* Cross-link to All 12 Rashis */}
        <section className="rounded-[22px] border border-white/12 bg-[#12163D]/65 p-6 sm:p-7">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-lg font-semibold text-[#FBF5E6]">
                Explore all 12 Vedic Rashis
              </h2>
              <p className="mt-1 text-sm text-[#B9BBDD]">
                Learn how your Vedic Moon sign shapes decision rhythm across career, money, and
                relationships.
              </p>
            </div>
            <a
              href="/rashi"
              className="inline-flex min-h-[42px] shrink-0 items-center rounded-full border border-[#F7B84F]/45 bg-[#F2A93B]/15 px-5 text-xs font-semibold text-[#F7B84F] no-underline hover:bg-[#F2A93B]/25"
            >
              View 12 Rashis →
            </a>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {RASHI_PAGES.slice(0, 6).map((rashi) => (
              <a
                key={rashi.path}
                href={rashi.path}
                className="inline-flex min-h-[36px] items-center rounded-xl border border-white/10 bg-[#0E1030]/75 px-3 text-xs font-medium text-[#D4D5EE] no-underline hover:border-[#F7B84F]/45 hover:text-[#FBF5E6]"
              >
                {rashi.sanskritName} ({rashi.englishName})
              </a>
            ))}
          </div>
        </section>
      </div>
    </PublicSiteLayout>
  );
};
