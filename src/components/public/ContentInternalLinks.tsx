import React from 'react';
import {
  RASHI_PAGES,
  TOPIC_PAGES_EN,
  TOPIC_PAGES_HI,
  type ZodiacSlug,
} from '../../../config/contentPages';
import {ZodiacGlyphGroup} from './AstroGlyphIcons';

export interface ContentInternalLinksProps {
  lang?: 'en' | 'hi';
  currentPath: string;
  currentRashiSlug?: ZodiacSlug;
}

/**
 * Reusable SEO internal linking block rendered on every Rashi, topic, and Hindi page:
 * - Related Vedic Rashis (4 contextual signs + link to /rashi hub)
 * - Related Timing Guides (sibling guides + link to /guides hub)
 * - Prominent "Try a free question" CTA link to /start
 */
export const ContentInternalLinks: React.FC<ContentInternalLinksProps> = ({
  lang = 'en',
  currentPath,
  currentRashiSlug,
}) => {
  const isHi = lang === 'hi';
  const topics = isHi ? TOPIC_PAGES_HI : TOPIC_PAGES_EN;
  const relatedTopics = topics.filter((t) => t.path !== currentPath);

  // Pick 4 related Rashis deterministically (different from currentRashiSlug if present)
  const currentIdx = currentRashiSlug
    ? RASHI_PAGES.findIndex((r) => r.slug === currentRashiSlug)
    : -1;
  const relatedRashis =
    currentIdx >= 0
      ? [1, 4, 7, 10].map((offset) => RASHI_PAGES[(currentIdx + offset) % RASHI_PAGES.length])
      : RASHI_PAGES.slice(0, 4);

  return (
    <section
      data-testid="content-internal-links"
      aria-label={isHi ? 'संबंधित मार्गदर्शिकाएँ और राशियाँ' : 'Related Rashis and timing guides'}
      className="space-y-6 rounded-[22px] border border-white/12 bg-[#12163D]/70 p-6 sm:p-7"
    >
      <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-center">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#F2A93B]">
            {isHi ? 'अपनी कुंडली से जानें' : 'CONTINUE EXPLORING'}
          </p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight text-[#FBF5E6]">
            {isHi
              ? 'संबंधित राशियाँ, समय गाइड और आपका मुफ़्त प्रश्न'
              : 'Related Rashis, timing guides & your free question'}
          </h2>
        </div>
        <a
          href="/start"
          data-testid="internal-links-free-cta"
          className="dv-btn-sheen inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-5 py-2.5 text-sm font-semibold text-[#0E1030] no-underline shadow-[0_8px_22px_rgba(242,169,59,0.28)]"
        >
          {isHi ? 'मुफ़्त प्रश्न पूछें →' : 'Try a free question →'}
        </a>
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#9EA2CC]">
              {isHi ? 'संबंधित वैदिक राशियाँ' : 'Related Vedic Rashis'}
            </h3>
            <a
              href="/rashi"
              className="text-xs font-medium text-[#F7B84F] no-underline hover:underline"
            >
              {isHi ? 'सभी 12 राशियाँ →' : 'All 12 Rashis →'}
            </a>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {relatedRashis.map((r) => (
              <a
                key={r.slug}
                href={r.path}
                className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#0E1030]/75 px-3 py-2.5 text-xs font-medium text-[#D4D5EE] no-underline transition-colors hover:border-[#F7B84F]/45 hover:text-[#FBF5E6]"
              >
                <svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <ZodiacGlyphGroup
                    sign={r.iconKey}
                    x={10}
                    y={10}
                    size={13}
                    color="#F7B84F"
                    opacity={0.9}
                    strokeWidth={1.6}
                  />
                </svg>
                <span>
                  {r.sanskritName} ({r.englishName})
                </span>
              </a>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-[#9EA2CC]">
              {isHi ? 'संबंधित समय गाइड' : 'Related Timing Guides'}
            </h3>
            <a
              href="/guides"
              className="text-xs font-medium text-[#F7B84F] no-underline hover:underline"
            >
              {isHi ? 'सभी गाइड →' : 'All guides →'}
            </a>
          </div>
          <div className="flex flex-wrap gap-2">
            {relatedTopics.map((t) => (
              <a
                key={t.path}
                href={t.path}
                className="inline-flex min-h-[38px] items-center rounded-xl border border-white/10 bg-[#0E1030]/75 px-3.5 text-xs font-medium text-[#D4D5EE] no-underline transition-colors hover:border-[#F7B84F]/45 hover:text-[#FBF5E6]"
              >
                {t.eyebrow}
              </a>
            ))}
            <a
              href="/sample"
              className="inline-flex min-h-[38px] items-center rounded-xl border border-[#4FCB8A]/30 bg-[#4FCB8A]/[0.08] px-3.5 text-xs font-medium text-[#6FE3A5] no-underline hover:border-[#4FCB8A]/55"
            >
              {isHi ? 'नमूना उत्तर देखें' : 'Sample chart answer'}
            </a>
          </div>
        </div>
      </div>
    </section>
  );
};
