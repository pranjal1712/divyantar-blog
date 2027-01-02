import React from 'react';
import {
  BRAND_NAME,
  LEGAL_ENTITY_NAME,
  REGISTERED_ADDRESS,
  SUPPORT_EMAIL,
  SUPPORT_REPLY_TIME,
  SUPPORT_WHATSAPP,
  SUPPORT_WHATSAPP_URL,
} from '../../../config/brand';
import type {PublicSiteRoute} from '../../../config/publicSeo';
import {PublicSiteLayout} from '../public/PublicSiteLayout';
import {WhatsAppIcon} from '../WhatsAppIcon';

export type LegalPageSlug = 'terms' | 'privacy' | 'refund-policy' | 'contact';

interface LegalPagesProps {
  page: LegalPageSlug;
}

const LEGAL_SUBNAV_ITEMS: Array<{slug: LegalPageSlug; href: PublicSiteRoute; label: string}> = [
  {slug: 'terms', href: '/terms', label: 'Terms'},
  {slug: 'privacy', href: '/privacy', label: 'Privacy'},
  {slug: 'refund-policy', href: '/refund-policy', label: 'Refunds'},
  {slug: 'contact', href: '/contact', label: 'Contact'},
];

const SupportEmailLink: React.FC<{strong?: boolean}> = ({strong = false}) => (
  <a
    href={`mailto:${SUPPORT_EMAIL}`}
    className={`text-[#F7B84F] underline ${strong ? 'font-bold' : 'font-semibold'}`}
  >
    {SUPPORT_EMAIL}
  </a>
);

export const LegalPages: React.FC<LegalPagesProps> = ({page}) => {
  const hasRegisteredAddress = REGISTERED_ADDRESS.trim().length > 0;
  const hasSupportWhatsApp = SUPPORT_WHATSAPP.trim().length > 0;
  const activePath = `/${page}` as PublicSiteRoute;

  return (
    <PublicSiteLayout activePath={activePath} testId={`legal-page-${page}`}>
      <div className="mx-auto max-w-3xl space-y-5">
        {/* Legal & Support sub-tabs */}
        <nav aria-label="Legal and support pages" className="flex flex-wrap gap-2">
          {LEGAL_SUBNAV_ITEMS.map((item) => {
            const active = item.slug === page;
            return (
              <a
                key={item.slug}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex min-h-[44px] items-center rounded-xl px-4 text-xs font-medium no-underline transition-colors ${
                  active
                    ? 'border border-[#F2A93B] bg-[#F2A93B] font-bold text-[#0E1030]'
                    : 'border border-white/12 bg-white/[0.05] text-[#D4D5EE] hover:bg-white/10'
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </nav>

        {/* Main document card */}
        <article className="grid gap-5 rounded-[20px] border border-white/12 bg-[#161942]/80 p-6 leading-relaxed sm:p-8">
          {page === 'terms' && (
            <>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#F2A93B]">
                  Terms of Service
                </div>
                <h1
                  className="mt-1.5 text-2xl font-normal text-[#FBF5E6] sm:text-3xl"
                  style={{fontFamily: 'var(--serif, Georgia, serif)'}}
                >
                  Terms &amp; Conditions
                </h1>
                <p className="mt-1.5 text-xs text-[#9EA2CC]">
                  Contracting entity: {LEGAL_ENTITY_NAME}
                  {hasRegisteredAddress ? ` · Registered address: ${REGISTERED_ADDRESS}` : ''}
                </p>
              </div>

              <section className="grid gap-2">
                <h2 className="text-base font-semibold text-[#F7B84F]">
                  1. Nature of guidance (important disclaimer)
                </h2>
                <p className="text-sm text-[#E4E5F5]">
                  {BRAND_NAME} gives you Vedic astrology timing windows and personal guidance from
                  your birth chart. Use it for reflection and planning only.
                  <strong>
                    {' '}
                    It is NOT medical, mental-health, legal, tax, investment, or financial advice.
                  </strong>{' '}
                  Always talk to a qualified doctor, counsellor, lawyer, or licensed financial
                  advisor for health, legal, or money decisions.
                </p>
                <p className="text-[13.5px] text-[#B9BBDD]">
                  <em>Hinglish summary:</em> {BRAND_NAME} sirf Vedic jyotish par aadharit personal
                  timing guidance deta hai. Yeh medical, legal ya financial advice nahi hai. Health,
                  emergency ya bade financial faislon ke liye hamesha qualified expert se salaah
                  lein.
                </p>
              </section>

              <section className="grid gap-2">
                <h2 className="text-base font-semibold text-[#F7B84F]">
                  2. Eligibility &amp; account security
                </h2>
                <p className="text-sm text-[#E4E5F5]">
                  You must be at least 18 years old to create an account or submit personal birth
                  details. You are responsible for keeping access to your mobile number and
                  verification codes secure. When adding a family member’s birth details, you
                  confirm you have their permission to do so.
                </p>
              </section>

              <section className="grid gap-2">
                <h2 className="text-base font-semibold text-[#F7B84F]">
                  3. Paid packs, subscriptions &amp; fair use
                </h2>
                <p className="text-sm text-[#E4E5F5]">
                  Prices are displayed in Indian Rupees (INR) before checkout. One-time question
                  packs remain valid for 12 months from purchase unless specified otherwise. Monthly
                  subscriptions (Divyantar Plus at ₹299/month, Divyantar Family at ₹599/month, and
                  optional extra family member add-ons at ₹99/month each) auto-renew via UPI Autopay
                  or card e-mandate on your original purchase date every month until cancelled. You
                  can cancel anytime from the You tab; access continues until the end of your
                  current paid billing cycle. Monthly subscription question credits reset on each
                  renewal without rollover, while one-time pack credits stay in a separate balance.
                  Automated scraping, account sharing for resale, or abusive automated querying is
                  prohibited and may be rate-limited.
                </p>
              </section>

              <section className="grid gap-2">
                <h2 className="text-base font-semibold text-[#F7B84F]">
                  4. Governing law &amp; contact
                </h2>
                <p className="text-sm text-[#E4E5F5]">
                  These Terms are governed by the laws of India. For questions or disputes, reach
                  out to {LEGAL_ENTITY_NAME} at <SupportEmailLink />
                  {hasSupportWhatsApp ? (
                    <>
                      {' '}
                      or WhatsApp{' '}
                      <a
                        href={SUPPORT_WHATSAPP_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-[#F7B84F] underline"
                      >
                        {SUPPORT_WHATSAPP}
                      </a>
                    </>
                  ) : null}
                  .
                </p>
              </section>
            </>
          )}

          {page === 'privacy' && (
            <>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#F2A93B]">
                  Privacy &amp; DPDP Act Notice
                </div>
                <h1
                  className="mt-1.5 text-2xl font-normal text-[#FBF5E6] sm:text-3xl"
                  style={{fontFamily: 'var(--serif, Georgia, serif)'}}
                >
                  Privacy Policy
                </h1>
                <p className="mt-1.5 text-xs text-[#9EA2CC]">
                  Data Fiduciary: {LEGAL_ENTITY_NAME}
                  {hasRegisteredAddress ? ` · Address: ${REGISTERED_ADDRESS}` : ''} · Last updated:
                  31 December 2026
                </p>
              </div>

              <section className="grid gap-2">
                <h2 className="text-base font-semibold text-[#F7B84F]">1. Data we collect</h2>
                <p className="text-sm text-[#E4E5F5]">
                  We collect only what is needed to compute your chart and deliver personal timing
                  guidance: your verified mobile number, name, date of birth, optional birth time
                  and birth place coordinates, optional family member birth profiles you add,
                  questions you ask, check-ins, and payment/entitlement status.
                </p>
              </section>

              <section className="grid gap-2">
                <h2 className="text-base font-semibold text-[#F7B84F]">
                  2. Storage, India hosting &amp; privacy-redacted AI
                </h2>
                <p className="text-sm text-[#E4E5F5]">
                  Your account and birth records are stored encrypted in Google Cloud Firestore in
                  India (Mumbai region, asia-south1). We never sell your personal data. Before
                  generating text guidance, direct personal identifiers such as your phone number
                  are stripped.
                </p>
                <p className="text-sm text-[#E4E5F5]">
                  <strong>Cookies &amp; site analytics:</strong> We use essential cookies and
                  privacy-safe analytics (Google Tag and optional session analytics) to understand
                  page performance and improve the experience. All form fields are masked so your
                  phone number, name, birth details, and questions are never recorded in analytics.
                </p>
              </section>

              <section className="grid gap-2" id="meta-pixel">
                <h2 className="text-base font-semibold text-[#F7B84F]">3. Meta Pixel</h2>
                <p className="text-sm text-[#E4E5F5]">
                  We use the Meta Pixel to measure ad performance across page views, sign-ups, and
                  purchases. This helps us see which ads bring people to {BRAND_NAME} and stop
                  wasting money on ads that do not work.
                </p>
                <p className="text-sm text-[#E4E5F5]">
                  <strong>What is shared:</strong> the page visited, the event type (such as a page
                  view, sign-up, or purchase), the purchase amount in INR, and basic device or
                  browser data that Meta collects. Meta may also set or read cookies in your
                  browser.
                </p>
                <p className="text-sm text-[#E4E5F5]">
                  <strong>What is never shared:</strong> your birth details (date, time, or place),
                  your questions, your answers, your name, your phone number, or your email
                  address. Automatic advanced matching is turned off.
                </p>
                <p className="text-sm text-[#E4E5F5]">
                  <strong>How to opt out:</strong> you can turn off ad measurement in your Meta ad
                  settings, or block third-party cookies and trackers in your browser privacy
                  settings at any time.
                </p>
              </section>

              <section className="grid gap-2">
                <h2 className="text-base font-semibold text-[#F7B84F]">
                  4. Retention &amp; your DPDP rights (export / permanent deletion)
                </h2>
                <p className="text-sm text-[#E4E5F5]">
                  We retain your data only while your account is active or as required by
                  tax/accounting laws for billing records. At any time, open{' '}
                  <strong>You → Edit profile / Privacy &amp; delete data</strong> to:
                </p>
                <ul className="ml-5 grid list-disc gap-1 text-sm text-[#E4E5F5]">
                  <li>View or edit your stored profile and context details</li>
                  <li>Export a complete portable JSON copy of your data</li>
                  <li>Permanently delete your account and all associated personal records</li>
                </ul>
              </section>

              <section className="grid gap-2">
                <h2 className="text-base font-semibold text-[#F7B84F]">5. Grievance Officer</h2>
                <p className="text-sm text-[#E4E5F5]">
                  For privacy requests, consent withdrawal, or grievances under the Digital Personal
                  Data Protection (DPDP) Act, contact our Grievance Officer:{' '}
                  <strong>Grievance Officer: </strong>
                  <SupportEmailLink strong />.
                </p>
              </section>
            </>
          )}

          {page === 'refund-policy' && (
            <>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#F2A93B]">
                  Refund &amp; Cancellation Policy
                </div>
                <h1
                  className="mt-1.5 text-2xl font-normal text-[#FBF5E6] sm:text-3xl"
                  style={{fontFamily: 'var(--serif, Georgia, serif)'}}
                >
                  Refund Policy
                </h1>
                <p className="mt-1.5 text-xs text-[#9EA2CC]">
                  Issued by {LEGAL_ENTITY_NAME} for {BRAND_NAME} purchases.
                </p>
              </div>

              <section className="grid gap-2">
                <h2 className="text-base font-semibold text-[#F7B84F]">
                  1. Automatic credit refund on failed answers
                </h2>
                <p className="text-sm text-[#E4E5F5]">
                  If a technical error stops {BRAND_NAME} from delivering your answer, we do not
                  deduct a credit, or we put any deducted credit straight back into your balance.
                </p>
              </section>

              <section className="grid gap-2">
                <h2 className="text-base font-semibold text-[#F7B84F]">
                  2. Unused question packs (2-day refund window)
                </h2>
                <p className="text-sm text-[#E4E5F5]">
                  If you buy a question pack and use zero credits, ask us within 2 days for a full
                  refund. Once you&apos;ve opened a report (Yearly or Couple), or used credits from
                  a pack, we can&apos;t refund it. If you were charged twice or something broke,
                  we&apos;ll fix it or refund you.
                </p>
              </section>

              <section className="grid gap-2">
                <h2 className="text-base font-semibold text-[#F7B84F]">
                  3. Subscriptions &amp; consultations
                </h2>
                <p className="text-sm text-[#E4E5F5]">
                  Monthly subscriptions (Plus, Family, and any Family extra-member add-ons)
                  auto-renew via UPI Autopay or card e-mandate on your purchase date every month.
                  You can cancel anytime from the You tab to stop future billing; your subscription
                  access continues until the end of the current paid cycle. There are no
                  partial-month refunds for unused days or unused monthly credits, except in cases
                  of duplicate charges or verified billing errors. One-time question packs and
                  separately purchased reports remain available after a subscription ends. Scheduled
                  1-on-1 astrologer calls may be rescheduled but not refunded.
                </p>
              </section>

              <section className="grid gap-2">
                <h2 className="text-base font-semibold text-[#F7B84F]">
                  4. How to request a refund
                </h2>
                <p className="text-sm text-[#E4E5F5]">
                  Email <SupportEmailLink strong />
                  {hasSupportWhatsApp ? (
                    <>
                      {' '}
                      or WhatsApp{' '}
                      <a
                        href={SUPPORT_WHATSAPP_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold text-[#F7B84F] underline"
                      >
                        {SUPPORT_WHATSAPP}
                      </a>
                    </>
                  ) : null}{' '}
                  with your registered mobile number and payment reference ID. Approved refunds are
                  processed back to the original payment method within 5–7 business days.
                </p>
              </section>
            </>
          )}

          {page === 'contact' && (
            <>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#F2A93B]">
                  Help &amp; Support
                </div>
                <h1
                  className="mt-1.5 text-2xl font-normal text-[#FBF5E6] sm:text-3xl"
                  style={{fontFamily: 'var(--serif, Georgia, serif)'}}
                >
                  Contact {BRAND_NAME}
                </h1>
                <p className="mt-1.5 text-sm text-[#B9BBDD]">
                  Need help with your birth chart, account, billing, or data privacy? Reach out to
                  our team directly.
                </p>
              </div>

              <div className="grid gap-3">
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="text-xs uppercase tracking-wider text-[#9EA2CC]">
                        Support Email
                      </div>
                      <div className="mt-1 text-[15px] font-semibold text-[#FBF5E6]">
                        <SupportEmailLink />
                      </div>
                      <div className="mt-1 text-xs text-[#B9BBDD]">
                        {SUPPORT_REPLY_TIME}
                        {hasSupportWhatsApp ? ` · WhatsApp: ${SUPPORT_WHATSAPP}` : ''}
                      </div>
                    </div>

                    {hasSupportWhatsApp && (
                      <a
                        href={SUPPORT_WHATSAPP_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="contact-whatsapp-btn"
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full border border-[#F2A93B]/55 bg-[#F2A93B]/15 px-5 py-2.5 text-sm font-semibold text-[#F7B84F] no-underline transition-colors hover:bg-[#F2A93B]/25"
                      >
                        <WhatsAppIcon size={16} />
                        <span>Chat on WhatsApp</span>
                      </a>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                  <div className="text-xs uppercase tracking-wider text-[#9EA2CC]">
                    Grievance Officer (DPDP / Privacy)
                  </div>
                  <div className="mt-1 text-[14.5px] font-semibold text-[#FBF5E6]">
                    Grievance Officer: <SupportEmailLink />
                  </div>
                </div>
              </div>

              <div className="space-y-1 border-t border-white/10 pt-4 text-xs text-[#8E92BC]">
                <p>{SUPPORT_REPLY_TIME}</p>
                <p>
                  Legal entity: {LEGAL_ENTITY_NAME}
                  {hasRegisteredAddress ? ` · ${REGISTERED_ADDRESS}` : ''}
                </p>
              </div>
            </>
          )}
        </article>
      </div>
    </PublicSiteLayout>
  );
};
