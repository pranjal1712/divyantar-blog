import React from 'react';
import {RASHI_PAGES, TOPIC_PAGES_EN} from '../../../config/contentPages';
import {ZodiacGlyphGroup} from '../public/AstroGlyphIcons';
import {PublicSiteLayout} from '../public/PublicSiteLayout';

export const PublicRashiHubPage: React.FC = () => {
  return (
    <PublicSiteLayout activePath="/rashi" testId="public-rashi-hub-page">
      <div className="mx-auto max-w-[1040px] space-y-10">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-[#9EA2CC]">
          <a href="/" className="text-[#B9BBDD] no-underline hover:text-[#F7B84F]">
            Home
          </a>
          <span aria-hidden="true">/</span>
          <span className="text-[#F7B84F]">Vedic Rashis</span>
        </nav>

        {/* Hero */}
        <section className="max-w-3xl space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
            12 VEDIC RASHIS · SIDEREAL LAHIRI
          </p>
          <h1 className="text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-[#FBF5E6] sm:text-5xl">
            12 Vedic Rashis &amp; Sidereal Timing Signs
          </h1>
          <p className="text-base leading-relaxed text-[#D4D5EE]">
            Explore all 12 Vedic Moon signs (Rashis) from Mesh (Aries) to Meena (Pisces) —
            including ruling planets, core strengths, and how each sign shapes career, money, and
            relationship timing.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <a
              href="/start"
              className="dv-btn-sheen inline-flex min-h-[44px] items-center justify-center rounded-full bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-6 py-2.5 text-sm font-semibold text-[#0E1030] no-underline shadow-[0_8px_22px_rgba(242,169,59,0.28)]"
            >
              Try a free question →
            </a>
            <a
              href="/guides"
              className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-white/15 bg-white/[0.04] px-5 text-sm font-medium text-[#D4D5EE] no-underline hover:border-[#F7B84F]/45 hover:text-[#FBF5E6]"
            >
              Browse timing guides
            </a>
          </div>
        </section>

        {/* 12 Rashis Grid */}
        <section aria-label="All 12 Vedic Rashis" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {RASHI_PAGES.map((rashi) => (
            <a
              key={rashi.slug}
              href={rashi.path}
              data-testid={`rashi-hub-card-${rashi.slug}`}
              className="dv-card-lift group flex flex-col justify-between rounded-[20px] border border-white/12 bg-[#12163D]/80 p-5 no-underline transition-colors hover:border-[#F7B84F]/45"
            >
              <div>
                <div className="flex items-center gap-3.5">
                  <div className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#F2A93B]/30 bg-[#0B0E2A]">
                    <svg
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      role="img"
                      aria-label={`${rashi.sanskritName} (${rashi.englishName}) zodiac icon`}
                    >
                      <ZodiacGlyphGroup
                        sign={rashi.iconKey}
                        x={12}
                        y={12}
                        size={17}
                        color="#F7B84F"
                        opacity={0.95}
                        strokeWidth={1.65}
                      />
                    </svg>
                  </div>
                  <div>
                    <h2 className="text-base font-semibold tracking-tight text-[#FBF5E6] group-hover:text-[#F7B84F]">
                      {rashi.sanskritName} ({rashi.englishName})
                    </h2>
                    <p className="text-xs text-[#9EA2CC]">
                      {rashi.hindiName} · Ruler: {rashi.rulingPlanet} · {rashi.element}
                    </p>
                  </div>
                </div>
                <p className="mt-3.5 text-sm leading-relaxed text-[#D4D5EE]">{rashi.intro}</p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-white/8 pt-3 text-xs font-medium text-[#F7B84F]">
                <span>Read {rashi.sanskritName} timing guide</span>
                <span aria-hidden="true">→</span>
              </div>
            </a>
          ))}
        </section>

        {/* Cross-link to Topic Guides */}
        <section className="rounded-[22px] border border-white/12 bg-[#12163D]/65 p-6 sm:p-7">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-lg font-semibold text-[#FBF5E6]">
                Looking for decision-specific timing guides?
              </h2>
              <p className="mt-1 text-sm text-[#B9BBDD]">
                Read how Vimshottari Dasha and house transits work for career, marriage, business,
                and foreign travel.
              </p>
            </div>
            <a
              href="/guides"
              className="inline-flex min-h-[42px] shrink-0 items-center rounded-full border border-[#F7B84F]/45 bg-[#F2A93B]/15 px-5 text-xs font-semibold text-[#F7B84F] no-underline hover:bg-[#F2A93B]/25"
            >
              All timing guides →
            </a>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {TOPIC_PAGES_EN.map((topic) => (
              <a
                key={topic.path}
                href={topic.path}
                className="inline-flex min-h-[38px] items-center rounded-xl border border-white/10 bg-[#0E1030]/75 px-3.5 text-xs font-medium text-[#D4D5EE] no-underline hover:border-[#F7B84F]/45 hover:text-[#FBF5E6]"
              >
                {topic.eyebrow}
              </a>
            ))}
          </div>
        </section>
      </div>
    </PublicSiteLayout>
  );
};
