import React from 'react';
import {SUPPORT_EMAIL, SUPPORT_WHATSAPP, SUPPORT_WHATSAPP_URL} from '../../../config/brand';
import {RevealOnScroll} from '../public/CosmicVisuals';
import {PublicSiteLayout} from '../public/PublicSiteLayout';
import {WhatsAppIcon} from '../WhatsAppIcon';

const ABOUT_PILLARS = [
  {
    title: 'Rooted in tradition',
    body: 'Trained under a third-generation Vedic astrologer focused on calm, accurate timing rather than fear or superstition.',
    icon: (
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <circle cx="14" cy="14" r="10.5" stroke="#F7B84F" strokeOpacity="0.32" strokeWidth="1" strokeDasharray="2 3" />
        <g className="dv-pillar-orbit">
          <circle cx="14" cy="3.5" r="2" fill="#F7B84F" />
        </g>
        <circle cx="14" cy="14" r="6" stroke="#F7B84F" strokeWidth="1.4" />
        <circle cx="14" cy="14" r="2.2" fill="#FBF5E6" />
      </svg>
    ),
  },
  {
    title: 'Practical by design',
    body: 'Built with professionals from IIT, ISB and more to turn timing windows into concrete, real-world next steps.',
    icon: (
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <circle cx="14" cy="14" r="10.5" stroke="#6FE3A5" strokeOpacity="0.28" strokeWidth="1" strokeDasharray="2 3" />
        <g className="dv-pillar-orbit-rev">
          <circle cx="24.5" cy="14" r="1.9" fill="#6FE3A5" />
        </g>
        <rect x="7" y="7" width="14" height="14" rx="3" stroke="#F7B84F" strokeWidth="1.4" />
        <path
          d="M10.8 14.2L13 16.4L17.4 12"
          stroke="#6FE3A5"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    title: 'Private and precise',
    body: 'Exact sidereal birth-chart math with Lahiri ayanamsa; your birth details stay encrypted in India and are never sold.',
    icon: (
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <circle cx="14" cy="14" r="10.5" stroke="#F7B84F" strokeOpacity="0.3" strokeWidth="1" strokeDasharray="2 3" />
        <g className="dv-pillar-orbit">
          <circle cx="14" cy="24.5" r="1.9" fill="#F7B84F" />
        </g>
        <path
          d="M14 7.2L19.5 9.6V13.8C19.5 17.2 17.1 19.9 14 21C10.9 19.9 8.5 17.2 8.5 13.8V9.6L14 7.2Z"
          stroke="#F7B84F"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <path
          d="M11.8 14.2L13.3 15.7L16.4 12.6"
          stroke="#F7B84F"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
];

const METHODOLOGY_STEPS = [
  {
    label: '01 · SIDEREAL MATH',
    title: 'Lahiri Ayanamsa & exact coordinates',
    detail:
      'Every chart is calculated from your exact date, time, and city coordinates using the standard Indian Lahiri (Chitrapaksha) ayanamsa — never generic Sun-sign horoscopes.',
  },
  {
    label: '02 · TIMING LAYERS',
    title: 'Vimshottari Dasha & planetary transits',
    detail:
      'We combine your active Mahadasha, Antardasha, and Pratyantardasha periods with live Jupiter, Saturn, Rahu-Ketu, and faster transits over your Lagna and Moon chart.',
  },
  {
    label: '03 · PRACTICAL STEPS',
    title: 'Reviewed for clarity, zero fear',
    detail:
      'Our ISB/IIT product and guidance team structures every reading into a clear verdict, Supportive vs. Careful month windows, and grounded actions you can execute right away.',
  },
];

export const ABOUT_QA_ITEMS: ReadonlyArray<{question: string; answer: string}> = [
  {
    question: 'What is Divyantar?',
    answer:
      'Divyantar is a Vedic astrology web app. You ask a real-life question about career, marriage or money, and get an answer from your birth chart (kundli) with timing windows and practical steps.',
  },
  {
    question: 'Is Divyantar free?',
    answer: 'Your first question is free. After that, question packs start at ₹99.',
  },
  {
    question: 'Who writes the answers?',
    answer:
      'AI writes each answer from your chart calculation. The approach is guided by a third-generation Vedic astrologer.',
  },
  {
    question: 'Do I need my exact birth time?',
    answer:
      'No. You can enter an approximate time or mark it as unknown, but the timing will be less precise.',
  },
  {
    question: 'Which languages does it support?',
    answer: 'English, Hindi and Hinglish.',
  },
];

export const PublicAboutPage: React.FC = () => {
  return (
    <PublicSiteLayout activePath="/about" testId="public-about-page">
      <div className="mx-auto max-w-[960px] space-y-12 py-4 sm:py-8">
        <section className="max-w-2xl space-y-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#F2A93B]">
            ABOUT DIVYANTAR
          </p>
          <h1 className="text-3xl font-semibold leading-[1.12] tracking-[-0.03em] text-[#FBF5E6] sm:text-5xl">
            Vedic astrology, made clear and practical
          </h1>
          <p className="text-base leading-relaxed text-[#D4D5EE]">
            Divyantar turns your Vedic birth chart into clear timing and practical steps for career,
            money and relationships — guided by a third-generation Vedic astrologer lineage and
            built with alumni from ISB and IIT. No fear, no remedy upsell.
          </p>
        </section>

        <section className="grid gap-5 sm:grid-cols-3">
          {ABOUT_PILLARS.map((pillar, idx) => (
            <RevealOnScroll key={pillar.title} delayMs={idx * 90} tiltIn>
              <div className="dv-card-lift flex h-full flex-col rounded-[22px] border border-white/12 bg-[#12163D]/85 p-6">
                <div
                  data-testid={`about-pillar-orbit-${idx}`}
                  className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-white/12 bg-[#0B0E2A]"
                >
                  {pillar.icon}
                </div>
                <h2 className="mt-4 text-lg font-semibold tracking-tight text-[#FBF5E6]">
                  {pillar.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#D4D5EE]">{pillar.body}</p>
              </div>
            </RevealOnScroll>
          ))}
        </section>

        {/* E-E-A-T Methodology & Team Trust Section */}
        <section
          data-testid="about-methodology-section"
          className="space-y-5 rounded-[24px] border border-white/12 bg-[#12163D]/75 p-6 sm:p-8"
        >
          <div className="max-w-2xl space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#6FE3A5]">
              OUR VEDIC METHODOLOGY
            </p>
            <h2 className="text-2xl font-semibold tracking-tight text-[#FBF5E6]">
              How we calculate and verify every timing window
            </h2>
            <p className="text-sm leading-relaxed text-[#D4D5EE]">
              Every reading blends classical Jyotish rules passed down through our 3rd-generation
              astrologer lineage with repeatable astronomical math and structured decision science
              developed by alumni from ISB and IIT.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {METHODOLOGY_STEPS.map((step) => (
              <div
                key={step.label}
                className="rounded-2xl border border-white/10 bg-[#0E1030]/80 p-5"
              >
                <p className="font-mono text-[11px] font-semibold tracking-[0.14em] text-[#F7B84F]">
                  {step.label}
                </p>
                <h3 className="mt-2 text-base font-semibold text-[#FBF5E6]">{step.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-[#D4D5EE]">{step.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Direct Q&A (visible H2 questions and answers in server HTML, not collapsed) */}
        <section
          data-testid="about-qa-section"
          className="space-y-4 rounded-[24px] border border-white/12 bg-[#12163D]/75 p-6 sm:p-8"
        >
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#F2A93B]">
            COMMON QUESTIONS
          </p>
          <div className="divide-y divide-white/10">
            {ABOUT_QA_ITEMS.map((item) => (
              <div key={item.question} className="py-4 first:pt-1 last:pb-1">
                <h2 className="text-lg font-semibold tracking-tight text-[#FBF5E6] sm:text-xl">
                  {item.question}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#D4D5EE] sm:text-[15px]">
                  {item.answer}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Trust, Support & Refund Assurance */}
        <section
          data-testid="about-trust-support"
          className="grid gap-5 rounded-[24px] border border-[#F2A93B]/25 bg-[#141740]/75 p-6 sm:grid-cols-2 sm:p-8"
        >
          <div className="space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#F2A93B]">
              REAL HUMAN SUPPORT
            </p>
            <h2 className="text-xl font-semibold text-[#FBF5E6]">
              Questions about your chart, billing, or privacy?
            </h2>
            <p className="text-sm leading-relaxed text-[#D4D5EE]">
              Reach our team directly — we usually respond within 24 hours. Failed answers
              automatically restore your credit, and unused packs are covered by our transparent{' '}
              <a
                href="/refund-policy"
                className="font-medium text-[#F7B84F] underline underline-offset-4 hover:text-[#FBF5E6]"
              >
                Refund &amp; Cancellation Policy
              </a>
              .
            </p>
          </div>

          <div className="flex flex-col justify-center gap-3 text-sm">
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="inline-flex min-h-[44px] items-center justify-between rounded-xl border border-white/12 bg-[#0E1030]/85 px-4 py-2.5 text-[#FBF5E6] no-underline hover:border-[#F7B84F]/50"
            >
              <span className="text-xs uppercase tracking-[0.12em] text-[#9EA2CC]">Email</span>
              <span className="font-medium text-[#F7B84F]">{SUPPORT_EMAIL}</span>
            </a>
            {SUPPORT_WHATSAPP.trim().length > 0 && (
              <a
                href={SUPPORT_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center justify-between rounded-xl border border-white/12 bg-[#0E1030]/85 px-4 py-2.5 text-[#FBF5E6] no-underline hover:border-[#6FE3A5]/50"
              >
                <span className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.12em] text-[#9EA2CC]">
                  <WhatsAppIcon size={15} />
                  WhatsApp
                </span>
                <span className="font-medium text-[#6FE3A5]">{SUPPORT_WHATSAPP}</span>
              </a>
            )}
            <div className="flex flex-wrap gap-3 pt-1 text-xs">
              <a href="/refund-policy" className="text-[#B9BBDD] underline underline-offset-4 hover:text-[#F7B84F]">
                Refund Policy
              </a>
              <a href="/privacy" className="text-[#B9BBDD] underline underline-offset-4 hover:text-[#F7B84F]">
                Privacy &amp; DPDP Notice
              </a>
              <a href="/sample" className="text-[#B9BBDD] underline underline-offset-4 hover:text-[#F7B84F]">
                See a sample answer
              </a>
            </div>
          </div>
        </section>

        <RevealOnScroll delayMs={120}>
          <section className="flex flex-wrap items-center gap-4 border-t border-white/10 pt-8">
            <a
              href="/start"
              className="dv-btn-sheen inline-flex min-h-[48px] items-center justify-center rounded-full bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-8 py-3 text-[15px] font-semibold text-[#0E1030] no-underline shadow-[0_12px_30px_rgba(242,169,59,0.3)] transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0"
            >
              Start free →
            </a>
            <a
              href="/guides"
              className="inline-flex min-h-[48px] items-center justify-center rounded-full border border-white/15 bg-white/[0.04] px-6 text-sm font-medium text-[#D4D5EE] no-underline hover:border-[#F7B84F]/45 hover:text-[#FBF5E6]"
            >
              Explore timing guides
            </a>
          </section>
        </RevealOnScroll>
      </div>
    </PublicSiteLayout>
  );
};
