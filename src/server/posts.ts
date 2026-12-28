// Every blog: the files in src/content/posts, and over them whatever was saved in the admin panel.
import { getCollection } from 'astro:content';
import type { CATS, Lang } from '../config';
import { TITLES } from '../seo';
import { store } from './store';

export type Topic = keyof typeof CATS;
export type Text = { title: string; description: string; answer: string; body: string; seoTitle?: string };
export type Doc = {
  slug: string; category: Topic; alsoIn: Topic[]; art?: string; reviewer?: string; featured?: boolean;
  status: 'live' | 'draft' | 'deleted';
  at: string; // when it goes live; a later time means it is scheduled
  updated?: string; // last change to the text after it went live
  wasLive?: boolean; // its address is fixed
  en?: Text; hi?: Text; rev: number; saved?: string;
};
export type Picture = { name: string; blur: string; en: string; hi: string; at: string };

export const full = (t?: Text) => !!(t && t.title && t.description && t.answer && /^## .+\n+\S/m.test(t.body));
export const isOut = (d: Doc) => d.status === 'live' && Date.parse(d.at) <= Date.now();
export const words = (t: Text) => `${t.answer} ${t.body}`.replace(/[|#*>-]/g, ' ').split(/\s+/).filter(Boolean).length;

let files: Promise<Doc[]> | undefined;
const fromFiles = () => (files ??= getCollection('posts').then((all) => {
  const docs = new Map<string, Doc>();
  for (const p of all) {
    const [lang, slug] = p.id.split('/') as [Lang, string], d = p.data;
    const doc = docs.get(slug) ?? { slug, category: d.category, alsoIn: d.alsoIn, art: d.art, reviewer: d.reviewer, featured: d.featured, status: 'live' as const, at: d.date.toISOString(), updated: d.updated?.toISOString(), wasLive: true, rev: 0 };
    doc[lang] = { title: d.title, description: d.description, answer: d.answer, body: p.body ?? '', seoTitle: TITLES[slug]?.[lang] };
    docs.set(slug, doc);
  }
  return [...docs.values()];
}));

type Data = { docs: Doc[]; pictures: Picture[] };
export async function fresh(): Promise<Data> {
  const late = new Promise<never>((_, no) => setTimeout(() => no(new Error('the database did not answer in 10 seconds')), 10_000).unref());
  const [base, saved, pictures] = await Promise.race([Promise.all([fromFiles(), store.all('posts'), store.all('media')]), late]);
  const docs = new Map(base.map((d) => [d.slug, d]));
  for (const d of saved as Doc[]) docs.set(d.slug, d);
  return { docs: [...docs.values()], pictures: (pictures as Picture[]).sort((a, b) => b.at.localeCompare(a.at)) };
}

// What readers see is kept for 30 seconds, so a new blog is on every server within half a minute
let kept: { until: number; data: Promise<Data> } | undefined, good: Data | undefined;
export const changed = () => { kept = undefined; };
export function load(): Promise<Data> {
  if (!kept || kept.until < Date.now()) {
    const slow = new Promise<never>((_, no) => setTimeout(() => no(new Error('no answer in 3 seconds')), 3000).unref());
    const read = fresh().then((d) => (good = d));
    read.catch(() => {}); // told below
    const data = Promise.race([read, slow]).catch(async (e) => {
      console.error('blog: cannot read the saved posts', e);
      return good ?? { docs: await fromFiles(), pictures: [] }; // the site stays up on what it has
    });
    kept = { until: Date.now() + 30_000, data };
  }
  return kept.data;
}
