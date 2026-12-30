import React, {useEffect, useRef, useState} from 'react';
import {CATS, T, catUrl, url, type Lang, type Topic} from '../../../config/blog';
import type {BlogCardData, BlogCategoryData} from '../../types/blog';
import {BlogLayout} from './BlogLayout';
import {ArrowIcon, Art} from './BlogParts';

const PER_PAGE = 7; // one large and six small
const NEW_FOR_MS = 7 * 24 * 60 * 60 * 1000;
const SIDEBAR_KEY = 'blog-side';

const ICONS: Record<Topic | 'all', {color: string; path: string}> = {
  all: {color: '#fcc63d', path: 'M5 5h5.5v5.5H5zM13.5 5H19v5.5h-5.5zM5 13.5h5.5V19H5zM13.5 13.5H19V19h-5.5z'},
  relationships: {color: '#ff8a73', path: 'M12 19.5C5.5 15 3.5 12 3.5 9A4.3 4.3 0 0 1 12 7.6 4.3 4.3 0 0 1 20.5 9c0 3-2 6-8.5 10.5z'},
  money: {color: '#fcc63d', path: 'M7 5h10M7 9.3h10M7 5h3.5a4.2 4.2 0 0 1 0 8.5H7l7 6.5'},
  career: {color: '#8db4ff', path: 'M4 8.5h16V19H4zM9 8.5V5h6v3.5M4 13h16M12 12v2.5'},
  health: {color: '#6fe3a5', path: 'M3 12.5h4L10 6l4 12 2.7-5.5H21'},
  personality: {color: '#d3a8ff', path: 'M12 11.5a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6zM4.5 20c.6-3.8 3.5-5.8 7.5-5.8s6.9 2 7.5 5.8'},
  transits: {color: '#ffb36b', path: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM7.3 13.8C4 16.3 2.3 18.3 3 19.3c1 1.4 6-1 10.7-4.6C18.4 11 22 6.5 21 5c-.7-1-3.2 0-6.3 1.8'},
};

const Row: React.FC<{post: BlogCardData; lang: Lang; className: string; hidden: boolean; first: boolean; isNew: boolean}> = ({
  post,
  lang,
  className,
  hidden,
  first,
  isNew,
}) => {
  const t = T[lang];
  const large = className.startsWith('lg');
  return (
    <li className={className} hidden={hidden}>
      <a href={url(lang, post.slug)}>
        <Art picture={post.picture} sizes={large ? '(max-width: 760px) 94vw, 270px' : '220px'} eager={first} first={first} />
        <span className="tx">
          <span className="when">
            {isNew && <em>{t.fresh}</em>}
            <small>
              <time dateTime={post.date.slice(0, 10)}>{post.dateText}</time> · {post.minutes} {t.min}
            </small>
          </span>
          <strong>{post.title}</strong>
          <span className="d">{post.description}</span>
          <span className="cta gold">
            <span>{t.read}</span>
            <i>
              <ArrowIcon />
            </i>
          </span>
        </span>
        <i className="arr">
          <ArrowIcon size={18} strokeWidth={1.8} />
        </i>
      </a>
    </li>
  );
};

/** Page of one category, or of all posts: categories in a side bar, blogs beside it, 7 on a page. */
export const BlogCategory: React.FC<{data: BlogCategoryData}> = ({data}) => {
  const {lang, topic, groups, posts} = data;
  const t = T[lang];
  const last = Math.max(1, Math.ceil(posts.length / PER_PAGE));
  const [page, setPage] = useState(1);
  const [folded, setFolded] = useState(false);
  const [now, setNow] = useState<number | null>(null); // known only in the browser, for the "New" label
  const heading = useRef<HTMLHeadingElement>(null);
  const side = useRef<HTMLElement>(null);

  useEffect(() => {
    const read = () => {
      const wanted = Math.floor(Number(new URLSearchParams(window.location.search).get('page'))) || 1;
      setPage(Math.min(last, Math.max(1, wanted)));
    };
    read();
    setNow(Date.now());
    try {
      setFolded(window.localStorage.getItem(SIDEBAR_KEY) === 'shut');
    } catch {
      // storage is blocked: the side bar stays open
    }
    // Phones: the row of categories scrolls sideways to the current one
    const nav = side.current;
    const current = nav?.querySelector<HTMLElement>('[aria-current]');
    if (nav && current) nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, [last]);

  const toggleSide = () => {
    setFolded(!folded);
    try {
      window.localStorage.setItem(SIDEBAR_KEY, folded ? 'open' : 'shut');
    } catch {
      // the choice is not remembered
    }
  };

  const pageHref = (n: number) => `${catUrl(lang, topic)}${n > 1 ? `?page=${n}` : ''}`;
  const pageLink = (n: number, label: React.ReactNode, extra: React.AnchorHTMLAttributes<HTMLAnchorElement> = {}) => (
    <a
      key={extra.rel ?? n}
      href={pageHref(n)}
      {...extra}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
        e.preventDefault();
        window.history.pushState(null, '', pageHref(n));
        setPage(n);
        window.scrollTo({top: 0, behavior: 'instant'});
        heading.current?.focus({preventScroll: true});
      }}
    >
      {label}
    </a>
  );

  const from = (page - 1) * PER_PAGE;
  const count = Math.min(PER_PAGE, posts.length - from);
  const rowClass = (i: number) => {
    if (i === from) return page === 1 ? 'lg' : 'lg old'; // the first blog on each page is large
    return i === from + count - 1 && count % 2 === 0 ? 'sm wide' : 'sm'; // no gap at the end of the last row
  };
  const near = [...new Set(last <= 5 ? [1, 2, 3, 4, 5] : [1, page - 1, page, page + 1, last])].filter(
    (n) => n >= 1 && n <= last
  );
  const foldLabel = folded ? t.sideOpen : t.sideClose;

  return (
    <BlogLayout lang={lang} alternate={data.alternate} wide>
      <section className="topicbox" id="posts">
        <div className="in">
          <div className={`reader${folded ? ' shut' : ''}`}>
            <aside>
              <div className="sidetop">
                <a className="back" href={url(lang)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M19 12H5M11 6l-6 6 6 6" />
                  </svg>
                  <span>{t.back}</span>
                </a>
                <button className="fold" type="button" aria-expanded={!folded} aria-label={foldLabel} title={foldLabel} onClick={toggleSide}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="3.5" y="4.5" width="17" height="15" rx="3.5" />
                    <path d="M9.5 4.5v15" />
                    <path className="chev" d="M16 9.5L13.5 12l2.5 2.5" />
                  </svg>
                </button>
              </div>
              <nav className="side" aria-label={t.topicsNav} ref={side}>
                <b className="sideh">{t.cats}</b>
                {[{key: 'all' as const, name: t.all}, ...groups].map((g) => (
                  <a
                    key={g.key}
                    href={catUrl(lang, g.key)}
                    aria-current={topic === g.key ? 'true' : undefined}
                    style={{'--c': ICONS[g.key].color} as React.CSSProperties}
                  >
                    <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
                      <path d={ICONS[g.key].path} />
                    </svg>
                    <span>{g.name}</span>
                    <svg className="to" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                  </a>
                ))}
              </nav>
            </aside>
            <div className="titles">
              <h1 tabIndex={-1} ref={heading}>
                {topic === 'all' ? t.allBlogs : CATS[topic][lang]}
              </h1>
              <ul className={count > 1 && (count - 1) % 3 === 0 ? 'three' : undefined}>
                {posts.map((p, i) => (
                  <Row
                    key={p.slug}
                    post={p}
                    lang={lang}
                    className={rowClass(i)}
                    hidden={i < from || i >= from + count}
                    first={i === 0}
                    isNew={now !== null && now - Date.parse(p.date) <= NEW_FOR_MS}
                  />
                ))}
              </ul>
              {last > 1 && (
                <nav className="pages" aria-label={t.pages}>
                  {page > 1 && pageLink(page - 1, `← ${t.prev}`, {className: 'step', rel: 'prev'})}
                  {near.map((n, i) => (
                    <React.Fragment key={n}>
                      {i > 0 && n - near[i - 1] > 1 && <span>…</span>}
                      {pageLink(n, n, n === page ? {'aria-current': 'page'} : {})}
                    </React.Fragment>
                  ))}
                  {page < last && pageLink(page + 1, `${t.nextPage} →`, {className: 'step', rel: 'next'})}
                </nav>
              )}
            </div>
          </div>
        </div>
      </section>
    </BlogLayout>
  );
};
