import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {CATS, type Lang, type Topic} from '../../config/blog.ts';

export interface BlogPost {
  slug: string;
  lang: Lang;
  title: string;
  description: string;
  answer: string;
  /** For the free question box; the title is used when a post has none */
  question: string;
  category: Topic;
  art: string;
  date: Date;
  updated: Date;
  featured: boolean;
  minutes: number;
  body: string;
}

const POSTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../content/blog');

export const LANGS: Lang[] = ['en', 'hi'];

export const countWords = (text: string): number =>
  text
    .replace(/[|#*>-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean).length;

/** Reads one post file: `key: value` lines between two `---`, then the text. Throws on a broken file. */
export function parseBlogPost(raw: string, lang: Lang, slug: string): BlogPost {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(raw);
  const fail = (why: string): never => {
    throw new Error(`content/blog/${lang}/${slug}.md: ${why}`);
  };
  if (!match) return fail('the block between the two --- lines is missing');

  const meta: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const value = line.slice(i + 1).trim();
    meta[line.slice(0, i).trim()] = value.startsWith('"') ? (JSON.parse(value) as string) : value;
  }
  for (const key of ['title', 'description', 'answer', 'category', 'art', 'date']) {
    if (!meta[key]) fail(`"${key}" is missing`);
  }
  if (!Object.hasOwn(CATS, meta.category)) fail(`unknown category "${meta.category}"`);
  const date = new Date(meta.date);
  const updated = new Date(meta.updated || meta.date);
  if (Number.isNaN(+date) || Number.isNaN(+updated)) fail('the date is not valid');

  const body = match[2].trim();
  return {
    slug,
    lang,
    title: meta.title,
    description: meta.description,
    answer: meta.answer,
    question: meta.question || meta.title,
    category: meta.category as Topic,
    art: meta.art,
    date,
    updated,
    featured: meta.featured === 'true',
    minutes: Math.max(2, Math.round(countWords(`${meta.answer} ${body}`) / 200)),
    body,
  };
}

const kept = new Map<Lang, BlogPost[]>();
const files = new Map<Lang, BlogPost[]>();
let published: BlogPost[] = [];
let version = 0;

/** Goes up when the posts change */
export const getPostsVersion = (): number => version;

/** Puts the posts from the database (published.ts) next to the posts that are files. */
export function setPublishedPosts(posts: BlogPost[]): void {
  const same = posts.length === published.length && JSON.stringify(posts) === JSON.stringify(published);
  if (same) return;
  published = posts;
  kept.clear();
  version += 1;
}

export const hasBlogFile = (slug: string): boolean => filePosts('en').some((p) => p.slug === slug);

/** Files are in content/blog/LANGUAGE/CATEGORY/SLUG.md; the folder is not part of the address. */
function filePosts(lang: Lang): BlogPost[] {
  let posts = files.get(lang);
  if (!posts) {
    const dir = path.join(POSTS_DIR, lang);
    posts = fs
      .readdirSync(dir, {withFileTypes: true})
      .filter((folder) => folder.isDirectory())
      .flatMap((folder) =>
        fs
          .readdirSync(path.join(dir, folder.name))
          .filter((f) => f.endsWith('.md'))
          .map((f) => {
            const post = parseBlogPost(fs.readFileSync(path.join(dir, folder.name, f), 'utf8'), lang, f.slice(0, -3));
            if (post.category !== folder.name) {
              throw new Error(`content/blog/${lang}/${folder.name}/${f}: the category is "${post.category}", so it belongs in that folder`);
            }
            return post;
          })
      );
    files.set(lang, posts);
  }
  return posts;
}

/** All posts of one language, newest first. */
export function getBlogPosts(lang: Lang): BlogPost[] {
  let posts = kept.get(lang);
  if (!posts) {
    posts = [...filePosts(lang), ...published.filter((p) => p.lang === lang)].sort(
      (a, b) => +b.date - +a.date || a.slug.localeCompare(b.slug)
    );
    kept.set(lang, posts);
  }
  return posts;
}
