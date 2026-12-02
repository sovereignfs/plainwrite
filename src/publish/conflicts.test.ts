import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { makeStore, testTarget } from '../db/test-support';
import { beginEdit, beginNew, type DraftLimits, saveEdits } from '../drafts/service';
import { getDraft, listDrafts } from '../drafts/store';
import { NOT_FOUND } from '../projects/projects';
import type { Changes, FakeRepository } from '../testing/github/repository';
import type { FakeGitHub } from '../testing/github/server';
import { connect } from '../tokens/service';
import { setSharing } from '../tokens/sharing';
import { depsFor, startGitHub, team, testRing, TOKENS } from '../tokens/test-support';
import { resolveConflict, viewConflict } from './conflicts';
import { publish } from './service';

const { leg } = testTarget();
const APP = 'https://write.example.org';
const DRAFTS: DraftLimits = { bodyBytes: 1_000_000, projectDrafts: 100 };
const LIMITS = { publishFiles: 100 };
/** What a draft may be, as the instance says it is: a resolution is held to it as a save is. */
const BODY_LIMIT = { bodyBytes: 64 * 1024 };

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
        { name: 'summary', type: 'text' },
      ],
    },
  ],
});
const PATH = 'src/content/blog/post.md';
const BASE =
  '---\ntitle: Post\nsummary: Base summary\n---\nIntro with a typo teh.\n\nMiddle.\n\nEnd.\n';

describe(`a draft whose file changed elsewhere (${leg}), journey 4`, () => {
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
      name: `conflicts-${made}`,
      collaborators: ['ben'],
      files: { 'plainwrite.json': MODEL, [PATH]: BASE, ...extra },
    });
    const t = await team(database);
    const connected = await connect(deps(), t.owner.id, t.projectId, {
      repository: `asha/${repo.name}`,
      branch: '',
      token: TOKENS.owner,
    });
    if (!connected.ok) throw new Error(connected.error);
    await setSharing(database, t.owner.id, t.projectId, true);
    /** A draft of the post by a contributor, with these values saved. */
    const draft = async (fields: Record<string, unknown>, body: string) => {
      const begun = await beginEdit(deps(), DRAFTS, t.contributor.id, t.projectId, {
        collection: 'blog',
        path: PATH,
      });
      if (!begun.ok) throw new Error(begun.error);
      const saved = await saveEdits(deps(), DRAFTS, t.contributor.id, t.projectId, begun.draft.id, {
        version: 1,
        fields: { ...begun.draft.fields, ...fields },
        body,
      });
      if (!saved.ok) throw new Error(saved.error);
      return saved.draft;
    };
    return { ...t, repo, draft };
  }

  it('is shown field by field and as a merged body, then settled and published: the typo fix and Ben’s paragraph are both kept', async () => {
    const s = await site();
    // Ben adds a paragraph at the end; meanwhile Asha fixes the typo on GitHub.
    const mine = await s.draft({}, `${BASE.split('---\n')[2]}\nBen’s paragraph.\n`);
    s.repo.commit({ [PATH]: BASE.replace('teh', 'the') });
    const view = await viewConflict(deps(), s.editor.id, s.projectId, mine.id);
    if (view.status !== 'changed') throw new Error(view.status);
    expect(view.comparison.fields).toEqual([]);
    expect(view.comparison.body.state).toBe('merged');
    const settled = await resolveConflict(
      deps(),
      s.editor.id,
      s.projectId,
      mine.id,
      {
        version: mine.version,
      },
      BODY_LIMIT,
    );
    expect(settled.ok).toBe(true);
    const moved = await getDraft(database, s.owner.id, s.projectId, mine.id);
    expect(moved?.baseSha).toBe(s.repo.files('main').get(PATH)?.sha);
    expect(moved?.version).toBe(mine.version + 1);
    const result = await publish(deps(), LIMITS, s.editor, s.projectId, APP, {
      draftIds: [mine.id],
    });
    if (result.status !== 'published') throw new Error(JSON.stringify(result));
    expect(s.repo.read(PATH)?.toString()).toBe(`${BASE.replace('teh', 'the')}\nBen’s paragraph.\n`);
  });

  it('asks the person to choose a field both changed, and for each stretch of the body that clashes, and moves the draft only when all are chosen', async () => {
    const s = await site();
    const mine = await s.draft(
      { summary: 'Ben’s summary' },
      BASE.split('---\n')[2].replace('Middle.', 'Ben’s middle.'),
    );
    s.repo.commit({
      [PATH]: BASE.replace('Base summary', 'Asha’s summary').replace('Middle.', 'Asha’s middle.'),
    });
    const view = await viewConflict(deps(), s.owner.id, s.projectId, mine.id);
    if (view.status !== 'changed') throw new Error(view.status);
    expect(view.comparison.fields).toEqual([
      {
        name: 'summary',
        state: 'conflict',
        base: 'Base summary',
        draft: 'Ben’s summary',
        theirs: 'Asha’s summary',
      },
    ]);
    expect(view.comparison.body.state).toBe('conflict');

    const open = await resolveConflict(
      deps(),
      s.owner.id,
      s.projectId,
      mine.id,
      {
        version: mine.version,
      },
      BODY_LIMIT,
    );
    expect(open).toMatchObject({ ok: false, openFields: ['summary'], openBody: 1 });
    expect(await getDraft(database, s.owner.id, s.projectId, mine.id)).toMatchObject({
      version: mine.version,
      baseSha: mine.baseSha,
    });
    const half = await resolveConflict(
      deps(),
      s.owner.id,
      s.projectId,
      mine.id,
      {
        version: mine.version,
        choices: { fields: { summary: 'theirs' } },
      },
      BODY_LIMIT,
    );
    expect(half).toMatchObject({ ok: false, openBody: 1, openFields: [] });

    const done = await resolveConflict(
      deps(),
      s.owner.id,
      s.projectId,
      mine.id,
      {
        version: mine.version,
        choices: { fields: { summary: 'theirs' }, body: ['ours'] },
      },
      BODY_LIMIT,
    );
    expect(done.ok).toBe(true);
    const result = await publish(deps(), LIMITS, s.owner, s.projectId, APP, {
      draftIds: [mine.id],
    });
    if (result.status !== 'published') throw new Error(JSON.stringify(result));
    const text = s.repo.read(PATH)?.toString() ?? '';
    expect(text).toContain('summary: Asha’s summary');
    expect(text).toContain('Ben’s middle.');
    expect(text).not.toContain('Asha’s middle.');
  });

  it('holds what is chosen to a draft’s limits, as a save is, and changes nothing where it is over', async () => {
    const s = await site();
    const mine = await s.draft({ summary: 'Mine' }, 'x\n');
    s.repo.commit({ [PATH]: BASE.replace('Base summary', 'Theirs') });
    const over = await resolveConflict(
      deps(),
      s.owner.id,
      s.projectId,
      mine.id,
      {
        version: mine.version,
        choices: { fields: { summary: 'draft' }, body: { text: 'y'.repeat(5000) } },
      },
      { bodyBytes: 1000 },
    );
    expect(over).toEqual({ ok: false, error: 'What is chosen is larger than a draft may be.' });
    expect((await getDraft(database, s.owner.id, s.projectId, mine.id))?.baseSha).toBe(
      mine.baseSha,
    );
    const fits = await resolveConflict(
      deps(),
      s.owner.id,
      s.projectId,
      mine.id,
      {
        version: mine.version,
        choices: { fields: { summary: 'draft' }, body: { text: 'fine\n' } },
      },
      BODY_LIMIT,
    );
    expect(fits.ok).toBe(true);
  });

  it('refuses to settle on a draft that changed while the person was choosing', async () => {
    const s = await site();
    const mine = await s.draft({ summary: 'Mine' }, 'x\n');
    s.repo.commit({ [PATH]: BASE.replace('Base summary', 'Theirs') });
    await saveEdits(deps(), DRAFTS, s.owner.id, s.projectId, mine.id, {
      version: mine.version,
      fields: { ...mine.fields, summary: 'Newer' },
      body: 'x\n',
    });
    const result = await resolveConflict(
      deps(),
      s.owner.id,
      s.projectId,
      mine.id,
      {
        version: mine.version,
        choices: { fields: { summary: 'draft' }, body: { text: 'x\n' } },
      },
      BODY_LIMIT,
    );
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('changed while') });
    expect((await getDraft(database, s.owner.id, s.projectId, mine.id))?.fields).toMatchObject({
      summary: 'Newer',
    });
  });

  it('offers to keep or discard a draft whose file was deleted, and keeping writes the file again', async () => {
    const s = await site({ 'src/content/blog/other.md': '---\ntitle: Other\n---\nBody\n' });
    const mine = await s.draft({ title: 'Kept anyway' }, 'My text\n');
    s.repo.commit({ [PATH]: null });
    const view = await viewConflict(deps(), s.owner.id, s.projectId, mine.id);
    expect(view).toMatchObject({ status: 'deleted', path: PATH });
    expect(
      (
        await resolveConflict(
          deps(),
          s.owner.id,
          s.projectId,
          mine.id,
          { version: mine.version },
          BODY_LIMIT,
        )
      ).ok,
    ).toBe(false);
    const kept = await resolveConflict(
      deps(),
      s.owner.id,
      s.projectId,
      mine.id,
      {
        version: mine.version,
        deleted: 'keep',
      },
      BODY_LIMIT,
    );
    expect(kept.ok).toBe(true);
    const result = await publish(deps(), LIMITS, s.owner, s.projectId, APP, {
      draftIds: [mine.id],
    });
    if (result.status !== 'published') throw new Error(JSON.stringify(result));
    expect(s.repo.read(PATH)?.toString()).toBe(
      '---\ntitle: Kept anyway\nsummary: Base summary\n---\nMy text\n',
    );
  });

  it('discards a draft whose file was deleted, when the person chooses to', async () => {
    const s = await site();
    const mine = await s.draft({ title: 'Gone' }, 'x\n');
    s.repo.commit({ [PATH]: null });
    expect(
      await resolveConflict(
        deps(),
        s.owner.id,
        s.projectId,
        mine.id,
        {
          version: mine.version,
          deleted: 'discard',
        },
        BODY_LIMIT,
      ),
    ).toEqual({ ok: true });
    expect(await listDrafts(database, s.owner.id, s.projectId)).toEqual([]);
  });

  it('asks for another path where a new entry’s is taken, and refuses one that is not the collection’s', async () => {
    const s = await site();
    const begun = await beginNew(deps(), DRAFTS, s.owner.id, s.projectId, { collection: 'blog' });
    if (!begun.ok) throw new Error(begun.error);
    const saved = await saveEdits(deps(), DRAFTS, s.owner.id, s.projectId, begun.draft.id, {
      version: 1,
      fields: { title: 'Post' },
      body: 'Mine\n',
    });
    if (!saved.ok) throw new Error(saved.error);
    const view = await viewConflict(deps(), s.owner.id, s.projectId, saved.draft.id);
    expect(view).toMatchObject({ status: 'path-taken', path: PATH });
    const bad = await resolveConflict(
      deps(),
      s.owner.id,
      s.projectId,
      saved.draft.id,
      {
        version: 2,
        path: 'README.md',
      },
      BODY_LIMIT,
    );
    expect(bad.ok).toBe(false);
    const other = await resolveConflict(
      deps(),
      s.owner.id,
      s.projectId,
      saved.draft.id,
      {
        version: 2,
        path: 'src/content/blog/post-two.md',
      },
      BODY_LIMIT,
    );
    expect(other.ok).toBe(true);
    const result = await publish(deps(), LIMITS, s.owner, s.projectId, APP, {
      draftIds: [saved.draft.id],
    });
    expect(result.status).toBe('published');
    expect(s.repo.read(PATH)?.toString()).toBe(BASE);
    expect(s.repo.read('src/content/blog/post-two.md')?.toString()).toContain('Mine');
  });

  it('has nothing to settle where the file is as the draft began, and nothing is changed', async () => {
    const s = await site();
    const mine = await s.draft({ summary: 'Mine' }, 'x\n');
    expect(await viewConflict(deps(), s.owner.id, s.projectId, mine.id)).toEqual({
      status: 'none',
    });
    const result = await resolveConflict(
      deps(),
      s.owner.id,
      s.projectId,
      mine.id,
      {
        version: mine.version,
      },
      BODY_LIMIT,
    );
    expect(result.ok).toBe(false);
    expect((await getDraft(database, s.owner.id, s.projectId, mine.id))?.version).toBe(
      mine.version,
    );
  });

  it('is for editors and owners: a contributor and a stranger are told nothing', async () => {
    const s = await site();
    const mine = await s.draft({ summary: 'Mine' }, 'x\n');
    s.repo.commit({ [PATH]: BASE.replace('Base summary', 'Theirs') });
    for (const who of [s.contributor, s.stranger]) {
      expect(await viewConflict(deps(), who.id, s.projectId, mine.id)).toEqual({
        status: 'not-found',
      });
      expect(
        await resolveConflict(
          deps(),
          who.id,
          s.projectId,
          mine.id,
          {
            version: mine.version,
            choices: { fields: { summary: 'theirs' }, body: { text: 'x' } },
          },
          BODY_LIMIT,
        ),
      ).toEqual({ ok: false, error: NOT_FOUND });
    }
    expect((await getDraft(database, s.owner.id, s.projectId, mine.id))?.baseSha).toBe(
      mine.baseSha,
    );
  });
});
