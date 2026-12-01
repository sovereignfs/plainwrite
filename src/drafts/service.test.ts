import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { makeStore, testTarget } from '../db/test-support';
import { NOT_FOUND } from '../projects/projects';
import type { Changes, FakeRepository } from '../testing/github/repository';
import type { FakeGitHub } from '../testing/github/server';
import { connect } from '../tokens/service';
import { depsFor, rowsOf, startGitHub, team, testRing, TOKENS } from '../tokens/test-support';
import {
  beginEdit,
  beginNew,
  type DraftLimits,
  planDeletion,
  planRename,
  saveEdits,
} from './service';
import { discardDraft, getDraft } from './store';

const { leg } = testTarget();
const LIMITS: DraftLimits = { bodyBytes: 1024, projectDrafts: 5 };

const MODEL = JSON.stringify({
  version: 1,
  engine: 'astro',
  media: { folder: 'src/assets' },
  collections: [
    {
      name: 'blog',
      folder: 'src/content/blog',
      create: { format: 'md', filename: '{slug}' },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'draft', type: 'boolean', default: false },
        { name: 'tags', type: 'list', of: 'text', default: ['new'] },
      ],
    },
    {
      name: 'notes',
      folder: 'src/content/notes',
      create: { format: 'mdx', filename: '{slug}' },
      fields: [{ name: 'title', type: 'text' }],
    },
  ],
});
const POST = '---\ntitle: First post\ntags:\n  - a\ncustom: kept\n---\n\nHello.\n';

describe(`starting, saving and planning drafts (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  let github: FakeGitHub;
  let ring: KeyRing;
  let made = 0;
  beforeAll(async () => {
    store = await makeStore();
    database = store.database;
    github = await startGitHub();
    ring = testRing();
  });
  afterAll(async () => {
    await github.close();
    await store.close();
  });
  const deps = () => depsFor(database, github, ring);

  async function site(extra: Changes = {}) {
    made += 1;
    const repo: FakeRepository = github.createRepository({
      owner: 'asha',
      name: `drafts-${made}`,
      collaborators: ['ben'],
      files: {
        'plainwrite.json': MODEL,
        'src/content/blog/first-post.md': POST,
        'src/content/blog/binary.md': Buffer.from([0xff, 0xfe, 0x00]),
        'src/content/blog/toml.md': '+++\ntitle = "x"\n+++\nBody\n',
        'src/content/notes/n.mdx': 'import X from "./x"\n\n<X />\n',
        'README.md': '# Notes\n',
        ...extra,
      },
    });
    const t = await team(database);
    const connected = await connect(deps(), t.owner.id, t.projectId, {
      repository: `asha/${repo.name}`,
      branch: '',
      token: TOKENS.owner,
    });
    if (!connected.ok) throw new Error(connected.error);
    const sha = (path: string) => repo.files('main').get(path)?.sha;
    return { ...t, repo, sha };
  }

  it('begins an edit from the file as it is, recording its blob, its fields with the ones nothing models, and its body', async () => {
    const s = await site();
    const begun = await beginEdit(deps(), LIMITS, s.contributor.id, s.projectId, {
      collection: 'blog',
      path: 'src/content/blog/first-post.md',
    });
    if (!begun.ok) throw new Error(begun.error);
    expect(begun.draft).toMatchObject({
      kind: 'edit',
      path: 'src/content/blog/first-post.md',
      baseSha: s.sha('src/content/blog/first-post.md'),
      fields: { title: 'First post', tags: ['a'], custom: 'kept' },
      body: '\nHello.\n',
      format: 'md',
      version: 1,
      createdBy: s.contributor.id,
    });
  });

  it('gives back the draft an entry has already, whoever asks, and makes no second', async () => {
    const s = await site();
    const input = { collection: 'blog', path: 'src/content/blog/first-post.md' };
    const one = await beginEdit(deps(), LIMITS, s.owner.id, s.projectId, input);
    const two = await beginEdit(deps(), LIMITS, s.editor.id, s.projectId, input);
    expect(one.ok && two.ok && one.draft.id === two.draft.id).toBe(true);
    expect(await rowsOf(database, 'draft', s.projectId)).toHaveLength(1);
  });

  it('knows an mdx entry as one', async () => {
    const s = await site();
    const begun = await beginEdit(deps(), LIMITS, s.owner.id, s.projectId, {
      collection: 'notes',
      path: 'src/content/notes/n.mdx',
    });
    expect(begun.ok && begun.draft.format).toBe('mdx');
  });

  it('refuses a file that is not an entry of the collection, a file that is gone, and one that cannot be read as text or fields', async () => {
    const s = await site();
    const ask = (path: string, collection = 'blog') =>
      beginEdit(deps(), LIMITS, s.owner.id, s.projectId, { collection, path });
    expect(await ask('README.md')).toEqual({ ok: false, error: NOT_FOUND });
    expect(await ask('src/content/blog/first-post.md', 'unknown')).toEqual({
      ok: false,
      error: NOT_FOUND,
    });
    expect(await ask('src/content/blog/../../../README.md')).toEqual({
      ok: false,
      error: NOT_FOUND,
    });
    expect(await ask('src/content/blog/gone.md')).toMatchObject({
      ok: false,
      error: expect.stringContaining('not on the branch'),
    });
    expect(await ask('src/content/blog/binary.md')).toMatchObject({
      ok: false,
      error: expect.stringContaining('not text'),
    });
    expect(await ask('src/content/blog/toml.md')).toMatchObject({
      ok: false,
      error: expect.stringContaining('Edit it on GitHub'),
    });
    expect(await rowsOf(database, 'draft', s.projectId)).toHaveLength(0);
  });

  it('refuses a stranger and writes nothing', async () => {
    const s = await site();
    expect(
      await beginEdit(deps(), LIMITS, s.stranger.id, s.projectId, {
        collection: 'blog',
        path: 'src/content/blog/first-post.md',
      }),
    ).toEqual({ ok: false, error: NOT_FOUND });
    expect(
      await beginNew(deps(), LIMITS, s.stranger.id, s.projectId, { collection: 'blog' }),
    ).toEqual({ ok: false, error: NOT_FOUND });
    expect(await rowsOf(database, 'draft', s.projectId)).toHaveLength(0);
  });

  it('begins a new entry with the collection’s defaults, no file and no base, and one new entry is not another’s', async () => {
    const s = await site();
    const one = await beginNew(deps(), LIMITS, s.contributor.id, s.projectId, {
      collection: 'blog',
    });
    const two = await beginNew(deps(), LIMITS, s.contributor.id, s.projectId, {
      collection: 'notes',
    });
    if (!one.ok || !two.ok) throw new Error('did not begin');
    expect(one.draft).toMatchObject({
      kind: 'create',
      path: null,
      baseSha: null,
      fields: { draft: false, tags: ['new'] },
      body: '',
      format: 'md',
    });
    expect(two.draft.format).toBe('mdx');
    expect(one.draft.id).not.toBe(two.draft.id);
  });

  it('stops at the project’s limit, and still gives an entry the draft it has', async () => {
    const s = await site();
    const limits = { ...LIMITS, projectDrafts: 2 };
    const input = { collection: 'blog', path: 'src/content/blog/first-post.md' };
    const first = await beginEdit(deps(), limits, s.owner.id, s.projectId, input);
    await beginNew(deps(), limits, s.owner.id, s.projectId, { collection: 'blog' });
    const refused = await beginNew(deps(), limits, s.owner.id, s.projectId, { collection: 'blog' });
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining('as many drafts') });
    const again = await beginEdit(deps(), limits, s.editor.id, s.projectId, input);
    expect(first.ok && again.ok && again.draft.id === first.draft.id).toBe(true);
    // An entry that has none is refused at the limit, and nothing is made.
    const other = await beginEdit(deps(), limits, s.owner.id, s.projectId, {
      collection: 'notes',
      path: 'src/content/notes/n.mdx',
    });
    expect(other.ok).toBe(false);
    expect(await rowsOf(database, 'draft', s.projectId)).toHaveLength(2);
  });

  describe('saving', () => {
    it('saves what is typed, and counts the save', async () => {
      const s = await site();
      const begun = await beginNew(deps(), LIMITS, s.owner.id, s.projectId, { collection: 'blog' });
      if (!begun.ok) throw new Error(begun.error);
      const saved = await saveEdits(deps(), LIMITS, s.editor.id, s.projectId, begun.draft.id, {
        version: 1,
        fields: { title: 'Hello' },
        body: 'Words.\n',
      });
      expect(saved).toMatchObject({
        ok: true,
        draft: { version: 2, fields: { title: 'Hello' }, body: 'Words.\n' },
      });
    });

    it('keeps both people’s text when two save at once: the second is refused and shown the first', async () => {
      const s = await site();
      const begun = await beginNew(deps(), LIMITS, s.owner.id, s.projectId, { collection: 'blog' });
      if (!begun.ok) throw new Error(begun.error);
      const save = (who: typeof s.owner, text: string) =>
        saveEdits(deps(), LIMITS, who.id, s.projectId, begun.draft.id, {
          version: 1,
          fields: { title: text },
          body: text,
        });
      const [first, second] = [await save(s.owner, 'Owner’s'), await save(s.editor, 'Editor’s')];
      expect(first.ok).toBe(true);
      expect(second).toMatchObject({
        ok: false,
        newer: { fields: { title: 'Owner’s' }, version: 2 },
      });
    });

    it('refuses a body over the limit and leaves the draft as it was', async () => {
      const s = await site();
      const begun = await beginNew(deps(), LIMITS, s.owner.id, s.projectId, { collection: 'blog' });
      if (!begun.ok) throw new Error(begun.error);
      const refused = await saveEdits(deps(), LIMITS, s.owner.id, s.projectId, begun.draft.id, {
        version: 1,
        fields: {},
        body: 'x'.repeat(2048),
      });
      expect(refused).toMatchObject({ ok: false });
      expect((await getDraft(database, s.owner.id, s.projectId, begun.draft.id))?.version).toBe(1);
    });

    it('refuses a stranger, and a draft of another project', async () => {
      const s = await site();
      const other = await site();
      const begun = await beginNew(deps(), LIMITS, s.owner.id, s.projectId, { collection: 'blog' });
      if (!begun.ok) throw new Error(begun.error);
      const save = { version: 1, fields: { title: 'Taken' }, body: 'Taken' };
      expect(
        await saveEdits(deps(), LIMITS, s.stranger.id, s.projectId, begun.draft.id, save),
      ).toEqual({ ok: false, error: NOT_FOUND });
      expect(
        await saveEdits(deps(), LIMITS, other.owner.id, other.projectId, begun.draft.id, save),
      ).toEqual({ ok: false, error: NOT_FOUND });
      expect((await getDraft(database, s.owner.id, s.projectId, begun.draft.id))?.version).toBe(1);
    });

    it('leaves no row once discarded', async () => {
      const s = await site();
      const begun = await beginNew(deps(), LIMITS, s.contributor.id, s.projectId, {
        collection: 'blog',
      });
      if (!begun.ok) throw new Error(begun.error);
      expect(await discardDraft(database, s.contributor.id, s.projectId, begun.draft.id)).toBe(
        true,
      );
      expect(await rowsOf(database, 'draft', s.projectId)).toHaveLength(0);
    });
  });

  describe('renaming and deleting', () => {
    async function edit(s: Awaited<ReturnType<typeof site>>) {
      const begun = await beginEdit(deps(), LIMITS, s.owner.id, s.projectId, {
        collection: 'blog',
        path: 'src/content/blog/first-post.md',
      });
      if (!begun.ok) throw new Error(begun.error);
      return begun.draft;
    }

    it('plans a move to another path of the collection, and takes the plan back by naming the old path', async () => {
      const s = await site();
      const draft = await edit(s);
      const moved = await planRename(deps(), s.editor.id, s.projectId, draft, {
        version: 1,
        path: 'src/content/blog/renamed.md',
      });
      expect(moved).toMatchObject({
        ok: true,
        draft: { kind: 'move', newPath: 'src/content/blog/renamed.md', version: 2 },
      });
      const back = await planRename(deps(), s.editor.id, s.projectId, draft, {
        version: 2,
        path: 'src/content/blog/first-post.md',
      });
      expect(back).toMatchObject({ ok: true, draft: { kind: 'edit', newPath: null, version: 3 } });
    });

    it('refuses a move to a path that is not one of the collection’s entries, or that may not be written', async () => {
      const s = await site();
      const draft = await edit(s);
      for (const path of [
        'README.md',
        'src/content/notes/x.md',
        'src/content/blog/x.txt',
        '.github/workflows/x.md',
        'src/content/blog/../../x.md',
      ]) {
        const result = await planRename(deps(), s.owner.id, s.projectId, draft, {
          version: 1,
          path,
        });
        expect(result.ok, path).toBe(false);
      }
      expect((await getDraft(database, s.owner.id, s.projectId, draft.id))?.kind).toBe('edit');
    });

    it('has no rename of a new entry, which is named when it is published', async () => {
      const s = await site();
      const begun = await beginNew(deps(), LIMITS, s.owner.id, s.projectId, { collection: 'blog' });
      if (!begun.ok) throw new Error(begun.error);
      expect(
        await planRename(deps(), s.owner.id, s.projectId, begun.draft, {
          version: 1,
          path: 'src/content/blog/x.md',
        }),
      ).toMatchObject({ ok: false });
    });

    it('plans a deletion and takes it back, on the version shown', async () => {
      const s = await site();
      const draft = await edit(s);
      expect(
        await planDeletion(deps(), s.contributor.id, s.projectId, draft.id, {
          version: 1,
          remove: true,
        }),
      ).toMatchObject({
        ok: true,
        draft: { kind: 'delete', version: 2 },
      });
      expect(
        await planDeletion(deps(), s.owner.id, s.projectId, draft.id, {
          version: 1,
          remove: false,
        }),
      ).toMatchObject({
        ok: false,
        newer: { kind: 'delete' },
      });
      expect(
        await planDeletion(deps(), s.owner.id, s.projectId, draft.id, {
          version: 2,
          remove: false,
        }),
      ).toMatchObject({
        ok: true,
        draft: { kind: 'edit', version: 3 },
      });
    });

    it('does not plan for a stranger', async () => {
      const s = await site();
      const draft = await edit(s);
      expect(
        await planDeletion(deps(), s.stranger.id, s.projectId, draft.id, {
          version: 1,
          remove: true,
        }),
      ).toEqual({
        ok: false,
        error: NOT_FOUND,
      });
    });
  });
});
