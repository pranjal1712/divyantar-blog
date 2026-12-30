import React from 'react';
import type {QuestionGuidePageContent} from '../../../config/questionPages';
import {trackAnalyticsEvent} from '../../lib/analytics';
import {PublicSiteLayout} from '../public/PublicSiteLayout';

export interface PublicQuestionGuidePageProps {
  page: QuestionGuidePageContent;
}

const SIGNAL_BADGE_STYLES: Record<
  QuestionGuidePageContent['example']['rows'][number]['signal'],
  string
> = {
  Supportive: 'border-[#6FE3A5]/40 bg-[#6FE3A5]/15 text-[#6FE3A5]',
  Prepare: 'border-[#F7B84F]/40 bg-[#F7B84F]/15 text-[#F7B84F]',
  Mixed: 'border-white/20 bg-white/10 text-[#D4D5EE]',
  Careful: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
};

export const PublicQuestionGuidePage: React.FC<PublicQuestionGuidePageProps> = ({page}) => {
  return (
    <PublicSiteLayout activePath={page.path} testId={`question-guide-page-${page.slug}`}>
      <article className="mx-auto max-w-[900px] space-y-10 py-2 sm:py-6">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="text-xs text-[#9EA2CC]">
          <ol className="flex flex-wrap items-center gap-2">
            <li>
              <a href="/" className="no-underline hover:text-[#F7B84F]">
                Home
              </a>
            </li>
            <li aria-hidden="true">/</li>
            <li className="text-[#FBF5E6]" aria-current="page">
              {page.eyebrow}
            </li>
          </ol>
        </nav>

        {/* Header */}
        <header className="space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
            {page.eyebrow}
          </p>
          <h1 className="text-3xl font-semibold leading-[1.15] tracking-[-0.025em] text-[#FBF5E6] sm:text-4xl lg:text-[2.65rem]">
            {page.h1}
          </h1>
          <p className="max-w-3xl text-base leading-relaxed text-[#D4D5EE] sm:text-[17px]">
            {page.intro}
          </p>

          {/* Astrologer review & update metadata placeholders */}
          <div
            data-testid="question-guide-review-meta"
            className="flex flex-wrap items-center gap-x-5 gap-y-2 border-y border-white/10 py-3 text-xs text-[#B9BBDD]"
          >
            <span className="font-medium text-[#FBF5E6]">{page.checkedByText}</span>
            <span aria-hidden="true" className="text-white/25">
              ·
            </span>
            <span>{page.updatedText}</span>
            <span aria-hidden="true" className="text-white/25">
              ·
            </span>
            <span>Classical basis: {page.classicalSources.join(' & ')}</span>
          </div>

          {/* Primary CTA */}
          <div className="pt-2">
            <a
              href={page.ctaHref}
              data-testid="question-guide-primary-cta"
              onClick={() =>
                trackAnalyticsEvent('start_free_click', {
                  source: page.slug,
                  has_question: true,
                })
              }
              className="dv-btn-sheen inline-flex min-h-[48px] items-center justify-center rounded-full bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-6 py-3 text-sm font-semibold text-[#0E1030] no-underline shadow-[0_10px_28px_rgba(242,169,59,0.28)] transition-transform duration-150 hover:-translate-y-0.5 active:translate-y-0 sm:text-[15px]"
            >
              {page.ctaLabel} →
            </a>
            <p className="mt-2 text-xs text-[#9EA2CC]">{page.ctaSubtext}</p>
          </div>
        </header>

        {/* Core Astrological Sections (Houses, Dasha, Transits) */}
        <div className="space-y-8">
          {page.sections.map((section) => (
            <section
              key={section.id}
              id={section.id}
              className="space-y-4 rounded-[22px] border border-white/12 bg-[#12163D]/80 p-6 sm:p-7"
            >
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F2A93B]">
                {section.eyebrow}
              </p>
              <h2 className="text-2xl font-semibold tracking-tight text-[#FBF5E6]">
                {section.heading}
              </h2>
              <div className="space-y-3 text-sm leading-relaxed text-[#D4D5EE] sm:text-[15px]">
                {section.paragraphs.map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
              </div>
              {section.bullets && section.bullets.length > 0 && (
                <ul className="grid gap-3 pt-1 sm:grid-cols-2">
                  {section.bullets.map((b) => (
                    <li
                      key={b.label}
                      className="rounded-xl border border-white/10 bg-[#0E1030]/80 p-4"
                    >
                      <p className="text-sm font-semibold text-[#F7B84F]">{b.label}</p>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#D4D5EE] sm:text-[13px]">
                        {b.detail}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        {/* Fictional Example Table (Meera: Dec 2026 to Apr 2027) */}
        <section
          data-testid="question-guide-example-section"
          className="space-y-4 rounded-[22px] border border-[#F2A93B]/28 bg-[#141740]/85 p-6 sm:p-7"
        >
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#6FE3A5]">
            WORKED EXAMPLE · FICTIONAL CHART
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-[#FBF5E6]">
            {page.example.heading}
          </h2>
          <p className="text-sm leading-relaxed text-[#D4D5EE]">{page.example.subtitle}</p>

          <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#0D102D]/85">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs sm:text-[13px]">
              <thead>
                <tr className="border-b border-white/12 bg-white/[0.03] text-[11px] uppercase tracking-wider text-[#9EA2CC]">
                  <th className="px-4 py-3 font-semibold">Month</th>
                  <th className="px-4 py-3 font-semibold">Dasha &amp; transit factors</th>
                  <th className="px-4 py-3 font-semibold">Signal</th>
                  <th className="px-4 py-3 font-semibold">Practical step</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {page.example.rows.map((row) => (
                  <tr key={row.month} className="align-top text-[#D4D5EE]">
                    <td className="whitespace-nowrap px-4 py-3 font-semibold text-[#FBF5E6]">
                      {row.month}
                    </td>
                    <td className="px-4 py-3 leading-relaxed">{row.dashaAndTransit}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold ${SIGNAL_BADGE_STYLES[row.signal]}`}
                      >
                        {row.signal}
                      </span>
                    </td>
                    <td className="px-4 py-3 leading-relaxed text-[#FBF5E6]">{row.practicalStep}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-[#9EA2CC]">{page.example.profileNote}</p>
        </section>

        {/* Switch / Wait / Promotion Framework */}
        <section
          data-testid="question-guide-framework-section"
          className="space-y-4 rounded-[22px] border border-white/12 bg-[#12163D]/80 p-6 sm:p-7"
        >
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F2A93B]">
            DECISION FRAMEWORK
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-[#FBF5E6]">
            {page.framework.heading}
          </h2>
          <p className="text-sm leading-relaxed text-[#D4D5EE]">{page.framework.intro}</p>

          <div className="grid gap-4 sm:grid-cols-3">
            {page.framework.items.map((item) => (
              <div
                key={item.key}
                className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0E1030]/85 p-5"
              >
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F7B84F]">
                    {item.tag}
                  </p>
                  <h3 className="text-lg font-semibold text-[#FBF5E6]">{item.title}</h3>
                  <p className="text-xs leading-relaxed text-[#D4D5EE]">{item.chartSignals}</p>
                </div>
                <div className="mt-4 border-t border-white/10 pt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6FE3A5]">
                    Practical focus
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#FBF5E6]">{item.whatToDo}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* What a kundli cannot tell you */}
        <section
          data-testid="question-guide-limitations-section"
          className="space-y-3 rounded-[22px] border border-white/12 bg-[#12163D]/70 p-6 sm:p-7"
        >
          <h2 className="text-2xl font-semibold tracking-tight text-[#FBF5E6]">
            {page.limitations.heading}
          </h2>
          <p className="text-sm leading-relaxed text-[#D4D5EE]">{page.limitations.intro}</p>
          <ul className="space-y-2 pt-1 text-sm leading-relaxed text-[#D4D5EE]">
            {page.limitations.points.map((pt) => (
              <li key={pt} className="flex items-start gap-2.5">
                <span className="mt-1 text-xs text-[#F7B84F]" aria-hidden="true">
                  •
                </span>
                <span>{pt}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* FAQs */}
        <section
          data-testid="question-guide-faqs-section"
          className="space-y-4 rounded-[22px] border border-white/12 bg-[#12163D]/80 p-6 sm:p-7"
        >
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#F2A93B]">
            FREQUENTLY ASKED QUESTIONS
          </p>
          <div className="divide-y divide-white/10">
            {page.faqs.map((faq) => (
              <div key={faq.q} className="py-4 first:pt-1 last:pb-1">
                <h2 className="text-lg font-semibold tracking-tight text-[#FBF5E6]">{faq.q}</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#D4D5EE]">{faq.a}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Closing CTA */}
        <section className="flex flex-col justify-between gap-4 rounded-2xl border border-[#F2A93B]/35 bg-[#F2A93B]/10 p-6 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold tracking-tight text-[#FBF5E6]">
              See your own career timing windows
            </h2>
            <p className="text-sm text-[#D4D5EE]">
              Your first kundli question is free — calculated from your exact birth details.
            </p>
          </div>
          <a
            href={page.ctaHref}
            data-testid="question-guide-bottom-cta"
            onClick={() =>
              trackAnalyticsEvent('start_free_click', {
                source: `${page.slug}_bottom`,
                has_question: true,
              })
            }
            className="dv-btn-sheen inline-flex min-h-[46px] shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-6 py-2.5 text-sm font-semibold text-[#0E1030] no-underline shadow-[0_8px_24px_rgba(242,169,59,0.28)] transition-transform duration-150 hover:-translate-y-0.5 active:translate-y-0"
          >
            {page.ctaLabel}
          </a>
        </section>

        {/* AI disclosure & non-advice disclaimer */}
        <aside
          data-testid="question-guide-disclosures"
          className="space-y-2 rounded-2xl border border-white/10 bg-[#0B0E2A]/90 p-5 text-xs leading-relaxed text-[#9EA2CC]"
        >
          <p>{page.aiDisclosure}</p>
          <p className="text-[#B9BBDD]">{page.disclaimerLine}</p>
        </aside>
      </article>
    </PublicSiteLayout>
  );
};
