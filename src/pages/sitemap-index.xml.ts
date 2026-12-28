import type { APIRoute } from 'astro';
import { CATS, catUrl, url, type Lang } from '../config';
import { hasTopic, postsFor, slugOf } from '../lib';
// Every page of the blog for Google, made fresh each time
export const GET: APIRoute = async ({ site }) => {
  const abs = (p: string) => new URL(p, site).href, langs: Lang[] = ['en', 'hi'];
  const pages: { path: Partial<Record<Lang, string>>; mod?: Date }[] = [{ path: { en: url('en'), hi: url('hi') } }];
  for (const key of ['all', ...Object.keys(CATS)]) {
    const path: Partial<Record<Lang, string>> = {};
    for (const l of langs) if (await hasTopic(l, key)) path[l] = catUrl(l, key);
    pages.push({ path });
  }
  const posts = new Map<string, (typeof pages)[number]>();
  for (const l of langs) for (const p of await postsFor(l)) {
    const slug = slugOf(p), row = posts.get(slug) ?? { path: {}, mod: p.data.updated ?? p.data.date };
    row.path[l] = url(l, slug); posts.set(slug, row);
  }
  const body = [...pages, ...posts.values()].flatMap(({ path, mod }) => langs.filter((l) => path[l]).map((l) => `<url><loc>${abs(path[l]!)}</loc>${mod ? `<lastmod>${mod.toISOString()}</lastmod>` : ''}${path.en && path.hi ? langs.map((x) => `<xhtml:link rel="alternate" hreflang="${x}" href="${abs(path[x]!)}"/>`).join('') : ''}</url>`));
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${body.join('\n')}\n</urlset>\n`, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
