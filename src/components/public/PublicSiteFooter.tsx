import React from 'react';
import {BRAND_NAME, SUPPORT_WHATSAPP, SUPPORT_WHATSAPP_URL} from '../../../config/brand';
import {RASHI_PAGES, TOPIC_PAGES_EN, TOPIC_PAGES_HI} from '../../../config/contentPages';
import {shouldIndexRashiAndHindi, type PublicSiteRoute} from '../../../config/publicSeo';
import {WhatsAppIcon} from '../WhatsAppIcon';

const FOOTER_LINKS: Array<{label: string; href: PublicSiteRoute | '/blog'}> = [
  {label: 'About', href: '/about'},
  {label: 'Pricing', href: '/pricing'},
  {label: 'Sample answer', href: '/sample'},
  {label: 'Timing Guides', href: '/guides'},
  {label: 'Blog', href: '/blog'},
  {label: '12 Rashis', href: '/rashi'},
  {label: 'Terms', href: '/terms'},
  {label: 'Privacy', href: '/privacy'},
  {label: 'Refund Policy', href: '/refund-policy'},
  {label: 'Contact', href: '/contact'},
];

export const DivyantarStarMark: React.FC<{size: number; label: string}> = ({size, label}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 100 100"
    role="img"
    aria-label={label}
    data-testid="divyantar-star-logo"
    className="shrink-0 text-[#FBF5E6]"
  >
    <circle
      cx="50"
      cy="50"
      r="44"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeOpacity="0.65"
    />
    <circle
      cx="50"
      cy="50"
      r="34"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeOpacity="0.45"
      strokeDasharray="3 4"
    />
    <ellipse
      cx="50"
      cy="50"
      rx="42"
      ry="18"
      fill="none"
      stroke="#F2A93B"
      strokeWidth="1.4"
      strokeOpacity="0.6"
      transform="rotate(-24 50 50)"
    />
    <path
      d="M50 18 L55.5 44.5 L82 50 L55.5 55.5 L50 82 L44.5 55.5 L18 50 L44.5 44.5 Z"
      fill="#F2A93B"
    />
    <circle cx="50" cy="50" r="5" fill="#FBF5E6" />
  </svg>
);

export interface PublicSiteFooterProps {
  /** The same page in the other language (blog pages) */
  languageLink?: {href: string; label: string; lang: string};
}

/** The one site footer: used by PublicSiteLayout and by the blog (BlogLayout). */
export const PublicSiteFooter: React.FC<PublicSiteFooterProps> = ({languageLink}) => (
  <footer className="dv-site-footer border-t border-white/10 bg-[#0A0C24]">
    <div className="mx-auto flex max-w-[1120px] flex-col gap-8 px-4 py-12 sm:px-6">
      <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-start">
        <div className="space-y-2.5">
          <div className="inline-flex items-center gap-2.5">
            <DivyantarStarMark size={26} label={`${BRAND_NAME} emblem`} />
            <span
              className="text-lg font-medium tracking-tight text-[#FBF5E6]"
              style={{fontFamily: 'var(--serif, Georgia, serif)'}}
            >
              {BRAND_NAME}
            </span>
          </div>
          <p className="max-w-sm text-xs leading-relaxed text-[#9EA2CC]">
            Vedic astrology that tells you when to act, and what to actually do.
          </p>
        </div>

        <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          {FOOTER_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="inline-flex min-h-[44px] items-center px-1 text-[#B9BBDD] no-underline transition-colors hover:text-[#F7B84F]"
            >
              {link.label}
            </a>
          ))}
          {languageLink && (
            <a
              href={languageLink.href}
              lang={languageLink.lang}
              hrefLang={languageLink.lang}
              className="inline-flex min-h-[44px] items-center px-1 text-[#B9BBDD] no-underline transition-colors hover:text-[#F7B84F]"
            >
              {languageLink.label}
            </a>
          )}
          {SUPPORT_WHATSAPP.trim().length > 0 && (
            <a
              href={SUPPORT_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="footer-whatsapp-link"
              aria-label={`Chat on WhatsApp (${SUPPORT_WHATSAPP})`}
              title={SUPPORT_WHATSAPP}
              className="inline-flex min-h-[44px] items-center gap-1.5 px-1 text-[#B9BBDD] no-underline transition-colors hover:text-[#F7B84F]"
            >
              <WhatsAppIcon size={15} />
              <span>WhatsApp</span>
            </a>
          )}
        </nav>
      </div>

      {/* Timing Guides, Hindi Pages, and 12 Rashis Directory */}
      <div className="grid gap-6 border-t border-white/8 pt-6 text-xs sm:grid-cols-3">
        <nav aria-label="Timing guides" className="space-y-1">
          <p className="font-semibold uppercase tracking-[0.14em] text-[#9EA2CC]">
            <a
              href="/guides"
              className="inline-flex min-h-[44px] items-center text-[#9EA2CC] no-underline hover:text-[#F7B84F]"
            >
              Timing Guides
            </a>
          </p>
          <ul className="space-y-0">
            {TOPIC_PAGES_EN.map((topic) => (
              <li key={topic.path}>
                <a
                  href={topic.path}
                  className="inline-flex min-h-[44px] items-center text-[#B9BBDD] no-underline transition-colors hover:text-[#F7B84F]"
                >
                  {topic.slug === 'career-astrology'
                    ? 'Career Astrology'
                    : topic.slug === 'marriage-timing'
                      ? 'Marriage Timing'
                      : topic.slug === 'business-timing'
                        ? 'Business Timing'
                        : 'Foreign Travel Yoga'}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Hindi guides" className="space-y-1">
          <p className="flex min-h-[44px] items-center font-semibold uppercase tracking-[0.14em] text-[#9EA2CC]">
            हिन्दी (Hindi)
          </p>
          <ul className="space-y-0">
            <li>
              <a
                href="/hi"
                hrefLang={shouldIndexRashiAndHindi() ? 'hi' : undefined}
                className="inline-flex min-h-[44px] items-center text-[#B9BBDD] no-underline transition-colors hover:text-[#F7B84F]"
              >
                दिव्यांतर होम (Hindi)
              </a>
            </li>
            {TOPIC_PAGES_HI.map((topic) => (
              <li key={topic.path}>
                <a
                  href={topic.path}
                  hrefLang={shouldIndexRashiAndHindi() ? 'hi' : undefined}
                  className="inline-flex min-h-[44px] items-center text-[#B9BBDD] no-underline transition-colors hover:text-[#F7B84F]"
                >
                  {topic.eyebrow}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Vedic Rashis" className="space-y-1">
          <p className="font-semibold uppercase tracking-[0.14em] text-[#9EA2CC]">
            <a
              href="/rashi"
              className="inline-flex min-h-[44px] items-center text-[#9EA2CC] no-underline hover:text-[#F7B84F]"
            >
              Vedic Rashis (Zodiac)
            </a>
          </p>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0">
            {RASHI_PAGES.map((rashi) => (
              <a
                key={rashi.path}
                href={rashi.path}
                className="inline-flex min-h-[44px] items-center text-[#B9BBDD] no-underline transition-colors hover:text-[#F7B84F]"
              >
                {rashi.sanskritName} ({rashi.englishName})
              </a>
            ))}
          </div>
        </nav>
      </div>

      <div className="flex flex-col justify-between gap-2 border-t border-white/10 pt-5 text-xs text-[#7F84B2] sm:flex-row sm:items-center">
        <span>
          © {new Date().getFullYear()} {BRAND_NAME} · Operated by JAASN Technologies Pvt. Ltd.
        </span>
        <span>For personal reflection and planning. Not medical, legal, or financial advice.</span>
      </div>
    </div>
  </footer>
);
