import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseContentConfig } from '../astro/parse';
import type { Field, FieldType } from '../site/schema';
import { BLOG_CONFIG } from '../testing/astro/fixtures';
import { readEntry } from './file';
import { validateFields } from './validate';
import { CASES } from './validate.cases';

const TYPES: readonly FieldType[] = [
  'text',
  'number',
  'boolean',
  'date',
  'select',
  'list',
  'image',
  'reference',
  'object',
];

const titled = CASES.map((each) => ({
  ...each,
  title: `${each.fields.map((field) => field.type).join(', ')} given ${JSON.stringify(each.values)}`,
}));

describe('a draft’s fields held to its collection’s', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(titled)('$title', ({ fields, values, ids, problems }) => {
    expect(validateFields(fields, values, { ids })).toEqual(problems);
  });

  it('has cases that hold and that fail for every type', () => {
    for (const type of TYPES) {
      const of = CASES.filter((each) => each.fields[0]?.type === type);
      expect(
        of.some((each) => each.problems.length === 0),
        `${type} holds`,
      ).toBe(true);
      expect(
        of.some((each) => each.problems.length > 0),
        `${type} fails`,
      ).toBe(true);
    }
  });

  it('answers the same of a draft as it is stored and read back, wherever the server is', () => {
    for (const zone of ['Pacific/Kiritimati', 'America/Los_Angeles']) {
      vi.stubEnv('TZ', zone);
      for (const each of CASES) {
        const stored = JSON.parse(JSON.stringify(each)) as typeof each;
        expect(validateFields(stored.fields, stored.values, { ids: stored.ids })).toEqual(
          each.problems,
        );
      }
    }
  });

  it('changes nothing it is given', () => {
    const before = JSON.stringify(CASES);
    for (const { fields, values, ids } of CASES) validateFields(fields, values, { ids });
    expect(JSON.stringify(CASES)).toBe(before);
  });

  it('says nothing of a value in its words, so that they may be logged', () => {
    const value = 'https://private.example/someones-words';
    const fields: Field[] = [
      { name: 'a', type: 'number' },
      { name: 'b', type: 'boolean' },
      { name: 'c', type: 'date' },
      { name: 'd', type: 'select', options: ['x'] },
      { name: 'e', type: 'list', of: 'number' },
      { name: 'f', type: 'image' },
      { name: 'g', type: 'reference', collection: 'authors' },
      { name: 'h', type: 'object', fields: [] },
    ];
    const problems = validateFields(
      fields,
      Object.fromEntries(fields.map((each) => [each.name, value])),
      { ids: { authors: [] } },
    );
    expect(problems).toHaveLength(fields.length);
    for (const { message } of problems) expect(message).not.toContain('someones-words');
  });

  it('takes no number that no file or draft holds', () => {
    const fields: Field[] = [{ name: 'order', type: 'number' }];
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(validateFields(fields, { order: value }, { ids: {} })).toHaveLength(1);
    }
  });

  it('takes an entry of Astro’s blog template as its file has it', () => {
    const [blog] = parseContentConfig(BLOG_CONFIG, 'src/content.config.ts').collections;
    const entry = readEntry(
      new TextEncoder().encode(
        "---\ntitle: 'First post'\ndescription: 'Lorem ipsum'\npubDate: 'Jul 08 2022'\nheroImage: '../../assets/blog-placeholder-3.jpg'\n---\n",
      ),
    );
    expect(validateFields(blog?.fields ?? [], entry.fields ?? {}, { ids: {} })).toEqual([]);
    expect(validateFields(blog?.fields ?? [], {}, { ids: {} }).map((each) => each.path)).toEqual([
      ['title'],
      ['description'],
      ['pubDate'],
    ]);
  });
});
