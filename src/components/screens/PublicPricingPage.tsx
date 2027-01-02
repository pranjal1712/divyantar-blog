import React, {useEffect, useState} from 'react';
import {PRICING_FAQS} from '../../../config/contentPages';
import {getPublicAuthConfig} from '../../lib/publicApi';
import {BILLING_CATALOG_ITEMS} from '../../lib/pricingCatalog';
import type {BillingCatalogItem} from '../../types/v2BuildB';
import {RevealOnScroll} from '../public/CosmicVisuals';
import {PublicSiteLayout} from '../public/PublicSiteLayout';

export interface PublicPricingPageProps {
  initialPaywallMode?: 'beta' | 'live';
  initialSubscriptionsEnabled?: boolean;
}

function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

const PlanCard: React.FC<{
  item: BillingCatalogItem;
  footnote?: string;
  ctaLabel?: string;
  ctaHref?: string;
  testId?: string;
}> = ({item, footnote, ctaLabel, ctaHref, testId}) => {
  const isMonthly = item.billingCycle === 'monthly';
  return (
    <div
      data-testid={testId}
      className="dv-card-lift flex h-full flex-col justify-between rounded-[20px] border border-white/14 bg-[#141740]/80 p-5 sm:p-6"
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-lg font-semibold tracking-tight text-[#FBF5E6]">{item.title}</h3>
          {item.badge ? (
            <span className="rounded bg-[#F2A93B]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#F7B84F]">
              {item.badge}
            </span>
          ) : null}
        </div>
        <p className="mt-1.5 text-sm text-[#B9BBDD]">{item.subtitle}</p>

        <div className="mt-4 flex items-baseline gap-1.5">
          <span className="text-2xl font-semibold text-[#FBF5E6]">{formatInr(item.priceInr)}</span>
          <span className="text-xs text-[#9EA2CC]">{isMonthly ? '/ month' : 'one-time'}</span>
        </div>

        <ul className="mt-4 space-y-2 text-sm text-[#D4D5EE]">
          {item.features.map((feature) => (
            <li key={feature} className="flex items-start gap-2">
              <span className="mt-1 text-xs text-[#6FE3A5]" aria-hidden="true">
                ✓
              </span>
              <span>{feature}</span>
            </li>
          ))}
        </ul>
      </div>

      {(footnote || (ctaLabel && ctaHref)) && (
        <div className="mt-5 space-y-3 border-t border-white/10 pt-4">
          {footnote && <p className="text-xs leading-relaxed text-[#9EA2CC]">{footnote}</p>}
          {ctaLabel && ctaHref && (
            <a
              href={ctaHref}
              className="dv-btn-sheen inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-4 py-2.5 text-sm font-semibold text-[#0E1030] no-underline transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0"
            >
              {ctaLabel}
            </a>
          )}
        </div>
      )}
    </div>
  );
};

export const PublicPricingPage: React.FC<PublicPricingPageProps> = ({
  initialPaywallMode = 'live',
  initialSubscriptionsEnabled = true,
}) => {
  const [paywallMode, setPaywallMode] = useState<'beta' | 'live'>(initialPaywallMode);
  const [subscriptionsEnabled, setSubscriptionsEnabled] = useState<boolean>(
    initialSubscriptionsEnabled
  );

  useEffect(() => {
    let active = true;
    void getPublicAuthConfig()
      .then((cfg) => {
        if (!active) return;
        if (cfg.paywallMode === 'beta' || cfg.paywallMode === 'live') {
          setPaywallMode(cfg.paywallMode);
        }
        if (typeof cfg.subscriptionsEnabled === 'boolean') {
          setSubscriptionsEnabled(cfg.subscriptionsEnabled);
        }
      })
      .catch(() => {
        // Keep initial props
      });
    return () => {
      active = false;
    };
  }, []);

  void paywallMode;

  const packs = [
    BILLING_CATALOG_ITEMS.pack_1,
    BILLING_CATALOG_ITEMS.pack_3,
    BILLING_CATALOG_ITEMS.pack_10,
  ];
  const reports = [BILLING_CATALOG_ITEMS.report_yearly, BILLING_CATALOG_ITEMS.report_couple];
  const subscriptions = [
    {
      item: BILLING_CATALOG_ITEMS.sub_plus,
      footnote: 'Renews on your purchase date every month · Cancel anytime',
      ctaLabel: 'Subscribe to Plus →',
      ctaHref: '/start?plan=plus',
      testId: 'pricing-card-sub-plus',
    },
    {
      item: BILLING_CATALOG_ITEMS.sub_family,
      footnote: 'Renews on your purchase date every month · Cancel anytime',
      ctaLabel: 'Subscribe to Family →',
      ctaHref: '/start?plan=family',
      testId: 'pricing-card-sub-family',
    },
    {
      item: BILLING_CATALOG_ITEMS.addon_extra_member,
      footnote: 'Available inside the app as an add-on to an active Family plan (up to 3 extra)',
      ctaLabel: undefined,
      ctaHref: undefined,
      testId: 'pricing-card-addon-extra-member',
    },
  ];
  const sessions = [
    BILLING_CATALOG_ITEMS.session_astrologer,
    BILLING_CATALOG_ITEMS.session_decision,
  ];

  const subscriptionFaqs = PRICING_FAQS;

  return (
    <PublicSiteLayout activePath="/pricing" testId="public-pricing-page">
      <div className="space-y-12">
        {/* Header */}
        <section className="max-w-3xl space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#F2A93B]">
            Pricing (INR)
          </p>
          <h1 className="text-3xl font-semibold leading-tight tracking-[-0.025em] text-[#FBF5E6] sm:text-4xl">
            What it costs
          </h1>
          <p className="text-base leading-relaxed text-[#D4D5EE]">
            {subscriptionsEnabled
              ? 'Your first question is free. So is 15 days of Disha. After that, pay for what you use: a pack of questions, a report, or a monthly plan.'
              : 'Your first question is free. So is 15 days of Disha. After that, pay for what you use: a pack of questions or a report.'}
          </p>
        </section>

        {/* Free tier banner */}
        <RevealOnScroll>
          <section className="flex flex-col justify-between gap-4 rounded-2xl border border-[#4FCB8A]/35 bg-[#4FCB8A]/10 p-5 sm:flex-row sm:items-center sm:p-6">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#6FE3A5]">
                Included free
              </p>
              <h2 className="mt-1 text-xl font-semibold tracking-tight text-[#FBF5E6]">
                1st question free + 15 days of Disha
              </h2>
              <p className="mt-1 text-sm text-[#D4D5EE]">
                We work out your full birth chart, answer one question in detail with dates, and
                send you daily Disha for 15 days.
              </p>
            </div>
            <a
              href="/start"
              className="dv-btn-sheen inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-5 py-2.5 text-sm font-semibold text-[#0E1030] no-underline transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0"
            >
              Start free
            </a>
          </section>
        </RevealOnScroll>

        {/* Subscriptions (Plus & Family) */}
        {subscriptionsEnabled && (
          <section className="space-y-4" data-testid="pricing-subscriptions-section">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-[#FBF5E6]">
                Plus &amp; Family plans
              </h2>
              <p className="mt-1 text-sm text-[#B9BBDD]">
                Monthly plans with 90-day Disha maps, monthly reports, and 12 questions a month on
                Plus (or 40 shared on Family). Renews on your purchase date every month. Cancel
                anytime.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {subscriptions.map(({item, footnote, ctaLabel, ctaHref, testId}, idx) => (
                <RevealOnScroll key={item.key} delayMs={idx * 75} tiltIn className="h-full">
                  <PlanCard
                    item={item}
                    footnote={footnote}
                    ctaLabel={ctaLabel}
                    ctaHref={ctaHref}
                    testId={testId}
                  />
                </RevealOnScroll>
              ))}
            </div>
          </section>
        )}

        {/* Question Packs (3 one-time items) */}
        <section className="space-y-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-[#FBF5E6]">Question packs</h2>
            <p className="mt-1 text-sm text-[#B9BBDD]">
              One-time packs valid for 12 months. Usable for yourself or any saved family profile.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {packs.map((item, idx) => (
              <RevealOnScroll key={item.key} delayMs={idx * 75} tiltIn className="h-full">
                <PlanCard item={item} />
              </RevealOnScroll>
            ))}
          </div>
        </section>

        {/* Reports (2 one-time items) */}
        <section className="space-y-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-[#FBF5E6]">
              Yearly &amp; Couple reports
            </h2>
            <p className="mt-1 text-sm text-[#B9BBDD]">
              Month-by-month reports built from the same birth chart calculation as Ask and Disha.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {reports.map((item, idx) => (
              <RevealOnScroll key={item.key} delayMs={idx * 85} tiltIn className="h-full">
                <PlanCard item={item} />
              </RevealOnScroll>
            ))}
          </div>
        </section>

        {/* Consultations */}
        <section className="space-y-4" data-testid="pricing-consultations-section">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-[#FBF5E6]">
              1-on-1 consultations
            </h2>
            <p className="mt-1 text-sm text-[#B9BBDD]">
              Private 30-minute session with an experienced astrologer, about your own chart. INR
              1,000 inclusive.
            </p>
          </div>
          <div className={`grid gap-4 ${subscriptionsEnabled ? 'sm:grid-cols-2' : 'sm:grid-cols-1 max-w-xl'}`}>
            {(subscriptionsEnabled ? sessions : [BILLING_CATALOG_ITEMS.session_astrologer]).map(
              (item, idx) => (
                <RevealOnScroll key={item.key} delayMs={idx * 85} className="h-full">
                  <PlanCard
                    item={item}
                    testId={
                      item.key === 'session_astrologer'
                        ? 'pricing-card-session-astrologer'
                        : 'pricing-card-session-decision'
                    }
                    footnote={
                      item.key === 'session_astrologer'
                        ? 'INR 1,000 for 30 minutes (inclusive). Secure payment via Razorpay. Sessions can be rescheduled (no refunds once booked).'
                        : undefined
                    }
                    ctaLabel={
                      item.key === 'session_astrologer' ? 'Book 30-min call (₹1,000)' : undefined
                    }
                    ctaHref={item.key === 'session_astrologer' ? '/start?tab=guide' : undefined}
                  />
                </RevealOnScroll>
              )
            )}
          </div>
        </section>

        {/* Subscription FAQs */}
        {subscriptionsEnabled && (
          <RevealOnScroll>
            <section
              data-testid="pricing-subscription-faqs"
              className="space-y-4 rounded-2xl border border-white/12 bg-white/[0.035] p-6"
            >
              <h2 className="text-xl font-semibold tracking-tight text-[#FBF5E6]">
                Subscription FAQs
              </h2>
              <div className="grid gap-4 sm:grid-cols-3">
                {subscriptionFaqs.map((faq) => (
                  <div
                    key={faq.q}
                    className="rounded-xl border border-white/10 bg-[#141740]/70 p-4"
                  >
                    <h3 className="text-sm font-semibold text-[#F7B84F]">{faq.q}</h3>
                    <p className="mt-2 text-xs leading-relaxed text-[#D4D5EE]">{faq.a}</p>
                  </div>
                ))}
              </div>
            </section>
          </RevealOnScroll>
        )}

        {/* Refund summary */}
        <RevealOnScroll>
          <section className="rounded-2xl border border-white/12 bg-white/[0.035] p-6">
            <h2 className="text-xl font-semibold tracking-tight text-[#FBF5E6]">
              Refunds
            </h2>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed text-[#D4D5EE]">
              <li>
                <strong className="text-[#FBF5E6]">Failed answers:</strong> If a technical glitch
                stops your answer from loading, we put your credit straight back.
              </li>
              <li>
                <strong className="text-[#FBF5E6]">Unused question packs:</strong> Changed your mind
                within 2 days and used zero questions? We refund the pack in full.
              </li>
              <li>
                <strong className="text-[#FBF5E6]">Monthly plans:</strong> Cancel anytime in the You
                tab. You keep access until the end of your current paid month; we do not refund
                partial months.
              </li>
              <li>
                <strong className="text-[#FBF5E6]">Reports &amp; calls:</strong> Once you&apos;ve
                opened a report, we can&apos;t refund it. If you were charged twice or something
                broke, we&apos;ll fix it or refund you. Scheduled 1-on-1 calls can be rescheduled,
                not refunded.
              </li>
            </ul>
            <a
              href="/refund-policy"
              className="mt-4 inline-block text-sm font-semibold text-[#F7B84F] no-underline hover:underline"
            >
              Read the full Refund &amp; Cancellation Policy →
            </a>
          </section>
        </RevealOnScroll>
      </div>
    </PublicSiteLayout>
  );
};
