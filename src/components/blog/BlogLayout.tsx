import React, {useEffect, useRef} from 'react';
import {LINKS, SHOW_LANGUAGE_IN_MENU, T, url, type Lang} from '../../../config/blog';
import {BRAND_NAME} from '../../../config/brand';
import {trackPageView} from '../../lib/analytics';
import {buildStartUrlWithQuestion, getOrCreateVisitorKey} from '../../lib/funnelDraft';
import {captureLandingAttribution} from '../../lib/landingAttribution';
import {trackPublicFunnelEvent} from '../../lib/publicApi';
import {PublicSiteFooter} from '../public/PublicSiteFooter';
import {Cta} from './BlogParts';

const Logo: React.FC<{size?: number}> = ({size = 24}) => (
  <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="44" fill="none" stroke="#FBF5E6" strokeWidth="1.8" strokeOpacity=".65" />
    <circle cx="50" cy="50" r="34" fill="none" stroke="#FBF5E6" strokeWidth="1.3" strokeOpacity=".45" strokeDasharray="3 4" />
    <ellipse cx="50" cy="50" rx="42" ry="18" fill="none" stroke="#F2A93B" strokeWidth="1.4" strokeOpacity=".6" transform="rotate(-24 50 50)" />
    <path d="M50 18 L55.5 44.5 L82 50 L55.5 55.5 L50 82 L44.5 55.5 L18 50 L44.5 44.5 Z" fill="#F2A93B" />
    <circle cx="50" cy="50" r="5" fill="#FBF5E6" />
  </svg>
);

const Header: React.FC<{lang: Lang; alternate: string; showProgress: boolean}> = ({
  lang,
  alternate,
  showProgress,
}) => {
  const t = T[lang];
  const other: Lang = lang === 'en' ? 'hi' : 'en';
  const mobileMenu = useRef<HTMLDetailsElement>(null);
  const progress = useRef<HTMLDivElement>(null);
  const menu = [
    {href: '/#how-it-works', label: t.how},
    {href: '/pricing', label: t.pricing},
    {href: url(lang), label: t.crumb, active: true},
    {href: '/about', label: t.about},
    {href: '/contact', label: t.contact},
  ];

  // The small-screen menu closes on a tap outside it, on a link, or with Escape
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = mobileMenu.current;
      const target = e.target as Element;
      if (el?.open && (!el.contains(target) || target.closest('a'))) el.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      const el = mobileMenu.current;
      if (e.key === 'Escape' && el?.open) {
        el.open = false;
        el.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // Reading progress of an article
  useEffect(() => {
    if (!showProgress) return;
    const update = () => {
      const box = document.querySelector('.read')?.getBoundingClientRect();
      if (!box || !progress.current) return;
      const done = Math.min(1, Math.max(0, -box.top / Math.max(1, box.height - window.innerHeight)));
      progress.current.style.transform = `scaleX(${done})`;
    };
    update();
    window.addEventListener('scroll', update, {passive: true});
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [showProgress]);

  const links = menu.map((m) => (
    <a key={m.href} href={m.href} aria-current={m.active ? 'page' : undefined}>
      {m.label}
    </a>
  ));

  return (
    <div className="top">
      <header className="bar">
        <div className="bar-inner">
          <a className="brand" href={LINKS.home} aria-label={`${BRAND_NAME} home`}>
            <Logo size={24} />
            <span>{BRAND_NAME}</span>
          </a>
          <nav className="menu" aria-label={t.menu}>
            {links}
          </nav>
          <div className="desk-cta">
            <a className="btn" href={buildStartUrlWithQuestion('', lang)}>
              {t.start}
            </a>
          </div>
          <div className="mob-actions">
            <a className="btn btn-sm" href={buildStartUrlWithQuestion('', lang)}>
              {t.start}
            </a>
            <details className="mob" ref={mobileMenu}>
              <summary aria-label={t.menu}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M4 7H20M4 12H20M4 17H20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </summary>
              <nav aria-label={t.menu}>
                {links}
                {SHOW_LANGUAGE_IN_MENU && (
                  <a className="mob-lang" href={alternate} lang={other} hrefLang={other}>
                    {t.other}
                  </a>
                )}
              </nav>
            </details>
          </div>
        </div>
      </header>
      {showProgress && <div className="progress" aria-hidden="true" ref={progress} />}
    </div>
  );
};

/** Header, "ask a question" strip and footer around every blog page. Styles: public/blog-assets/blog.css */
export const BlogLayout: React.FC<{
  lang: Lang;
  alternate: string;
  isArticle?: boolean;
  wide?: boolean;
  children: React.ReactNode;
}> = ({lang, alternate, isArticle = false, wide = false, children}) => {
  const t = T[lang];

  useEffect(() => {
    captureLandingAttribution(window.location.pathname);
    trackPageView(window.location.pathname, document.title);
    void trackPublicFunnelEvent('page_visit', getOrCreateVisitorKey());
  }, []);

  return (
    <div className={`dv-blog${wide ? ' full' : ''}`}>
      <a className="skip" href="#main">
        {t.skip}
      </a>
      <Header lang={lang} alternate={alternate} showProgress={isArticle} />
      <main id="main">{children}</main>
      {/* An article ends with its own question box (BlogArticle) */}
      {!isArticle && (
        <section className="ask">
          <div className="in">
            <div>
              <h2>{t.askH}</h2>
              <p>{t.askP}</p>
            </div>
            <Cta href={buildStartUrlWithQuestion('', lang)}>{t.cta}</Cta>
          </div>
        </section>
      )}
      <PublicSiteFooter
        languageLink={{href: alternate, label: t.other, lang: lang === 'en' ? 'hi' : 'en'}}
      />
    </div>
  );
};
