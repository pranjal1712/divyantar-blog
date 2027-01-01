import {CATS, type Lang} from '../../config/blog.ts';
import {blogMarkdownToHtml} from './markdown.ts';
import {hasPicture} from './pages.ts';
import {LANGS, countWords, parseBlogPost, type BlogPost} from './posts.ts';

const MIN_WORDS = 800;
const MAX_WORDS = 1200;
const MIN_FAQS = 3;
const BANNED =
  /—|\b(?:clarity|insights?|journey|unlock(?:s|ed|ing)?|seamless(?:ly)?|transparent(?:ly)?|data-based|never fear|without the fear)\b|बिना डर/gi;
const CANNOT_TELL = /^## .*(?:\bnot tell\b|can(?:no|['’])t tell|नहीं बता सक)/im;
/** An address of the blog, so that a post can never take the place of another page */
const SLUG = /^(?!(?:hi|en|category)$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface CheckedLang {
  title: string;
  description: string;
  answer: string;
  category: string;
  art: string;
  words: number;
  minutes: number;
  html: string;
}

export interface BlogCheck {
  /** What has to change before the post can go live, in simple words */
  problems: string[];
  posts: Partial<Record<Lang, CheckedLang>>;
}

const NAME: Record<Lang, string> = {en: 'English', hi: 'Hindi'};

/** Checks a post against the rules of the blog. `linkable` has the addresses that a link may go to. */
export function checkBlogPost(slug: string, texts: Record<Lang, string>, linkable: Set<string>): BlogCheck {
  const problems: string[] = [];
  const posts: BlogCheck['posts'] = {};
  const parsed: Partial<Record<Lang, BlogPost>> = {};

  if (slug.length > 80 || !SLUG.test(slug)) {
    problems.push('The slug may only have small English letters, numbers and single dashes, like "late-marriage".');
  }

  for (const lang of LANGS) {
    const add = (text: string) => problems.push(`${NAME[lang]}: ${text}`);
    let post: BlogPost;
    try {
      post = parseBlogPost(texts[lang], lang, slug);
    } catch (err) {
      add(err instanceof Error ? err.message.replace(/^content\/blog\/\S+ /, '') : 'the text could not be read');
      continue;
    }
    parsed[lang] = post;
    const words = countWords(post.body);
    const {html} = blogMarkdownToHtml(post.body);
    posts[lang] = {
      title: post.title,
      description: post.description,
      answer: post.answer,
      category: post.category,
      art: post.art,
      words,
      minutes: post.minutes,
      html,
    };

    if (words < MIN_WORDS || words > MAX_WORDS) {
      add(`${words} words. It must have ${MIN_WORDS} to ${MAX_WORDS}.`);
    }
    if (!hasPicture(post.art)) add(`there is no picture with the name "${post.art}".`);
    const faqs = post.body.match(/^### /gm)?.length ?? 0;
    if (faqs < MIN_FAQS) add(`${faqs} common questions ("### "). It needs at least ${MIN_FAQS}.`);
    if (!CANNOT_TELL.test(post.body)) {
      add(lang === 'en' ? 'the "What can a kundli not tell you?" section is missing.' : 'the "कुंडली क्या नहीं बता सकती?" section is missing.');
    }
    if (!html.includes('<table>')) add('the month by month table is missing.');
    if (/^# /m.test(post.body)) add('a heading starts with one "#". Use "## ".');
    if (/```/.test(post.body)) add('there is a ``` line left from copying. Delete it.');
    const found = new Set(
      [post.title, post.description, post.answer, post.question, post.body]
        .join('\n')
        .match(BANNED)
        ?.map((w) => w.toLowerCase())
    );
    if (found.size) add(`words we do not use: ${[...found].map((w) => (w === '—' ? '— (long dash)' : w)).join(', ')}.`);
    for (const m of html.matchAll(/href="(\/blog[^"#?]*)/g)) {
      if (!linkable.has(m[1])) add(`the link ${m[1]} goes to a page that does not exist.`);
    }
    if (+post.date > Date.now() + 366 * 86_400_000) add('the date is too far ahead.');
  }

  if (parsed.en && parsed.hi) {
    if (parsed.en.category !== parsed.hi.category) problems.push('English and Hindi have different categories.');
    if (parsed.en.art !== parsed.hi.art) problems.push('English and Hindi have different pictures.');
  }
  return {problems, posts};
}

export const CATEGORY_KEYS = Object.keys(CATS);
