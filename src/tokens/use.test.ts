import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';
import { makeStore, testTarget } from '../db/test-support';
import { ProviderError } from '../provider/errors';
import type { Provider } from '../provider/types';
import { getProject, NOT_FOUND } from '../projects/projects';
import type { FakeGitHub } from '../testing/github/server';
import { connect, saveOwnToken } from './service';
import { setSharing } from './sharing';
import { ownToken } from './store';
import { depsFor, startGitHub, team, testRing, TOKENS } from './test-support';
import { withRepository } from './use';

const { leg } = testTarget();

describe(`reaching a project’s repository (${leg})`, () => {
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

  async function connected() {
    const t = await team(database);
    const outcome = await connect(deps(), t.owner.id, t.projectId, {
      repository: 'asha/site',
      branch: '',
      token: TOKENS.owner,
    });
    if (!outcome.ok) throw new Error(outcome.error);
    return t;
  }
  /** Who GitHub says the chosen token is. */
  const as = (personId: string, projectId: string, purpose: 'read' | 'publish') =>
    withRepository(deps(), personId, projectId, purpose, async (provider) => {
      return (await provider.token()).login;
    });
  const notices = (projectId: string) =>
    dbAll<{ kind: string; person_id: string }>(
      database,
      sql`SELECT kind, person_id FROM ${appTable(database, 'notice')} WHERE project_id = ${projectId}`,
    );

  it('reads with the owner’s token for every member', async () => {
    const t = await connected();
    await saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.editor });
    for (const person of [t.owner, t.editor, t.contributor]) {
      await expect(as(person.id, t.projectId, 'read')).resolves.toMatchObject({
        status: 'done',
        value: 'asha',
      });
    }
  });

  it('publishes with a member’s own token, or the owner’s when it is shared, and records which', async () => {
    const t = await connected();
    const publish = () => as(t.editor.id, t.projectId, 'publish');
    await expect(publish()).resolves.toEqual({ status: 'needs-token', whose: 'own' });
    await expect(setSharing(database, t.owner.id, t.projectId, true)).resolves.toMatchObject({
      ok: true,
    });
    const owners = await ownToken(database, t.owner.id, t.projectId);
    await expect(publish()).resolves.toEqual({
      status: 'done',
      value: 'asha',
      tokenId: owners?.id,
    });
    await saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.editor });
    await expect(publish()).resolves.toMatchObject({ status: 'done', value: 'ben' });
  });

  it('asks for a token at the next publish once sharing is off, and tells those who now need one', async () => {
    const t = await connected();
    await setSharing(database, t.owner.id, t.projectId, true);
    await expect(as(t.editor.id, t.projectId, 'publish')).resolves.toMatchObject({
      status: 'done',
    });
    await expect(notices(t.projectId)).resolves.toEqual([]);
    await setSharing(database, t.owner.id, t.projectId, false);
    await expect(as(t.editor.id, t.projectId, 'publish')).resolves.toEqual({
      status: 'needs-token',
      whose: 'own',
    });
    // The editor alone: not the contributor, who never publishes, nor the owner, who turned it off.
    const told = [{ kind: 'sharing-off', person_id: t.editor.id }];
    await expect(notices(t.projectId)).resolves.toEqual(told);
    // Asked again for what is so already: nothing changes and nobody is told twice.
    await setSharing(database, t.owner.id, t.projectId, false);
    await expect(notices(t.projectId)).resolves.toEqual(told);
  });

  it('tells nobody who has a token of their own', async () => {
    const t = await connected();
    await saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.editor });
    await setSharing(database, t.owner.id, t.projectId, true);
    await setSharing(database, t.owner.id, t.projectId, false);
    await expect(notices(t.projectId)).resolves.toEqual([]);
  });

  it.each(['editor', 'contributor', 'stranger'] as const)(
    'lets no %s share the owner’s token',
    async (who) => {
      const t = await connected();
      await expect(setSharing(database, t[who].id, t.projectId, true)).resolves.toEqual({
        ok: false,
        error: NOT_FOUND,
      });
      await expect(getProject(database, t.owner.id, t.projectId)).resolves.toMatchObject({
        tokenShared: false,
      });
    },
  );

  it('refuses a contributor and a stranger before any token is looked at, shared or not', async () => {
    const t = await connected();
    await setSharing(database, t.owner.id, t.projectId, true);
    const from = github.requests.length;
    let opened = 0;
    const watched = () => {
      const real = deps();
      return {
        ...real,
        provider: (...args: Parameters<typeof real.provider>): Provider => {
          opened += 1;
          return real.provider(...args);
        },
      };
    };
    for (const [person, purpose] of [
      [t.contributor, 'publish'],
      [t.stranger, 'publish'],
      [t.stranger, 'read'],
    ] as const) {
      await expect(
        withRepository(watched(), person.id, t.projectId, purpose, () => Promise.resolve(1)),
      ).resolves.toEqual({ status: 'not-found', error: NOT_FOUND });
    }
    expect(opened).toBe(0);
    expect(github.requests).toHaveLength(from);
  });

  /** The database, with `change` made as soon as its statement number `after` has answered. */
  function interrupted(after: number, change: () => Promise<unknown>): Database {
    let answered = 0;
    const db = new Proxy(database.db as object, {
      get(target, key) {
        const value: unknown = Reflect.get(target, key);
        if (typeof value !== 'function') return value;
        // The methods `db/exec.ts` runs a statement with, on either dialect.
        if (key !== 'all' && key !== 'run' && key !== 'execute') {
          return value.bind(target) as unknown;
        }
        return async (...args: unknown[]) => {
          const rows: unknown = await value.apply(target, args);
          if (++answered === after) await change();
          return rows;
        };
      },
    });
    return { ...database, db } as Database;
  }

  it.each([
    ['read', 1],
    ['read', 2],
    ['publish', 1],
    ['publish', 2],
  ] as const)(
    'hands a token to its own repository alone when another is connected during a %s, after statement %i',
    async (purpose, after) => {
      // The owner's token for the other repository is a second one, so that each token here was given for one repository.
      const second = 'ghp_test_owner_second_token';
      github.addToken(second, {
        user: { login: 'asha', id: 101 },
        kind: 'classic',
        scopes: ['repo'],
      });
      const givenFor = new Map<string, string>([
        [TOKENS.owner, 'site'],
        [TOKENS.editor, 'site'],
        [second, 'another'],
      ]);
      const t = await connected();
      await saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.editor });
      let moved = false;
      const meanwhile = interrupted(after, async () => {
        const outcome = await connect(deps(), t.owner.id, t.projectId, {
          repository: 'asha/another',
          branch: '',
          token: second,
        });
        moved = outcome.ok;
      });
      const handed: [string, string][] = [];
      const real = deps();
      await withRepository(
        {
          ...real,
          database: meanwhile,
          provider: (token, repository) => {
            handed.push([token, repository.name]);
            return real.provider(token, repository);
          },
        },
        purpose === 'publish' ? t.editor.id : t.owner.id,
        t.projectId,
        purpose,
        (_provider, project) => {
          // What the work is told of the project is the repository its provider is for.
          expect(project.repository?.name).toBe(handed[0]?.[1]);
          return Promise.resolve();
        },
      );
      expect(moved).toBe(true);
      expect(handed).toHaveLength(1);
      for (const [token, repository] of handed) expect(repository).toBe(givenFor.get(token));
    },
  );

  it('says a project with no repository has none', async () => {
    const t = await team(database);
    await expect(as(t.owner.id, t.projectId, 'read')).resolves.toEqual({
      status: 'no-repository',
    });
  });

  it('keeps when a token was used, and the end GitHub now reports, warning of it afresh', async () => {
    const t = await connected();
    const ends = new Date('2030-06-01T00:00:00Z');
    await expect(ownToken(database, t.owner.id, t.projectId)).resolves.toMatchObject({
      lastUsedAt: null,
    });
    await withRepository(
      deps(),
      t.owner.id,
      t.projectId,
      'read',
      () => Promise.resolve(1),
      () => 5_000,
    );
    await expect(ownToken(database, t.owner.id, t.projectId)).resolves.toMatchObject({
      lastUsedAt: 5_000,
      expiresAt: null,
    });
    github.addToken(TOKENS.owner, {
      user: { login: 'asha', id: 101 },
      kind: 'classic',
      scopes: ['repo'],
      expiresAt: ends,
    });
    await as(t.owner.id, t.projectId, 'read');
    await expect(ownToken(database, t.owner.id, t.projectId)).resolves.toMatchObject({
      expiresAt: ends.getTime(),
    });
  });

  it('marks a token GitHub no longer accepts, and chooses it no more', async () => {
    const t = await connected();
    await saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.editor });
    github.failNext({ status: 401, message: 'Bad credentials' });
    await expect(
      withRepository(deps(), t.editor.id, t.projectId, 'publish', (provider) =>
        provider.head('main'),
      ),
    ).rejects.toBeInstanceOf(ProviderError);
    await expect(ownToken(database, t.editor.id, t.projectId)).resolves.toMatchObject({
      state: 'refused',
    });
    await expect(as(t.editor.id, t.projectId, 'publish')).resolves.toEqual({
      status: 'needs-token',
      whose: 'own',
    });
  });

  it('marks nothing for a failure that says nothing of the token', async () => {
    const t = await connected();
    for (const status of [403, 404, 502]) {
      github.failNext({ status });
      await expect(
        withRepository(deps(), t.owner.id, t.projectId, 'read', (provider) =>
          provider.head('main'),
        ),
      ).rejects.toBeInstanceOf(ProviderError);
    }
    await expect(ownToken(database, t.owner.id, t.projectId)).resolves.toMatchObject({
      state: 'working',
    });
  });

  it('shares nothing of a repository the project is pointed at later', async () => {
    const t = await connected();
    await setSharing(database, t.owner.id, t.projectId, true);
    await connect(deps(), t.owner.id, t.projectId, {
      repository: 'asha/another',
      branch: '',
      token: TOKENS.owner,
    });
    await expect(getProject(database, t.owner.id, t.projectId)).resolves.toMatchObject({
      tokenShared: false,
    });
  });
});
