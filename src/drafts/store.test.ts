import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import { makeStore, testTarget } from '../db/test-support';
import { rowsOf, team } from '../tokens/test-support';
import {
  countDrafts,
  deletePublished,
  discardDraft,
  draftsByIds,
  getDraft,
  listDrafts,
  planDraft,
  rebaseDraft,
  saveDraft,
  setReady,
  startDraft,
  type Draft,
  type DraftStart,
} from './store';

const { leg } = testTarget();

/** A draft that must start: the test fails here, and not later, if it does not. */
async function begin(...args: Parameters<typeof startDraft>): Promise<Draft> {
  const draft = await startDraft(...args);
  if (!draft) throw new Error('the draft did not start');
  return draft;
}

const EDIT: DraftStart = {
  collection: 'blog',
  path: 'first-post.md',
  kind: 'edit',
  baseSha: 'a'.repeat(40),
  fields: { title: 'Hello', tags: ['a'] },
  body: 'Some text.\n',
  format: 'md',
};

describe(`drafts (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  beforeAll(async () => {
    store = await makeStore();
    database = store.database;
  });
  afterAll(() => store.close());

  it('starts a draft that records its base blob, version 1, and who made it', async () => {
    const { contributor, projectId } = await team(database);
    const draft = await begin(database, contributor.id, projectId, EDIT, 1000);
    expect(draft).toMatchObject({
      projectId,
      collection: 'blog',
      path: 'first-post.md',
      kind: 'edit',
      baseSha: 'a'.repeat(40),
      fields: { title: 'Hello', tags: ['a'] },
      body: 'Some text.\n',
      format: 'md',
      ready: false,
      version: 1,
      createdBy: contributor.id,
      updatedBy: contributor.id,
      createdAt: 1000,
      updatedAt: 1000,
    });
  });

  it('keeps one draft per entry: starting it again gives back the one there is, unchanged', async () => {
    const { owner, editor, projectId } = await team(database);
    const first = await startDraft(database, owner.id, projectId, EDIT, 1000);
    const again = await startDraft(
      database,
      editor.id,
      projectId,
      { ...EDIT, fields: { title: 'Other' } },
      2000,
    );
    expect(again).toEqual(first);
    expect(await rowsOf(database, 'draft', projectId)).toHaveLength(1);
  });

  it('lets two new entries of one collection each have a draft', async () => {
    const { owner, projectId } = await team(database);
    const fresh: DraftStart = { ...EDIT, path: null, kind: 'create', baseSha: null };
    const one = await startDraft(database, owner.id, projectId, fresh);
    const two = await startDraft(database, owner.id, projectId, fresh);
    expect(one?.id).toBeDefined();
    expect(two?.id).not.toBe(one?.id);
    expect(await rowsOf(database, 'draft', projectId)).toHaveLength(2);
  });

  it('saves on the version it was given, and counts the save', async () => {
    const { owner, editor, projectId } = await team(database);
    const draft = await begin(database, owner.id, projectId, EDIT, 1000);
    const saved = await saveDraft(
      database,
      editor.id,
      projectId,
      draft.id,
      { version: 1, fields: { title: 'Changed' }, body: 'New.\n' },
      2000,
    );
    expect(saved).toMatchObject({
      status: 'saved',
      draft: {
        version: 2,
        fields: { title: 'Changed' },
        body: 'New.\n',
        updatedBy: editor.id,
        updatedAt: 2000,
        createdBy: owner.id,
        baseSha: 'a'.repeat(40),
      },
    });
  });

  it('refuses a save made on an older version, and gives back the newer one, so neither person loses text', async () => {
    const { owner, editor, projectId } = await team(database);
    const draft = await begin(database, owner.id, projectId, EDIT);
    const first = await saveDraft(database, owner.id, projectId, draft.id, {
      version: 1,
      fields: { title: 'Owner’s' },
      body: 'Owner’s text.\n',
    });
    const second = await saveDraft(database, editor.id, projectId, draft.id, {
      version: 1,
      fields: { title: 'Editor’s' },
      body: 'Editor’s text.\n',
    });
    expect(first.status).toBe('saved');
    expect(second).toMatchObject({
      status: 'stale',
      draft: { version: 2, fields: { title: 'Owner’s' }, body: 'Owner’s text.\n' },
    });
  });

  it('is not found for someone outside the project, and a stranger changes nothing', async () => {
    const { owner, stranger, projectId } = await team(database);
    const draft = await begin(database, owner.id, projectId, EDIT);
    expect(await getDraft(database, stranger.id, projectId, draft.id)).toBeUndefined();
    expect(await startDraft(database, stranger.id, projectId, { ...EDIT, path: 'x.md' })).toBe(
      undefined,
    );
    expect(
      await saveDraft(database, stranger.id, projectId, draft.id, {
        version: 1,
        fields: {},
        body: null,
      }),
    ).toEqual({ status: 'not-found' });
    expect(await discardDraft(database, stranger.id, projectId, draft.id)).toBe(false);
    const rows = await rowsOf(database, 'draft', projectId);
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]?.version)).toBe(1);
  });

  it('is not found through another project’s id', async () => {
    const mine = await team(database);
    const theirs = await team(database);
    const draft = await begin(database, mine.owner.id, mine.projectId, EDIT);
    expect(await getDraft(database, theirs.owner.id, theirs.projectId, draft.id)).toBeUndefined();
    expect(await discardDraft(database, theirs.owner.id, theirs.projectId, draft.id)).toBe(false);
  });

  it('is discarded by whoever began it, leaving no row', async () => {
    const { contributor, projectId } = await team(database);
    const draft = await begin(database, contributor.id, projectId, EDIT);
    expect(await discardDraft(database, contributor.id, projectId, draft.id)).toBe(true);
    expect(await rowsOf(database, 'draft', projectId)).toHaveLength(0);
    expect(await discardDraft(database, contributor.id, projectId, draft.id)).toBe(false);
  });

  it('is discarded by an editor whoever began it, but not by another contributor', async () => {
    const { owner, editor, contributor, projectId } = await team(database);
    const draft = await begin(database, owner.id, projectId, EDIT);
    expect(await discardDraft(database, contributor.id, projectId, draft.id)).toBe(false);
    expect(await rowsOf(database, 'draft', projectId)).toHaveLength(1);
    expect(await discardDraft(database, editor.id, projectId, draft.id)).toBe(true);
    expect(await rowsOf(database, 'draft', projectId)).toHaveLength(0);
  });

  describe('listing, planning, marking ready and rebasing', () => {
    it('lists a project’s drafts to its members with those marked ready first, and to no one else', async () => {
      const { owner, contributor, stranger, projectId } = await team(database);
      const older = await begin(database, owner.id, projectId, EDIT, 1000);
      const newer = await begin(database, owner.id, projectId, { ...EDIT, path: 'b.md' }, 3000);
      const ready = await begin(database, owner.id, projectId, { ...EDIT, path: 'c.md' }, 2000);
      expect(await setReady(database, contributor.id, projectId, ready.id, true)).toBe(true);
      expect((await listDrafts(database, contributor.id, projectId)).map((d) => d.id)).toEqual([
        ready.id,
        newer.id,
        older.id,
      ]);
      expect(await listDrafts(database, stranger.id, projectId)).toEqual([]);
      expect(await countDrafts(database, projectId)).toBe(3);
    });

    it('marks ready without a new version, and any edit clears the mark', async () => {
      const { owner, contributor, projectId } = await team(database);
      const draft = await begin(database, contributor.id, projectId, EDIT);
      expect(await setReady(database, contributor.id, projectId, draft.id, true)).toBe(true);
      expect(await getDraft(database, owner.id, projectId, draft.id)).toMatchObject({
        ready: true,
        version: 1,
      });
      // Asking again for what is so changes nothing.
      expect(await setReady(database, contributor.id, projectId, draft.id, true)).toBe(false);
      await saveDraft(database, owner.id, projectId, draft.id, {
        version: 1,
        fields: {},
        body: 'x',
      });
      expect(await getDraft(database, owner.id, projectId, draft.id)).toMatchObject({
        ready: false,
        version: 2,
      });
    });

    it('does not mark ready for a stranger', async () => {
      const { owner, stranger, projectId } = await team(database);
      const draft = await begin(database, owner.id, projectId, EDIT);
      expect(await setReady(database, stranger.id, projectId, draft.id, true)).toBe(false);
      expect(await getDraft(database, owner.id, projectId, draft.id)).toMatchObject({
        ready: false,
      });
    });

    it('plans a move or a deletion on the version it was made on, and refuses a stale plan', async () => {
      const { owner, editor, projectId } = await team(database);
      const draft = await begin(database, owner.id, projectId, EDIT);
      const moved = await planDraft(database, editor.id, projectId, draft.id, {
        version: 1,
        kind: 'move',
        newPath: 'renamed.md',
      });
      expect(moved).toMatchObject({
        status: 'saved',
        draft: { kind: 'move', newPath: 'renamed.md', version: 2 },
      });
      const stale = await planDraft(database, owner.id, projectId, draft.id, {
        version: 1,
        kind: 'delete',
        newPath: null,
      });
      expect(stale).toMatchObject({
        status: 'stale',
        draft: { kind: 'move', newPath: 'renamed.md' },
      });
      const deleted = await planDraft(database, owner.id, projectId, draft.id, {
        version: 2,
        kind: 'delete',
        newPath: 'ignored.md',
      });
      expect(deleted).toMatchObject({
        status: 'saved',
        draft: { kind: 'delete', newPath: null, version: 3 },
      });
    });

    it('never plans a new entry’s draft as a move or a deletion', async () => {
      const { owner, projectId } = await team(database);
      const fresh = await begin(database, owner.id, projectId, {
        ...EDIT,
        path: null,
        kind: 'create',
        baseSha: null,
      });
      const planned = await planDraft(database, owner.id, projectId, fresh.id, {
        version: 1,
        kind: 'delete',
        newPath: null,
      });
      expect(planned).toMatchObject({ status: 'stale', draft: { kind: 'create', version: 1 } });
    });

    it('does not plan for a stranger', async () => {
      const { owner, stranger, projectId } = await team(database);
      const draft = await begin(database, owner.id, projectId, EDIT);
      expect(
        await planDraft(database, stranger.id, projectId, draft.id, {
          version: 1,
          kind: 'delete',
          newPath: null,
        }),
      ).toEqual({ status: 'not-found' });
    });

    it('rebases for an editor only: the new base and the chosen values, on the version shown', async () => {
      const { owner, editor, contributor, projectId } = await team(database);
      const draft = await begin(database, owner.id, projectId, EDIT);
      const rebase = {
        version: 1,
        baseSha: 'b'.repeat(40),
        kind: 'edit' as const,
        newPath: null,
        fields: { title: 'Chosen' },
        body: 'Merged.\n',
      };
      expect(
        await rebaseDraft(database, contributor.id, projectId, draft.id, rebase),
      ).toMatchObject({
        status: 'stale',
        draft: { baseSha: 'a'.repeat(40), version: 1 },
      });
      expect(await rebaseDraft(database, editor.id, projectId, draft.id, rebase)).toMatchObject({
        status: 'saved',
        draft: {
          baseSha: 'b'.repeat(40),
          fields: { title: 'Chosen' },
          body: 'Merged.\n',
          version: 2,
        },
      });
      expect(await rebaseDraft(database, editor.id, projectId, draft.id, rebase)).toMatchObject({
        status: 'stale',
        draft: { version: 2 },
      });
    });

    it('finds drafts by id within the project only, and deletes only those it is told of', async () => {
      const mine = await team(database);
      const theirs = await team(database);
      const one = await begin(database, mine.owner.id, mine.projectId, EDIT);
      const two = await begin(database, mine.owner.id, mine.projectId, { ...EDIT, path: 'b.md' });
      const other = await begin(database, theirs.owner.id, theirs.projectId, EDIT);
      expect(
        (await draftsByIds(database, mine.owner.id, mine.projectId, [one.id, other.id])).map(
          (d) => d.id,
        ),
      ).toEqual([one.id]);
      expect(await draftsByIds(database, mine.stranger.id, mine.projectId, [one.id])).toEqual([]);
      expect(await deletePublished(database, mine.projectId, [one.id, other.id])).toBe(1);
      expect((await listDrafts(database, mine.owner.id, mine.projectId)).map((d) => d.id)).toEqual([
        two.id,
      ]);
      expect(await getDraft(database, theirs.owner.id, theirs.projectId, other.id)).toBeDefined();
    });
  });
});
