import express from 'express';
import fs from 'fs';
import type {AddressInfo} from 'net';
import {describe, expect, it} from 'vitest';
import {blogMarkdownToHtml} from '../api/blog/markdown.ts';
import {getBlogPage, getBlogPages} from '../api/blog/pages.ts';
import {getBlogPosts, parseBlogPost} from '../api/blog/posts.ts';
import {createPublicRobotsHeaderMiddleware, createPublicSiteCrawlerRouter} from '../api/publicSiteRoutes.ts';
import {injectSeoIntoHtml} from '../config/publicSeo.ts';
import {renderBlogPageMarkup} from '../src/entry-blog-server.tsx';

const BASE = 'https://divyantar.com';
const INDEX_HTML = fs.readFileSync('index.html', 'utf8');

describe('Blog pages', () => {
  it('has a home, category pages and every post in both languages', () => {
    expect(getBlogPosts('en')).toHaveLength(11);
    expect(getBlogPosts('hi').map((p) => p.slug).sort()).toEqual(getBlogPosts('en').map((p) => p.slug).sort());
    for (const p of ['/blog', '/blog/hi', '/blog/category/all', '/blog/hi/category/money', '/blog/sade-sati-2027', '/blog/hi/sade-sati-2027/']) {
      expect(getBlogPage(p), p).not.toBeNull();
    }
    expect(getBlogPage('/blog/no-such-post')).toBeNull();
    expect(getBlogPage('/blog/category/no-such-topic')).toBeNull();
  });

  it('keeps every post file in the folder of its category', () => {
    for (const lang of ['en', 'hi'] as const) {
      const files = fs.readdirSync(`content/blog/${lang}`, {recursive: true, encoding: 'utf8'}).filter((f) => f.endsWith('.md'));
      expect(files.map((f) => f.replace(/\\/g, '/')).sort()).toEqual(getBlogPosts(lang).map((p) => `${p.category}/${p.slug}.md`).sort());
    }
  });

  it('renders every page with one h1, and every picture exists', () => {
    for (const [path, page] of getBlogPages()) {
      const html = renderBlogPageMarkup(page.data);
      expect(html.match(/<h1/g), path).toHaveLength(1);
      for (const m of html.matchAll(/src="(\/blog-assets\/[^"]+)"/g)) {
        expect(fs.existsSync(`public${m[1]}`), m[1]).toBe(true);
      }
      expect(fs.existsSync(`public${page.seo.image}`), page.seo.image).toBe(true);
    }
  });

  it('ends every article with the free question box, filled in and in the right language', () => {
    for (const [path, page] of getBlogPages()) {
      if (page.data.kind !== 'article') continue;
      const {lang, question} = page.data;
      const box = /<section class="askbox"[\s\S]*?<\/section>/.exec(renderBlogPageMarkup(page.data))?.[0] ?? '';
      const href = /href="([^"]+)"/.exec(box)?.[1].replace(/&amp;/g, '&') ?? '';
      const link = new URL(href, BASE);
      expect(link.pathname, path).toBe('/start');
      expect(link.searchParams.get('q'), path).toBe(question);
      expect(link.searchParams.get('lang'), path).toBe(lang);
    }
  });

  it('keeps the words and dashes we do not use out of the blog', () => {
    const banned = /—|\b(clarity|insights?|journey|unlock|seamless|transparent|data-based|never fear|without the fear)\b|बिना डर/i;
    for (const [path, page] of getBlogPages()) {
      const {title, description} = page.seo;
      const main = /<main[\s\S]*<\/main>/.exec(renderBlogPageMarkup(page.data))![0].replace(/<[^>]+>/g, ' ');
      expect(`${title} ${description} ${main}`.match(banned)?.[0], path).toBeUndefined();
    }
  });

  it('puts title, canonical, structured data and page data in the head', () => {
    const page = getBlogPage('/blog/sade-sati-2027')!;
    const html = injectSeoIntoHtml(INDEX_HTML, page.path, BASE, {
      prerenderedBodyHtml: renderBlogPageMarkup(page.data),
      page: page.seo,
      pageData: page.data,
    });
    expect(html).toContain('<link rel="canonical" href="https://divyantar.com/blog/sade-sati-2027" />');
    expect(html).toContain('<meta name="robots" content="index, follow" />');
    expect(html).toContain('"@type":"BlogPosting"');
    const json = /<script type="application\/json" id="dv-blog-data">([\s\S]*?)<\/script>/.exec(html);
    expect(JSON.parse(json![1])).toEqual(JSON.parse(JSON.stringify(page.data)));
  });

  it('gives each post its own canonical and the same en, hi and x-default links in both languages', () => {
    const links = (path: string) => {
      const page = getBlogPage(path)!;
      const html = injectSeoIntoHtml(INDEX_HTML, page.path, BASE, {page: page.seo, pageData: page.data});
      return {
        robots: /<meta name="robots" content="([^"]*)"/.exec(html)?.[1],
        canonical: [...html.matchAll(/<link rel="canonical" href="([^"]*)"/g)].map((m) => m[1]),
        hreflang: [...html.matchAll(/<link rel="alternate" hreflang="([^"]*)" href="([^"]*)"/g)].map((m) => [m[1], m[2]]),
      };
    };
    for (const {slug} of getBlogPosts('en')) {
      const en = `${BASE}/blog/${slug}`;
      const hi = `${BASE}/blog/hi/${slug}`;
      const hreflang = [['en', en], ['hi', hi], ['x-default', en]];
      expect(links(`/blog/${slug}`)).toEqual({robots: 'index, follow', canonical: [en], hreflang});
      expect(links(`/blog/hi/${slug}`)).toEqual({robots: 'index, follow', canonical: [hi], hreflang});
    }
    expect(links('/blog')).toMatchObject({robots: 'index, follow', hreflang: []});
    expect(links('/blog/hi')).toMatchObject({robots: 'noindex, follow', hreflang: []});
  });

  it('indexes the posts in both languages and no other Hindi page', async () => {
    const app = express();
    app.use(createPublicRobotsHeaderMiddleware());
    app.use(createPublicSiteCrawlerRouter());
    app.use((_req, res) => void res.send('ok'));
    const server = app.listen(0);
    try {
      const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const xml = await (await fetch(`${origin}/sitemap.xml`)).text();
      expect(xml).toContain('/blog/sade-sati-2027</loc>');
      expect(xml).toContain('/blog/hi/sade-sati-2027</loc>');
      expect(xml).not.toContain('/blog/hi</loc>');
      expect(xml).not.toContain('/blog/hi/category/');
      expect(xml).not.toContain('/hi</loc>');
      expect((await fetch(`${origin}/blog/sade-sati-2027`)).headers.get('x-robots-tag')).toBeNull();
      expect((await fetch(`${origin}/blog/hi/sade-sati-2027`)).headers.get('x-robots-tag')).toBeNull();
      for (const p of ['/blog/hi', '/blog/hi/category/all', '/blog/hi/category/money', '/hi']) {
        expect((await fetch(`${origin}${p}`)).headers.get('x-robots-tag'), p).toBe('noindex, follow');
      }
      expect((await fetch(`${origin}/blog/nope`)).headers.get('x-robots-tag')).toBe('noindex, nofollow');
    } finally {
      server.close();
    }
  });

  it('shows raw HTML as text and drops unsafe links', () => {
    const {html} = blogMarkdownToHtml(
      '<img src=x onerror=alert(1)>\n\n[a](javascript:alert) [b](/blog/x/) [c](//evil.com) **<b>x</b>**'
    );
    expect(html).not.toMatch(/<(img|b)\b/);
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('evil.com');
    expect(html).toContain('<a href="/blog/x">b</a>');
  });

  it('names the file when a post is broken', () => {
    expect(() => parseBlogPost('---\ntitle: "x"\n---\ntext', 'en', 'bad')).toThrow(/content\/blog\/en\/bad\.md.*missing/);
  });
});
