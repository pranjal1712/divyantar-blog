import type { APIRoute } from 'astro';
import { store } from '../../server/store';
// Pictures uploaded in the admin panel. A name is never used twice, so browsers may keep them.
export const GET: APIRoute = async ({ params }) => {
  const m = params.file?.match(/^(u-[a-f0-9]{16})-(320|560|800|1200|og)\.(webp|jpg)$/);
  const bytes = m && (m[2] === 'og') === (m[3] === 'jpg') && await store.getFile(m[1], m[2]);
  if (!bytes) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': m[3] === 'jpg' ? 'image/jpeg' : 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
};
