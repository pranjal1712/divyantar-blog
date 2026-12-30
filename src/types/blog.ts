import type {Lang, Topic} from '../../config/blog.ts';

export interface BlogPicture {
  name: string;
  /** Tiny blurred copy, shown until the picture arrives */
  blur: string;
  alt: string;
}

export interface BlogCardData {
  slug: string;
  title: string;
  description: string;
  topics: Topic[];
  /** ISO date */
  date: string;
  dateText: string;
  minutes: number;
  picture: BlogPicture;
}

export interface BlogGroup {
  key: Topic;
  name: string;
  line: string;
  picture: BlogPicture;
}

export interface BlogHomeData {
  kind: 'home';
  lang: Lang;
  alternate: string;
  groups: BlogGroup[];
}

export interface BlogCategoryData {
  kind: 'category';
  lang: Lang;
  alternate: string;
  topic: Topic | 'all';
  groups: BlogGroup[];
  posts: BlogCardData[];
}

export interface BlogArticleData {
  kind: 'article';
  lang: Lang;
  /** Same post in the other language, or that language's blog home */
  alternate: string;
  title: string;
  description: string;
  answer: string;
  /** Filled in on /start when the reader taps the question box */
  question: string;
  topic: Topic;
  updated: string;
  updatedText: string;
  minutes: number;
  picture: BlogPicture;
  html: string;
  toc: {slug: string; text: string}[];
  guide: {href: string; text: string} | null;
  related: BlogCardData[];
}

/** Everything one blog page needs. The server puts it in the page and the browser reads it back. */
export type BlogPageData = BlogHomeData | BlogCategoryData | BlogArticleData;
