import express from 'express';
import fs from 'fs';
import type {AddressInfo} from 'net';
import type {Server} from 'http';
import {afterAll, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {getBlogPage, getBlogSitemapPages} from '../api/blog/pages.ts';
import {refreshPublishedPosts} from '../api/blog/published.ts';
import {createBlogPostsRouter} from '../api/blog/routes.ts';
import {getAdminDb, resetIsolatedTestDbForTest} from '../api/firebaseAdmin.ts';

const KEY = 'test-key-test-key-test-key-test-key';
const text = (lang: string) => fs.readFileSync(`content/blog/${lang}/transits/sade-sati-2027.md`, 'utf8');
const good = {en: text('en'), hi: text('hi')};

describe('blog posts API', () => {
  let server: Server;
  let origin = '';
  const call = async (method: string, path: string, body?: object, key = KEY) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: {'content-type': 'application/json', authorization: `Bearer ${key}`},
      body: body && JSON.stringify(body),
    });
    return {status: res.status, body: (await res.json()) as Record<string, any>};
  };

  beforeAll(() => {
    const app = express();
    app.use(express.json({limit: '64kb'}));
    app.use('/p', createBlogPostsRouter());
    server = app.listen(0);
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/p`;
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    server.close();
  });
  beforeEach(async () => {
    vi.stubEnv('BLOG_API_KEY', KEY);
    resetIsolatedTestDbForTest();
    await refreshPublishedPosts();
  });

  it('is closed without the right key, and when the site has no key or a short one', async () => {
    expect((await call('GET', '/', undefined, 'wrong')).status).toBe(401);
    expect((await call('PUT', '/new-post', {...good, status: 'live'}, '')).status).toBe(401);
    vi.stubEnv('BLOG_API_KEY', '');
    expect((await call('GET', '/', undefined, '')).status).toBe(503);
    vi.stubEnv('BLOG_API_KEY', 'short');
    expect((await call('GET', '/', undefined, 'short')).status).toBe(503);
    expect(getBlogPage('/blog/new-post')).toBeNull();
  });

  it('publishes, edits and removes a post', async () => {
    const put = await call('PUT', '/new-post', {...good, status: 'live'});
    expect(put.body).toMatchObject({state: 'live', paths: ['/blog/new-post', '/blog/hi/new-post']});
    expect(getBlogPage('/blog/new-post')).not.toBeNull();
    expect(getBlogPage('/blog/hi/new-post')).not.toBeNull();
    expect(getBlogSitemapPages().map((p) => p.path)).toContain('/blog/new-post');
    expect(JSON.stringify(getBlogPage('/blog/category/transits')!.data)).toContain('"new-post"');

    const en = good.en.replace(/^title: .*/m, 'title: "Changed title"');
    await call('PUT', '/new-post', {...good, en, status: 'live'});
    expect(getBlogPage('/blog/new-post')!.data).toMatchObject({title: 'Changed title'});

    await call('DELETE', '/new-post');
    expect(getBlogPage('/blog/new-post')).toBeNull();
    expect(getBlogPage('/blog/sade-sati-2027')).not.toBeNull();
  });

  it('keeps drafts and scheduled posts off the site', async () => {
    expect((await call('PUT', '/a-draft', {en: 'x', hi: '', status: 'draft'})).body.state).toBe('draft');
    const publishAt = new Date(Date.now() + 86_400_000).toISOString();
    expect((await call('PUT', '/later', {...good, status: 'live', publishAt})).body.state).toBe('scheduled');
    expect(getBlogPage('/blog/a-draft')).toBeNull();
    expect(getBlogPage('/blog/later')).toBeNull();
    const {posts} = (await call('GET', '/')).body;
    expect(posts.filter((p: any) => p.editable).map((p: any) => p.state).sort()).toEqual(['draft', 'scheduled']);

    await getAdminDb().collection('blog_posts').doc('later').set({publishAt: new Date(0).toISOString()}, {merge: true});
    await refreshPublishedPosts();
    expect(getBlogPage('/blog/later')).not.toBeNull();
  });

  it('refuses a post that breaks the rules', async () => {
    const en = good.en.slice(0, 2500) + '\n\nUnlock it — [x](/blog/nope)';
    const {status, body} = await call('PUT', '/thin-post', {...good, en, status: 'live'});
    expect(status).toBe(422);
    const all = body.problems.join('\n');
    for (const part of ['words. It must have', 'common questions', 'not tell you', 'words we do not use', '/blog/nope']) {
      expect(all).toContain(part);
    }
    expect((await call('PUT', '/category', {...good, status: 'live'})).status).toBe(422);
    expect((await call('PUT', '/Bad_Slug', {...good, status: 'draft'})).status).toBe(400);
  });

  it('cannot replace a post that is a file', async () => {
    expect((await call('PUT', '/sade-sati-2027', {...good, status: 'live'})).status).toBe(409);
    expect((await call('DELETE', '/sade-sati-2027')).status).toBe(404);
  });

  it('passes every post that is already on the blog', async () => {
    for (const post of (await call('GET', '/')).body.posts) {
      const file = (lang: string) => fs.readFileSync(`content/blog/${lang}/${post.category}/${post.slug}.md`, 'utf8');
      const {body} = await call('POST', '/check', {slug: 'free-slug', en: file('en'), hi: file('hi')});
      expect(body.problems, post.slug).toEqual([]);
    }
  });
});
