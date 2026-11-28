import { is, sql } from 'drizzle-orm';
import { getTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { dbAll, dbRun } from '../db/exec';
import * as schema from '../db/schema/sqlite/app';
import { appTable } from '../db/tables';
import { APP_TABLES, makeStore, testTarget } from '../db/test-support';
import type { FakeGitHub } from '../testing/github/server';
import { connect, saveOwnToken } from '../tokens/service';
import { setSharing } from '../tokens/sharing';
import { ownToken } from '../tokens/store';
import { depsFor, rowsOf, startGitHub, team, testRing, TOKENS } from '../tokens/test-support';
import { createInvitation, invitationIsWaiting } from './invitations';
import {
  deleteProject,
  finishDeletions,
  handOver,
  leaveProject,
  PROJECT_TABLES,
  removeMember,
} from './lifecycle';
import { changeRole } from './members';
import { createProject, getProject, listProjects, NOT_FOUND } from './projects';

const { leg } = testTarget();
const LIMITS = { projectsPerPerson: 100 };
const gone = { ok: false, error: NOT_FOUND };

describe('what belongs to a project', () => {
  it('is deleted with it: every table with a project’s id is named', () => {
    const withProject = (Object.values(schema) as unknown[])
      .filter((value): value is SQLiteTable => is(value, SQLiteTable))
      .map((table) => getTableConfig(table))
      .filter((table) => table.columns.some((column) => column.name === 'project_id'))
      .map((table) => table.name)
      .sort();
    expect(withProject).toEqual([...PROJECT_TABLES].sort());
  });
});

describe(`a project’s life (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  let github: FakeGitHub;
  let ring: KeyRing;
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

  /** A connected project; the editor with a token of their own where asked. */
  async function project(options: { editorsToken?: boolean; shared?: boolean } = {}) {
    const t = await team(database);
    const connected = await connect(deps(), t.owner.id, t.projectId, {
      repository: 'asha/site',
      branch: '',
      token: TOKENS.owner,
    });
    if (!connected.ok) throw new Error(connected.error);
    if (options.editorsToken) {
      await saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.editor });
    }
    if (options.shared) await setSharing(database, t.owner.id, t.projectId, true);
    return t;
  }
  const roles = async (projectId: string) =>
    Object.fromEntries(
      (
        await dbAll<{ person_id: string; role: string }>(
          database,
          sql`SELECT person_id, role FROM ${appTable(database, 'member')} WHERE project_id = ${projectId}`,
        )
      ).map((row) => [row.person_id, row.role]),
    );
  const noticesTo = async (personId: string) =>
    (
      await dbAll<{ kind: string }>(
        database,
        sql`SELECT kind FROM ${appTable(database, 'notice')} WHERE person_id = ${personId} ORDER BY kind`,
      )
    ).map((row) => row.kind);

  it('loses a removed member and their token, and nothing of anyone else', async () => {
    const t = await project({ editorsToken: true });
    await expect(removeMember(database, t.owner.id, t.projectId, t.editor.id)).resolves.toEqual({
      ok: true,
      value: null,
    });
    await expect(getProject(database, t.editor.id, t.projectId)).resolves.toBeUndefined();
    await expect(rowsOf(database, 'github_token', t.projectId)).resolves.toHaveLength(1);
    expect(Object.keys(await roles(t.projectId)).sort()).toEqual(
      [t.owner.id, t.contributor.id].sort(),
    );
  });

  it('removes nobody for anyone but the owner, and never the owner', async () => {
    const t = await project({ editorsToken: true });
    for (const [by, who] of [
      [t.editor, t.contributor],
      [t.contributor, t.editor],
      [t.stranger, t.editor],
      [t.owner, t.owner],
      [t.owner, t.stranger],
    ] as const) {
      await expect(removeMember(database, by.id, t.projectId, who.id)).resolves.toEqual(gone);
    }
    expect(Object.keys(await roles(t.projectId))).toHaveLength(3);
    await expect(rowsOf(database, 'github_token', t.projectId)).resolves.toHaveLength(2);
  });

  it('lets a member leave, with their token, and not the owner', async () => {
    const t = await project({ editorsToken: true });
    await expect(leaveProject(database, t.editor.id, t.projectId)).resolves.toMatchObject({
      ok: true,
    });
    await expect(rowsOf(database, 'github_token', t.projectId)).resolves.toHaveLength(1);
    for (const person of [t.owner, t.editor, t.stranger]) {
      await expect(leaveProject(database, person.id, t.projectId)).resolves.toEqual(gone);
    }
    await expect(getProject(database, t.owner.id, t.projectId)).resolves.toMatchObject({
      role: 'owner',
    });
  });

  it('loses the token of a member made a contributor, for this project alone', async () => {
    const t = await project({ editorsToken: true });
    const elsewhere = await project();
    await dbRun(
      database,
      sql`INSERT INTO ${appTable(database, 'member')} (project_id, person_id, role, added_at)
          VALUES (${elsewhere.projectId}, ${t.editor.id}, 'editor', 1)`,
    );
    await saveOwnToken(deps(), t.editor.id, elsewhere.projectId, { token: TOKENS.editor });
    const role = (by: string, given: string) =>
      changeRole(database, by, t.projectId, t.editor.id, given);
    // Nothing is lost to a role that may publish, nor to anyone but the owner asking.
    await expect(role(t.owner.id, 'editor')).resolves.toMatchObject({ ok: true });
    await expect(role(t.contributor.id, 'contributor')).resolves.toEqual(gone);
    await expect(rowsOf(database, 'github_token', t.projectId)).resolves.toHaveLength(2);
    await expect(role(t.owner.id, 'contributor')).resolves.toMatchObject({ ok: true });
    await expect(rowsOf(database, 'github_token', t.projectId)).resolves.toEqual([
      expect.objectContaining({ person_id: t.owner.id }),
    ]);
    // Made an editor again, they add one anew: the old one does not come back.
    await expect(role(t.owner.id, 'editor')).resolves.toMatchObject({ ok: true });
    await expect(ownToken(database, t.editor.id, t.projectId)).resolves.toBeUndefined();
    await expect(ownToken(database, t.editor.id, elsewhere.projectId)).resolves.toBeDefined();
  });

  it('is handed to a member, the one who owned it staying as an editor', async () => {
    const t = await project();
    await expect(
      handOver(database, t.owner.id, t.projectId, t.contributor.id, LIMITS),
    ).resolves.toMatchObject({ ok: true });
    await expect(roles(t.projectId)).resolves.toMatchObject({
      [t.owner.id]: 'editor',
      [t.contributor.id]: 'owner',
    });
    await expect(noticesTo(t.contributor.id)).resolves.toEqual(['owner-now', 'owner-token-needed']);
    // Not shared: the old owner's token was theirs, and stays theirs.
    await expect(ownToken(database, t.owner.id, t.projectId)).resolves.toBeDefined();
    // The one who handed it over manages it no more.
    await expect(handOver(database, t.owner.id, t.projectId, t.editor.id, LIMITS)).resolves.toEqual(
      gone,
    );
  });

  it('drops the shared token when handed over, and shares the new owner’s only once they give one', async () => {
    const t = await project({ shared: true });
    await handOver(database, t.owner.id, t.projectId, t.editor.id, LIMITS);
    await expect(rowsOf(database, 'github_token', t.projectId)).resolves.toEqual([]);
    await expect(getProject(database, t.editor.id, t.projectId)).resolves.toMatchObject({
      role: 'owner',
      tokenShared: true,
    });
    await expect(noticesTo(t.editor.id)).resolves.toContain('owner-token-needed');
  });

  it('lends no token its holder gave for themselves: sharing stops when the new owner has one', async () => {
    const t = await project({ shared: true, editorsToken: true });
    await handOver(database, t.owner.id, t.projectId, t.editor.id, LIMITS);
    await expect(getProject(database, t.editor.id, t.projectId)).resolves.toMatchObject({
      tokenShared: false,
    });
    await expect(rowsOf(database, 'github_token', t.projectId)).resolves.toHaveLength(1);
    await expect(noticesTo(t.editor.id)).resolves.toEqual(['owner-now']);
  });

  it('is handed to nobody who is not a member, nor past what they may own', async () => {
    const t = await project();
    for (const to of [t.stranger, t.owner]) {
      await expect(handOver(database, t.owner.id, t.projectId, to.id, LIMITS)).resolves.toEqual(
        gone,
      );
    }
    await createProject(database, t.editor.id, 'Theirs', LIMITS);
    const refused = await handOver(database, t.owner.id, t.projectId, t.editor.id, {
      projectsPerPerson: 1,
    });
    expect(refused.ok ? '' : refused.error).toContain('They own 1 projects');
    await expect(roles(t.projectId)).resolves.toMatchObject({ [t.owner.id]: 'owner' });
  });

  it('is deleted by its owner alone, with its name typed', async () => {
    const t = await project();
    for (const person of [t.editor, t.contributor, t.stranger]) {
      await expect(deleteProject(database, person.id, t.projectId, 'Field notes')).resolves.toEqual(
        gone,
      );
    }
    const wrong = await deleteProject(database, t.owner.id, t.projectId, 'field notes');
    expect(wrong.ok ? '' : wrong.error).toContain('exactly');
    await expect(getProject(database, t.owner.id, t.projectId)).resolves.toBeDefined();
  });

  it('cannot be reached from the moment it is deleted, and then no row names it', async () => {
    const t = await project({ editorsToken: true, shared: true });
    const invited = await createInvitation(database, t.owner.id, t.projectId, {
      email: 'x@example.com',
      role: 'editor',
    });
    if (!invited.ok) throw new Error(invited.error);
    await dbRun(
      database,
      sql`INSERT INTO ${appTable(database, 'repo_cache')} (project_id, kind, sha, value, read_at) VALUES (${t.projectId}, 'blob', 'x', 'x', 1)`,
    );
    const asked = github.requests.length;
    await expect(
      deleteProject(database, t.owner.id, t.projectId, ' Field notes '),
    ).resolves.toMatchObject({ ok: true });

    for (const person of [t.owner, t.editor, t.contributor]) {
      await expect(getProject(database, person.id, t.projectId)).resolves.toBeUndefined();
      await expect(listProjects(database, person.id)).resolves.toEqual([]);
    }
    await expect(invitationIsWaiting(database, invited.value.token)).resolves.toBe(false);
    await expect(rowsOf(database, 'github_token', t.projectId)).resolves.toEqual([]);
    // It counts no more against what its owner may own.
    await expect(
      createProject(database, t.owner.id, 'Next', { projectsPerPerson: 1 }),
    ).resolves.toMatchObject({ ok: true });

    // A run cut short leaves it to be removed, whole.
    await expect(
      finishDeletions(database, (table) => {
        if (table === 'repo_cache') throw new Error('cut short');
      }),
    ).rejects.toThrow('cut short');
    await expect(rowsOf(database, 'repo_cache', t.projectId)).resolves.toHaveLength(1);
    await Promise.all([finishDeletions(database), finishDeletions(database)]);
    await finishDeletions(database);

    for (const table of APP_TABLES) {
      const rows = await dbAll(database, sql`SELECT * FROM ${appTable(database, table)}`);
      expect(JSON.stringify(rows), table).not.toContain(t.projectId);
    }
    // The repository was never called.
    expect(github.requests).toHaveLength(asked);
  });
});
