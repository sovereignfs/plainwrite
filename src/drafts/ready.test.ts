import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import { makeStore, testTarget } from '../db/test-support';
import { rowsOf, team } from '../tokens/test-support';
import { markReady } from './ready';
import { getDraft, saveDraft, startDraft, type DraftStart } from './store';

const { leg } = testTarget();
const EDIT: DraftStart = {
  collection: 'blog',
  path: 'a.md',
  kind: 'edit',
  baseSha: 'a'.repeat(40),
  fields: { title: 'A' },
  body: 'Text\n',
  format: 'md',
};

describe(`ready for review (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  beforeAll(async () => {
    store = await makeStore();
    database = store.database;
  });
  afterAll(() => store.close());

  const notices = async (projectId: string) =>
    (await rowsOf(database, 'notice', projectId)).map((row) => ({
      person: row.person_id,
      kind: row.kind,
    }));

  it('tells each editor, the owner included, once, and not the one who marked it', async () => {
    const t = await team(database);
    const draft = await startDraft(database, t.contributor.id, t.projectId, EDIT);
    if (!draft) throw new Error('no draft');
    expect(await markReady(database, t.contributor.id, t.projectId, draft.id, true)).toBe(true);
    const told = await notices(t.projectId);
    expect(told).toHaveLength(2);
    expect(told).toEqual(
      expect.arrayContaining([
        { person: t.owner.id, kind: 'draft-ready' },
        { person: t.editor.id, kind: 'draft-ready' },
      ]),
    );
    // A mark that is there already is no news.
    expect(await markReady(database, t.contributor.id, t.projectId, draft.id, true)).toBe(false);
    expect(await notices(t.projectId)).toHaveLength(2);
  });

  it('clears the mark with any edit, and marking it again tells them again', async () => {
    const t = await team(database);
    const draft = await startDraft(database, t.contributor.id, t.projectId, EDIT);
    if (!draft) throw new Error('no draft');
    await markReady(database, t.contributor.id, t.projectId, draft.id, true);
    await saveDraft(database, t.editor.id, t.projectId, draft.id, {
      version: 1,
      fields: {},
      body: 'More\n',
    });
    expect((await getDraft(database, t.owner.id, t.projectId, draft.id))?.ready).toBe(false);
    await markReady(database, t.contributor.id, t.projectId, draft.id, true);
    expect(await notices(t.projectId)).toHaveLength(4);
  });

  it('tells no one when the mark is taken away', async () => {
    const t = await team(database);
    const draft = await startDraft(database, t.contributor.id, t.projectId, EDIT);
    if (!draft) throw new Error('no draft');
    await markReady(database, t.contributor.id, t.projectId, draft.id, true);
    expect(await markReady(database, t.contributor.id, t.projectId, draft.id, false)).toBe(true);
    expect(await notices(t.projectId)).toHaveLength(2);
  });

  it('is nothing to a stranger: no mark, no notice', async () => {
    const t = await team(database);
    const draft = await startDraft(database, t.owner.id, t.projectId, EDIT);
    if (!draft) throw new Error('no draft');
    expect(await markReady(database, t.stranger.id, t.projectId, draft.id, true)).toBe(false);
    expect((await getDraft(database, t.owner.id, t.projectId, draft.id))?.ready).toBe(false);
    expect(await notices(t.projectId)).toEqual([]);
  });
});
