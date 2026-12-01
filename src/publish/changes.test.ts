import { describe, expect, it } from 'vitest';
import type { Draft } from '../drafts/store';
import { blobSha } from '../media/library';
import type { TreeFile } from '../provider/types';
import type { Site } from '../site/schema';
import { type DraftConflict, buildPlan, type PlanInput } from './changes';

/** The change set of a publish, case by case, from hand-made files and drafts (DESIGN.md §7.5, §9, §10.1). */
const SITE: Site = {
  version: 1,
  engine: 'astro',
  media: { folder: 'src/assets', reference: 'relative' },
  collections: [
    {
      name: 'blog',
      folder: 'src/content/blog',
      create: { format: 'md', filename: '{slug}' },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'tags', type: 'list', of: 'text' },
        { name: 'cover', type: 'image' },
      ],
    },
    {
      name: 'dated',
      folder: 'src/content/dated',
      create: { format: 'md', filename: '{yyyy}/{slug}' },
      fields: [{ name: 'title', type: 'text', required: true }],
    },
  ],
};

const POST =
  '---\ntitle: First post\ntags:\n  - a\n# kept comment\ncustom: kept\n---\n\nHello world.\n\nSecond paragraph.\n';
const png = (tag: string) =>
  Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from(tag)]);

type Content = string | Buffer;
function listing(files: Record<string, Content>): Map<string, TreeFile> {
  return new Map(
    Object.entries(files).map(([path, content]) => {
      const bytes = Buffer.from(content);
      return [path, { path, sha: blobSha(bytes), size: bytes.length, executable: false }];
    }),
  );
}

let made = 0;
function draft(over: Partial<Draft> & Pick<Draft, 'kind'>): Draft {
  made += 1;
  return {
    id: `draft-${made}`,
    projectId: 'p',
    collection: 'blog',
    path: null,
    newPath: null,
    baseSha: null,
    fields: { title: 'First post' },
    body: '',
    format: 'md',
    ready: false,
    version: 1,
    createdBy: 'u',
    updatedBy: 'u',
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}

interface Setup {
  site?: Record<string, Content>;
  media?: Record<string, Content>;
  drafts: Draft[];
  more?: Partial<PlanInput>;
}
async function plan({ site = {}, media = {}, drafts, more = {} }: Setup) {
  const contents = new Map<string, Buffer>();
  for (const [, content] of [...Object.entries(site), ...Object.entries(media)]) {
    const bytes = Buffer.from(content);
    contents.set(blobSha(bytes), bytes);
  }
  return buildPlan({
    drafts,
    site: SITE,
    files: listing(site),
    complete: true,
    media: listing(media),
    read: (sha) => Promise.resolve(contents.get(sha) ?? new Uint8Array()),
    today: new Date('2026-12-02T10:00:00Z'),
    ids: {},
    ...more,
  });
}
const baseOf = (content: Content) => blobSha(Buffer.from(content));
const POST_PATH = 'src/content/blog/first-post.md';
const text = (made: Awaited<ReturnType<typeof plan>>, path: string) => {
  const change = made.changes.find((each) => each.path === path);
  return change && 'content' in change ? Buffer.from(change.content).toString('utf8') : undefined;
};

describe('an edit', () => {
  it('writes the changed field and the edited body into the file’s own bytes, and nothing else of it', async () => {
    const result = await plan({
      site: { [POST_PATH]: POST },
      drafts: [
        draft({
          kind: 'edit',
          path: POST_PATH,
          baseSha: baseOf(POST),
          fields: { title: 'Renamed post', tags: ['a'], custom: 'kept' },
          body: '\nHello world, edited.\n\nSecond paragraph.\n',
        }),
      ],
    });
    expect(result.problems).toEqual([]);
    expect(result.conflicts).toEqual([]);
    expect(result.files).toEqual([
      { path: POST_PATH, action: 'changed', draftId: expect.any(String) },
    ]);
    expect(text(result, POST_PATH)).toBe(
      '---\ntitle: Renamed post\ntags:\n  - a\n# kept comment\ncustom: kept\n---\n\nHello world, edited.\n\nSecond paragraph.\n',
    );
  });

  it('writes nothing for a draft that changes nothing', async () => {
    const result = await plan({
      site: { [POST_PATH]: POST },
      drafts: [
        draft({
          kind: 'edit',
          path: POST_PATH,
          baseSha: baseOf(POST),
          fields: { title: 'First post', tags: ['a'], custom: 'kept' },
          body: '\nHello world.\n\nSecond paragraph.\n',
        }),
      ],
    });
    expect(result.changes).toEqual([]);
    expect(result.conflicts).toEqual([]);
  });

  it('removes a field the draft no longer has', async () => {
    const result = await plan({
      site: { [POST_PATH]: POST },
      drafts: [
        draft({
          kind: 'edit',
          path: POST_PATH,
          baseSha: baseOf(POST),
          fields: { title: 'First post', custom: 'kept' },
          body: '\nHello world.\n\nSecond paragraph.\n',
        }),
      ],
    });
    expect(text(result, POST_PATH)).toBe(
      '---\ntitle: First post\n# kept comment\ncustom: kept\n---\n\nHello world.\n\nSecond paragraph.\n',
    );
  });

  it('is a conflict where the file changed since the draft began, and writes nothing for it', async () => {
    const changed = `${POST}Added elsewhere.\n`;
    const result = await plan({
      site: { [POST_PATH]: changed },
      drafts: [
        draft({ kind: 'edit', path: POST_PATH, baseSha: baseOf(POST), fields: { title: 'Mine' } }),
      ],
    });
    expect(result.conflicts).toEqual([
      { kind: 'changed', draftId: expect.any(String), path: POST_PATH },
    ]);
    expect(result.changes).toEqual([]);
  });

  it('is a conflict where the file is gone', async () => {
    const result = await plan({
      drafts: [draft({ kind: 'edit', path: POST_PATH, baseSha: baseOf(POST) })],
    });
    expect(result.conflicts).toEqual([
      { kind: 'deleted', draftId: expect.any(String), path: POST_PATH },
    ]);
    expect(result.changes).toEqual([]);
  });

  it('is a problem, never a guess, where the fields do not validate or the frontmatter cannot be read', async () => {
    const invalid = await plan({
      site: { [POST_PATH]: POST },
      drafts: [draft({ kind: 'edit', path: POST_PATH, baseSha: baseOf(POST), fields: {} })],
    });
    expect(invalid.changes).toEqual([]);
    expect(invalid.problems[0]?.fields[0]?.path).toEqual(['title']);
    const toml = '+++\ntitle = "x"\n+++\nBody\n';
    const unreadable = await plan({
      site: { 'src/content/blog/t.md': toml },
      drafts: [
        draft({
          kind: 'edit',
          path: 'src/content/blog/t.md',
          baseSha: baseOf(toml),
          fields: { title: 'y' },
        }),
      ],
    });
    expect(unreadable.changes).toEqual([]);
    expect(unreadable.problems[0]?.messages[0]).toMatch(/cannot be read/);
  });

  it('is a problem where the collection is not in the model any more', async () => {
    const result = await plan({
      site: { [POST_PATH]: POST },
      drafts: [draft({ kind: 'edit', collection: 'gone', path: POST_PATH, baseSha: baseOf(POST) })],
    });
    expect(result.problems[0]?.messages[0]).toMatch(/not in the site’s model/);
  });
});

describe('a new entry', () => {
  it('is a new file at the path its title makes, written from the fields and the body', async () => {
    const result = await plan({
      drafts: [
        draft({
          kind: 'create',
          fields: { title: 'My New Post', tags: ['x', 'z'] },
          body: 'Words.\n',
        }),
      ],
    });
    expect(result.files).toEqual([
      { path: 'src/content/blog/my-new-post.md', action: 'added', draftId: expect.any(String) },
    ]);
    expect(text(result, 'src/content/blog/my-new-post.md')).toBe(
      '---\ntitle: My New Post\ntags:\n  - x\n  - z\n---\nWords.\n',
    );
  });

  it('is a conflict where the path is a file’s by publish, and where two drafts of one publish would make the same path', async () => {
    const taken = await plan({
      site: { 'src/content/blog/my-new-post.md': 'someone else’s\n' },
      drafts: [draft({ kind: 'create', fields: { title: 'My New Post' } })],
    });
    expect(taken.conflicts).toEqual([
      { kind: 'path-taken', draftId: expect.any(String), path: 'src/content/blog/my-new-post.md' },
    ]);
    expect(taken.changes).toEqual([]);
    const twice = await plan({
      drafts: [
        draft({ kind: 'create', fields: { title: 'Same' } }),
        draft({ kind: 'create', fields: { title: 'Same' } }),
      ],
    });
    expect(twice.changes).toHaveLength(1);
    expect(twice.conflicts).toHaveLength(1);
  });

  it('is a problem where there is no title to name it by', async () => {
    const result = await plan({ drafts: [draft({ kind: 'create', fields: {} })] });
    expect(result.changes).toEqual([]);
    expect(result.problems).toHaveLength(1);
  });

  it('puts its path under the date a template asks for', async () => {
    const result = await plan({
      drafts: [draft({ kind: 'create', collection: 'dated', fields: { title: 'Hello' } })],
    });
    expect(result.files[0]?.path).toBe('src/content/dated/2026/hello.md');
  });
});

describe('a rename', () => {
  it('removes the old path and adds the new one, in one change set, with the file’s bytes', async () => {
    const result = await plan({
      site: { [POST_PATH]: POST },
      drafts: [
        draft({
          kind: 'move',
          path: POST_PATH,
          newPath: 'src/content/blog/renamed.md',
          baseSha: baseOf(POST),
          fields: { title: 'First post', tags: ['a'], custom: 'kept' },
          body: '\nHello world.\n\nSecond paragraph.\n',
        }),
      ],
    });
    expect(result.changes.map((change) => [change.path, 'remove' in change])).toEqual([
      [POST_PATH, true],
      ['src/content/blog/renamed.md', false],
    ]);
    expect(text(result, 'src/content/blog/renamed.md')).toBe(POST);
  });

  it('is a conflict where the new path is taken', async () => {
    const result = await plan({
      site: { [POST_PATH]: POST, 'src/content/blog/renamed.md': 'there\n' },
      drafts: [
        draft({
          kind: 'move',
          path: POST_PATH,
          newPath: 'src/content/blog/renamed.md',
          baseSha: baseOf(POST),
        }),
      ],
    });
    expect(result.conflicts).toEqual([
      { kind: 'path-taken', draftId: expect.any(String), path: 'src/content/blog/renamed.md' },
    ]);
    expect(result.changes).toEqual([]);
  });

  it('writes a relative reference again from the new folder, and leaves one that is not the library’s', async () => {
    const result = await plan({
      site: { [POST_PATH]: POST, 'src/assets/a.png': png('a') },
      drafts: [
        draft({
          kind: 'move',
          path: POST_PATH,
          newPath: 'src/content/blog/2026/renamed.md',
          baseSha: baseOf(POST),
          fields: { title: 'First post', tags: ['a'], custom: 'kept', cover: '../../assets/a.png' },
          body: '\n![a](../../assets/a.png) and ![b](./other.png) and ![c](https://example.com/c.png)\n',
        }),
      ],
    });
    expect(text(result, 'src/content/blog/2026/renamed.md')).toContain(
      'cover: ../../../assets/a.png',
    );
    expect(text(result, 'src/content/blog/2026/renamed.md')).toContain(
      '![a](../../../assets/a.png) and ![b](./other.png) and ![c](https://example.com/c.png)',
    );
  });
});

describe('a deletion', () => {
  it('removes the path, and the media the person chose to remove with it, and only library files that the site has', async () => {
    const result = await plan({
      site: {
        [POST_PATH]: POST,
        'src/assets/a.png': png('a'),
        'src/other/b.png': png('b'),
        'README.md': 'x',
      },
      drafts: [draft({ kind: 'delete', path: POST_PATH, baseSha: baseOf(POST) })],
      more: {
        removeMedia: ['src/assets/a.png', 'src/other/b.png', 'README.md', 'src/assets/missing.png'],
      },
    });
    expect(result.changes).toEqual([
      { path: POST_PATH, remove: true },
      { path: 'src/assets/a.png', remove: true },
    ]);
  });

  it('is a conflict where the file changed or went, never deleted over', async () => {
    const changed = await plan({
      site: { [POST_PATH]: `${POST}x` },
      drafts: [draft({ kind: 'delete', path: POST_PATH, baseSha: baseOf(POST) })],
    });
    expect(changed.conflicts[0]?.kind).toBe('changed');
    const gone = await plan({
      drafts: [draft({ kind: 'delete', path: POST_PATH, baseSha: baseOf(POST) })],
    });
    expect(gone.conflicts[0]?.kind).toBe('deleted');
    expect(gone.changes).toEqual([]);
  });
});

describe('the library’s files', () => {
  const entry = (extra: Partial<Draft> = {}) =>
    draft({
      kind: 'create',
      fields: { title: 'With pictures', cover: '../../assets/blog/cover.png' },
      body: 'Text ![one](../../assets/blog/one.png) and ![two](../../assets/blog/two.png)\n',
      ...extra,
    });
  const MEDIA = {
    'src/assets/blog/cover.png': png('cover'),
    'src/assets/blog/one.png': png('one'),
    'src/assets/blog/two.png': png('two'),
  };

  it('are brought to the site by their blob in the same change set: a post with three images is four files, none sent again', async () => {
    const result = await plan({ media: MEDIA, drafts: [entry()] });
    expect(result.problems).toEqual([]);
    expect(result.changes.map((change) => change.path)).toEqual([
      'src/content/blog/with-pictures.md',
      'src/assets/blog/cover.png',
      'src/assets/blog/one.png',
      'src/assets/blog/two.png',
    ]);
    const blobs = result.changes.filter((change) => 'blob' in change) as { blob: string }[];
    expect(blobs.map((change) => change.blob)).toEqual(
      Object.values(MEDIA).map((bytes) => blobSha(bytes)),
    );
    expect(result.files.filter((file) => file.action === 'media')).toHaveLength(3);
  });

  it('are not brought again where the site has the same file', async () => {
    const result = await plan({ site: MEDIA, media: MEDIA, drafts: [entry()] });
    expect(result.changes.map((change) => change.path)).toEqual([
      'src/content/blog/with-pictures.md',
    ]);
  });

  it('are a conflict where the site holds another file at the path, until the person chooses', async () => {
    const site = { 'src/assets/blog/cover.png': png('the site’s') };
    const conflicts: DraftConflict[] = [
      { kind: 'media-differs', path: 'src/assets/blog/cover.png' },
    ];
    const open = await plan({ site, media: MEDIA, drafts: [entry()] });
    expect(open.conflicts).toEqual(conflicts);
    const kept = await plan({
      site,
      media: MEDIA,
      drafts: [entry()],
      more: { mediaChoices: { 'src/assets/blog/cover.png': 'keep-site' } },
    });
    expect(kept.conflicts).toEqual([]);
    expect(kept.changes.map((change) => change.path)).not.toContain('src/assets/blog/cover.png');
    const replaced = await plan({
      site,
      media: MEDIA,
      drafts: [entry()],
      more: { mediaChoices: { 'src/assets/blog/cover.png': 'replace' } },
    });
    expect(replaced.conflicts).toEqual([]);
    expect(replaced.changes.map((change) => change.path)).toContain('src/assets/blog/cover.png');
  });

  it('fail validation where a path is on neither branch', async () => {
    const result = await plan({
      media: { 'src/assets/blog/cover.png': png('cover') },
      drafts: [entry()],
    });
    expect(result.changes).toEqual([]);
    expect(result.problems[0]?.messages[0]).toMatch(/not in the repository or the library/);
    const field = await plan({
      drafts: [draft({ kind: 'create', fields: { title: 'T', cover: '../../assets/none.png' } })],
    });
    expect(field.problems).toHaveLength(1);
  });

  it('are written again from the entry’s final path when it ends up in another folder', async () => {
    const result = await plan({
      media: { 'src/assets/a.png': png('a') },
      drafts: [
        draft({
          kind: 'create',
          collection: 'dated',
          fields: { title: 'Dated' },
          // From the place a new entry's references are written from: its collection's folder.
          body: '![a](../../assets/a.png)\n',
        }),
      ],
    });
    // Its final path is src/content/dated/2026/dated.md, one folder deeper.
    expect(text(result, 'src/content/dated/2026/dated.md')).toContain(
      '![a](../../../assets/a.png)',
    );
    expect(result.changes.map((change) => change.path)).toContain('src/assets/a.png');
  });

  it('are not touched when the tree was not listed whole and a path is not found', async () => {
    const result = await plan({
      drafts: [draft({ kind: 'create', fields: { title: 'T', cover: '../none.png' } })],
      more: { complete: false },
    });
    expect(result.problems).toEqual([]);
  });
});

describe('several drafts at once', () => {
  it('make one change set, in the drafts’ order, each with its title', async () => {
    const other = 'src/content/blog/other.md';
    const result = await plan({
      site: { [POST_PATH]: POST, [other]: '---\ntitle: Other\n---\nBody\n' },
      drafts: [
        draft({
          kind: 'edit',
          path: POST_PATH,
          baseSha: baseOf(POST),
          fields: { title: 'One', tags: ['a'], custom: 'kept' },
          body: '\nHello world.\n\nSecond paragraph.\n',
        }),
        draft({
          kind: 'delete',
          path: other,
          baseSha: baseOf('---\ntitle: Other\n---\nBody\n'),
          fields: { title: 'Other' },
        }),
        draft({ kind: 'create', fields: { title: 'Three' } }),
      ],
    });
    expect(result.titles).toEqual(['One', 'Other', 'Three']);
    expect(result.changes.map((change) => change.path)).toEqual([
      POST_PATH,
      other,
      'src/content/blog/three.md',
    ]);
  });

  it('write a path once: a draft that would write another’s path is a conflict', async () => {
    const result = await plan({
      site: { [POST_PATH]: POST },
      drafts: [
        draft({
          kind: 'edit',
          path: POST_PATH,
          baseSha: baseOf(POST),
          fields: { title: 'One', tags: ['a'], custom: 'kept' },
        }),
        draft({ kind: 'delete', path: POST_PATH, baseSha: baseOf(POST) }),
      ],
    });
    expect(result.conflicts.map((conflict) => conflict.kind)).toEqual(['path-taken']);
  });
});
