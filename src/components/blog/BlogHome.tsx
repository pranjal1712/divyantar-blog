import React from 'react';
import {LINKS, T, catUrl} from '../../../config/blog';
import type {BlogHomeData} from '../../types/blog';
import {buildStartUrlWithQuestion} from '../../lib/funnelDraft';
import {BlogLayout} from './BlogLayout';
import {Art, Cta, Sky} from './BlogParts';

/** Cards per row, so that no card is left alone: 5 stay in one row, 6 make 3 + 3, 8 make 4 + 4 */
const columnsFor = (n: number): number => (n <= 5 ? n : n === 6 ? 3 : n <= 8 ? 4 : 5);

export const BlogHome: React.FC<{data: BlogHomeData}> = ({data}) => {
  const {lang, groups} = data;
  const t = T[lang];
  const arrow = <path d="M5 12h14M13 6l6 6-6 6" />;
  return (
    <BlogLayout lang={lang} alternate={data.alternate}>
      <section className="hero">
        <Sky />
        <div className="in">
          <span className="eyebrow">{t.eyebrow}</span>
          {lang === 'en' ? (
            <h1>
              Vedic astrology and <em>kundli</em> guides, in simple words
            </h1>
          ) : (
            <h1>
              वैदिक ज्योतिष और <em>कुंडली</em> की जानकारी, सरल हिन्दी में
            </h1>
          )}
          <p>{t.intro}</p>
          <div className="acts">
            <Cta href={buildStartUrlWithQuestion('', lang)}>{t.tryIt}</Cta>
            <Cta href={LINKS.guides} kind="glass">
              {t.guides}
            </Cta>
          </div>
        </div>
      </section>
      <section className="topicbox" id="posts">
        <div className="in">
          <h2 className="pick">{t.topicsH}</h2>
          <div className="tabs" style={{'--cols': columnsFor(groups.length)} as React.CSSProperties}>
            {groups.map((g, i) => (
              <a key={g.key} href={catUrl(lang, g.key)}>
                <Art
                  picture={g.picture}
                  sizes={
                    groups.length % 2 && i === groups.length - 1
                      ? '(max-width: 760px) 94vw, 380px'
                      : '(max-width: 760px) 240px, 380px'
                  }
                  eager
                />
                <span className="lbl">
                  <b>{g.name}</b>
                  <span>{g.line}</span>
                  <svg className="go" viewBox="0 0 24 24" aria-hidden="true">
                    {arrow}
                  </svg>
                </span>
              </a>
            ))}
          </div>
          <a className="seeall" href={catUrl(lang, 'all')}>
            {t.seeAll}
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {arrow}
            </svg>
          </a>
        </div>
      </section>
    </BlogLayout>
  );
};
