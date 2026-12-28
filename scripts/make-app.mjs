// Joins the pages into one self-contained preview: app/index.html. It shows the blogs that come with the project, not the saved ones.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
process.env.BLOG_STORE = 'folder'; process.env.BLOG_DATA = `${tmpdir()}/divyantar-blog-none`;
const { default: blog } = await import('../server.cjs');
const server = createServer((q, r) => blog(q, r, (e) => { r.writeHead(500); r.end(String(e)); }));
await new Promise((ok) => server.listen(0, ok));
const get = async (path) => { const r = await fetch(`http://localhost:${server.address().port}/blog/${path}`); if (!r.ok) throw new Error(`${path} ${r.status}`); return r.text(); };
const paths = [...(await get('sitemap-index.xml')).matchAll(/<loc>[^<]*\/blog\/([^<]*)<\/loc>/g)].map((m) => m[1]).filter((p) => p && p !== 'hi/' && !p.includes('category/'));
const pages = [['home', ''], ['hi', 'hi/'], ...paths.map((p) => [p.slice(0, -1).replace('/', '-'), p])];
const html = new Map(await Promise.all(pages.map(async ([id, path]) => [id, await get(path)])));
server.close();
const sheets = [...html.get('home').matchAll(/href="\/blog\/(_astro\/[^"]+\.css)"/g)].map((m) => readFileSync(`built/client/${m[1]}`, 'utf8'));
const css = [...sheets, ...[...html.get('home').matchAll(/<style[^>]*>(.*?)<\/style>/gs)].map((m) => m[1])].join('\n').replace(/@font-face\s*{[^}]*}/g, '');

const link = (path) => {
  const p = path.replace(/^\/blog\//, '').replace(/\/$/, '');
  const hi = p === 'hi' || p.startsWith('hi/');
  const topic = p.match(/category\/([\w-]+)$/)?.[1];
  if (topic) return `#${hi ? 'hi-' : ''}topic-${topic}`;
  return '#' + (p ? p.replace('/', '-') : 'home');
};
const site = readFileSync('src/scripts/site.js', 'utf8');
const views = pages.map(([id]) => {
  const page = html.get(id);
  const title = page.match(/<title>(.*?)<\/title>/s)[1];
  const body = page.match(/<body[^>]*>(.*)<\/body>/s)[1]
    .replace(/<script\b.*?<\/script>/gs, '')
    .replace('id="main"', 'tabindex="-1"').replace('href="#main"', 'href="#" data-skip')
    .replaceAll('/blog/img/', 'img/')
    .replace(/href="(\/blog\/[^"?]*)"/g, (_, p) => `href="${link(p)}"`);
  return `<div class="view" data-view="${id}" data-title="${title}" lang="${id === 'hi' || id.startsWith('hi-') ? 'hi' : 'en'}"${id === 'home' ? '' : ' hidden'}>\n${body}\n</div>`;
});

mkdirSync('app', { recursive: true });
cpSync('built/client/img', 'app/img', { recursive: true, filter: (f) => !f.endsWith('.jpg') });
writeFileSync('app/index.html', `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Divyantar blog</title>
<meta name="claude:search" content="A Vedic astrology blog web app for Divyantar in English and Hindi. Category cards open a list of blogs with a category side bar and page numbers, seven blogs on a page. Articles open with short answers. Flat illustrations of people, planets and kundli themes on a starry deep navy night sky with cream text, gold buttons, and green and coral accents.">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Noto+Serif&family=Noto+Sans+Devanagari:wght@400;500;600&display=swap">
<style>
${css}
</style>
</head>
<body>
${views.join('\n')}
<script>
${site}
{
  const views = [...document.querySelectorAll('.view')];
  const get = (id) => views.find((v) => v.dataset.view === id);
  let current = 'home', was = location.hash.slice(1), clicked = false;
  const spot = {}; // where the reader was on each page, for the Back button
  history.scrollRestoration = 'manual';
  function route(first) {
    const name = location.hash.slice(1), m = name.match(/^(hi-)?topic-([a-z]+)(?:-(\\d+))?$/);
    const id = m ? (m[1] ? 'hi' : 'home') : get(name) ? name : 'home', view = get(id), moved = id !== current;
    spot[was] = scrollY;
    views.forEach((v) => { v.hidden = v !== view; });
    document.documentElement.lang = view.lang;
    document.title = view.dataset.title;
    blog.show(view, m && m[2], m && m[3]);
    if (first !== true) {
      scrollTo({ top: clicked ? 0 : spot[name] || 0, behavior: 'instant' });
      if (moved && !m) view.querySelector('main').focus({ preventScroll: true });
    }
    current = id; was = name; clicked = false;
    blog.scrolled();
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-skip]')) { e.preventDefault(); get(current).querySelector('main').focus(); }
    const a = e.target.closest('a');
    if (a && a.hash && !a.dataset.jump && a.hash !== location.hash) clicked = true;
    if (a && a.hash && a.hash === location.hash && !a.dataset.jump) route();
  });
  addEventListener('hashchange', route);
  route(true);
}
</script>
</body>
</html>
`);
console.log(pages.length, 'pages joined');
