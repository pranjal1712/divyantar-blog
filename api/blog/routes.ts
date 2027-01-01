import {createHash, timingSafeEqual} from 'crypto';
import {Router, type Request, type RequestHandler, type Response} from 'express';
import type {Lang} from '../../config/blog.ts';
import {url} from '../../config/blog.ts';
import {CATEGORY_KEYS, checkBlogPost} from './check.ts';
import {getBlogPages, pictureList} from './pages.ts';
import {LANGS, getBlogPosts, hasBlogFile, parseBlogPost} from './posts.ts';
import {
  deleteStoredPost,
  ensureFreshPosts,
  getStoredPost,
  listStoredPosts,
  saveStoredPost,
  type PublishStatus,
  type StoredPost,
} from './published.ts';

const MIN_KEY_LENGTH = 32;
const MAX_TEXT = 40_000;
const MAX_WRONG_KEYS = 20;
const WINDOW_MS = 60_000;

const digest = (text: string) => createHash('sha256').update(text).digest();

/** Only the holder of BLOG_API_KEY gets in. Without that key on the server, nobody does. */
function requireBlogKey(): RequestHandler {
  let wrong = 0;
  let windowStart = 0;
  return (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const key = process.env.BLOG_API_KEY?.trim() ?? '';
    if (key.length < MIN_KEY_LENGTH) {
      return void res.status(503).json({error: 'BLOG_API_KEY is not set on this site (32 characters or more).'});
    }
    const given = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]?.trim() ?? '';
    if (timingSafeEqual(digest(given), digest(key))) return next();
    if (Date.now() - windowStart > WINDOW_MS) {
      windowStart = Date.now();
      wrong = 0;
    }
    wrong += 1;
    res.status(wrong > MAX_WRONG_KEYS ? 429 : 401).json({error: 'The blog key is wrong.'});
  };
}

const safely =
  (work: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res) => {
    work(req, res).catch((err: unknown) => {
      console.error(`[blog] ${req.method} failed: ${err instanceof Error ? err.message : String(err)}`);
      if (!res.headersSent) res.status(500).json({error: 'The blog database did not answer. Try again.'});
    });
  };

const readTexts = (body: unknown): Record<Lang, string> | null => {
  const {en, hi} = (body ?? {}) as Record<string, unknown>;
  if (typeof en !== 'string' || typeof hi !== 'string') return null;
  if (en.length > MAX_TEXT || hi.length > MAX_TEXT) return null;
  return {en: en.replace(/\r\n?/g, '\n'), hi: hi.replace(/\r\n?/g, '\n')};
};

const linkable = (slug: string): Set<string> =>
  new Set([...getBlogPages().keys(), ...LANGS.map((lang) => url(lang, slug))]);

const visibleState = (post: StoredPost): 'draft' | 'scheduled' | 'live' =>
  post.status === 'draft' ? 'draft' : Date.parse(post.publishAt) > Date.now() ? 'scheduled' : 'live';

function summary(post: StoredPost) {
  const names = Object.fromEntries(
    LANGS.map((lang) => {
      try {
        return [lang, parseBlogPost(post[lang], lang, post.slug)];
      } catch {
        return [lang, null];
      }
    })
  );
  return {
    slug: post.slug,
    state: visibleState(post),
    publishAt: post.publishAt,
    updatedAt: post.updatedAt,
    title: names.en?.title ?? post.slug,
    titleHi: names.hi?.title ?? '',
    category: names.en?.category ?? '',
    editable: true,
  };
}

/** /api/blog-posts: list, check, save and remove blog posts. It can reach nothing but the blog. */
export function createBlogPostsRouter(): Router {
  const router = Router();
  router.use(requireBlogKey());

  router.get(
    '/',
    safely(async (_req, res) => {
      const stored = (await listStoredPosts()).filter((p) => !hasBlogFile(p.slug));
      const hindi = new Map(getBlogPosts('hi').map((p) => [p.slug, p.title]));
      const files = getBlogPosts('en')
        .filter((p) => hasBlogFile(p.slug))
        .map((p) => ({
          slug: p.slug,
          state: 'live',
          publishAt: p.date.toISOString(),
          updatedAt: p.updated.toISOString(),
          title: p.title,
          titleHi: hindi.get(p.slug) ?? '',
          category: p.category,
          editable: false,
        }));
      res.json({
        posts: [...stored.map(summary), ...files].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        categories: CATEGORY_KEYS,
        pictures: pictureList(),
      });
    })
  );

  router.post(
    '/check',
    safely(async (req, res) => {
      await ensureFreshPosts();
      const texts = readTexts(req.body);
      if (!texts) return res.status(400).json({error: 'Send the English and the Hindi text.'});
      const slug = String((req.body as {slug?: unknown}).slug ?? '');
      const result = checkBlogPost(slug, texts, linkable(slug));
      if (hasBlogFile(slug)) result.problems.unshift(`"${slug}" is already a post in the code of the site. Use another slug.`);
      res.json(result);
    })
  );

  router.get(
    '/:slug',
    safely(async (req, res) => {
      const post = await getStoredPost(req.params.slug);
      if (!post) return res.status(404).json({error: 'There is no such post.'});
      res.json({...post, state: visibleState(post)});
    })
  );

  router.put(
    '/:slug',
    safely(async (req, res) => {
      await ensureFreshPosts();
      const {slug} = req.params;
      const texts = readTexts(req.body);
      const {status, publishAt} = (req.body ?? {}) as {status?: unknown; publishAt?: unknown};
      if (!texts || (status !== 'draft' && status !== 'live')) {
        return res.status(400).json({error: 'Send the English text, the Hindi text and the status.'});
      }
      if (hasBlogFile(slug)) {
        return res.status(409).json({error: `"${slug}" is already a post in the code of the site. Use another slug.`});
      }
      if (slug.length > 80 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
        return res.status(400).json({error: 'The slug may only have small English letters, numbers and dashes.'});
      }
      // A draft may be unfinished. A live post has to pass every check.
      if (status === 'live') {
        const {problems} = checkBlogPost(slug, texts, linkable(slug));
        if (problems.length) return res.status(422).json({error: 'The post is not ready.', problems});
      }
      const now = new Date().toISOString();
      const before = await getStoredPost(slug);
      const at = typeof publishAt === 'string' && !Number.isNaN(Date.parse(publishAt)) ? new Date(publishAt).toISOString() : null;
      const post: StoredPost = {
        slug,
        status: status as PublishStatus,
        publishAt: at ?? (before?.status === 'live' ? before.publishAt : now),
        createdAt: before?.createdAt ?? now,
        updatedAt: now,
        ...texts,
      };
      await saveStoredPost(post);
      res.json({slug, state: visibleState(post), publishAt: post.publishAt, paths: LANGS.map((lang) => url(lang, slug))});
    })
  );

  router.delete(
    '/:slug',
    safely(async (req, res) => {
      if (!(await getStoredPost(req.params.slug))) return res.status(404).json({error: 'There is no such post.'});
      await deleteStoredPost(req.params.slug);
      res.json({slug: req.params.slug, deleted: true});
    })
  );

  return router;
}

/** Looks for new posts before the pages that show them. All other pages are not touched. */
export function createBlogRefreshMiddleware(): RequestHandler {
  return (req, _res, next) => {
    if (!/^\/(?:blog(?:\/|$)|sitemap\.xml$)/.test(req.path)) return next();
    ensureFreshPosts().then(
      () => next(),
      () => next()
    );
  };
}
