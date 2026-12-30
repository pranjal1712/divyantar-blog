import React from 'react';
import {
  TOPIC_PAGE_BY_PATH,
  TOPIC_PAGES_EN,
  TOPIC_PAGES_HI,
  type TopicSlug,
} from '../../../config/contentPages';
import {shouldIndexRashiAndHindi} from '../../../config/publicSeo';
import {ContentInternalLinks} from '../public/ContentInternalLinks';
import {PublicQuestionBox} from '../public/PublicQuestionBox';
import {PublicSiteLayout} from '../public/PublicSiteLayout';

export interface PublicTopicPageProps {
  slug: TopicSlug;
  lang: 'en' | 'hi';
}

export const PublicTopicPage: React.FC<PublicTopicPageProps> = ({slug, lang}) => {
  const path = lang === 'hi' ? `/hi/${slug}` : `/${slug}`;
  const topic = TOPIC_PAGE_BY_PATH[path] ?? TOPIC_PAGES_EN[0];
  const siblingTopics = lang === 'hi' ? TOPIC_PAGES_HI : TOPIC_PAGES_EN;
  const isHi = topic.lang === 'hi';

  return (
    <PublicSiteLayout activePath={topic.path} testId={`public-topic-${topic.lang}-${topic.slug}`}>
      <div className="mx-auto max-w-[880px] space-y-10">
        {/* Top bar: Breadcrumb + Language switch */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-[#9EA2CC]">
            <a
              href={isHi ? '/hi' : '/'}
              className="inline-flex min-h-[44px] items-center text-[#B9BBDD] no-underline hover:text-[#F7B84F]"
            >
              {isHi ? 'होम' : 'Home'}
            </a>
            <span aria-hidden="true">/</span>
            <a
              href="/guides"
              className="inline-flex min-h-[44px] items-center text-[#B9BBDD] no-underline hover:text-[#F7B84F]"
            >
              {isHi ? 'समय गाइड' : 'Timing Guides'}
            </a>
            <span aria-hidden="true">/</span>
            <span className="text-[#F7B84F]">{topic.eyebrow}</span>
          </nav>

          <a
            href={topic.alternatePath}
            hrefLang={shouldIndexRashiAndHindi() ? (isHi ? 'en' : 'hi') : undefined}
            data-testid="topic-lang-switch"
            className="inline-flex min-h-[44px] items-center rounded-full border border-white/15 bg-white/[0.04] px-4 text-xs font-medium text-[#D4D5EE] no-underline transition-colors hover:border-[#F7B84F]/50 hover:text-[#FBF5E6]"
          >
            {isHi ? 'Read in English' : 'हिन्दी में पढ़ें'}
          </a>
        </div>

        {/* Hero Header */}
        <section className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
            {topic.eyebrow}
          </p>
          <h1 className="text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-[#FBF5E6] sm:text-4xl">
            {topic.h1}
          </h1>
          <p className="max-w-3xl text-base leading-relaxed text-[#D4D5EE]">
            {topic.subheadline}
          </p>
        </section>

        {/* Embedded Question Box */}
        <PublicQuestionBox
          heading={topic.ctaHeading}
          subtext={topic.ctaSubtext}
          placeholder={topic.sampleQuestion}
          buttonLabel={topic.ctaButtonLabel}
          quickChips={topic.quickChips}
          source={`topic_${topic.lang}_${topic.slug}`}
          lang={topic.lang}
          testId="topic-question-box"
        />

        {/* Editorial Body (~400 words) */}
        <article className="space-y-8 rounded-[22px] border border-white/12 bg-[#12163D]/75 p-6 sm:p-8">
          {topic.sections.map((section) => (
            <section key={section.heading} className="space-y-3">
              <h2 className="text-xl font-semibold tracking-tight text-[#FBF5E6]">
                {section.heading}
              </h2>
              {section.paragraphs.map((p) => (
                <p key={p.slice(0, 32)} className="text-[15px] leading-relaxed text-[#D4D5EE]">
                  {p}
                </p>
              ))}
            </section>
          ))}
        </article>

        {/* 3 Grounded FAQs (matching FAQPage JSON-LD) */}
        <section
          data-testid="topic-faq-section"
          className="space-y-4 rounded-[22px] border border-white/12 bg-white/[0.03] p-6 sm:p-7"
        >
          <h2 className="text-xl font-semibold tracking-tight text-[#FBF5E6]">
            {isHi ? 'अक्सर पूछे जाने वाले प्रश्न' : 'Frequently asked questions'}
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            {topic.faqs.map((faq) => (
              <div
                key={faq.q}
                className="rounded-xl border border-white/10 bg-[#141740]/75 p-4"
              >
                <h3 className="text-sm font-semibold leading-snug text-[#F7B84F]">{faq.q}</h3>
                <p className="mt-2 text-xs leading-relaxed text-[#D4D5EE]">{faq.a}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Internal Linking: Related Rashis, Related Guides & Free Question CTA */}
        <ContentInternalLinks lang={topic.lang} currentPath={topic.path} />

        {/* Related Timing Guides */}
        <section className="space-y-3 border-t border-white/10 pt-7">
          <h2 className="text-base font-semibold text-[#FBF5E6]">
            {isHi ? 'अन्य वैदिक समय मार्गदर्शिकाएँ' : 'More Vedic timing guides'}
          </h2>
          <div className="flex flex-wrap gap-2.5">
            {siblingTopics.map((item) => (
              <a
                key={item.path}
                href={item.path}
                className={`inline-flex min-h-[40px] items-center rounded-xl border px-4 text-xs font-medium no-underline transition-colors ${
                  item.path === topic.path
                    ? 'border-[#F7B84F]/70 bg-[#F2A93B]/15 text-[#FBF5E6]'
                    : 'border-white/12 bg-white/[0.03] text-[#B9BBDD] hover:border-[#F7B84F]/40 hover:text-[#FBF5E6]'
                }`}
              >
                {item.eyebrow}
              </a>
            ))}
            <a
              href="/sample"
              className="inline-flex min-h-[40px] items-center rounded-xl border border-white/12 bg-white/[0.03] px-4 text-xs font-medium text-[#F7B84F] no-underline hover:border-[#F7B84F]/45"
            >
              {isHi ? 'नमूना उत्तर देखें →' : 'See a sample answer →'}
            </a>
          </div>
        </section>
      </div>
    </PublicSiteLayout>
  );
};
