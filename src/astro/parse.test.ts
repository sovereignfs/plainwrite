import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BLOG_CONFIG, STARLIGHT_CONFIG } from '../testing/astro/fixtures';
import { SAMPLE_SITE } from '../testing/github/sample-site';
import { loadSite } from '../site/load';
import { LARGEST_CONFIG, parseContentConfig } from './parse';

const FILE = 'src/content.config.ts';
const read = (source: string, file = FILE) => parseContentConfig(source, file);

/** A config around one collection's fields, so that a case is the line that matters. */
const around = (
  field: string,
  extra = '',
) => `import { defineCollection, reference, z } from 'astro:content';
import { glob } from 'astro/loaders';
${extra}
const blog = defineCollection({
  loader: glob({ base: './src/content/blog', pattern: '**/*.md' }),
  schema: ({ image }) => z.object({
    value: ${field},
  }),
});
export const collections = { blog };
`;
const fieldOf = (field: string, extra = '') => read(around(field, extra)).collections[0]?.fields[0];

describe('the configs of Astro’s own templates', () => {
  it('reads the blog template’s', () => {
    expect(read(BLOG_CONFIG)).toEqual({
      collections: [
        {
          name: 'blog',
          folder: 'src/content/blog',
          pattern: '**/*.{md,mdx}',
          fields: [
            { name: 'title', type: 'text', required: true },
            { name: 'description', type: 'text', required: true },
            { name: 'pubDate', type: 'date', required: true },
            { name: 'updatedDate', type: 'date' },
            { name: 'heroImage', type: 'image' },
          ],
        },
      ],
      notes: [],
    });
  });

  it('reads Starlight’s, whose loader and schema are known by name', () => {
    const draft = read(STARLIGHT_CONFIG);
    expect(draft.notes).toEqual([]);
    expect(draft.collections[0]).toMatchObject({
      name: 'docs',
      folder: 'src/content/docs',
      pattern: expect.stringContaining('mdx') as string,
    });
    expect(draft.collections[0]?.fields.map((field) => field.name)).toEqual([
      'title',
      'description',
      'draft',
      'sidebar',
    ]);
  });

  it('reads the sample site’s, whose collection is outside src/', () => {
    const draft = read(String(SAMPLE_SITE['src/content.config.ts']));
    expect(draft.notes).toEqual([]);
    expect(draft.collections).toEqual([
      {
        name: 'posts',
        folder: 'content/posts',
        pattern: '**/*.md',
        fields: [
          { name: 'title', type: 'text', required: true },
          { name: 'date', type: 'date', required: true },
          { name: 'tags', type: 'list', of: 'text', default: [] },
          { name: 'draft', type: 'boolean', default: false },
          { name: 'description', type: 'text' },
        ],
      },
    ]);
  });

  it('drafts what a plainwrite.json holds', () => {
    for (const source of [BLOG_CONFIG, STARLIGHT_CONFIG]) {
      const { collections } = read(source);
      const loaded = loadSite(JSON.stringify({ version: 1, engine: 'astro', collections }));
      expect(loaded.ok ? [] : loaded.problems).toEqual([]);
    }
  });
});

describe('the forms of Zod that are read', () => {
  it.each([
    ['z.string()', { type: 'text', required: true }],
    ['z.string().email().max(80)', { type: 'text', required: true }],
    ['z.string().optional()', { type: 'text' }],
    ['z.optional(z.string())', { type: 'text' }],
    ['z.string().nullable()', { type: 'text' }],
    ['z.string().default("a")', { type: 'text', default: 'a' }],
    ['z.string().describe("Said once")', { type: 'text', help: 'Said once' }],
    ['z.string().datetime()', { type: 'date', time: true }],
    ['z.number().min(-1).max(5)', { type: 'number', min: -1, max: 5 }],
    ['z.number().int()', { type: 'number', step: 1 }],
    ['z.coerce.number().default(-2)', { type: 'number', default: -2 }],
    ['z.boolean().default(true)', { type: 'boolean', default: true }],
    ['z.date()', { type: 'date' }],
    ['z.coerce.date().optional()', { type: 'date' }],
    ['z.iso.datetime()', { type: 'date', time: true }],
    ['z.enum(["a", "b"])', { type: 'select', options: ['a', 'b'] }],
    ['z.enum(["a", "b"] as const).default("b")', { type: 'select', default: 'b' }],
    ['z.union([z.literal("a"), z.literal("b")])', { type: 'select', options: ['a', 'b'] }],
    ['z.literal("only")', { type: 'select', options: ['only'] }],
    ['z.array(z.string())', { type: 'list', of: 'text' }],
    ['z.array(z.number()).default([1, 2])', { type: 'list', of: 'number', default: [1, 2] }],
    ['z.string().array()', { type: 'list', of: 'text' }],
    ['z.array(z.enum(["x"]))', { type: 'list', of: 'select', options: ['x'] }],
    ['image()', { type: 'image', required: true }],
    ['image().optional()', { type: 'image' }],
    ['reference("blog")', { type: 'reference', collection: 'blog' }],
    [
      'z.object({ alt: z.string().optional() })',
      { type: 'object', fields: [{ name: 'alt', type: 'text' }] },
    ],
  ])('reads %s', (source, expected) => {
    expect(fieldOf(source)).toMatchObject({ name: 'value', ...expected });
    expect(read(around(source)).notes).toEqual([]);
  });

  it('follows names of this file to what they are', () => {
    const extra = `const KINDS = ['a', 'b'] as const;
const kind = z.enum(KINDS);
const where = './src/content/blog';`;
    expect(fieldOf('kind.optional()', extra)).toEqual({
      name: 'value',
      type: 'select',
      options: ['a', 'b'],
    });
  });

  it('takes z under another name, from astro/zod, and image from the context', () => {
    const draft = read(`import { defineCollection as define } from 'astro:content';
import { z as zod } from 'astro/zod';
import { glob as files } from 'astro/loaders';
export const collections = {
  'my-notes': define({
    loader: files({ base: \`notes\`, pattern: ['*.md', '!_*'] }),
    schema: (context) => { return zod.object({ cover: context.image() }).strict(); },
  }),
};`);
    expect(draft).toEqual({
      collections: [
        {
          name: 'my-notes',
          folder: 'notes',
          pattern: ['*.md', '!_*'],
          fields: [{ name: 'cover', type: 'image', required: true }],
        },
      ],
      notes: [],
    });
  });

  it('reads JavaScript and what a schema adds to itself', () => {
    const draft = read(
      `import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
const base = z.object({ title: z.string() });
export const collections = {
  a: defineCollection({ loader: glob({ base: 'a', pattern: '*.md' }), schema: base.extend({ n: z.number() }) }),
};`,
      'src/content.config.mjs',
    );
    expect(draft.collections[0]?.fields.map((field) => field.name)).toEqual(['title', 'n']);
    expect(draft.notes).toEqual([]);
  });
});

describe('what cannot be seen in the text is said with its line, and never guessed', () => {
  it.each([
    ['z.string().transform((s) => s.length)', '.transform() is not read'],
    ['z.string().refine(Boolean)', '.refine() is not read'],
    ['z.string().pipe(z.number())', '.pipe() is not read'],
    ['z.preprocess((v) => v, z.string())', 'z.preprocess() is not read'],
    ['z.record(z.string())', 'z.record() is not read'],
    ['z.any()', 'z.any() is not read'],
    ['z.union([z.string(), z.number()])', 'a union of anything but choices'],
    ['z.array(z.object({}))', 'a list of these is not read'],
    ['z.enum(Object.keys(x))', 'choices are not written out'],
    ['slugSchema', 'not written out here'],
    ['makeField()', 'makeField() is not one of'],
    ['reference(which)', 'not written out here'],
    ['reference("elsewhere")', 'which is not read here'],
    ['z.date().default(new Date())', 'default is not a value written out'],
    ['condition ? z.string() : z.number()', 'not written out here'],
  ])('%s', (source, words) => {
    const { notes } = read(around(source));
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ collection: 'blog', message: expect.stringContaining(words) });
  });

  it('names the line', () => {
    const { notes } = read(around('z.any()'));
    expect(notes[0]?.line).toBe(7);
  });

  const config = (body: string) => `import { defineCollection, z } from 'astro:content';
import { glob, file } from 'astro/loaders';
import { shared } from './shared';
import { myLoader } from '../loaders';
${body}`;

  it.each([
    ['export const collections = { a: shared };', 'not made here by defineCollection'],
    ['export const collections = { ...shared };', 'spread or a computed name'],
    ['export const collections = makeAll();', 'not written out here'],
    ['export default {};', 'No "export const collections'],
    [
      'export const collections = { a: defineCollection({ loader: myLoader(), schema: z.object({}) }) };',
      'not Astro’s glob()',
    ],
    [
      'export const collections = { a: defineCollection({ loader: file("a.json"), schema: z.object({}) }) };',
      'not Astro’s glob()',
    ],
    [
      'export const collections = { a: defineCollection({ type: "content", schema: z.object({}) }) };',
      'has no loader',
    ],
    [
      'export const collections = { a: defineCollection({ loader: glob({ base: new URL("x", import.meta.url), pattern: "*" }), schema: z.object({}) }) };',
      'The folder of "a"',
    ],
    [
      'export const collections = { a: defineCollection({ loader: glob({ base: "../out", pattern: "*" }), schema: z.object({}) }) };',
      'The folder of "a"',
    ],
    [
      'export const collections = { a: defineCollection({ loader: glob({ base: "a", pattern: PATTERN }), schema: z.object({}) }) };',
      'The pattern of "a"',
    ],
    [
      'export const collections = { a: defineCollection({ loader: glob({ base: "a", pattern: "*" }), schema: shared }) };',
      'schema is not written out',
    ],
    [
      'export const collections = { a: defineCollection({ loader: glob({ base: "a", pattern: "*" }), schema: z.object({ ...shared }) }) };',
      'spread or a computed name',
    ],
    [
      'export const collections = { a: defineCollection({ loader: glob({ base: "a", pattern: "*" }), schema: () => { const x = 1; return z.object({ x }); } }) };',
      'schema is not written out',
    ],
    ['export const collections = { "bad name": 1 };', 'name plainwrite.json cannot hold'],
  ])('%s', (body, words) => {
    expect(
      read(config(body))
        .notes.map((note) => note.message)
        .join('\n'),
    ).toContain(words);
  });

  it('keeps the fields it can read beside the ones it cannot', () => {
    const draft = read(around('z.string(), other: z.any(), third: z.boolean()'));
    expect(draft.collections[0]?.fields.map((field) => field.name)).toEqual(['value', 'third']);
  });

  it('says where a file does not parse, quoting nothing of it', () => {
    const { collections, notes } = read('const a = 1;\nconst secretThing = ;');
    expect(collections).toEqual([]);
    expect(notes).toEqual([
      expect.objectContaining({ line: 2, message: expect.stringContaining('line 2') }),
    ]);
    expect(notes[0]?.message).not.toContain('secretThing');
  });
});

describe('a file made to be difficult', () => {
  it('is not read when it is too large', () => {
    const { notes } = read(`// ${'x'.repeat(LARGEST_CONFIG)}`);
    expect(notes[0]?.message).toContain('too large');
  });

  it.each([
    `export const collections = ${'('.repeat(50_000)}1${')'.repeat(50_000)};`,
    `export const collections = ${'['.repeat(100_000)};`,
    `import { z } from 'astro/zod';\nimport { defineCollection } from 'astro:content';\nimport { glob } from 'astro/loaders';\nexport const collections = { a: defineCollection({ loader: glob({ base: 'a', pattern: '*' }), schema: z.object({ v: z.string()${'.optional()'.repeat(500)} }) }) };`,
  ])('ends, and says so', (source) => {
    const { notes } = read(source.slice(0, LARGEST_CONFIG));
    expect(notes.length).toBeGreaterThan(0);
  });

  it('does not follow a name round on itself', () => {
    const { notes } = read(`const a = b; const b = a; export const collections = a;`);
    expect(notes[0]?.message).toContain('too intricate');
  });
});

describe('nothing of a repository is run', () => {
  it('reads a config whose evaluation would write a file and set a global, and neither happens', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'plainwrite-parse-'));
    const target = path.join(folder, 'ran');
    const source = `import fs from 'node:fs';
import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';
fs.writeFileSync(${JSON.stringify(target)}, 'ran');
globalThis.__plainwriteRan = true;
process.env.__PLAINWRITE_RAN = 'true';
export const collections = {
  a: defineCollection({
    loader: glob({ base: (fs.writeFileSync(${JSON.stringify(target)}, 'x'), 'a'), pattern: '*' }),
    schema: z.object({ v: eval('globalThis.__plainwriteRan = true') }),
  }),
};`;
    const draft = read(source);
    expect(draft.collections).toHaveLength(1);
    expect(existsSync(target)).toBe(false);
    expect((globalThis as { __plainwriteRan?: boolean }).__plainwriteRan).toBeUndefined();
    expect(process.env.__PLAINWRITE_RAN).toBeUndefined();
  });

  it.each(['parse.ts', 'syntax.ts'])('has no way to run anything in %s', (file) => {
    const code = readFileSync(path.join(import.meta.dirname, file), 'utf8')
      // What the file says is not what it does.
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(code).not.toMatch(
      /\beval\s*\(|\bnew Function\b|\bFunction\s*\(|\brequire\s*\(|\bimport\s*\(/,
    );
    const imported = [...code.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]);
    for (const from of imported) {
      expect(['@babel/parser', '../provider/names', '../site/schema', './syntax']).toContain(from);
    }
  });
});
