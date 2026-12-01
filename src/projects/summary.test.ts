import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import { dbRun } from '../db/exec';
import { appTable } from '../db/tables';
import { makeStore, testTarget } from '../db/test-support';
import { startDraft } from '../drafts/store';
import { setReady } from '../drafts/store';
import { team } from '../tokens/test-support';
import { summaries } from './summary';

const { leg } = testTarget();
const START = {
  collection: 'blog',
  kind: 'edit' as const,
  baseSha: 'a'.repeat(40),
  fields: {},
  body: '',
  format: 'md',
};

describe(`what home shows of each project (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  beforeAll(async () => {
    store = await makeStore();
    database = store.database;
  });
  afterAll(() => store.close());

  it('counts a project’s drafts and those ready, and has no build before a publish', async () => {
    const t = await team(database);
    await startDraft(database, t.owner.id, t.projectId, { ...START, path: 'a.md' });
    const two = await startDraft(database, t.contributor.id, t.projectId, {
      ...START,
      path: 'b.md',
    });
    if (!two) throw new Error('no draft');
    await setReady(database, t.contributor.id, t.projectId, two.id, true);
    expect((await summaries(database, t.editor.id)).get(t.projectId)).toEqual({
      drafts: 2,
      ready: 1,
      build: undefined,
    });
  });

  it('says what the newest publish’s build last said', async () => {
    const t = await team(database);
    for (const [id, state, at] of [
      ['one', 'live', 1],
      ['two', 'failed', 2],
    ] as const) {
      await dbRun(
        database,
        sql`INSERT INTO ${appTable(database, 'publish')} (id, project_id, commit_sha, published_by, paths, message, state, created_at)
            VALUES (${id + t.projectId}, ${t.projectId}, ${'c'.repeat(40)}, ${t.owner.id}, '[]', 'm', ${state}, ${at})`,
      );
    }
    expect((await summaries(database, t.owner.id)).get(t.projectId)?.build).toBe('failed');
  });

  it('is only of the projects the person is in, and none for a stranger', async () => {
    const mine = await team(database);
    const theirs = await team(database);
    await startDraft(database, theirs.owner.id, theirs.projectId, { ...START, path: 'x.md' });
    const seen = await summaries(database, mine.owner.id);
    expect(seen.has(theirs.projectId)).toBe(false);
    expect(seen.get(mine.projectId)).toEqual({ drafts: 0, ready: 0, build: undefined });
    expect((await summaries(database, mine.stranger.id)).size).toBe(0);
  });
});
