// The blog as one Express handler: app.use('/blog', require('divyantar-blog'))
// `node server.cjs` runs it alone, for trying it out: http://localhost:4400/blog/
const { createReadStream, readdirSync, statSync } = require('node:fs');
const { extname, join } = require('node:path');

const ROOT = join(__dirname, 'built', 'client');
const TYPES = { '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain', '.ico': 'image/x-icon' };
// Only files that are in this list are ever sent
const files = new Map(readdirSync(ROOT, { recursive: true }).map((f) => [`/blog/${f.replaceAll('\\', '/')}`, join(ROOT, f)]).filter(([, f]) => statSync(f).isFile()));
const pages = import('./built/server/entry.mjs');
pages.catch(() => {}); // told to the visitor's request below, and must not stop the main site

module.exports = function blog(req, res, next) {
  const [path, query] = (req.originalUrl || req.url).split('?');
  if (path === '/blog') { res.writeHead(301, { Location: `/blog/${query ? `?${query}` : ''}` }); return res.end(); }
  const file = files.get(path);
  if (!file && req.method === 'GET' && /^\/blog(\/[^/]+)*\/[^/.]+$/.test(path)) { res.writeHead(301, { Location: `${path}/${query ? `?${query}` : ''}` }); return res.end(); }
  if (file && (req.method === 'GET' || req.method === 'HEAD')) {
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Content-Length': statSync(file).size, 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': path.startsWith('/blog/_astro/') ? 'public, max-age=31536000, immutable' : 'public, max-age=604800' });
    if (req.method === 'HEAD') return res.end();
    return createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }
  // Express cuts /blog off the address. The pages need the whole one, for the links that Google reads.
  const cut = req.url, back = (e) => { req.url = cut; next(e); };
  req.url = req.originalUrl || req.url;
  pages.then((m) => m.handler(req, res, back), back);
};

if (require.main === module) {
  const port = process.env.PORT || 4400, own = !process.env.BLOG_KEY && !process.env.HOST && !process.env.K_SERVICE && !process.env.GAE_SERVICE; // without a key: only for this computer. On a server the panel then stays shut
  if (own) process.env.BLOG_KEY = 'only-on-this-computer';
  require('node:http').createServer((req, res) => {
    if (!req.url.startsWith('/blog')) { res.writeHead(302, { Location: '/blog/' }); return res.end(); }
    module.exports(req, res, (e) => { if (e) console.error(e); res.writeHead(e ? 500 : 404); res.end(e ? 'Error' : 'Not found'); });
  }).listen(port, process.env.HOST || (own ? 'localhost' : undefined), () => console.log(`Blog:  http://localhost:${port}/blog/\nPanel: http://localhost:${port}/blog/admin/${own ? '#only-on-this-computer' : ''}`));
}
