import { describe, expect, it } from 'vitest';
import { parseContentConfig } from '../astro/parse';
import { applyFix, compare } from './drift';
import { loadSite } from './load';
import type { Site } from './schema';

/** The content config of a site with a blog of these fields, and what else is given. */
const config = (fields: string, more = '') =>
  parseContentConfig(
    `import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';
const blog = defineCollection({
  loader: glob({ base: 'src/blog', pattern: '*.md' }),
  schema: z.object({ ${fields} }),
});
export const collections = { blog${more} };
`,
    'src/content.config.ts',
  );

const model = (fields: unknown[], over: Record<string, unknown> = {}) => ({
  version: 1,
  engine: 'astro',
  collections: [{ name: 'blog', folder: 'src/blog', fields, ...over }],
});
const loaded = (value: unknown): Site => {
  const result = loadSite(JSON.stringify(value));
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.site;
};
const title = { name: 'title', type: 'text', required: true };

/** The file after every fix, one at a time, each against the file the one before left. */
function mend(value: unknown, astro: ReturnType<typeof config>) {
  let text = JSON.stringify(value, null, 2);
  for (let round = 0; round < 20; round++) {
    const [first] = compare(loaded(JSON.parse(text)), astro);
    if (!first) return { text, site: loaded(JSON.parse(text)) };
    const next = applyFix(text, first);
    if (next === undefined) throw new Error(`no fix for ${first.id}`);
    text = next;
  }
  throw new Error('the differences do not end');
}

describe('where Astro and the model differ', () => {
  it('is nowhere when they agree, whatever the model says besides', () => {
    const astro = config('title: z.string(), note: z.string().optional()');
    expect(
      compare(
        loaded(
          model([
            { ...title, label: 'Headline' },
            { name: 'own', type: 'text' },
          ]),
        ),
        astro,
      ),
    ).toEqual([]);
  });

  it('warns of a required field the model has not, with a fix that adds it', () => {
    const astro = config('title: z.string(), author: z.string()');
    const [drift, ...others] = compare(loaded(model([title])), astro);
    expect(others).toEqual([]);
    expect(drift).toMatchObject({
      id: 'field-missing:blog:author',
      message: '“blog.author” is required in Astro and not in Plainwrite.',
    });
    expect(mend(model([title]), astro).site.collections[0]?.fields).toEqual([
      title,
      { name: 'author', type: 'text', required: true },
    ]);
  });

  it.each([
    ['title: z.string()', [{ name: 'title', type: 'text' }], 'field-optional:blog:title'],
    ['title: z.number()', [title], 'field-type:blog:title'],
    [
      'title: z.array(z.number())',
      [{ name: 'title', type: 'list', of: 'text' }],
      'field-type:blog:title',
    ],
    ['note: z.string().optional()', [title], 'field-extra:blog:title'],
    [
      'meta: z.object({ by: z.string() })',
      [{ name: 'meta', type: 'object', fields: [] }],
      'field-optional:blog:meta',
    ],
  ])('warns for %s', (fields, mine, id) => {
    const astro = config(fields);
    expect(compare(loaded(model(mine)), astro).map((drift) => drift.id)).toContain(id);
    expect(compare(mend(model(mine), astro).site, astro)).toEqual([]);
  });

  it('keeps what the owner wrote of a field it retypes, and drops what sorted by one it removes', () => {
    const astro = config('when: z.date()');
    const { site } = mend(
      model([{ name: 'when', type: 'text', label: 'Published', help: 'The day' }, title], {
        summary: ['title'],
        sort: { field: 'title', order: 'asc' },
      }),
      astro,
    );
    expect(site.collections[0]?.fields).toEqual([
      { name: 'when', type: 'date', label: 'Published', help: 'The day', required: true },
    ]);
    expect(site.collections[0]?.summary).toBeUndefined();
    expect(site.collections[0]?.sort).toBeUndefined();
  });

  it('warns of a collection only one has, and mends it', () => {
    const astro = config(
      'title: z.string()',
      `, notes: defineCollection({ loader: glob({ base: 'notes', pattern: '*.md' }), schema: z.object({}) })`,
    );
    const mine = model([title]);
    mine.collections.push({ name: 'old', folder: 'old', fields: [] });
    expect(compare(loaded(mine), astro).map((drift) => drift.id)).toEqual([
      'collection-missing:notes',
      'collection-extra:old',
    ]);
    expect(mend(mine, astro).site.collections.map((each) => each.name)).toEqual(['blog', 'notes']);
  });

  it('calls nothing missing that it could not see', () => {
    const unseenField = config('title: z.string(), ...shared');
    expect(
      compare(
        loaded(model([title, { name: 'author', type: 'text', required: true }])),
        unseenField,
      ),
    ).toEqual([]);
    const unseenCollections = config('title: z.string()', ', ...others');
    const mine = model([title]);
    mine.collections.push({ name: 'old', folder: 'old', fields: [] });
    expect(compare(loaded(mine), unseenCollections)).toEqual([]);
    const unreadable = config('title: z.string()', ', old: makeIt()');
    expect(compare(loaded(mine), unreadable)).toEqual([]);
  });

  it('changes nothing else of the file, and keeps its indentation', () => {
    const astro = config('title: z.string(), author: z.string()');
    const text = JSON.stringify(model([title], { label: 'Blog' }), null, '\t');
    const [drift] = compare(loaded(JSON.parse(text)), astro);
    const fixed = drift && applyFix(text, drift);
    expect(fixed).toContain('\n\t"version": 1');
    expect(JSON.parse(fixed ?? '{}')).toEqual(
      model([title, { name: 'author', type: 'text', required: true }], { label: 'Blog' }),
    );
  });

  it('drafts nothing against a file that no longer has what it is about', () => {
    const astro = config('title: z.string(), author: z.string()');
    const [drift] = compare(loaded(model([title])), astro);
    if (!drift) throw new Error('no drift');
    expect(applyFix('{ nonsense', drift)).toBeUndefined();
    expect(applyFix(JSON.stringify({ version: 1, collections: [] }), drift)).toBeUndefined();
  });
});
