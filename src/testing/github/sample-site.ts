/**
 * A small Astro site of Plainwrite's own, for tests: a collection read by `glob()` from `content/posts`, outside `src/`, with the field
 * types a content config uses, and an image. A real site checked out on this machine can be listed too (the test setting
 * PLAINWRITE_TEST_SITE_DIR, read by the tests alone; directory.ts).
 */
const CONFIG = `import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const posts = defineCollection({
  loader: glob({ base: './content/posts', pattern: '**/*.md' }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    draft: z.boolean().default(false),
    description: z.string().optional(),
  }),
});

export const collections = { posts };
`;

const post = (title: string, date: string, extra: string, body: string) =>
  `---\ntitle: ${title}\ndate: ${date}\n${extra}---\n\n${body}\n`;

/** A one-pixel PNG. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

export const SAMPLE_SITE: Readonly<Record<string, string | Buffer>> = {
  'package.json': '{ "name": "site", "type": "module", "private": true }\n',
  'astro.config.mjs':
    "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({});\n",
  'src/content.config.ts': CONFIG,
  'src/assets/pixel.png': PIXEL,
  'content/posts/first-post.md': post(
    'First post',
    '2026-01-05',
    'tags: [news]\ndescription: Where it starts.\n',
    'The first post of the sample site.',
  ),
  'content/posts/second-post.md': post(
    'Second post',
    '2026-02-11',
    'tags: [news, notes]\n',
    'It shows an image: ![A pixel](../../src/assets/pixel.png)',
  ),
  'content/posts/2026/unfinished.md': post(
    'Unfinished',
    '2026-03-02',
    'draft: true\n',
    'A post in a folder of its own, not yet shown on the site.',
  ),
};
