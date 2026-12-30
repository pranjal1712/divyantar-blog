import React from 'react';
import type {BlogPageData} from '../../types/blog';
import {ErrorBoundary} from '../ErrorBoundary';
import {BlogArticle} from './BlogArticle';
import {BlogCategory} from './BlogCategory';
import {BlogHome} from './BlogHome';

export const BlogPage: React.FC<{data: BlogPageData}> = ({data}) => (
  <ErrorBoundary>
    {data.kind === 'home' && <BlogHome data={data} />}
    {data.kind === 'category' && <BlogCategory data={data} />}
    {data.kind === 'article' && <BlogArticle data={data} />}
  </ErrorBoundary>
);
