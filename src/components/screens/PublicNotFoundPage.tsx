import React from 'react';
import {PublicSiteLayout} from '../public/PublicSiteLayout';

export const PublicNotFoundPage: React.FC = () => {
  return (
    <PublicSiteLayout activePath="/" testId="public-not-found-page">
      <div className="mx-auto max-w-2xl space-y-6 py-10 text-center">
        <p className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-[#F2A93B]">
          404 · PAGE NOT FOUND
        </p>
        <h1 className="text-3xl font-semibold tracking-[-0.025em] text-[#FBF5E6] sm:text-4xl">
          This chart coordinate doesn’t exist.
        </h1>
        <p className="mx-auto max-w-lg text-sm leading-relaxed text-[#D4D5EE]">
          The page you looked for may have moved or the link may be mistyped. Head back to the
          home page or ask your first Vedic birth-chart question free.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <a
            href="/"
            className="inline-flex min-h-[46px] items-center justify-center rounded-full border border-white/18 bg-white/[0.06] px-6 text-sm font-semibold text-[#FBF5E6] no-underline hover:bg-white/12"
          >
            Back to Home
          </a>
          <a
            href="/start"
            className="dv-btn-sheen inline-flex min-h-[46px] items-center justify-center rounded-full bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-6 text-sm font-semibold text-[#0E1030] no-underline shadow-[0_10px_24px_rgba(242,169,59,0.28)]"
          >
            Get my free answer →
          </a>
        </div>

        <nav
          aria-label="Helpful links"
          className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-white/10 pt-6 text-xs text-[#B9BBDD]"
        >
          <a href="/career-astrology" className="no-underline hover:text-[#F7B84F]">
            Career Astrology
          </a>
          <a href="/marriage-timing" className="no-underline hover:text-[#F7B84F]">
            Marriage Timing
          </a>
          <a href="/business-timing" className="no-underline hover:text-[#F7B84F]">
            Business Timing
          </a>
          <a href="/foreign-travel-yoga" className="no-underline hover:text-[#F7B84F]">
            Foreign Travel Yoga
          </a>
          <a href="/pricing" className="no-underline hover:text-[#F7B84F]">
            Pricing
          </a>
          <a href="/hi" className="no-underline hover:text-[#F7B84F]">
            हिन्दी
          </a>
        </nav>
      </div>
    </PublicSiteLayout>
  );
};
