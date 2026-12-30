import React from 'react';
import {renderToString} from 'react-dom/server';
import {BlogPage} from './components/blog/BlogPage.tsx';
import type {BlogPageData} from './types/blog.ts';

/** Server-renders one blog page, for search engines and a fast first paint. */
export function renderBlogPageMarkup(data: BlogPageData): string {
  return renderToString(React.createElement(BlogPage, {data}));
}
