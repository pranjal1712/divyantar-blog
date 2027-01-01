import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {build} from 'vite';
import {getBlogPages} from '../api/blog/pages.ts';
import {LAUNCH_DEFAULTS} from '../api/config/launchDefaults.ts';
import {ALL_PRERENDER_ROUTES, injectSeoIntoHtml} from '../config/publicSeo.ts';
import {renderBlogPageMarkup} from '../src/entry-blog-server.tsx';
import {renderPublicPageMarkup} from '../src/entry-server.tsx';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const PRERENDER_OUT = path.join(DIST_DIR, 'prerendered.json');

interface PrerenderManifest {
  generatedAt: string;
  routes: Record<string, string>;
  notFoundHtml: string;
}

async function main() {
  const indexHtmlPath = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    throw new Error(`dist/index.html not found at ${indexHtmlPath}. Run vite build first.`);
  }
  const baseHtml = fs.readFileSync(indexHtmlPath, 'utf8');
  const baseUrl = LAUNCH_DEFAULTS.PUBLIC_BASE_URL;

  const routes: Record<string, string> = {};
  for (const route of ALL_PRERENDER_ROUTES) {
    const rendered = renderPublicPageMarkup(route);
    routes[route] = rendered.html;

    // Also emit static prerendered HTML files for inspection / static fallback
    const fullDoc = injectSeoIntoHtml(baseHtml, route, baseUrl, {
      prerenderedBodyHtml: rendered.html,
    });
    const relDir = route === '/' ? '' : route.replace(/^\/+/, '');
    const outFile =
      route === '/'
        ? path.join(DIST_DIR, 'prerendered', 'index.html')
        : path.join(DIST_DIR, 'prerendered', relDir, 'index.html');
    fs.mkdirSync(path.dirname(outFile), {recursive: true});
    fs.writeFileSync(outFile, fullDoc, 'utf8');
  }

  // Blog pages are made by the server (api/blog/render.ts), because posts can be added while it runs.
  // Every post is drawn once here, so that a broken one stops the build and not the live site.
  const blogPages = [...getBlogPages().values()];
  for (const page of blogPages) renderBlogPageMarkup(page.data);
  await build({
    root: ROOT,
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    build: {
      ssr: 'src/entry-blog-server.tsx',
      outDir: 'dist/server',
      emptyOutDir: true,
      rollupOptions: {output: {entryFileNames: 'blog.mjs'}},
    },
  });

  const notFoundRendered = renderPublicPageMarkup('/__404__');
  const notFoundDoc = injectSeoIntoHtml(baseHtml, '/__404__', baseUrl, {
    prerenderedBodyHtml: notFoundRendered.html,
  });
  fs.mkdirSync(path.join(DIST_DIR, 'prerendered'), {recursive: true});
  fs.writeFileSync(path.join(DIST_DIR, 'prerendered', '404.html'), notFoundDoc, 'utf8');

  const manifest: PrerenderManifest = {
    generatedAt: new Date().toISOString(),
    routes,
    notFoundHtml: notFoundRendered.html,
  };
  fs.writeFileSync(PRERENDER_OUT, JSON.stringify(manifest), 'utf8');

  console.log(
    `[prerender] generated ${Object.keys(routes).length} public pages + ${blogPages.length} blog pages + 404 page -> dist/prerendered.json`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
