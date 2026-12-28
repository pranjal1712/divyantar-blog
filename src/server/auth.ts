// No accounts: the panel opens with one secret link, /blog/admin/#KEY, and the browser then stays known.
// KEY is BLOG_KEY on the server. A new BLOG_KEY shuts out every browser until it opens the new link.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { AstroCookies } from 'astro';

const COOKIE = 'blog_admin', path = '/blog/admin/';
const secret = () => process.env.BLOG_KEY ?? '';
const sha = (x: string) => createHash('sha256').update(x).digest();
const same = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));
const pass = () => createHmac('sha256', secret()).update('divyantar blog admin').digest('base64url');

export const ready = () => secret().length >= 16;
export const rightKey = (key: string) => ready() && same(key, secret());
export const allowed = (cookies: AstroCookies) => ready() && same(cookies.get(COOKIE)?.value ?? '', pass());
export const remember = (cookies: AstroCookies) => cookies.set(COOKIE, pass(), { path, httpOnly: true, sameSite: 'lax', secure: import.meta.env.PROD, maxAge: 400 * 86_400 });
