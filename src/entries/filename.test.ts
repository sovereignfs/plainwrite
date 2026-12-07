import { describe, expect, it } from 'vitest';
import type { Collection } from '../site/schema';
import { checkPath, newEntryPath, slugify, titleFieldOf } from './filename';

const BLOG: Collection = {
  name: 'blog',
  folder: 'src/content/blog',
  create: { format: 'md', filename: '{slug}' },
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'pubDate', type: 'date' },
    { name: 'author', type: 'text' },
  ],
};
const TODAY = new Date('2026-12-02T10:00:00Z');
const path = (collection: Collection, fields: Record<string, unknown>) => {
  const made = newEntryPath(collection, fields, TODAY);
  return made.ok ? made.path : made.error;
};

describe('a name from text', () => {
  it('is lower case, letters and digits, with hyphens between, and bounded', () => {
    expect(slugify('Hello, World! Café №5')).toBe('hello-world-cafe-no5');
    expect(slugify('  --  ')).toBe('');
    expect(slugify('a'.repeat(200))).toBe('a'.repeat(80));
    expect(slugify('../../etc')).toBe('etc');
  });
});

describe('the path of a new entry', () => {
  it('is the title made into a name under the folder, with the format’s extension', () => {
    expect(path(BLOG, { title: 'My First Post' })).toBe('src/content/blog/my-first-post.md');
  });

  it('takes an mdx collection’s extension and a nested template with the date and a field', () => {
    const nested: Collection = {
      ...BLOG,
      create: { format: 'mdx', filename: '{yyyy}/{mm}-{dd}-{author}-{slug}' },
    };
    expect(path(nested, { title: 'Notes', pubDate: '2025-03-09', author: 'Asha K.' })).toBe(
      'src/content/blog/2025/03-09-asha-k-notes.mdx',
    );
  });

  it('takes today where no date field holds one', () => {
    const dated: Collection = {
      ...BLOG,
      create: { format: 'md', filename: '{yyyy}-{mm}-{dd}-{slug}' },
    };
    expect(path(dated, { title: 'Notes' })).toBe('src/content/blog/2026-12-02-notes.md');
    expect(path(dated, { title: 'Notes', pubDate: new Date('2024-01-05T00:00:00Z') })).toBe(
      'src/content/blog/2024-01-05-notes.md',
    );
  });

  it('reads the title from the list’s first field, or the first text field, when there is none called title', () => {
    const named: Collection = {
      ...BLOG,
      fields: [{ name: 'name', type: 'text' }],
      summary: ['name'],
    };
    expect(path(named, { name: 'Ada' })).toBe('src/content/blog/ada.md');
    const bare: Collection = {
      ...BLOG,
      fields: [{ name: 'headline', type: 'text' }],
      summary: undefined,
    };
    expect(path(bare, { headline: 'News' })).toBe('src/content/blog/news.md');
  });

  it('is refused with a reason, never guessed, where there is no title or a field in the name is empty', () => {
    expect(path(BLOG, {})).toBe('Give the entry a title, so that its file can be named.');
    expect(path(BLOG, { title: '!!!' })).toBe(
      'Give the entry a title, so that its file can be named.',
    );
    const withAuthor: Collection = {
      ...BLOG,
      create: { format: 'md', filename: '{author}/{slug}' },
    };
    expect(path(withAuthor, { title: 'X' })).toBe('A field the file name is made from is empty.');
  });

  it('is refused where the pattern would not make it an entry', () => {
    const drafts: Collection = { ...BLOG, pattern: ['**/*.md', '!_*'] };
    expect(checkPath(drafts, 'src/content/blog/_hidden.md').ok).toBe(false);
    expect(checkPath(drafts, 'src/content/blog/shown.md').ok).toBe(true);
  });
});

describe('a path an entry may have', () => {
  it('is under the collection’s folder, a .md or .mdx, and one that may be written', () => {
    expect(checkPath(BLOG, 'src/content/blog/a.md')).toEqual({
      ok: true,
      path: 'src/content/blog/a.md',
    });
    expect(checkPath(BLOG, 'src/content/blog/deep/a.mdx').ok).toBe(true);
    expect(checkPath(BLOG, 'src/content/other/a.md').ok).toBe(false);
    expect(checkPath(BLOG, 'src/content/blog/a.txt').ok).toBe(false);
    expect(checkPath(BLOG, 'src/content/blog/../../../a.md').ok).toBe(false);
    expect(checkPath(BLOG, '.github/workflows/a.md').ok).toBe(false);
    expect(checkPath({ ...BLOG, folder: '.github' }, '.github/a.md').ok).toBe(false);
  });
});

describe('the field an entry’s title is written in', () => {
  const of = (fields: Collection['fields'], summary?: string[]): Collection => ({
    name: 'posts',
    folder: 'src/content/posts',
    fields,
    ...(summary ? { summary } : {}),
  });

  it('is `title` where it is a text of one line, as `titleOf` reads it first', () => {
    expect(
      titleFieldOf(
        of(
          [
            { name: 'name', type: 'text' },
            { name: 'title', type: 'text' },
          ],
          ['name'],
        ),
      ),
    ).toBe('title');
  });

  it('is else the summary’s first text, then the first text field', () => {
    expect(
      titleFieldOf(
        of(
          [
            { name: 'pubDate', type: 'date' },
            { name: 'blurb', type: 'text' },
            { name: 'name', type: 'text' },
          ],
          ['pubDate', 'name'],
        ),
      ),
    ).toBe('name');
    expect(titleFieldOf(of([{ name: 'blurb', type: 'text' }]))).toBe('blurb');
  });

  it('is never a field of many lines, a hidden one or one of another type, and none where there is no other', () => {
    expect(
      titleFieldOf(
        of([
          { name: 'title', type: 'text', multiline: true },
          { name: 'secret', type: 'text', hidden: true },
          { name: 'count', type: 'number' },
        ]),
      ),
    ).toBeUndefined();
  });
});
