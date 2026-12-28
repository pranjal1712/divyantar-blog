import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { CATS } from './config';
import blur from './blur.json'; // one entry for each picture, made by `npm run pictures`

const topic = z.enum(Object.keys(CATS) as [keyof typeof CATS]);

// The first 30 blogs. New ones are written in the admin panel and saved in the database.
const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    category: topic,
    alsoIn: z.array(topic).default([]),
    art: z.enum(Object.keys(blur) as [keyof typeof blur]).optional(), // left out: a picture of the category is used
    date: z.coerce.date(),
    updated: z.coerce.date().optional(),
    featured: z.boolean().default(false),
    reviewer: z.string().optional(),
    answer: z.string(),
  }),
});
export const collections = { posts };
