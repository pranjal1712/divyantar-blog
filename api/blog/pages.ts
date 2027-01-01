import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {createHash} from 'crypto';
import {BLOG_ASSETS, CATS, LINKS, T, catUrl, lineOf, url, type Lang, type Topic} from '../../config/blog.ts';
import {BRAND_NAME} from '../../config/brand.ts';
import {
  buildAbsoluteUrl,
  normalizeCanonicalBaseUrl,
  normalizePublicPath,
  shouldIndexRashiAndHindi,
  type ExtraPublicPage,
} from '../../config/publicSeo.ts';
import type {
  BlogArticleData,
  BlogCardData,
  BlogGroup,
  BlogPageData,
  BlogPicture,
} from '../../src/types/blog.ts';
import {blogMarkdownToHtml} from './markdown.ts';
import {LANGS, getBlogPosts, getPostsVersion, type BlogPost} from './posts.ts';
import {ALT, GUIDES, TITLES, catSeo, metaOf, titleOf} from './seoText.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BLUR = JSON.parse(fs.readFileSync(path.join(HERE, 'pictureBlur.json'), 'utf8')) as Record<string, string>;
const CSS_FILE = path.resolve(HERE, '../../public/blog-assets/blog.css');
/** The version in the address makes browsers fetch the file again when it changes */
const CSS_HREF = `${BLOG_ASSETS}/blog.css?v=${createHash('sha256')
  .update(fs.readFileSync(CSS_FILE))
  .digest('hex')
  .slice(0, 10)}`;

const TOPICS = Object.keys(CATS) as Topic[];
const TOPIC_ART: Record<Topic, string> = {
  relationships: 'match',
  money: 'biz',
  career: 'career',
  health: 'health',
  personality: 'personality',
  transits: 'saturn',
};

export interface BlogPage {
  path: string;
  data: BlogPageData;
  seo: ExtraPublicPage;
}

const timeZone = 'Asia/Kolkata';
const formatDate = (d: Date, lang: Lang, month: 'long' | 'short'): string =>
  d.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: lang === 'hi' ? 'long' : month,
    year: 'numeric',
    timeZone,
  });
const isoDay = (d: Date): string => d.toLocaleDateString('en-CA', {timeZone});

export const hasPicture = (name: string): boolean => Object.hasOwn(BLUR, name);
export const pictureList = () => Object.keys(BLUR).map((name) => ({name, shows: ALT[name]?.en ?? name}));

const picture = (name: string, lang: Lang): BlogPicture => ({
  name,
  blur: BLUR[name] ?? '',
  alt: ALT[name]?.[lang] ?? '',
});

const toCard = (p: BlogPost): BlogCardData => ({
  slug: p.slug,
  title: p.title,
  description: p.description,
  topics: [p.category],
  date: p.date.toISOString(),
  dateText: formatDate(p.date, p.lang, 'short'),
  minutes: p.minutes,
  picture: picture(p.art, p.lang),
});

function groupsFor(lang: Lang): BlogGroup[] {
  const posts = getBlogPosts(lang);
  return TOPICS.filter((key) => posts.some((p) => p.category === key)).map((key) => ({
    key,
    name: CATS[key][lang],
    line: lineOf(CATS[key], lang),
    picture: picture(TOPIC_ART[key], lang),
  }));
}

const otherLang = (lang: Lang): Lang => (lang === 'en' ? 'hi' : 'en');
const isIndexed = (lang: Lang): boolean => lang === 'en' || shouldIndexRashiAndHindi();

function seoBase(lang: Lang, pagePath: string, pathInOtherLang: string | null) {
  return {
    path: pagePath,
    lang,
    robots: isIndexed(lang) ? ('index, follow' as const) : ('noindex, follow' as const),
    alternates: pathInOtherLang
      ? lang === 'en'
        ? {en: pagePath, hi: pathInOtherLang}
        : {en: pathInOtherLang, hi: pagePath}
      : undefined,
    stylesheet: CSS_HREF,
  };
}

const ogImage = (name: string): string => `${BLOG_ASSETS}/img/${name}-og.jpg`;

function publisher(baseUrl: string) {
  return {
    '@type': 'Organization',
    '@id': `${normalizeCanonicalBaseUrl(baseUrl)}/#organization`,
    name: BRAND_NAME,
    url: buildAbsoluteUrl(baseUrl, '/'),
    logo: buildAbsoluteUrl(baseUrl, '/pwa-512x512.png'),
    sameAs: [LINKS.instagram, LINKS.youtube],
  };
}

const breadcrumbs = (baseUrl: string, items: [string, string][]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, p], i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name,
    item: buildAbsoluteUrl(baseUrl, p),
  })),
});

const graph = (...items: object[]) => ({'@context': 'https://schema.org', '@graph': items});

const latest = (posts: BlogPost[]): string =>
  isoDay(new Date(Math.max(...posts.map((p) => +p.updated))));

function homePage(lang: Lang): BlogPage {
  const t = T[lang];
  const pagePath = url(lang);
  const alternate = url(otherLang(lang));
  return {
    path: pagePath,
    data: {kind: 'home', lang, alternate, groups: groupsFor(lang)},
    seo: {
      ...seoBase(lang, pagePath, alternate),
      title: t.title,
      description: t.meta,
      ogType: 'website',
      image: ogImage('saturn'),
      imageAlt: ALT.saturn[lang],
      lastmod: latest(getBlogPosts(lang)),
      changefreq: 'weekly',
      priority: '0.8',
      structuredData: (baseUrl) =>
        graph({
          '@type': 'Blog',
          name: t.title,
          description: t.meta,
          inLanguage: lang,
          url: buildAbsoluteUrl(baseUrl, pagePath),
          publisher: publisher(baseUrl),
        }),
    },
  };
}

function categoryPage(lang: Lang, topic: Topic | 'all'): BlogPage {
  const t = T[lang];
  const pagePath = catUrl(lang, topic);
  const alternate = catUrl(otherLang(lang), topic);
  const name = topic === 'all' ? t.allBlogs : CATS[topic][lang];
  const {title, meta} = catSeo(topic, name, topic === 'all' ? t.meta : lineOf(CATS[topic], lang), lang);
  const all = getBlogPosts(lang).filter((p) => topic === 'all' || p.category === topic);
  const posts = [...all].sort((a, b) => +b.date - +a.date || +b.featured - +a.featured);
  return {
    path: pagePath,
    data: {kind: 'category', lang, alternate, topic, groups: groupsFor(lang), posts: posts.map(toCard)},
    seo: {
      ...seoBase(lang, pagePath, alternate),
      title,
      description: meta,
      ogType: 'website',
      image: ogImage('saturn'),
      imageAlt: ALT.saturn[lang],
      lastmod: latest(posts),
      changefreq: 'weekly',
      priority: '0.6',
      structuredData: (baseUrl) =>
        graph(
          {
            '@type': 'CollectionPage',
            name,
            description: meta,
            inLanguage: lang,
            url: buildAbsoluteUrl(baseUrl, pagePath),
            publisher: publisher(baseUrl),
            mainEntity: {
              '@type': 'ItemList',
              itemListElement: posts.map((p, i) => ({
                '@type': 'ListItem',
                position: i + 1,
                name: p.title,
                url: buildAbsoluteUrl(baseUrl, url(lang, p.slug)),
              })),
            },
          },
          breadcrumbs(baseUrl, [
            [t.crumb, url(lang)],
            [name, pagePath],
          ])
        ),
    },
  };
}

/** Read next: the posts after this one, going round, same category first. Every post gets its share of links. */
function relatedTo(post: BlogPost): BlogPost[] {
  const posts = getBlogPosts(post.lang);
  const at = posts.indexOf(post);
  return [...posts.slice(at + 1), ...posts.slice(0, at)]
    .sort((a, b) => +(b.category === post.category) - +(a.category === post.category))
    .slice(0, 3);
}

const stripMarkdown = (text: string): string =>
  text
    .replace(/\|[\s:|-]+\|\n/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^- /gm, '')
    .replace(/[*|#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Questions for search engines: the "### Question" list of the post, or else each "## Question" */
const questionsOf = (post: BlogPost): [string, string][] =>
  post.body
    .split(/^### /m.test(post.body) ? /^### /m : /^## /m)
    .slice(1)
    .map((part) => {
      const i = part.indexOf('\n');
      return [part.slice(0, i).trim(), stripMarkdown(part.slice(i))];
    });

function articlePage(post: BlogPost): BlogPage {
  const {lang, slug, category} = post;
  const other = otherLang(lang);
  const pagePath = url(lang, slug);
  const translated = getBlogPosts(other).some((p) => p.slug === slug);
  const {html, headings} = blogMarkdownToHtml(post.body);
  const guide = GUIDES[category];
  const description = metaOf(post.answer);
  const art = picture(post.art, lang);
  const data: BlogArticleData = {
    kind: 'article',
    lang,
    alternate: translated ? url(other, slug) : url(other),
    title: post.title,
    description: post.description,
    answer: post.answer,
    question: post.question,
    topic: category,
    updated: isoDay(post.updated),
    updatedText: formatDate(post.updated, lang, 'long'),
    minutes: post.minutes,
    picture: art,
    html,
    toc: headings,
    guide: guide ? {href: `${lang === 'hi' ? '/hi' : ''}/${guide.to}`, text: guide[lang]} : null,
    related: relatedTo(post).map(toCard),
  };
  const faqs = [
    ...(post.title.endsWith('?') ? [[post.title, post.answer]] : []),
    ...questionsOf(post),
  ];
  return {
    path: pagePath,
    data,
    seo: {
      ...seoBase(lang, pagePath, translated ? url(other, slug) : null),
      title: titleOf(TITLES[slug]?.[lang] || post.title),
      description,
      ogType: 'article',
      image: ogImage(post.art),
      imageAlt: art.alt,
      lastmod: isoDay(post.updated),
      changefreq: 'monthly',
      priority: '0.7',
      structuredData: (baseUrl) =>
        graph(
          {
            '@type': 'BlogPosting',
            headline: post.title,
            image: buildAbsoluteUrl(baseUrl, ogImage(post.art)),
            description,
            articleSection: CATS[category][lang],
            inLanguage: lang,
            datePublished: post.date.toISOString(),
            dateModified: post.updated.toISOString(),
            mainEntityOfPage: buildAbsoluteUrl(baseUrl, pagePath),
            author: publisher(baseUrl),
            publisher: publisher(baseUrl),
          },
          {
            '@type': 'FAQPage',
            mainEntity: faqs.map(([q, a]) => ({
              '@type': 'Question',
              name: q,
              acceptedAnswer: {'@type': 'Answer', text: a},
            })),
          },
          breadcrumbs(baseUrl, [
            [T[lang].crumb, url(lang)],
            [CATS[category][lang], catUrl(lang, category)],
            [post.title, pagePath],
          ])
        ),
    },
  };
}

let pages: Map<string, BlogPage> | undefined;
let pagesVersion = -1;

/** Every blog page by its address. Made again when a post is added or removed. */
export function getBlogPages(): Map<string, BlogPage> {
  if (!pages || pagesVersion !== getPostsVersion()) {
    const list = LANGS.flatMap((lang) => [
      homePage(lang),
      categoryPage(lang, 'all'),
      ...groupsFor(lang).map((g) => categoryPage(lang, g.key)),
      ...getBlogPosts(lang).map(articlePage),
    ]);
    pagesVersion = getPostsVersion();
    pages = new Map(list.map((p) => [p.path, p]));
  }
  return pages;
}

export function getBlogPage(rawPath: string): BlogPage | null {
  return getBlogPages().get(normalizePublicPath(rawPath)) ?? null;
}

/** Blog pages for the sitemap. Hindi pages follow the site's INDEX_RASHI_AND_HINDI switch. */
export function getBlogSitemapPages(): ExtraPublicPage[] {
  return [...getBlogPages().values()].map((p) => p.seo).filter((s) => s.robots === 'index, follow');
}
