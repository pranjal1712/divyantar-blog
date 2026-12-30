import React, {useEffect, useState} from 'react';
import {CATS, LINKS, T, catUrl, type Lang} from '../../../config/blog';
import type {BlogArticleData} from '../../types/blog';
import {buildStartUrlWithQuestion} from '../../lib/funnelDraft';
import {BlogLayout} from './BlogLayout';
import {Art, Card, Cta, Sky} from './BlogParts';

const AppIcon = (
  <svg className="big" viewBox="0 0 100 100" fill="none" aria-hidden="true">
    <circle cx="50" cy="50" r="46" stroke="#0e1030" strokeWidth="1.5" strokeOpacity=".5" />
    <circle cx="50" cy="50" r="36" stroke="#0e1030" strokeWidth="1.5" strokeOpacity=".5" strokeDasharray="3 4" />
    <ellipse cx="50" cy="50" rx="45" ry="19" stroke="#0e1030" strokeWidth="2" transform="rotate(-24 50 50)" />
    <path d="M50 16L56 44 84 50 56 56 50 84 44 56 16 50 44 44z" fill="#0e1030" />
    <circle cx="50" cy="50" r="5" fill="#ffd58a" />
    <circle cx="90" cy="31" r="4.5" fill="#d8482f" />
    <circle cx="16" cy="70" r="3" fill="#fff3d6" />
  </svg>
);
const InstagramIcon = (
  <svg className="big" viewBox="0 0 100 100" fill="none" stroke="#fff" strokeWidth="7" aria-hidden="true">
    <rect x="10" y="10" width="80" height="80" rx="24" />
    <circle cx="50" cy="50" r="19" />
    <circle cx="72.5" cy="27.5" r="5" fill="#fff" stroke="none" />
  </svg>
);
const YoutubeIcon = (
  <svg className="big" viewBox="0 0 100 100" aria-hidden="true">
    <rect x="3" y="17" width="94" height="66" rx="20" fill="#fff" />
    <path d="M41 35.5v29a2 2 0 0 0 3 1.7l24-14.5a2 2 0 0 0 0-3.4L44 33.8a2 2 0 0 0-3 1.7z" fill="#cc1a22" />
  </svg>
);

/** Web app, Instagram and YouTube at the end of every blog */
const Follow: React.FC<{lang: Lang}> = ({lang}) => {
  const t = T[lang];
  const items = [
    {key: 'app', href: lang === 'hi' ? LINKS.homeHi : LINKS.home, title: t.appH, sub: 'divyantar.com', icon: AppIcon},
    {key: 'ig', href: LINKS.instagram, title: t.igH, sub: '@divyantarofficial', icon: InstagramIcon},
    {key: 'yt', href: LINKS.youtube, title: t.ytH, sub: '@Divyantar-m7u', icon: YoutubeIcon},
  ];
  return (
    <section className="follow" aria-label={t.followH}>
      <div className="in">
        <h2>{t.followH}</h2>
        <ul>
          {items.map((x) => (
            <li key={x.key}>
              <a className={x.key} href={x.href} target="_blank" rel="noopener">
                {x.icon}
                <span className="tx">
                  <b>{x.title}</b>
                  <small>{x.sub}</small>
                </span>
                <svg className="go" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

/** List of the questions in the blog; the one being read is marked */
const Contents: React.FC<{toc: BlogArticleData['toc']; label: string}> = ({toc, label}) => {
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    const update = () => {
      let on: string | null = null;
      for (const h of toc) {
        const el = document.getElementById(h.slug);
        if (el && el.getBoundingClientRect().top < 180) on = h.slug;
      }
      setCurrent(on);
    };
    update();
    window.addEventListener('scroll', update, {passive: true});
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [toc]);

  const jump = (e: React.MouseEvent, slug: string) => {
    const el = document.getElementById(slug);
    if (!el) return;
    e.preventDefault();
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({behavior: calm ? 'auto' : 'smooth'});
  };

  return (
    <nav className="toc" aria-label={label}>
      <b>{label}</b>
      {toc.map((h) => (
        <a key={h.slug} href={`#${h.slug}`} aria-current={current === h.slug ? 'true' : undefined} onClick={(e) => jump(e, h.slug)}>
          {h.text}
        </a>
      ))}
    </nav>
  );
};

export const BlogArticle: React.FC<{data: BlogArticleData}> = ({data}) => {
  const {lang, topic} = data;
  const t = T[lang];
  const askUrl = buildStartUrlWithQuestion(data.question, lang);
  return (
    <BlogLayout lang={lang} alternate={data.alternate} isArticle>
      <article>
        <header className="cover">
          <Sky />
          <div className="in">
            <div className="txt">
              <a className="kind" href={catUrl(lang, topic)}>
                ← {CATS[topic][lang]}
              </a>
              <h1>{data.title}</h1>
              <p className="desc">{data.description}</p>
              <p className="by">
                {t.updated} <time dateTime={data.updated}>{data.updatedText}</time>, {data.minutes} {t.min}
              </p>
            </div>
            <Art picture={data.picture} sizes="(max-width: 900px) 100vw, 480px" eager first showAlt />
          </div>
        </header>
        <div className="in read">
          <aside className="rail">
            <Contents toc={data.toc} label={t.toc} />
            <div className="box">
              <strong>{t.askH}</strong>
              <span>{t.askP}</span>
              <a className="btn" href={askUrl}>
                {t.cta}
              </a>
            </div>
          </aside>
          <div>
            <div className="answer">
              <strong>{t.short}</strong>
              {data.answer}
            </div>
            {/* Made and escaped by api/blog/markdown.ts from the post files */}
            <div className="prose qa" dangerouslySetInnerHTML={{__html: data.html}} />
            {data.guide && (
              <p className="guide">
                <a href={data.guide.href}>{data.guide.text} →</a>
              </p>
            )}
            <section className="askbox" aria-label={t.askBoxH}>
              <h2>{t.askBoxH}</h2>
              <p className="q">{data.question}</p>
              <Cta href={askUrl}>{t.cta}</Cta>
              <small>{t.askBoxP}</small>
            </section>
          </div>
        </div>
        <Follow lang={lang} />
      </article>
      {data.related.length > 0 && (
        <section className="more">
          <div className="in">
            <h2>{t.next}</h2>
            <div className="cards">
              {data.related.map((p) => (
                <Card key={p.slug} post={p} lang={lang} />
              ))}
            </div>
          </div>
        </section>
      )}
    </BlogLayout>
  );
};
