import React, {useEffect, useState} from 'react';
import {BRAND_NAME} from '../../../config/brand';
import {
  getPublicSeoForPath,
  getRobotsDirectiveForPath,
  type PublicSiteRoute,
} from '../../../config/publicSeo';
import {trackAnalyticsEvent, trackPageView} from '../../lib/analytics';
import {getOrCreateVisitorKey} from '../../lib/funnelDraft';
import {captureLandingAttribution} from '../../lib/landingAttribution';
import {trackPublicFunnelEvent} from '../../lib/publicApi';
import {DivyantarStarMark, PublicSiteFooter} from './PublicSiteFooter';

export interface PublicSiteLayoutProps {
  activePath: PublicSiteRoute;
  onStartApp?: (mode?: 'start' | 'login') => void;
  testId?: string;
  fullBleed?: boolean;
  children: React.ReactNode;
}

const TOP_NAV_LINKS: Array<{label: string; href: string; matchPath?: PublicSiteRoute}> = [
  {label: 'How it works', href: '/#how-it-works'},
  {label: 'Pricing', href: '/pricing', matchPath: '/pricing'},
  {label: 'Blog', href: '/blog'},
  {label: 'About', href: '/about', matchPath: '/about'},
  {label: 'Contact', href: '/contact', matchPath: '/contact'},
];

export const PublicSiteLayout: React.FC<PublicSiteLayoutProps> = ({
  activePath,
  onStartApp,
  testId,
  fullBleed = false,
  children,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const seo = getPublicSeoForPath(activePath);
    document.title = seo.title;
    document.documentElement.lang = seo.lang;
    const setMeta = (selector: string, content: string, attrName: 'name' | 'property', key: string) => {
      let el = document.querySelector(selector);
      if (!el && document.head) {
        el = document.createElement('meta');
        el.setAttribute(attrName, key);
        document.head.appendChild(el);
      }
      if (el) el.setAttribute('content', content);
    };
    setMeta('meta[name="description"]', seo.description, 'name', 'description');
    setMeta('meta[name="robots"]', getRobotsDirectiveForPath(activePath), 'name', 'robots');
    setMeta('meta[property="og:title"]', seo.title, 'property', 'og:title');
    setMeta('meta[property="og:description"]', seo.description, 'property', 'og:description');
    setMeta('meta[name="twitter:title"]', seo.title, 'name', 'twitter:title');
    setMeta('meta[name="twitter:description"]', seo.description, 'name', 'twitter:description');

    const currentPath =
      typeof window !== 'undefined' ? window.location.pathname || activePath : activePath;
    captureLandingAttribution(currentPath);
    trackPageView(currentPath, seo.title);
    void trackPublicFunnelEvent('page_visit', getOrCreateVisitorKey());
  }, [activePath]);

  const handleStartClick = (e: React.MouseEvent<HTMLAnchorElement>, mode: 'start' | 'login') => {
    trackAnalyticsEvent('start_free_click', {source: 'header', mode});
    if (onStartApp) {
      e.preventDefault();
      setMenuOpen(false);
      onStartApp(mode);
    }
  };

  return (
    <div
      data-testid={testId}
      className="dv-public-site relative h-dvh w-full overflow-y-auto overflow-x-clip scroll-smooth bg-[#0E1030] text-[#FBF5E6]"
      style={{
        fontFamily: 'var(--sans, Inter, system-ui, -apple-system, sans-serif)',
      }}
    >
      {/* Floating Rounded Pill Top Navigation */}
      <div className="sticky top-0 z-40 px-2.5 pt-1.5 sm:px-6 sm:pt-3.5">
        <header
          data-testid="public-site-header"
          className="mx-auto max-w-[1120px] rounded-full border border-white/12 bg-[#0D1032]/86 px-3 py-1 shadow-[0_10px_30px_rgba(4,5,22,0.45)] backdrop-blur-xl sm:px-5 sm:py-1.5"
        >
          <div className="flex min-h-[44px] items-center justify-between gap-3 sm:gap-4">
            {/* Zone 1: Brand lockup */}
            <a
              href="/"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap text-[#FBF5E6] no-underline transition-opacity hover:opacity-90 sm:gap-2.5"
              aria-label={`${BRAND_NAME} home`}
            >
              <DivyantarStarMark size={24} label={`${BRAND_NAME} logo`} />
              <span
                className="text-[16px] font-medium tracking-tight text-[#FBF5E6] sm:text-xl"
                style={{fontFamily: 'var(--serif, Georgia, serif)'}}
              >
                {BRAND_NAME}
              </span>
            </a>

            {/* Zone 2: Centred navigation links */}
            <nav aria-label="Primary navigation" className="hidden items-center gap-6 md:flex">
              {TOP_NAV_LINKS.map((item) => {
                const isActive = item.matchPath === activePath;
                return (
                  <a
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? 'page' : undefined}
                    className={`inline-flex min-h-[44px] items-center px-1 whitespace-nowrap text-sm font-medium no-underline transition-colors ${
                      isActive ? 'text-[#F7B84F]' : 'text-[#D4D5EE] hover:text-[#FBF5E6]'
                    }`}
                  >
                    {item.label}
                  </a>
                );
              })}
            </nav>

            {/* Zone 3: Desktop sticky header CTA */}
            <div className="hidden shrink-0 md:flex">
              <a
                href="/start"
                data-testid="desktop-header-cta"
                onClick={(e) => handleStartClick(e, 'start')}
                className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-full bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-5 py-2 text-sm font-semibold text-[#0E1030] no-underline shadow-[0_6px_20px_rgba(242,169,59,0.28)] transition-transform duration-200 hover:-translate-y-0.5"
              >
                Start free
              </a>
            </div>

            {/* Mobile Controls: 44px touch targets with 8px spacing */}
            <div className="flex items-center gap-2 md:hidden">
              <a
                href="/start"
                data-testid="mobile-header-cta"
                onClick={(e) => handleStartClick(e, 'start')}
                className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-full bg-gradient-to-br from-[#F7B84F] to-[#E8923A] px-4 text-xs font-semibold text-[#0E1030] no-underline"
              >
                Start free
              </a>
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                aria-controls="public-mobile-nav"
                aria-label="Toggle navigation menu"
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/14 bg-white/[0.04] text-[#D4D5EE]"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  {menuOpen ? (
                    <path
                      d="M6 6L18 18M18 6L6 18"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  ) : (
                    <path
                      d="M4 7H20M4 12H20M4 17H20"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  )}
                </svg>
              </button>
            </div>
          </div>
        </header>

        {/* Mobile Dropdown Panel */}
        {menuOpen && (
          <nav
            id="public-mobile-nav"
            aria-label="Mobile navigation"
            className="mx-auto mt-2 max-w-[1120px] rounded-[20px] border border-white/12 bg-[#0D1032]/96 p-3 shadow-[0_18px_44px_rgba(4,5,22,0.65)] backdrop-blur-xl md:hidden"
          >
            <div className="flex flex-col gap-2">
              {TOP_NAV_LINKS.map((item) => {
                const isActive = item.matchPath === activePath;
                return (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={() => setMenuOpen(false)}
                    className={`flex min-h-[44px] items-center rounded-xl px-4 text-sm font-medium no-underline ${
                      isActive ? 'bg-white/10 text-[#F7B84F]' : 'text-[#D4D5EE] hover:bg-white/5'
                    }`}
                  >
                    {item.label}
                  </a>
                );
              })}
            </div>
          </nav>
        )}
      </div>

      {/* Page Body */}
      {fullBleed ? (
        <main className="w-full">{children}</main>
      ) : (
        <main className="mx-auto w-full max-w-[1120px] px-4 pb-20 pt-10 sm:px-6 sm:pt-14">
          {children}
        </main>
      )}

      <PublicSiteFooter />
    </div>
  );
};

