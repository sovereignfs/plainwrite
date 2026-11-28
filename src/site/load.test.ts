import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { LARGEST_SITE_FILE, loadSite } from './load';
import { jsonSchema } from './schema';

/** The example DESIGN.md §6.1 gives, so that the document and the loader cannot disagree. */
const DESIGN = readFileSync(path.resolve(import.meta.dirname, '../../DESIGN.md'), 'utf8');
const EXAMPLE = /### 6\.1 The file[\s\S]*?```json\n([\s\S]*?)```/.exec(DESIGN)?.[1] ?? '';

const blog = {
  name: 'blog',
  folder: 'src/content/blog',
  fields: [{ name: 'title', type: 'text', required: true }],
};
const site = (over: Record<string, unknown> = {}, collection: Record<string, unknown> = {}) =>
  JSON.stringify({
    version: 1,
    engine: 'astro',
    collections: [{ ...blog, ...collection }],
    ...over,
  });
const fields = (...list: Record<string, unknown>[]) => site({}, { fields: list });

describe('loading plainwrite.json', () => {
  it('loads the example of the design', () => {
    const loaded = loadSite(EXAMPLE);
    expect(loaded.ok ? [] : loaded.problems).toEqual([]);
    expect(loaded.ok && loaded.site.collections[0]?.fields.map((field) => field.type)).toEqual([
      'text',
      'text',
      'date',
      'date',
      'list',
      'image',
      'boolean',
    ]);
  });

  it('loads every kind of field, groups of fields among them, after a byte order mark', () => {
    const loaded = loadSite(
      `\uFEFF${site({
        $schema: 'https://write.example/schema/v1.json',
        branch: 'main',
        site: { url: 'https://asha.example.com' },
        media: { folder: 'public/media', reference: 'public' },
        collections: [
          { name: 'authors', folder: './src/content/authors/', fields: [] },
          {
            ...blog,
            pattern: ['**/*.md', '!**/_*.md'],
            create: { format: 'md', filename: '{yyyy}/{mm}-{slug}' },
            summary: ['title'],
            sort: { field: 'title', order: 'asc' },
            fields: [
              { name: 'title', type: 'text', multiline: true, default: 'x' },
              { name: 'rank', type: 'number', min: 0, max: 5, step: 1 },
              { name: 'draft', type: 'boolean', default: false },
              { name: 'when', type: 'date', time: true },
              { name: 'kind', type: 'select', options: ['a', 'b'], default: 'a' },
              { name: 'tags', type: 'list', of: 'select', options: ['x'], multiple: undefined },
              { name: 'hero', type: 'image', hidden: true },
              { name: 'by', type: 'reference', collection: 'authors' },
              {
                name: 'meta',
                type: 'object',
                fields: [
                  { name: 'seo', type: 'object', fields: [{ name: 'og-title', type: 'text' }] },
                ],
              },
            ],
          },
        ],
      })}`,
    );
    expect(loaded.ok ? [] : loaded.problems).toEqual([]);
  });

  it.each([
    ['{ nonsense', '', 'The file is not JSON'],
    ['[1]', '', 'holds one object'],
    ['"x".', '', 'not JSON'],
    [`{"a":"${'x'.repeat(LARGEST_SITE_FILE)}"}`, '', 'larger than'],
    [site({ version: 2, newThing: true }), 'version', 'This Plainwrite reads version 1'.slice(5)],
    [site({ version: '1' }), 'version', 'one of 1'],
    [JSON.stringify({ engine: 'astro', collections: [] }), 'version', 'one of 1'],
    [site({ engine: 'jekyll' }), 'engine', 'one of "astro"'],
    [site({ colections: [] }), '', 'not part of the format: "colections"'],
    [JSON.stringify({ version: 1, engine: 'astro' }), 'collections', 'is missing'],
    [site({ collections: {} }), 'collections', 'should be a list'],
    [site({}, { name: '../x' }), 'collections[0].name', 'a name is letters'],
    [site({}, { folder: '../outside' }), 'collections[0].folder', 'no ".." in it'],
    [site({}, { folder: '' }), 'collections[0].folder', 'a folder of the repository'],
    [site({}, { pattern: '../**/*.md' }), 'collections[0].pattern', 'pattern'],
    [site({}, { pattern: '/etc/*' }), 'collections[0].pattern', 'pattern'],
    [fields({ name: 'a', type: 'colour' }), 'collections[0].fields[0].type', 'a field’s type is'],
    [fields({ name: '1st', type: 'text' }), 'collections[0].fields[0].name', 'a name is letters'],
    [
      fields({ name: 'a', type: 'text', maxLength: 3 }),
      'collections[0].fields[0]',
      'not part of the format: "maxLength"',
    ],
    [
      fields({ name: 'a', type: 'text' }, { name: 'a', type: 'number' }),
      'collections[0].fields[1].name',
      'two fields here are named "a"',
    ],
    [
      fields({ name: 'a', type: 'reference', collection: 'authors' }),
      'collections[0].fields[0].collection',
      'no collection named "authors"',
    ],
    [fields({ name: 'a', type: 'select' }), 'collections[0].fields[0].options', 'is missing'],
    [
      fields({ name: 'a', type: 'select', options: ['x', 'x'] }),
      'collections[0].fields[0].options',
      'listed twice',
    ],
    [
      fields({ name: 'a', type: 'select', options: ['x'], default: 'y' }),
      'collections[0].fields[0].default',
      'not one of the choices',
    ],
    [fields({ name: 'a', type: 'list' }), 'collections[0].fields[0].of', 'one of "text"'],
    [
      fields({ name: 'a', type: 'list', of: 'select' }),
      'collections[0].fields[0].options',
      'choices is needed',
    ],
    [
      fields({ name: 'a', type: 'list', of: 'text', options: ['x'] }),
      'collections[0].fields[0].options',
      'only a list of "select"',
    ],
    [
      fields({ name: 'a', type: 'number', min: 2, max: 1 }),
      'collections[0].fields[0].min',
      'greater than "max"',
    ],
    [
      fields({ name: 'a', type: 'boolean', default: 'yes' }),
      'collections[0].fields[0].default',
      'should be a boolean',
    ],
    [
      fields({ name: 'o', type: 'object', fields: [{ name: 'b', type: 'nothing' }] }),
      'collections[0].fields[0].fields[0].type',
      'a field’s type is',
    ],
    [site({}, { summary: ['titel'] }), 'collections[0].summary[0]', '"titel" is not one of'],
    [
      site({}, { sort: { field: 'when', order: 'asc' } }),
      'collections[0].sort.field',
      '"when" is not one of',
    ],
    [
      site({}, { create: { format: 'md', filename: '{slugg}' } }),
      'collections[0].create.filename',
      '{slugg} is not',
    ],
    [
      site({}, { create: { format: 'md', filename: '../{slug}' } }),
      'collections[0].create.filename',
      'a file name under',
    ],
    [
      site({}, { create: { format: 'md', filename: '{slug' } }),
      'collections[0].create.filename',
      'a file name under',
    ],
    [site({ collections: [blog, blog] }), 'collections[1].name', 'two collections are named'],
    [site({ branch: 'a..b' }), 'branch', 'name of a branch'],
    [site({ site: { url: 'javascript:alert(1)' } }), 'site.url', 'address of the site'],
    [site({ media: { folder: '/' } }), 'media.folder', 'a folder of the repository'],
  ])('refuses %s at %s', (text, where, why) => {
    const loaded = loadSite(text);
    expect(loaded.ok).toBe(false);
    if (loaded.ok) return;
    expect(loaded.problems).toContainEqual({
      path: where,
      message: expect.stringContaining(why) as string,
    });
  });

  it('refuses fields nested without end, without failing', () => {
    let field: Record<string, unknown> = { name: 'x', type: 'text' };
    for (let depth = 0; depth < 2_000; depth++) {
      field = { name: 'x', type: 'object', fields: [field] };
    }
    const loaded = loadSite(fields(field));
    expect(loaded.ok ? '' : loaded.problems[0]?.message).toContain('nests too deeply');
  });

  it('says no more than so many problems', () => {
    const many = Array.from({ length: 150 }, () => ({ type: 'colour' }));
    const loaded = loadSite(fields(...many));
    expect(loaded.ok ? 0 : loaded.problems.length).toBe(50);
  });
});

describe('the JSON Schema served', () => {
  const validate = new Ajv2020({ strict: false, formats: { uri: true } }).compile(
    jsonSchema('https://write.example/schema/v1.json'),
  );

  it('is satisfied by the example, in a stock validator', () => {
    expect(validate(JSON.parse(EXAMPLE)), JSON.stringify(validate.errors)).toBe(true);
  });

  it.each([
    site({ engine: 'jekyll' }),
    site({ extra: 1 }),
    fields({ name: 'a', type: 'colour' }),
    fields({ name: 'o', type: 'object', fields: [{ name: 'b', type: 'text', extra: 1 }] }),
  ])('refuses %s', (text) => {
    expect(validate(JSON.parse(text))).toBe(false);
  });
});
