// Everything the admin panel asks the server to do. The browser side is src/admin/admin.js.
import type { APIContext, APIRoute } from 'astro';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { CATS, type Lang } from '../../config';
import { day as dayOf, siteNames } from '../../lib';
import { allowed, remember, rightKey } from '../../server/auth';
import { changed, fresh, full, type Doc, type Text, type Topic } from '../../server/posts';
import { Conflict, store } from '../../server/store';

export const prerender = false;
class Say extends Error { constructor(text: string, public status = 400) { super(text); } }
const TAKEN = ['hi', 'admin', 'category', 'media', 'img', 'fonts', '404'];
const text = (v: unknown, max: number) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, max);

const write = (v: any): Text | undefined => {
  const qa = (Array.isArray(v?.qa) ? v.qa : []).slice(0, 40).map((x: any) => [text(x?.q, 200).replace(/\n+/g, ' '), text(x?.a, 8000).replace(/^#+ */gm, '')]).filter(([q, a]: string[]) => q || a);
  const t: Text = { title: text(v?.title, 160), description: text(v?.description, 200), answer: text(v?.answer, 900).replace(/\n+/g, ' '), body: qa.map(([q, a]: string[]) => `## ${q}\n\n${a}\n`).join('\n'), seoTitle: text(v?.seoTitle, 120) || undefined };
  return t.title || t.description || t.answer || t.body ? t : undefined;
};
const words = (t?: Text) => JSON.stringify([t?.title, t?.description, t?.answer, t?.body.trim()]);

async function save(b: any) {
  const go = b.go as 'draft' | 'live' | 'preview', now = new Date();
  const { docs, pictures } = await fresh();
  const en = write(b.en), hi = write(b.hi);
  if (go === 'live' && !full(en) && !full(hi)) throw new Say('To publish, fill in the title, the line for the card, the short answer and at least one question with its answer.');
  const slug = text(b.slug, 80), was = docs.find((d) => d.slug === text(b.was, 80));
  if (b.was && !was) throw new Say('This blog is no longer here. Reload the page.', 409);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || TAKEN.includes(slug)) throw new Say('Please write the page address in small English letters, with - between words. Example: manglik-dosha');
  if (was?.wasLive && was.slug !== slug) throw new Say('This blog has been live, so its address cannot change.');
  if (was?.slug !== slug && docs.some((d) => d.slug === slug)) throw new Say('Another blog already has this page address. Please change it a little.');
  if (!Object.hasOwn(CATS, b.category)) throw new Say('Please choose a category.');
  const art = text(b.art, 60) || undefined;
  if (art && !siteNames.includes(art) && !pictures.some((p) => p.name === art)) throw new Say('Please choose the picture again.');

  const unchanged = was && words(was.en) === words(en) && words(was.hi) === words(hi);
  const live = go === 'live' || (go === 'preview' && was?.status === 'live');
  if (go === 'preview' && was?.status === 'live') throw new Say('Live blogs are not saved for a preview.');
  // "Publish on": an empty or past day means now; a later day goes live at 6 in the morning, India time
  let at = was?.at ?? now.toISOString();
  const out = was?.status === 'live' && Date.parse(was.at) <= +now;
  if (go === 'live' && !out) {
    const day = text(b.day, 10), t = /^\d{4}-\d\d-\d\d$/.test(day) && day > dayOf(now) ? Date.parse(`${day}T06:00:00+05:30`) : NaN;
    at = (t > +now ? new Date(t) : now).toISOString();
  }
  const doc: Doc = { slug, category: b.category as Topic, alsoIn: (was?.alsoIn ?? []).filter((c) => c !== b.category), art, reviewer: text(b.reviewer, 80) || undefined, featured: was?.featured,
    status: live ? 'live' : 'draft', at, updated: out && !unchanged ? now.toISOString() : was?.updated, wasLive: was?.wasLive || live || undefined, en, hi, rev: Number(b.rev) + 1, saved: now.toISOString() };
  const moved = was && was.slug !== slug;
  if (moved && was.rev !== Number(b.rev)) throw new Conflict();
  await store.set('posts', slug, JSON.parse(JSON.stringify(doc)), moved || !was ? 0 : Number(b.rev));
  if (moved) await store.del('posts', was.slug);
  changed();
  return { slug, rev: doc.rev, status: doc.status, at, scheduled: live && Date.parse(at) > +now, en: full(en), hi: full(hi), half: (['en', 'hi'] as Lang[]).filter((l) => ({ en, hi })[l] && !full({ en, hi }[l])) };
}

async function mark(b: any) {
  const doc = (await fresh()).docs.find((d) => d.slug === b.slug);
  if (!doc) throw new Say('This blog is no longer here. Reload the page.', 409);
  if (!['draft', 'deleted'].includes(b.status)) throw new Say('Unknown action.');
  await store.set('posts', doc.slug, JSON.parse(JSON.stringify({ ...doc, status: b.status, rev: doc.rev + 1, saved: new Date().toISOString() })), doc.rev);
  changed();
  return {};
}

async function picture(c: APIContext) {
  const max = 15 << 20, bytes = Buffer.from(await c.request.arrayBuffer());
  if (bytes.length > max) throw new Say('This picture is over 15 MB. Please use a smaller one.');
  let src: Buffer;
  try {
    const img = sharp(bytes, { limitInputPixels: 80e6 }), meta = await img.metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format!)) throw 0;
    if (Math.min(meta.width!, meta.height! * 4 / 3) < 800) throw new Say('This picture is too small. Please use one that is at least 1200 pixels wide.');
    src = await img.rotate().resize(1200, 900, { position: 'attention' }).flatten({ background: '#0e1030' }).png().toBuffer();
  } catch (e) { if (e instanceof Say) throw e; throw new Say('This file could not be opened. Please use a JPG, PNG or WebP picture.'); }
  const id = `u-${randomBytes(8).toString('hex')}`;
  await Promise.all([320, 560, 800, 1200].map(async (w) => store.putFile(id, String(w), await sharp(src).resize(w, w * 0.75).webp({ quality: w > 600 ? 74 : 78 }).toBuffer())));
  await store.putFile(id, 'og', await sharp(src).resize(1200, 630, { position: 'top' }).jpeg({ quality: 80, mozjpeg: true }).toBuffer());
  const alt = (k: string) => text(c.url.searchParams.get(k), 160);
  const row = { name: id, blur: `data:image/webp;base64,${(await sharp(src).resize(20, 15).webp({ quality: 40 }).toBuffer()).toString('base64')}`, en: alt('en'), hi: alt('hi'), at: new Date().toISOString() };
  await store.set('media', id, row);
  changed();
  return row;
}

export const POST: APIRoute = async (c) => {
  const reply = (o: object, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  try {
    // Another site cannot send this header, so it cannot act for the team
    if (c.request.headers.get('x-blog-admin') !== '1') throw new Say('Not allowed.', 403);
    if (Number(c.request.headers.get('content-length') ?? 0) > 16 << 20) throw new Say('This is too large. A picture can be up to 15 MB.', 413);
    const body = async () => { try { return JSON.parse(await c.request.text() || '{}'); } catch { throw new Say('The request was not complete. Please try again.'); } };
    const act = c.url.searchParams.get('do') ?? '';
    if (act === 'open') {
      if (!rightKey(String((await body()).key ?? ''))) throw new Say('This link is not right. Please ask your team for the new one.', 403);
      remember(c.cookies);
      return reply({});
    }
    if (!allowed(c.cookies)) throw new Say('This browser is not known any more. Open your team link in a new tab, then come back here and save.', 401);
    if (act === 'picture') return reply(await picture(c));
    if (act === 'save') return reply(await save(await body()));
    if (act === 'mark') return reply(await mark(await body()));
    throw new Say('Unknown action.', 404);
  } catch (e) {
    if (e instanceof Say) return reply({ error: e.message }, e.status);
    if (e instanceof Conflict) return reply({ error: 'Someone else saved this blog while you were writing. Copy your new text, reload the page, and add it again.' }, 409);
    console.error('blog admin:', e);
    return reply({ error: 'Something went wrong on the server and nothing was saved. Please try again.' }, 500);
  }
};
