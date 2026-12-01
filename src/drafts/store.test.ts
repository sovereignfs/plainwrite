import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import { makeStore, testTarget } from '../db/test-support';
import { rowsOf, team } from '../tokens/test-support';
import {
  discardDraft,
  getDraft,
  saveDraft,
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
});
