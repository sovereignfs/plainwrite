import { describe, expect, it } from 'vitest';
import type { Collection, Field } from '../site/schema';
import { LARGEST_FRONTMATTER } from './frontmatter';
import { entryList, filterEntries, type FoundFile, matchesText, readRecord } from './list';

const bytes = (text: string) => new TextEncoder().encode(text);
const read = (frontmatter: string) => readRecord(bytes(`---\n${frontmatter}\n---\nBody\n`));

describe('what is read of an entry', () => {
  it('is its frontmatter’s values, dates as the file writes them, and its slug', () => {
    expect(
      read('title: First\npubDate: 2026-01-05\ntags: [a, b]\nslug: custom/Post\nseo: { n: 1 }'),
    ).toEqual({
      slug: 'custom/Post',
      fields: {
        title: 'First',
        pubDate: '2026-01-05',
        tags: ['a', 'b'],
        slug: 'custom/Post',
        seo: { n: 1 },
      },
    });
  });

  it('is no fields for a file with no frontmatter, and no slug for an empty one', () => {
    expect(readRecord(bytes('Only a body.\n'))).toEqual({ fields: {} });
    expect(read("slug: ''")).toEqual({ fields: { slug: '' } });
    expect(read('slug: 0')).toEqual({ fields: { slug: 0 } });
    expect(read('slug: 12')).toEqual({ slug: '12', fields: { slug: 12 } });
  });

  it.each<[string, Uint8Array, string]>([
    ['TOML', bytes('+++\ntitle = "T"\nslug = "s"\n+++\n'), 'toml'],
    ['faulty YAML', bytes('---\ntitle: [\n---\n'), 'yaml'],
    ['a list where keys belong', bytes('---\n- a\n---\n'), 'not_a_mapping'],
    ['too much', bytes(`---\nt: ${'x'.repeat(LARGEST_FRONTMATTER)}\n---\n`), 'too_large'],
    ['bytes that are not UTF-8', new Uint8Array([0x2d, 0x2d, 0x2d, 0x0a, 0xff, 0xfe]), 'encoding'],
  ])('is why not, for %s', (_, file, problem) => {
    expect(readRecord(file)).toEqual({ problem });
  });

  it('holds only what reads back from where it is kept as it was', () => {
    const record = read(
      [
        'nan: .nan',
        'up: .inf',
        'zero: -0',
        'bytes: !!binary aGVsbG8=',
        'set: !!set { a: null }',
        'when: !!timestamp 2026-01-05',
        'nothing:',
        '__proto__: { polluted: true }',
        'deep: [{ a: [.nan] }]',
      ].join('\n'),
    );
    expect(JSON.parse(JSON.stringify(record))).toStrictEqual(record);
    expect(record).toMatchObject({
      fields: { nan: 'NaN', up: 'Infinity', zero: 0, bytes: null, set: null, nothing: null },
    });
    expect(Object.keys((record as { fields: object }).fields)).toContain('__proto__');
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
  });
});

const field = (name: string, type: 'text' | 'number' | 'date' | 'boolean'): Field => ({
  name,
  type,
});

const collection = (options: Partial<Collection> = {}): Collection => ({
  name: 'blog',
  folder: 'blog',
  fields: [
    field('title', 'text'),
    field('pubDate', 'date'),
    field('order', 'number'),
    field('draft', 'boolean'),
    field('constructor', 'text'),
    { name: 'tags', type: 'list', of: 'text' },
  ],
  ...options,
});

const found = (file: string, frontmatter: string): FoundFile => ({
  path: `blog/${file}`,
  file,
  sha: file,
  record: read(frontmatter),
});

describe('a collection’s list', () => {
  const files = (list: readonly { file: string }[]) => list.map((entry) => entry.file);

  it('shows the summary’s and the sort’s fields that a file has, and no other', () => {
    const [entry] = entryList(
      collection({
        summary: ['title', 'draft', 'constructor'],
        sort: { field: 'pubDate', order: 'asc' },
      }),
      [found('a.md', 'title: A\npubDate: 2026-01-05\nsecret: no\ndraft: false')],
    );
    expect(entry).toEqual({
      path: 'blog/a.md',
      file: 'a.md',
      sha: 'a.md',
      id: 'a',
      title: 'A',
      when: Date.UTC(2026, 0, 5),
      duplicate: false,
      fields: { title: 'A', pubDate: '2026-01-05', draft: false },
    });
  });

  it('names each entry by its title, whatever the list shows, and by its id without one', () => {
    const list = entryList(collection({ summary: ['draft'] }), [
      found('a.md', 'title: Alpha\ndraft: true'),
      found('b.md', 'draft: false'),
      found('c.md', 'title: ""\nconstructor: Gamma'),
    ]);
    expect(list.map((entry) => [entry.file, entry.title])).toEqual([
      ['a.md', 'Alpha'],
      ['b.md', 'b'],
      ['c.md', 'Gamma'],
    ]);
  });

  it('dates each entry by its sort field where that is a date, else by its first date field that holds one', () => {
    const dated = collection({
      fields: [field('title', 'text'), field('updated', 'date'), field('pubDate', 'date')],
    });
    const [byFirst, byNext, undated] = entryList(dated, [
      found('a.md', 'updated: 2026-02-01\npubDate: 2026-01-05'),
      found('b.md', 'updated: someday\npubDate: Jul 08 2022'),
      found('c.md', 'title: C\npubDate: soon'),
    ]);
    expect(byFirst?.when).toBe(Date.UTC(2026, 1, 1));
    expect(byNext?.when).toBe(Date.UTC(2022, 6, 8));
    expect(undated).not.toHaveProperty('when');
    const [bySort] = entryList({ ...dated, sort: { field: 'pubDate', order: 'desc' } }, [
      found('a.md', 'updated: 2026-02-01\npubDate: 2026-01-05'),
    ]);
    expect(bySort?.when).toBe(Date.UTC(2026, 0, 5));
  });

  it('gives each entry its slug or its path’s id, and says which ids two files share', () => {
    const list = entryList(collection(), [
      found('a.md', 'slug: same'),
      found('b.md', 'slug: same'),
      found('Same.md', 'title: S'),
      found('c.md', 'title: C'),
    ]);
    expect(list.map((e) => [e.file, e.id, e.duplicate])).toEqual([
      ['Same.md', 'same', true],
      ['a.md', 'same', true],
      ['b.md', 'same', true],
      ['c.md', 'c', false],
    ]);
  });

  it('keeps a file whose fields could not be read, by its path’s id, with why', () => {
    const list = entryList(collection({ summary: ['title'] }), [
      { path: 'blog/Odd One.md', file: 'Odd One.md', sha: 's', record: { problem: 'toml' } },
    ]);
    expect(list).toEqual([expect.objectContaining({ id: 'odd-one', fields: {}, problem: 'toml' })]);
  });

  const dated = [
    found('words.md', 'pubDate: Jul 08 2022'),
    found('none.md', 'title: none'),
    found('late.md', 'pubDate: 2026-02-01'),
    found('day-first.md', 'pubDate: 8 August 2022'),
    found('bad.md', 'pubDate: someday'),
    found('zoned.md', 'pubDate: 2023-05-02T01:00:00+05:30'),
    found('utc.md', 'pubDate: 2023-05-01T21:00:00Z'),
  ];

  it('is ordered by when its dates are, however they are written, those without one last', () => {
    const by = (order: 'asc' | 'desc') =>
      files(entryList(collection({ sort: { field: 'pubDate', order } }), dated));
    // 01:00 at +05:30 is 19:30 the day before in UTC, earlier than 21:00 UTC.
    expect(by('asc')).toEqual([
      'words.md',
      'day-first.md',
      'zoned.md',
      'utc.md',
      'late.md',
      'bad.md',
      'none.md',
    ]);
    expect(by('desc')).toEqual([
      'late.md',
      'utc.md',
      'zoned.md',
      'day-first.md',
      'words.md',
      'bad.md',
      'none.md',
    ]);
  });

  it('is ordered by numbers as numbers, one written as text among them', () => {
    const list = entryList(collection({ sort: { field: 'order', order: 'asc' } }), [
      found('ten.md', 'order: 10'),
      found('two.md', "order: '2'"),
      found('word.md', 'order: first'),
      found('empty.md', "order: ''"),
      found('minus.md', 'order: -1'),
    ]);
    expect(files(list)).toEqual(['minus.md', 'two.md', 'ten.md', 'empty.md', 'word.md']);
  });

  it('is ordered by texts as a person would, by path where two are alike', () => {
    const list = entryList(collection({ sort: { field: 'title', order: 'desc' } }), [
      found('1.md', 'title: part 2'),
      found('2.md', 'title: Part 10'),
      found('4.md', 'title: apple'),
      found('3.md', 'title: Apple'),
      found('5.md', 'title: { not: text }'),
    ]);
    expect(files(list)).toEqual(['2.md', '1.md', '3.md', '4.md', '5.md']);
  });

  it('is in its paths’ order where the collection says no other', () => {
    const list = entryList(collection(), [found('b.md', ''), found('B.md', ''), found('a.md', '')]);
    expect(files(list)).toEqual(['B.md', 'a.md', 'b.md']);
  });

  describe('filtered by a text', () => {
    const list = entryList(collection({ summary: ['title', 'tags', 'order', 'draft'] }), [
      found(
        'one.md',
        'title: Crème brûlée\ntags: [Sweet, french]\norder: 42\ndraft: true\nx: unseen',
      ),
      found('two/Deep Post.md', 'title: Bread\nslug: loaf'),
    ]);
    const matching = (text: string) => files(filterEntries(list, text));

    it.each<[string, string[]]>([
      ['', ['one.md', 'two/Deep Post.md']],
      ['   ', ['one.md', 'two/Deep Post.md']],
      ['brûlée', ['one.md']],
      // The same letter written as two code points.
      ['BRÛLÉE'.normalize('NFD'), ['one.md']],
      ['french', ['one.md']],
      ['42', ['one.md']],
      ['loaf', ['two/Deep Post.md']],
      ['deep post', ['two/Deep Post.md']],
      ['sweet crème', ['one.md']],
      ['sweet bread', []],
      // Not looked through: a field the list does not show, and a yes or no.
      ['unseen', []],
      ['true', []],
    ])('finds %j', (text, expected) => {
      expect(matching(text)).toEqual(expected);
    });

    it('never finds a word across two values', () => {
      expect(matching('brûléesweet')).toEqual([]);
    });
  });
});

describe('the filter’s test', () => {
  it('finds every word, in any case and any order, across what it is given', () => {
    expect(matchesText(['Two Photos', 'two-photos.md'], 'photos TWO')).toBe(true);
    expect(matchesText(['Two Photos'], 'three')).toBe(false);
    expect(matchesText(['Ünïcode'], 'ünï')).toBe(true);
    // Nothing asked for is found anywhere.
    expect(matchesText([], '  ')).toBe(true);
  });
});
