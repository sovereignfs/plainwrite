import { SAMPLE_SITE } from './sample-site.ts';

/**
 * **A demo Astro site with its `plainwrite.json` committed** (DESIGN.md §3), for the seed and the browser tests: the sample site (a blog
 * collection read from `content/posts`, with an image) and the model that says how Plainwrite edits it. A site chosen by its owner gets this
 * model drafted from its content config instead (journey 1); this one is what that draft becomes once committed.
 */
export const DEMO_MODEL = {
  version: 1,
  engine: 'astro',
  media: { folder: 'src/assets', reference: 'relative' },
  collections: [
    {
      name: 'posts',
      label: 'Posts',
      folder: 'content/posts',
      create: { format: 'md', filename: '{slug}' },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'date', type: 'date' },
        { name: 'tags', type: 'list', of: 'text' },
        { name: 'cover', type: 'image' },
      ],
      summary: ['title', 'date'],
      sort: { field: 'date', order: 'desc' },
    },
  ],
} as const;

export const DEMO_SITE: Readonly<Record<string, string | Buffer>> = {
  ...SAMPLE_SITE,
  'plainwrite.json': `${JSON.stringify(DEMO_MODEL, null, 2)}\n`,
};
