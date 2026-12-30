import React from 'react';
import {BLOG_ASSETS, T, url, type Lang} from '../../../config/blog';
import type {BlogCardData, BlogPicture} from '../../types/blog';

/** The browser takes the size it needs; a tiny blurred copy shows until the picture arrives. */
export const Art: React.FC<{
  picture: BlogPicture;
  sizes?: string;
  eager?: boolean;
  first?: boolean;
  showAlt?: boolean;
}> = ({picture, sizes = '280px', eager = false, first = false, showAlt = false}) => {
  const src = (width: number) => `${BLOG_ASSETS}/img/${picture.name}-${width}.webp`;
  return (
    <img
      className="art"
      sizes={sizes}
      srcSet={[320, 560, 800, 1200].map((w) => `${src(w)} ${w}w`).join(', ')}
      src={src(560)}
      width={1200}
      height={900}
      alt={showAlt ? picture.alt : ''}
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={first ? 'high' : undefined}
      decoding="sync"
      style={picture.blur ? {backgroundImage: `url(${picture.blur})`} : undefined}
    />
  );
};

export const ArrowIcon: React.FC<{size?: number; strokeWidth?: number}> = ({size = 16, strokeWidth = 2}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 8h10M9 4l4 4-4 4" />
  </svg>
);

/** Large call-to-action. "gold" is the main action, "glass" the second one. */
export const Cta: React.FC<{href: string; kind?: 'gold' | 'glass'; children: React.ReactNode}> = ({
  href,
  kind = 'gold',
  children,
}) => (
  <a className={`cta ${kind}`} href={href}>
    {kind === 'glass' && (
      <svg
        className="book"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M12 6.5C10 5 7 4.5 3.5 4.8v13.4c3.5-.3 6.5.2 8.5 1.8 2-1.6 5-2.1 8.5-1.8V4.8C17 4.5 14 5 12 6.5zM12 6.5V20" />
      </svg>
    )}
    <span>{children}</span>
    <i aria-hidden="true">
      <ArrowIcon />
    </i>
  </a>
);

/** Small card, used under "Read next" */
export const Card: React.FC<{post: BlogCardData; lang: Lang}> = ({post, lang}) => (
  <article className="card">
    <Art picture={post.picture} sizes="130px" />
    <div>
      <h3>
        <a href={url(lang, post.slug)}>{post.title}</a>
      </h3>
      <small>
        {post.minutes} {T[lang].min}
      </small>
    </div>
    <i className="arr">
      <ArrowIcon strokeWidth={1.8} />
    </i>
  </article>
);

const STARS = (() => {
  let n = 7;
  const next = () => (n = (n * 16807) % 2147483647) / 2147483647;
  return Array.from({length: 90}, () => ({
    x: Math.round(next() * 1280),
    y: Math.round(next() * 760),
    r: [0.8, 1.1, 1.7][Math.floor(next() * 3)],
    o: [0.25, 0.4, 0.6][Math.floor(next() * 3)],
  }));
})();

const TWINKLES: readonly (readonly [number, number, number, number])[] = [
  [6, 20, 15, 0],
  [15, 62, 11, 1.6],
  [22, 9, 10, 3.1],
  [79, 13, 12, 0.8],
  [87, 55, 16, 2.3],
  [94, 27, 10, 3.8],
  [70, 84, 10, 1.2],
  [31, 88, 12, 2.8],
];

const CONSTELLATIONS: readonly {name: string; points: [number, number][]; lines: string}[] = [
  // Saptarishi (Big Dipper)
  {
    name: 'c1',
    points: [[12, 40], [58, 22], [96, 48], [136, 62], [150, 108], [214, 118], [224, 66]],
    lines: 'M12 40L58 22 96 48 136 62 150 108 214 118 224 66 136 62',
  },
  // Vrishchik (Scorpius)
  {
    name: 'c2',
    points: [[30, 20], [22, 56], [36, 88], [78, 74], [100, 98], [124, 134], [150, 172], [196, 178], [222, 150], [206, 126]],
    lines: 'M30 20L22 56 36 88M22 56L78 74 100 98 124 134 150 172 196 178 222 150 206 126',
  },
  // Simha (Leo)
  {
    name: 'c3',
    points: [[212, 30], [176, 12], [146, 34], [152, 72], [182, 92], [40, 104], [16, 146], [66, 138]],
    lines: 'M212 30L176 12 146 34 152 72 182 92 66 138 16 146 40 104 152 72',
  },
];

/** Night sky behind the hero. It stands still for people who turn motion off. */
export const Sky: React.FC = () => (
  <>
    <svg
      className="stars"
      viewBox="0 0 1280 760"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      fill="#fbf5e6"
    >
      {STARS.map((s, i) => (
        <circle key={i} cx={s.x} cy={s.y} r={s.r} opacity={s.o} />
      ))}
    </svg>
    <div className="sky" aria-hidden="true">
      {TWINKLES.map(([x, y, size, delay]) => (
        <svg
          key={`${x}-${y}`}
          className="tw"
          viewBox="0 0 20 20"
          style={{left: `${x}%`, top: `${y}%`, width: `${size}px`, animationDelay: `-${delay}s`}}
        >
          <path fill="#fcd98f" d="M10 0Q10.8 9.2 20 10 10.8 10.8 10 20 9.2 10.8 0 10 9.2 9.2 10 0z" />
        </svg>
      ))}
      {CONSTELLATIONS.map((c) => (
        <svg key={c.name} className={`con ${c.name}`} viewBox="0 0 240 200" fill="none">
          <path d={c.lines} pathLength={1} stroke="#f7b84f" strokeWidth="1.2" strokeLinejoin="round" />
          {c.points.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={i % 3 ? 2.4 : 3.4} fill="#fdf1d3" />
          ))}
        </svg>
      ))}
      <i className="shoot" />
    </div>
  </>
);
