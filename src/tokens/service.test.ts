import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { dbAll, dbRun } from '../db/exec';
import { appTable } from '../db/tables';
import { APP_TABLES, makeStore, testTarget } from '../db/test-support';
import { getProject, listProjects, NOT_FOUND } from '../projects/projects';
import type { FakeGitHub } from '../testing/github/server';
import { cleanToken, parseRepository } from './check';
import { openToken } from './secret';
import { CHECKING, connect, createConnected, NOT_A_REPOSITORY, saveOwnToken } from './service';
import { ownToken, removeToken } from './store';
import { depsFor, rowsOf, startGitHub, team, testRing, TOKENS } from './test-support';
import { withRepository } from './use';

const { leg } = testTarget();

describe('what a person types', () => {
  it.each([
    'asha/site',
    ' asha/site/ ',
    'https://github.com/asha/site',
    'http://www.github.com/asha/site.git',
  ])('reads the repository %j', (text) => {
    expect(parseRepository(text)).toEqual({ owner: 'asha', name: 'site' });
  });

  it.each(['', 'site', 'a/b/c', 'asha/..', '../user', 'https://gitlab.com/asha/site', 'a b/c'])(
    'does not read %j',
    (text) => {
      expect(parseRepository(text)).toBeUndefined();
    },
  );

  it('takes a token as one run of characters, trimmed', () => {
    expect(cleanToken(`  ${TOKENS.owner}\n`)).toBe(TOKENS.owner);
    for (const text of ['', 'short', 'two words of token', 'x'.repeat(256), 'ghp_a\r\nb: c']) {
      expect(cleanToken(text)).toBeUndefined();
    }
  });
});

describe(`saving a token (${leg})`, () => {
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
  const to = (repository: string, token: string, branch = '') => ({ repository, branch, token });
  /** The token of a person's row, opened. */
  const stored = async (projectId: string, personId: string) => {
    const [row] = await dbAll<{ id: string; secret: string }>(
      database,
      sql`SELECT id, secret FROM ${appTable(database, 'github_token')} WHERE project_id = ${projectId} AND person_id = ${personId}`,
    );
    return row && openToken(row.secret, row.id, ring);
  };

  it('connects the project with the owner’s, and shows only what may be shown', async () => {
    const t = await team(database);
    const connected = await connect(deps(), t.owner.id, t.projectId, to('Asha/Site', TOKENS.owner));
    expect(connected).toEqual({
      ok: true,
      value: { repository: 'asha/site', replacedRepository: false, warnings: [] },
    });
    await expect(getProject(database, t.owner.id, t.projectId)).resolves.toMatchObject({
      repository: { owner: 'asha', name: 'site', branch: 'main' },
    });
    const summary = await ownToken(database, t.owner.id, t.projectId);
    expect(summary).toMatchObject({
      login: 'asha',
      kind: 'classic',
      last4: TOKENS.owner.slice(-4),
      expiresAt: null,
      lastUsedAt: null,
      state: 'working',
    });
    expect(Object.keys(summary ?? {}).sort()).toEqual(
      ['expiresAt', 'id', 'kind', 'last4', 'lastUsedAt', 'login', 'state'].sort(),
    );
    await expect(stored(t.projectId, t.owner.id)).resolves.toBe(TOKENS.owner);
  });

  it('keeps a member’s own for that repository, and replaces it with another that opens', async () => {
    const t = await team(database);
    await connect(deps(), t.owner.id, t.projectId, to('asha/site', TOKENS.owner));
    await expect(
      saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.editor }),
    ).resolves.toEqual({ ok: true, value: { warnings: [] } });
    const first = await ownToken(database, t.editor.id, t.projectId);
    const again = await saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.noReports });
    expect(again.ok && again.value.warnings.join()).toContain('Commit statuses');
    const second = await ownToken(database, t.editor.id, t.projectId);
    // The same row, sealed anew to its own id: it opens.
    expect(second?.id).toBe(first?.id);
    await expect(stored(t.projectId, t.editor.id)).resolves.toBe(TOKENS.noReports);
    await expect(rowsOf(database, 'github_token', t.projectId)).resolves.toHaveLength(2);
  });

  it.each([
    [TOKENS.readOnly, 'asha/site', '', 'not write to it'],
    [TOKENS.elsewhere, 'asha/site', '', 'cannot see asha/site'],
    [TOKENS.owner, 'asha/nothing', '', 'cannot see asha/nothing'],
    [TOKENS.owner, 'asha/site', 'drafts', 'no branch “drafts”'],
    [TOKENS.owner, 'asha/empty', '', 'no commit yet'],
    [TOKENS.owner, 'asha/site', 'a..b', 'not the name of a branch'],
    ['ghp_test_revoked_token', 'asha/site', '', 'does not accept this token'],
    ['not a token', 'asha/site', '', 'Paste the whole token'],
    [TOKENS.owner, 'site', '', 'as owner/name'],
  ])('refuses %s for %s %s, saying why, and stores nothing', async (token, repo, branch, why) => {
    const t = await team(database);
    const outcome = await connect(deps(), t.owner.id, t.projectId, to(repo, token, branch));
    expect(outcome.ok ? '' : outcome.error).toContain(why);
    await expect(rowsOf(database, 'github_token', t.projectId)).resolves.toEqual([]);
    await expect(getProject(database, t.owner.id, t.projectId)).resolves.toMatchObject({
      repository: null,
    });
  });

  it('says in words when GitHub is not answering', async () => {
    const t = await team(database);
    github.failNext({ status: 502 });
    const outcome = await connect(deps(), t.owner.id, t.projectId, to('asha/site', TOKENS.owner));
    expect(outcome).toEqual({
      ok: false,
      error: 'GitHub could not be reached. Try again in a while.',
    });
  });

  it('asks GitHub nothing for someone whose role does not allow it', async () => {
    const t = await team(database);
    await connect(deps(), t.owner.id, t.projectId, to('asha/site', TOKENS.owner));
    const from = github.requests.length;
    for (const person of [t.editor, t.contributor, t.stranger]) {
      await expect(
        connect(deps(), person.id, t.projectId, to('asha/another', TOKENS.editor)),
      ).resolves.toEqual({ ok: false, error: NOT_FOUND });
    }
    for (const person of [t.contributor, t.stranger]) {
      await expect(
        saveOwnToken(deps(), person.id, t.projectId, { token: TOKENS.editor }),
      ).resolves.toEqual({ ok: false, error: NOT_FOUND });
      await expect(removeToken(database, person.id, t.projectId)).resolves.toEqual({
        ok: false,
        error: NOT_FOUND,
      });
    }
    expect(github.requests).toHaveLength(from);
  });

  it('wants the project connected before a member’s token', async () => {
    const t = await team(database);
    const from = github.requests.length;
    const outcome = await saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.editor });
    expect(outcome.ok ? '' : outcome.error).toContain('no repository yet');
    expect(github.requests).toHaveLength(from);
  });

  it('drops every member’s token, and what was read, when the repository changes, and not for a branch', async () => {
    const t = await team(database);
    github.createRepository({ owner: 'asha', name: 'branches', files: { a: 'a' } });
    const repo = 'asha/site';
    await connect(deps(), t.owner.id, t.projectId, to(repo, TOKENS.owner));
    await saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.editor });
    await dbRun(
      database,
      sql`INSERT INTO ${appTable(database, 'repo_cache')} (project_id, kind, sha, value, read_at) VALUES (${t.projectId}, 'blob', 'x', 'x', 1)`,
    );
    // The same repository, asked for again: nothing is dropped.
    await connect(deps(), t.owner.id, t.projectId, to(repo, TOKENS.owner));
    await expect(rowsOf(database, 'github_token', t.projectId)).resolves.toHaveLength(2);
    await expect(rowsOf(database, 'repo_cache', t.projectId)).resolves.toHaveLength(1);

    const changed = await connect(
      deps(),
      t.owner.id,
      t.projectId,
      to('asha/another', TOKENS.owner),
    );
    expect(changed).toMatchObject({ ok: true, value: { replacedRepository: true } });
    await expect(rowsOf(database, 'github_token', t.projectId)).resolves.toHaveLength(1);
    await expect(rowsOf(database, 'repo_cache', t.projectId)).resolves.toEqual([]);
    await expect(ownToken(database, t.editor.id, t.projectId)).resolves.toBeUndefined();
  });

  it('keeps no token checked against a repository the project left while GitHub was asked', async () => {
    const t = await team(database);
    await connect(deps(), t.owner.id, t.projectId, to('asha/site', TOKENS.owner));
    const real = deps();
    let moved = false;
    const outcome = await saveOwnToken(
      {
        ...real,
        provider: (...args) => {
          const provider = real.provider(...args);
          return {
            ...provider,
            // The check's write: the owner connects another repository before it answers.
            createBlob: async (bytes) => {
              const another = to('asha/another', TOKENS.owner);
              moved = (await connect(deps(), t.owner.id, t.projectId, another)).ok;
              return provider.createBlob(bytes);
            },
          };
        },
      },
      t.editor.id,
      t.projectId,
      { token: TOKENS.editor },
    );
    expect(moved).toBe(true);
    expect(outcome).toEqual({ ok: false, error: expect.stringContaining('repository changed') });
    await expect(ownToken(database, t.editor.id, t.projectId)).resolves.toBeUndefined();
  });

  it('forgets a person’s own token and nobody else’s', async () => {
    const t = await team(database);
    await connect(deps(), t.owner.id, t.projectId, to('asha/site', TOKENS.owner));
    await saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.editor });
    await expect(removeToken(database, t.editor.id, t.projectId)).resolves.toMatchObject({
      ok: true,
    });
    await expect(ownToken(database, t.editor.id, t.projectId)).resolves.toBeUndefined();
    await expect(ownToken(database, t.owner.id, t.projectId)).resolves.toBeDefined();
  });

  it('shows nobody a token of someone else’s', async () => {
    const t = await team(database);
    await connect(deps(), t.owner.id, t.projectId, to('asha/site', TOKENS.owner));
    for (const person of [t.editor, t.contributor, t.stranger]) {
      await expect(ownToken(database, person.id, t.projectId)).resolves.toBeUndefined();
    }
  });

  describe('a project made and connected at once', () => {
    const ROOM = { projectsPerPerson: 100 };
    const input = (
      fields: Partial<Record<'name' | 'description' | 'repository' | 'token', string>>,
      shared = true,
    ) => ({
      name: 'Field notes',
      description: 'Notes from the field',
      repository: 'https://github.com/asha/site',
      token: TOKENS.owner,
      shared,
      ...fields,
    });
    /** Someone with no project yet. */
    const newcomer = async () => (await team(database)).stranger;
    const tokensOf = (personId: string) =>
      dbAll(
        database,
        sql`SELECT id FROM ${appTable(database, 'github_token')} WHERE person_id = ${personId}`,
      );

    it('is made, owned by its maker, and connected with their token to the default branch, shared as they chose', async () => {
      const dana = await newcomer();
      const made = await createConnected(deps(), dana.id, input({}), ROOM);
      if (!made.ok) throw new Error(made.error);
      expect(made.value.warnings).toEqual([]);
      await expect(getProject(database, dana.id, made.value.id)).resolves.toMatchObject({
        name: 'Field notes',
        description: 'Notes from the field',
        role: 'owner',
        tokenShared: true,
        repository: { owner: 'asha', name: 'site', branch: 'main' },
      });
      await expect(stored(made.value.id, dana.id)).resolves.toBe(TOKENS.owner);
    });

    it('keeps the token to its maker when they choose not to share it', async () => {
      const dana = await newcomer();
      const made = await createConnected(deps(), dana.id, input({}, false), ROOM);
      if (!made.ok) throw new Error(made.error);
      await expect(getProject(database, dana.id, made.value.id)).resolves.toMatchObject({
        tokenShared: false,
      });
    });

    it('lends the token, shared, to an editor who joins later: they publish with it, and never hold it', async () => {
      const dana = await newcomer();
      const ben = (await team(database)).editor;
      const made = await createConnected(deps(), dana.id, input({}), ROOM);
      if (!made.ok) throw new Error(made.error);
      await dbRun(
        database,
        sql`INSERT INTO ${appTable(database, 'member')} (project_id, person_id, role, added_at) VALUES (${made.value.id}, ${ben.id}, 'editor', 1)`,
      );
      // Ben keeps no token, and is shown none: his own page has nothing to show.
      await expect(ownToken(database, ben.id, made.value.id)).resolves.toBeUndefined();
      const used = await withRepository(
        deps(),
        ben.id,
        made.value.id,
        'publish',
        async (provider) => (await provider.token()).login,
      );
      expect(used).toMatchObject({ status: 'done', value: 'asha' });
    });

    it('keeps nothing, neither project nor token, when GitHub does not take the token', async () => {
      const dana = await newcomer();
      const refused = await createConnected(
        deps(),
        dana.id,
        input({ token: 'ghp_test_wrong_token' }),
        ROOM,
      );
      expect(refused.ok).toBe(false);
      await expect(listProjects(database, dana.id)).resolves.toEqual([]);
      await expect(tokensOf(dana.id)).resolves.toEqual([]);
    });

    it.each([
      ['no name', { name: '  ' }, 'Give the project a name.'],
      ['a description of two lines', { description: 'One\ntwo' }, 'one line of text'],
      ['no repository', { repository: 'site' }, NOT_A_REPOSITORY],
      ['no token', { token: 'short' }, 'Paste the whole token'],
    ])('asks GitHub nothing, and makes nothing, for %s', async (_, fields, error) => {
      const dana = await newcomer();
      const from = github.requests.length;
      const refused = await createConnected(deps(), dana.id, input(fields), ROOM);
      expect(refused.ok ? '' : refused.error).toContain(error);
      expect(github.requests).toHaveLength(from);
      await expect(listProjects(database, dana.id)).resolves.toEqual([]);
    });

    it('asks GitHub nothing for someone who owns as many projects as one may', async () => {
      const dana = await newcomer();
      const from = github.requests.length;
      const refused = await createConnected(deps(), dana.id, input({}), { projectsPerPerson: 0 });
      expect(refused.ok ? '' : refused.error).toContain('is the most one person may own');
      expect(github.requests).toHaveLength(from);
    });

    it('is made, and says what GitHub warns of, for a token that cannot read builds', async () => {
      const dana = await newcomer();
      const made = await createConnected(deps(), dana.id, input({ token: TOKENS.noReports }), ROOM);
      if (!made.ok) throw new Error(made.error);
      expect(made.value.warnings).toEqual([expect.stringContaining('Commit statuses: read')]);
      await expect(getProject(database, dana.id, made.value.id)).resolves.toMatchObject({
        repository: { owner: 'asha', name: 'site' },
      });
    });

    it('stops asking GitHub after too many tries, as connecting does', async () => {
      const dana = await newcomer();
      for (let n = 0; n < CHECKING.limit; n++) {
        await createConnected(deps(), dana.id, input({ token: 'ghp_test_wrong_token' }), ROOM);
      }
      const from = github.requests.length;
      const refused = await createConnected(deps(), dana.id, input({}), ROOM);
      expect(refused.ok ? '' : refused.error).toContain('Too many');
      expect(github.requests).toHaveLength(from);
      await expect(listProjects(database, dana.id)).resolves.toEqual([]);
    });
  });

  it('stops checking after too many tries', async () => {
    const t = await team(database);
    for (let n = 0; n < CHECKING.limit; n++) {
      await connect(deps(), t.owner.id, t.projectId, to('asha/site', 'ghp_test_wrong_token'));
    }
    const from = github.requests.length;
    const outcome = await connect(deps(), t.owner.id, t.projectId, to('asha/site', TOKENS.owner));
    expect(outcome.ok ? '' : outcome.error).toContain('Too many');
    expect(github.requests).toHaveLength(from);
  });

  it('leaves a token in no row, answer or log, in any plain form', async () => {
    const written: unknown[] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation((...args) => void written.push(args)),
    );
    const t = await team(database);
    const answers = [
      await connect(deps(), t.owner.id, t.projectId, to('asha/site', TOKENS.owner)),
      await createConnected(
        deps(),
        t.stranger.id,
        { name: 'Dana’s', repository: 'asha/site', token: TOKENS.editor, shared: true },
        { projectsPerPerson: 100 },
      ),
      await createConnected(
        deps(),
        t.stranger.id,
        { name: 'Dana’s', repository: 'asha/site', token: TOKENS.readOnly, shared: false },
        { projectsPerPerson: 100 },
      ),
      await saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.editor }),
      await saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.noReports }),
      await saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.readOnly }),
      await ownToken(database, t.owner.id, t.projectId),
    ];
    github.failNext({ status: 500 });
    answers.push(await saveOwnToken(deps(), t.editor.id, t.projectId, { token: TOKENS.editor }));
    const rows: unknown[] = [];
    for (const table of APP_TABLES) {
      rows.push(await dbAll(database, sql`SELECT * FROM ${appTable(database, table)}`));
    }
    spies.forEach((spy) => spy.mockRestore());
    const everything = JSON.stringify([answers, rows, written]);
    // The search is of what holds something: the last four characters are there to be shown.
    expect(everything).toContain(TOKENS.owner.slice(-4));
    for (const token of Object.values(TOKENS)) {
      for (const form of ['utf8', 'base64', 'base64url', 'hex'] as const) {
        expect(everything, `${form} of ${token}`).not.toContain(Buffer.from(token).toString(form));
      }
    }
  });
});
