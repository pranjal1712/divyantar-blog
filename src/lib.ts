import { CATS, type Lang } from './config';
import blur from './blur.json';
import { ALT, metaOf } from './seo';
import { full, isOut, load, words, type Doc, type Text, type Topic } from './server/posts';

export type Post = { id: string; body: string; data: Omit<Text, 'body'> & { category: Topic; alsoIn: Topic[]; art?: string; date: Date; updated?: Date; minutes: number; featured: boolean; reviewer?: string } };
export const toPost = (d: Doc, lang: Lang): Post => {
  const { body, ...text } = d[lang] ?? { title: '', description: '', answer: '', body: '' };
  return { id: `${lang}/${d.slug}`, body, data: { ...text, category: d.category, alsoIn: d.alsoIn, art: d.art, date: new Date(d.at), updated: d.updated ? new Date(d.updated) : undefined,
    minutes: Math.max(2, Math.round(words({ ...text, body }) / 200)), featured: !!d.featured, reviewer: d.reviewer } };
};
export const slugOf = (p: Post) => p.id.replace(/^(en|hi)\//, '');
export const catsOf = (p: Post) => [p.data.category, ...p.data.alsoIn];
export async function postsFor(lang: Lang): Promise<Post[]> {
  return (await load()).docs.filter((d) => isOut(d) && full(d[lang])).map((d) => toPost(d, lang))
    .sort((a, b) => +b.data.date - +a.data.date || a.id.localeCompare(b.id));
}
export const postFor = async (lang: Lang, slug = '') => (await postsFor(lang)).find((p) => slugOf(p) === slug);
export const hasTopic = async (lang: Lang, topic = '') => topic === 'all' || (await postsFor(lang)).some((p) => catsOf(p).includes(topic as Topic));

const timeZone = 'Asia/Kolkata';
export const fmt = (d: Date, lang: Lang) => d.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone });
export const fmtShort = (d: Date, lang: Lang) => d.toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: lang === 'hi' ? 'long' : 'short', year: 'numeric', timeZone });
export const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone }); // 2026-12-28

// Pictures shared by a category, for a post that names none
const SHARED: Record<Topic, string[]> = {
  relationships: ['match', 'love', 'wedding', 'partner', 'mars'],
  money: ['biz', 'wealth', 'leak', 'home', 'loan'],
  career: ['career', 'jobbiz', 'promotion', 'govt', 'compass'],
  health: ['health', 'sleep', 'routine', 'fasting', 'surgery'],
  personality: ['personality', 'mulank', 'moonsun', 'lagna', 'nakshatra', 'bhagyank'],
  transits: ['saturn', 'dhaiya', 'jupiter', 'rahu', 'mercury'],
};
// The post's own picture, or one of its category's (always the same one for the same post)
export const artOf = (p: Post): string => p.data.art || SHARED[p.data.category][[...slugOf(p)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % SHARED[p.data.category].length];

// A picture that came with the blog (public/img) or one uploaded in the admin panel (/blog/media/)
const base = import.meta.env.BASE_URL.replace(/\/$/, '');
export async function picture(name: string) {
  const own = (blur as Record<string, string>)[name], up = own ? undefined : (await load()).pictures.find((p) => p.name === name);
  const src = (size: string) => (own ? `${base}/img/${name}-${size}` : `${base}/media/${name}-${size}`);
  return { blur: own ?? up?.blur, alt: ALT[name] ?? { en: up?.en ?? '', hi: up?.hi ?? '' }, src };
}
export const siteNames = Object.keys(blur);
export { CATS, metaOf };
