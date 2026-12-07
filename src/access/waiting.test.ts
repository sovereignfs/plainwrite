import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeAuth, type TestAuth } from '../auth/test-support';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { dbAll, transaction } from '../db/exec';
import { sleep } from '../db/retry';
import { appTable } from '../db/tables';
import { testTarget } from '../db/test-support';
import { createInvitation } from '../projects/invitations';
import { deleteProject, handOver, removeMember } from '../projects/lifecycle';
import { changeRole } from '../projects/members';
import { NOT_FOUND, type Outcome, editProject } from '../projects/projects';
import { deleteAccount } from '../sovereign/delete-account';
import type { FakeGitHub } from '../testing/github/server';
import type { CheckedToken } from '../tokens/check';
import { connect, saveOwnToken } from '../tokens/service';
import { setSharing } from '../tokens/sharing';
import { connectRepository, saveToken } from '../tokens/store';
import { depsFor, startGitHub, team, testRing, TOKENS } from '../tokens/test-support';

/**
 * **A right taken away while an act waited** (DESIGN.md §5.2, §12). Each act here begins while the change that should stop it is made and
 * not yet committed: it sees things as they were, waits for a row the change holds, and must then judge them as they are. Only PostgreSQL
 * runs an act beside a change; SQLite's writers take turns, so these run on PostgreSQL alone.
 */
const { leg } = testTarget();
const LIMITS = { projectsPerPerson: 100 };
const refused = { ok: false, error: NOT_FOUND };

type Team = Awaited<ReturnType<typeof team>>;
type Change = (tx: Database, t: Team) => Promise<unknown>;

/** A change that has to be made for the test to say anything. */
async function made(outcome: Promise<Outcome<unknown>>): Promise<void> {
  await expect(outcome).resolves.toMatchObject({ ok: true });
}

/** What `check.ts` finds of a good token, for the acts that are given it. */
const checkedAs = (login: string, id: number, repository: string): CheckedToken => ({
  info: { login, id, kind: 'fine_grained', expiresAt: undefined },
  repository: { owner: 'asha', name: repository },
  branch: 'main',
  warnings: [],
});

describe.runIf(leg === 'postgres')(`an act that waited for a change (${leg})`, () => {
  let instance: TestAuth;
  let database: Database;
  let github: FakeGitHub;
  let ring: KeyRing;
  beforeAll(async () => {
    instance = await makeAuth();
    database = instance.app;
    github = await startGitHub();
    ring = testRing();
  });
  afterAll(async () => {
    await github.close();
    await instance.close();
  });

  /** A connected project; the editor with a token of their own where asked. */
  async function project(options: { editorsToken?: boolean } = {}): Promise<Team> {
    const t = await team(database);
    const deps = depsFor(database, github, ring);
    const connected = await connect(deps, t.owner.id, t.projectId, {
      repository: 'asha/site',
      branch: '',
      token: TOKENS.owner,
    });
    expect(connected).toMatchObject({ ok: true });
    if (options.editorsToken) {
      await made(saveOwnToken(deps, t.editor.id, t.projectId, { token: TOKENS.editor }));
    }
    return t;
  }

  const without = (accountId: string, app: Database) =>
    deleteAccount({ app, auth: instance.store }, accountId);

  /** All an act could change of a project, but for the time it was last written. */
  async function stateOf(from: Database, projectId: string) {
    const rows = (columns: string, table: string, key: string, order: string) =>
      dbAll<Record<string, unknown>>(
        from,
        sql`SELECT ${sql.raw(columns)} FROM ${appTable(from, table)}
            WHERE ${sql.raw(key)} = ${projectId} ORDER BY ${sql.raw(order)}`,
      );
    return {
      project: await rows(
        'name, owner_id, repo_owner, repo_name, branch, token_shared, deleted_at',
        'project',
        'id',
        'id',
      ),
      members: await rows('person_id, role', 'member', 'project_id', 'person_id'),
      tokens: await rows('person_id, secret', 'github_token', 'project_id', 'person_id'),
      invitations: await rows('email, role, revoked_at', 'invitation', 'project_id', 'email'),
      notices: await rows('person_id, kind', 'notice', 'project_id', 'person_id, kind'),
    };
  }

  /** Resolves once a statement is waiting for a row that another holds. */
  async function someoneWaits() {
    for (let tries = 0; tries < 250; tries++) {
      const [found] = await dbAll<{ n: number }>(
        database,
        sql`SELECT COUNT(*) AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (Number(found?.n) > 0) return;
      await sleep(20);
    }
    throw new Error('nothing waited');
  }

  /**
   * Makes `change`, begins `act` before the change is committed, and commits it once the act waits. Gives what the act answered, and the
   * project as the change left it.
   */
  async function overtaken<T>(t: Team, change: Change, act: () => Promise<T>) {
    let acting: Promise<T> | undefined;
    const left = await transaction(database, async (tx) => {
      await change(tx, t);
      const state = await stateOf(tx, t.projectId);
      acting = act();
      await someoneWaits();
      return state;
    });
    return { answer: await acting, left };
  }

  const handedToTheEditor: Change = (tx, t) =>
    made(handOver(tx, t.owner.id, t.projectId, t.editor.id, LIMITS));
  const deleted: Change = (tx, t) =>
    made(deleteProject(tx, t.owner.id, t.projectId, 'Field notes'));

  const ownersActs: [string, (t: Team) => Promise<Outcome<unknown>>][] = [
    ['rename it', (t) => editProject(database, t.owner.id, t.projectId, { name: 'Taken back' })],
    ['share the owner’s token', (t) => setSharing(database, t.owner.id, t.projectId, true)],
    [
      'invite someone',
      (t) =>
        createInvitation(database, t.owner.id, t.projectId, {
          email: 'someone@example.com',
          role: 'editor',
        }),
    ],
    [
      'connect another repository',
      (t) =>
        connectRepository(
          database,
          ring,
          t.owner.id,
          t.projectId,
          TOKENS.owner,
          checkedAs('asha', 101, 'another'),
        ),
    ],
    [
      'change a role',
      (t) => changeRole(database, t.owner.id, t.projectId, t.contributor.id, 'editor'),
    ],
    ['remove a member', (t) => removeMember(database, t.owner.id, t.projectId, t.contributor.id)],
    ['hand it over', (t) => handOver(database, t.owner.id, t.projectId, t.contributor.id, LIMITS)],
    [
      'delete it',
      // Later than any change here, so that deleting it a second time would show.
      (t) => deleteProject(database, t.owner.id, t.projectId, 'Field notes', Date.now() + 60_000),
    ],
  ];

  describe.each([
    ['handed over', handedToTheEditor],
    ['deleted', deleted],
  ])('while the project is %s', (_, change) => {
    it.each(ownersActs)('its owner of before cannot %s', async (_, act) => {
      const t = await project({ editorsToken: true });
      const { answer, left } = await overtaken(t, change, () => act(t));
      expect(answer).toEqual(refused);
      await expect(stateOf(database, t.projectId)).resolves.toEqual(left);
    });
  });

  const losses: [string, Change][] = [
    [
      'made a contributor',
      (tx, t) => made(changeRole(tx, t.owner.id, t.projectId, t.editor.id, 'contributor')),
    ],
    ['removed', (tx, t) => made(removeMember(tx, t.owner.id, t.projectId, t.editor.id))],
    ['deleting their account', (tx, t) => without(t.editor.accountId, tx)],
  ];

  it.each(losses)('keeps no token a member saves while they are %s', async (_, change) => {
    const t = await project();
    const { answer, left } = await overtaken(t, change, () =>
      saveToken(
        database,
        ring,
        t.editor.id,
        t.projectId,
        TOKENS.editor,
        checkedAs('ben', 102, 'site'),
      ),
    );
    expect(answer).toMatchObject({ ok: false });
    await expect(stateOf(database, t.projectId)).resolves.toEqual(left);
  });

  it('leaves one owner when an account is deleted as its project is handed over', async () => {
    const t = await project();
    await overtaken(
      t,
      (tx) => made(handOver(tx, t.owner.id, t.projectId, t.contributor.id, LIMITS)),
      () => without(t.owner.accountId, database),
    );
    const now = await stateOf(database, t.projectId);
    expect(now.project).toMatchObject([{ owner_id: t.contributor.id, deleted_at: null }]);
    expect(now.members.filter((member) => member.role === 'owner')).toEqual([
      { person_id: t.contributor.id, role: 'owner' },
    ]);
    expect(now.members).toHaveLength(2);
  });

  it('passes a project to nobody when it is deleted as its owner’s account is', async () => {
    const t = await project();
    const { left } = await overtaken(t, deleted, () => without(t.owner.accountId, database));
    await expect(stateOf(database, t.projectId)).resolves.toEqual(left);
  });

  it('hands a project to nobody whose account is being deleted', async () => {
    const t = await project();
    const { answer, left } = await overtaken(
      t,
      (tx) => without(t.editor.accountId, tx),
      () => handOver(database, t.owner.id, t.projectId, t.editor.id, LIMITS),
    );
    expect(answer).toEqual(refused);
    await expect(stateOf(database, t.projectId)).resolves.toEqual(left);
  });
});
