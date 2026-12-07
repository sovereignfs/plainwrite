import { describe, expect, it } from 'vitest';
import type { Draft } from '../drafts/store';
import type { Collection } from '../site/schema';
import { entryList, type FoundFile, readRecord } from './list';
import { cellText, dayText, projectEntries, summaryFields } from './overview';

const bytes = (text: string) => new TextEncoder().encode(text);

const blog: Collection = {
  name: 'blog',
  label: 'Blog',
  folder: 'src/content/blog',
  fields: [
    { name: 'title', type: 'text' },
    { name: 'pubDate', type: 'date' },
  ],
  sort: { field: 'pubDate', order: 'desc' },
};
const notes: Collection = {
  name: 'notes',
  folder: 'src/content/notes',
  fields: [{ name: 'title', type: 'text' }],
};

const found = (collection: Collection, file: string, frontmatter: string): FoundFile => ({
  path: `${collection.folder}/${file}`,
  file,
  sha: file,
  record: readRecord(bytes(`---\n${frontmatter}\n---\nBody\n`)),
});

let made = 0;
const draft = (start: Partial<Draft> & Pick<Draft, 'collection' | 'kind'>): Draft => {
  made += 1;
  return {
    id: `draft-${made}`,
    projectId: 'p',
    path: null,
    newPath: null,
    baseSha: null,
    fields: {},
    body: null,
    format: 'md',
    ready: false,
    version: 1,
    createdBy: 'asha',
    updatedBy: 'asha',
    createdAt: 0,
    updatedAt: 0,
    ...start,
  };
};

describe('every entry of a project', () => {
  const listed = [
    {
      collection: blog,
      entries: entryList(blog, [
        found(blog, 'first.md', 'title: First\npubDate: 2026-01-05'),
        found(blog, 'second.md', 'title: Second\npubDate: 2026-02-01'),
        found(blog, 'broken.md', 'title: ['),
      ]),
    },
    { collection: notes, entries: entryList(notes, [found(notes, 'a-note.md', 'title: A note')]) },
  ];

  it('is each collection’s entries in its list’s order, published as they are, by the collection’s label', () => {
    const rows = projectEntries(listed, []);
    expect(rows.map((row) => [row.title, row.collection.label, row.state, row.when])).toEqual([
      ['Second', 'Blog', 'published', Date.UTC(2026, 1, 1)],
      ['First', 'Blog', 'published', Date.UTC(2026, 0, 5)],
      ['broken', 'Blog', 'unreadable', undefined],
      ['A note', 'notes', 'published', undefined],
    ]);
    expect(rows.map((row) => row.key)).toEqual([
      'src/content/blog/second.md',
      'src/content/blog/first.md',
      'src/content/blog/broken.md',
      'src/content/notes/a-note.md',
    ]);
  });

  it('marks an entry with a draft by the draft, as the draft calls and dates it, and lists new ones after their collection’s', () => {
    const editing = draft({
      collection: 'blog',
      kind: 'edit',
      path: 'src/content/blog/first.md',
      fields: { title: 'First, revised', pubDate: '2026-03-01' },
      ready: true,
    });
    const deleting = draft({
      collection: 'notes',
      kind: 'delete',
      path: 'src/content/notes/a-note.md',
    });
    const fresh = draft({ collection: 'blog', kind: 'create', fields: { title: 'Third' } });
    const untitled = draft({ collection: 'notes', kind: 'create' });
    // A draft of a collection the model no longer has is the Drafts page's to show.
    const elsewhere = draft({ collection: 'gone', kind: 'create', fields: { title: 'Lost' } });
    const rows = projectEntries(listed, [editing, deleting, fresh, untitled, elsewhere]);
    expect(rows.map((row) => [row.title, row.state, row.ready, row.draftId, row.when])).toEqual([
      ['Second', 'published', false, undefined, Date.UTC(2026, 1, 1)],
      ['First, revised', 'draft', true, editing.id, Date.UTC(2026, 2, 1)],
      ['broken', 'unreadable', false, undefined, undefined],
      ['Third', 'new', false, fresh.id, undefined],
      ['A note', 'deletion', false, deleting.id, undefined],
      ['Untitled', 'new', false, untitled.id, undefined],
    ]);
    expect(rows.find((row) => row.state === 'new')).toMatchObject({ key: fresh.id, path: null });
  });

  it('is nothing for a site with no entries and no drafts', () => {
    expect(projectEntries([{ collection: blog, entries: [] }], [])).toEqual([]);
    expect(projectEntries([], [draft({ collection: 'blog', kind: 'create' })])).toEqual([]);
  });
});

describe('a collection’s own table', () => {
  const recipes: Collection = {
    name: 'recipes',
    folder: 'src/content/recipes',
    fields: [
      { name: 'name', type: 'text' },
      { name: 'course', type: 'select', label: 'Course', options: ['main', 'side'] },
      { name: 'tags', type: 'list', of: 'text' },
      { name: 'made', type: 'date' },
      { name: 'tried', type: 'date', label: 'Tried' },
      { name: 'vegan', type: 'boolean' },
    ],
    summary: ['name', 'course', 'tags', 'made', 'tried', 'vegan'],
  };

  it('gives a column to each summary field but the ones the title and date are read from', () => {
    expect(summaryFields(recipes)).toEqual([
      { name: 'course', label: 'Course' },
      { name: 'tags', label: 'tags' },
      { name: 'tried', label: 'Tried' },
      { name: 'vegan', label: 'vegan' },
    ]);
    // `title` and the `sort` date have their own columns; a collection with no summary has no more.
    expect(summaryFields(blog)).toEqual([]);
    expect(summaryFields({ ...blog, summary: ['pubDate', 'title'] })).toEqual([]);
    expect(summaryFields(notes)).toEqual([]);
  });

  it('says a value in a line', () => {
    expect([
      cellText('Soup'),
      cellText(3),
      cellText(true),
      cellText(false),
      cellText(['a', 2, null, '']),
      cellText(null),
      cellText({ nested: 'x' }),
      cellText(undefined),
    ]).toEqual(['Soup', '3', 'Yes', 'No', 'a, 2', '', '', '']);
  });

  it('says what an entry’s summary fields hold, as its draft has them, only where asked', () => {
    const entries = entryList(recipes, [
      found(recipes, 'soup.md', 'name: Soup\ncourse: main\ntags: [warm, quick]\nvegan: true'),
      found(recipes, 'salad.md', 'name: Salad\ncourse: side'),
    ]);
    const editing = draft({
      collection: 'recipes',
      kind: 'edit',
      path: 'src/content/recipes/salad.md',
      fields: { name: 'Salad', course: 'main', vegan: false },
    });
    const deleting = draft({
      collection: 'recipes',
      kind: 'delete',
      path: 'src/content/recipes/soup.md',
    });
    const fresh = draft({ collection: 'recipes', kind: 'create', fields: { name: 'Bread' } });
    const rows = projectEntries([{ collection: recipes, entries }], [editing, deleting, fresh], {
      summary: true,
    });
    expect(rows.map((row) => [row.title, row.summary])).toEqual([
      ['Salad', { course: 'main', tags: '', tried: '', vegan: 'No' }],
      // A deletion's draft holds no fields: the entry's own are said until it is gone.
      ['Soup', { course: 'main', tags: 'warm, quick', tried: '', vegan: 'Yes' }],
      ['Bread', { course: '', tags: '', tried: '', vegan: '' }],
    ]);
    expect(projectEntries([{ collection: recipes, entries }], [])[0]).not.toHaveProperty('summary');
  });

  it('says a date the same way wherever the server is, and nothing for none', () => {
    expect(dayText(Date.UTC(2026, 2, 2, 23, 30))).toBe('2 Mar 2026');
    expect(dayText(undefined)).toBe('');
  });
});
