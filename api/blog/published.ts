import {getAdminDb} from '../firebaseAdmin.ts';
import {LANGS, hasBlogFile, parseBlogPost, setPublishedPosts, type BlogPost} from './posts.ts';
import type {Lang} from '../../config/blog.ts';

// Posts that come in through /api/blog-posts. They live in the database, next to the posts that are files.
const COLLECTION = 'blog_posts';
/** How old the list may get. A scheduled post, or one from another server, shows up within this time. */
const MAX_AGE_MS = 5 * 60_000;
/** A visitor never waits longer than this for the database */
const MAX_WAIT_MS = 2_000;

export type PublishStatus = 'draft' | 'live';

export interface StoredPost {
  slug: string;
  status: PublishStatus;
  /** When a live post becomes visible */
  publishAt: string;
  createdAt: string;
  updatedAt: string;
  /** The whole text of the post file, in each language */
  en: string;
  hi: string;
}

const collection = () => getAdminDb().collection(COLLECTION);

export async function listStoredPosts(): Promise<StoredPost[]> {
  const snap = await collection().get();
  return snap.docs.map((d) => d.data() as StoredPost);
}

export async function getStoredPost(slug: string): Promise<StoredPost | null> {
  const snap = await collection().doc(slug).get();
  return snap.exists ? (snap.data() as StoredPost) : null;
}

export async function saveStoredPost(post: StoredPost): Promise<void> {
  await collection().doc(post.slug).set({...post});
  await refreshPublishedPosts();
}

export async function deleteStoredPost(slug: string): Promise<void> {
  await collection().doc(slug).delete();
  await refreshPublishedPosts();
}

let checkedAt = 0;
let running: Promise<void> | null = null;

/** Reads the live posts again. When the database does not answer, the blog keeps what it had. */
export function refreshPublishedPosts(): Promise<void> {
  const previous = running ?? Promise.resolve();
  const current: Promise<void> = previous
    .then(async () => {
      const snap = await collection().where('status', '==', 'live').get();
      const now = Date.now();
      const posts: BlogPost[] = [];
      for (const doc of snap.docs) {
        const stored = doc.data() as StoredPost;
        if (Date.parse(stored.publishAt) > now || hasBlogFile(stored.slug)) continue;
        try {
          // Both languages or nothing, so that the links between them always work
          posts.push(...LANGS.map((lang: Lang) => parseBlogPost(stored[lang], lang, stored.slug)));
        } catch (err) {
          console.warn(`[blog] stored post left out: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      setPublishedPosts(posts);
    })
    .catch((err: unknown) => {
      console.warn(`[blog] stored posts not read: ${err instanceof Error ? err.message : String(err)}`);
    })
    .finally(() => {
      checkedAt = Date.now();
      if (running === current) running = null;
    });
  running = current;
  return current;
}

/** Call before a blog page or the sitemap is served. Only the first visitor after a start waits. */
export async function ensureFreshPosts(): Promise<void> {
  if (Date.now() - checkedAt < MAX_AGE_MS) return;
  const first = checkedAt === 0;
  const work = running ?? refreshPublishedPosts();
  if (!first) return;
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([work, new Promise<void>((done) => (timer = setTimeout(done, MAX_WAIT_MS)))]);
  clearTimeout(timer);
}
