import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import { makeStore, testTarget } from '../db/test-support';
import { raiseNotice } from './raise';
import { dismiss, listNotices, markAllRead } from './store';
import { team } from '../tokens/test-support';

const { leg } = testTarget();

describe(`a person’s own notices (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  beforeAll(async () => {
    store = await makeStore();
    database = store.database;
  });
  afterAll(() => store.close());

  it('lists the person’s own, newest first, with the project they are of, and none of anyone else’s', async () => {
    const t = await team(database);
    await raiseNotice(
      database,
      { personId: t.editor.id, projectId: t.projectId, kind: 'sharing-off' },
      1000,
    );
    await raiseNotice(
      database,
      { personId: t.editor.id, projectId: t.projectId, kind: 'token-refused' },
      2000,
    );
    await raiseNotice(
      database,
      { personId: t.owner.id, projectId: t.projectId, kind: 'draft-ready' },
      3000,
    );
    const mine = await listNotices(database, t.editor.id);
    expect(mine.map((notice) => [notice.kind, notice.project?.name, notice.read])).toEqual([
      ['token-refused', 'Field notes', false],
      ['sharing-off', 'Field notes', false],
    ]);
    expect(await listNotices(database, t.stranger.id)).toEqual([]);
  });

  it('marks only the person’s own read, once', async () => {
    const t = await team(database);
    await raiseNotice(database, {
      personId: t.editor.id,
      projectId: t.projectId,
      kind: 'sharing-off',
    });
    await raiseNotice(database, {
      personId: t.owner.id,
      projectId: t.projectId,
      kind: 'draft-ready',
    });
    expect(await markAllRead(database, t.editor.id)).toBe(1);
    expect(await markAllRead(database, t.editor.id)).toBe(0);
    expect((await listNotices(database, t.editor.id))[0]?.read).toBe(true);
    expect((await listNotices(database, t.owner.id))[0]?.read).toBe(false);
  });

  it('dismisses the person’s own notice, and no one else’s', async () => {
    const t = await team(database);
    await raiseNotice(database, {
      personId: t.editor.id,
      projectId: t.projectId,
      kind: 'sharing-off',
    });
    const [notice] = await listNotices(database, t.editor.id);
    expect(await dismiss(database, t.owner.id, notice?.id ?? '')).toBe(false);
    expect(await listNotices(database, t.editor.id)).toHaveLength(1);
    expect(await dismiss(database, t.editor.id, notice?.id ?? '')).toBe(true);
    expect(await listNotices(database, t.editor.id)).toEqual([]);
  });

  it('says no project for a notice of one that was deleted', async () => {
    const t = await team(database);
    await raiseNotice(database, {
      personId: t.editor.id,
      projectId: t.projectId,
      kind: 'sharing-off',
    });
    const { dbRun } = await import('../db/exec');
    const { sql } = await import('drizzle-orm');
    const { appTable } = await import('../db/tables');
    await dbRun(
      database,
      sql`UPDATE ${appTable(database, 'project')} SET deleted_at = 1 WHERE id = ${t.projectId}`,
    );
    expect((await listNotices(database, t.editor.id))[0]?.project).toBeUndefined();
  });
});
