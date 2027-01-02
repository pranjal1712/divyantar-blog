import React from 'react';
import {
  RASHI_BY_SLUG,
  RASHI_PAGES,
  type ZodiacSlug,
} from '../../../config/contentPages';
import {ZodiacGlyphGroup} from '../public/AstroGlyphIcons';
import {ContentInternalLinks} from '../public/ContentInternalLinks';
import {PublicQuestionBox} from '../public/PublicQuestionBox';
import {PublicSiteLayout} from '../public/PublicSiteLayout';

export interface PublicRashiPageProps {
  slug: ZodiacSlug;
}

export const PublicRashiPage: React.FC<PublicRashiPageProps> = ({slug}) => {
  const rashi = RASHI_BY_SLUG[slug] ?? RASHI_PAGES[0];

  return (
    <PublicSiteLayout activePath={rashi.path} testId={`public-rashi-${rashi.slug}`}>
      <div className="mx-auto max-w-[920px] space-y-10">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-[#9EA2CC]">
          <a href="/" className="text-[#B9BBDD] no-underline hover:text-[#F7B84F]">
            Home
          </a>
          <span aria-hidden="true">/</span>
          <a href="/rashi" className="text-[#B9BBDD] no-underline hover:text-[#F7B84F]">
            Vedic Rashis
          </a>
          <span aria-hidden="true">/</span>
          <span className="text-[#F7B84F]">
            {rashi.sanskritName} ({rashi.englishName})
          </span>
        </nav>

        {/* Hero Header */}
        <section className="space-y-5">
          <div className="flex items-center gap-4">
            <div className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#F2A93B]/35 bg-[#141740]">
              <svg
                width="30"
                height="30"
                viewBox="0 0 30 30"
                fill="none"
                role="img"
                aria-label={`${rashi.sanskritName} (${rashi.englishName}) zodiac icon`}
              >
                <ZodiacGlyphGroup
                  sign={rashi.iconKey}
                  x={15}
                  y={15}
                  size={20}
                  color="#F7B84F"
                  opacity={0.95}
                  strokeWidth={1.7}
                />
              </svg>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
                VEDIC RASHI · {rashi.hindiName}
              </p>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#B9BBDD]">
                <span>Ruler: {rashi.rulingPlanet}</span>
                <span>Element: {rashi.element}</span>
                <span>Nature: {rashi.quality}</span>
              </div>
            </div>
          </div>

          <h1 className="text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-[#FBF5E6] sm:text-4xl">
            {rashi.headline}
          </h1>
          <p className="max-w-3xl text-base leading-relaxed text-[#D4D5EE]">{rashi.intro}</p>
        </section>

        {/* Core Traits */}
        <section className="rounded-[22px] border border-white/12 bg-[#12163D]/80 p-6 sm:p-7">
          <h2 className="text-xl font-semibold tracking-tight text-[#FBF5E6]">
            Core {rashi.sanskritName} ({rashi.englishName}) traits
          </h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {rashi.traits.map((trait) => (
              <li
                key={trait}
                className="flex items-start gap-2.5 rounded-xl border border-white/8 bg-[#0E1030]/75 p-4 text-sm leading-relaxed text-[#D4D5EE]"
              >
                <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#F7B84F]" aria-hidden="true" />
                <span>{trait}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Career, Money & Relationship Timing Rhythm */}
        <section className="space-y-4">
          <h2 className="text-xl font-semibold tracking-tight text-[#FBF5E6]">
            Decision timing rhythm for {rashi.sanskritName}
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-white/12 bg-[#141740]/80 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F7B84F]">
                Career
              </p>
              <p className="mt-2.5 text-sm leading-relaxed text-[#D4D5EE]">
                {rashi.timingFocus.career}
              </p>
            </div>
            <div className="rounded-2xl border border-white/12 bg-[#141740]/80 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#6FE3A5]">
                Money &amp; Assets
              </p>
              <p className="mt-2.5 text-sm leading-relaxed text-[#D4D5EE]">
                {rashi.timingFocus.money}
              </p>
            </div>
            <div className="rounded-2xl border border-white/12 bg-[#141740]/80 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F4C9B8]">
                Relationships
              </p>
              <p className="mt-2.5 text-sm leading-relaxed text-[#D4D5EE]">
                {rashi.timingFocus.relationships}
              </p>
            </div>
          </div>
        </section>

        {/* Why Your Exact Chart Matters */}
        <section className="rounded-2xl border border-[#4FCB8A]/25 bg-[#4FCB8A]/[0.07] p-6">
          <h2 className="text-lg font-semibold tracking-tight text-[#FBF5E6]">
            Why exact birth-chart timing beats generic horoscopes
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#D4D5EE]">{rashi.whyChartMatters}</p>
        </section>

        {/* Ask Your Timing Question CTA */}
        <PublicQuestionBox
          heading={`Ask your ${rashi.sanskritName} timing question`}
          subtext="Get exact months for career, marriage, or money from your full Vedic birth chart. Your first answer is free."
          placeholder={rashi.sampleQuestion}
          buttonLabel="Ask your timing question →"
          quickChips={rashi.quickChips}
          source={`rashi_${rashi.slug}`}
          testId="rashi-question-box"
        />

        {/* Internal Linking: Related Rashis, Timing Guides & Free Question CTA */}
        <ContentInternalLinks
          lang="en"
          currentPath={rashi.path}
          currentRashiSlug={rashi.slug}
        />

        {/* All 12 Rashis Navigation */}
        <section className="space-y-3 border-t border-white/10 pt-8">
          <h2 className="text-base font-semibold text-[#FBF5E6]">Explore all 12 Vedic Rashis</h2>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
            {RASHI_PAGES.map((item) => {
              const active = item.slug === rashi.slug;
              return (
                <a
                  key={item.slug}
                  href={item.path}
                  aria-current={active ? 'page' : undefined}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium no-underline transition-colors ${
                    active
                      ? 'border-[#F7B84F]/70 bg-[#F2A93B]/15 text-[#FBF5E6]'
                      : 'border-white/10 bg-white/[0.03] text-[#B9BBDD] hover:border-[#F7B84F]/40 hover:text-[#FBF5E6]'
                  }`}
                >
                  <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                    <ZodiacGlyphGroup
                      sign={item.iconKey}
                      x={10}
                      y={10}
                      size={13}
                      color={active ? '#F7B84F' : '#B9BBDD'}
                      opacity={0.9}
                      strokeWidth={1.6}
                    />
                  </svg>
                  <span>
                    {item.sanskritName} ({item.englishName})
                  </span>
                </a>
              );
            })}
          </div>
        </section>
      </div>
    </PublicSiteLayout>
  );
};
