import fs from 'fs';
import path from 'path';
import {fileURLToPath, pathToFileURL} from 'url';
import type {BlogPageData} from '../../src/types/blog.ts';
import type {BlogPage} from './pages.ts';

type Render = (data: BlogPageData) => string;

/** Made by scripts/prerender.ts, because the live server cannot read .tsx files */
const BUNDLE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist/server/blog.mjs');

let render: Render | null = null;
const done = new WeakMap<BlogPage, string>();

export async function loadBlogRenderer(): Promise<void> {
  if (!fs.existsSync(BUNDLE)) return;
  try {
    render = ((await import(pathToFileURL(BUNDLE).href)) as {renderBlogPageMarkup: Render}).renderBlogPageMarkup;
  } catch (err) {
    console.warn(`[blog] renderer not loaded: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** HTML of a page, made once until the posts change. Undefined means that the browser draws the page. */
export function renderBlogPage(page: BlogPage): string | undefined {
  if (!render) return undefined;
  let html = done.get(page);
  if (html === undefined) {
    html = render(page.data);
    done.set(page, html);
  }
  return html;
}
