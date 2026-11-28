/**
 * Content configs of Astro's own templates, as the spike read them (research 0001), for the parser's tests. From withastro/astro
 * (`examples/blog`) and withastro/starlight (its starter), both MIT.
 */
export const BLOG_CONFIG = `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const blog = defineCollection({
	// Load Markdown and MDX files in the \`src/content/blog/\` directory.
	loader: glob({ base: './src/content/blog', pattern: '**/*.{md,mdx}' }),
	// Type-check frontmatter using a schema
	schema: ({ image }) =>
		z.object({
			title: z.string(),
			description: z.string(),
			// Transform string to Date object
			pubDate: z.coerce.date(),
			updatedDate: z.coerce.date().optional(),
			heroImage: z.optional(image()),
		}),
});

export const collections = { blog };
`;

export const STARLIGHT_CONFIG = `import { defineCollection } from 'astro:content';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';

export const collections = {
	docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
};
`;

/** The ids Astro 7.4 gave entries under a collection's folder, as built (research 0001 §2). */
export const ENTRY_IDS: readonly { path: string; slug?: string; id: string }[] = [
  { path: 'first-post.md', id: 'first-post' },
  { path: 'Hello World.md', id: 'hello-world' },
  { path: 'Nested Folder/Deep_Post.md', id: 'nested-folder/deep_post' },
  { path: 'Nested Folder/index.md', id: 'nested-folder' },
  { path: 'with-slug.md', slug: 'custom/My-Slug', id: 'custom/My-Slug' },
  { path: '_hidden.md', id: '_hidden' },
  { path: 'using-mdx.mdx', id: 'using-mdx' },
];
