import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeAuth, type TestAuth } from '../auth/test-support';
import { dbAll, dbRun } from '../db/exec';
import { appTable } from '../db/tables';
import { APP_TABLES, AUTH_TABLES, testTarget } from '../db/test-support';
import { MemoryMailer } from '../mail/memory';
import { personOfAccount, setCommitIdentity } from '../people/people';
import { acceptInvitation, createInvitation, invitationIsWaiting } from '../projects/invitations';
import { finishDeletions } from '../projects/lifecycle';
import { createProject, getProject, listProjects } from '../projects/projects';
import { deleteAccount } from './delete-account';

/**
 * Deleting an account (DESIGN.md §16): a row of every table of both stores is made for a person, the account is deleted, and nothing
 * personal of it is left anywhere, while others keep what is theirs. A table added without being handled here fails the first test.
 */
const { leg } = testTarget();
const LIMITS = { projectsPerPerson: 20, projectMembers: 50 };
const EMAIL = 'leaving.person@example.com';
const COMMIT = 'commits@leaving.example';
const SUB = 'core-sub-of-the-leaver';

describe(`deleting an account (${leg})`, () => {
  let t: TestAuth;
  beforeAll(async () => {
    t = await makeAuth({ mailer: new MemoryMailer() });
  });
  afterAll(async () => t.close());

  /** An account made as a person makes one, with its id. */
  async function account(name: string, email: string) {
    const reply = await t
      .client()
      .from(`10.1.1.${email.length}`)
      .post('/api/auth/sign-up/email', { name, email, password: 'correct horse battery' });
    expect(reply.status).toBe(200);
    const { rows } = await t.store.run('SELECT id FROM users WHERE email = ?', [email]);
    const id = String(rows[0]?.id);
    await t.store.run('UPDATE users SET email_verified = ? WHERE id = ?', [
      t.store.family === 'postgres' ? true : 1,
      id,
    ]);
    const person = await personOfAccount(t.app, id);
    if (!person) throw new Error('no person');
    return { accountId: id, personId: person.id, email };
  }

  const value = <T>(outcome: { ok: true; value: T } | { ok: false; error: string }): T => {
    if (!outcome.ok) throw new Error(outcome.error);
    return outcome.value;
  };

  /** A row in each of the sign-in's tables that holds something of this account, beside what signing up made. */
  async function seedSignIn(userId: string) {
    const family = t.store.family;
    const when = family === 'postgres' ? new Date().toISOString() : Date.now();
    const yes = family === 'postgres' ? false : 0;
    const run = (statement: string, args: unknown[]) => t.store.run(statement, args as never);
    // A session, and what hangs from one.
    await run(
      'INSERT INTO sessions (id, expires_at, token, created_at, updated_at, ip_address, user_agent, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [`session-${userId}`, when, `token-${userId}`, when, when, '10.0.0.1', 'a browser', userId],
    );
    await run('INSERT INTO sv_key_secrets (session_id, secret, created_at) VALUES (?, ?, ?)', [
      `session-${userId}`,
      's',
      1,
    ]);
    await run(
      'INSERT INTO sv_core_sign_ins (session_id, sub, sid, id_token, checked_at) VALUES (?, ?, ?, ?, ?)',
      [`session-${userId}`, SUB, 'sid', 'id-token', 1],
    );
    await run(
      "INSERT INTO accounts (id, account_id, provider_id, user_id, created_at, updated_at) VALUES (?, ?, 'sovereign', ?, ?, ?)",
      [`link-${userId}`, SUB, userId, when, when],
    );
    await run(
      'INSERT INTO passkeys (id, public_key, user_id, credential_id, counter, device_type, backed_up) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [`passkey-${userId}`, 'k', userId, `cred-${userId}`, 0, 'singleDevice', yes],
    );
    await run('INSERT INTO two_factors (id, secret, backup_codes, user_id) VALUES (?, ?, ?, ?)', [
      `2fa-${userId}`,
      's',
      'c',
      userId,
    ]);
    await run('INSERT INTO sv_legacy_passwords (user_id, until) VALUES (?, ?)', [userId, 1]);
    await run(
      'INSERT INTO sv_key_accounts (user_id, suite, unlock_salt, signing_public, signing_private, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [userId, 1, 's', 'p', 'k', 1],
    );
    await run(
      'INSERT INTO sv_key_wraps (user_id, way, wrap_id, record, created_at) VALUES (?, ?, ?, ?, ?)',
      [userId, 'password', 'w', 'r', 1],
    );
    await run(
      'INSERT INTO sv_key_apps (user_id, client_id, app_key, identity, signature, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [userId, 'app', 'k', 'i', 's', 1],
    );
    await run(
      'INSERT INTO verifications (id, identifier, value, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [`v-${userId}`, 'reset-password:abc', userId, when, when, when],
    );
    await run('INSERT INTO rate_limits (id, key, count, last_request) VALUES (?, ?, ?, ?)', [
      `r-${userId}`,
      `confirm-password|${userId}`,
      1,
      1,
    ]);
    await run('INSERT INTO sv_tokens (sub, sealed, fingerprint) VALUES (?, ?, ?)', [SUB, 'x', 'f']);
    await run('INSERT INTO sv_sessions (id, kind, sub, data, expires_at) VALUES (?, ?, ?, ?, ?)', [
      'pending',
      'sign-in',
      SUB,
      '{}',
      9_999_999_999_999,
    ]);
    await run('INSERT INTO sv_core_notices (jti, expires_at) VALUES (?, ?)', ['jti-1', 1]);
  }

  const allOf = async () => {
    const found: Record<string, unknown[]> = {};
    for (const table of APP_TABLES) {
      found[`app ${table}`] = await dbAll(t.app, sql`SELECT * FROM ${appTable(t.app, table)}`);
    }
    for (const table of AUTH_TABLES) {
      found[`auth ${table}`] = (await t.store.run(`SELECT * FROM ${table}`)).rows;
    }
    return found;
  };

  /**
   * The tables that never hold anything of a person: what was migrated, the instance's own vault settings, and the ids of core's notices
   * already seen.
   */
  const OF_NOBODY = (name: string) => /migrations$|sv_key_settings$|sv_core_notices$/.test(name);

  it('leaves nothing personal of the account, and others what is theirs, however often it runs', async () => {
    const leaver = await account('Leaving Person', EMAIL);
    const editor = await account('Ed', 'editor@example.com');
    const writer = await account('Wren', 'writer@example.com');

    // Projects: one with an editor and a contributor, one alone, and one of another's that they are in.
    const shared = value(await createProject(t.app, leaver.personId, 'Shared', LIMITS));
    const alone = value(await createProject(t.app, leaver.personId, 'Alone', LIMITS));
    const theirs = value(await createProject(t.app, editor.personId, 'Theirs', LIMITS));
    const join = async (owner: string, project: string, who: typeof writer, role: string) => {
      const made = value(await createInvitation(t.app, owner, project, { email: who.email, role }));
      await acceptInvitation(t.app, who.personId, made.token, LIMITS);
    };
    // The contributor joined first, so that longest as a member is not what chooses.
    await join(leaver.personId, shared.id, writer, 'contributor');
    await join(leaver.personId, shared.id, editor, 'editor');
    await join(editor.personId, theirs.id, leaver, 'editor');
    const waitingByThem = value(
      await createInvitation(t.app, leaver.personId, shared.id, {
        email: 'friend@example.com',
        role: 'editor',
      }),
    );
    // One waiting for their address, in a project they are not in.
    const elsewhere = value(await createProject(t.app, editor.personId, 'Elsewhere', LIMITS));
    const waitingForThem = value(
      await createInvitation(t.app, editor.personId, elsewhere.id, {
        email: EMAIL.toUpperCase(),
        role: 'editor',
      }),
    );
    await setCommitIdentity(t.app, leaver.personId, { name: 'LP', email: COMMIT });
    for (const [project, person, id, login] of [
      [shared.id, leaver.personId, 'token-a', 'leaver-login'],
      [theirs.id, leaver.personId, 'token-b', 'leaver-login'],
      [theirs.id, editor.personId, 'token-c', 'editor-login'],
    ] as const) {
      await dbRun(
        t.app,
        sql`INSERT INTO ${appTable(t.app, 'github_token')} (id, project_id, person_id, secret, kind, login, github_id, last4, state, checked_at, created_at)
            VALUES (${id}, ${project}, ${person}, 'sealed', 'classic', ${login}, 1, 'abcd', 'working', 1, 1)`,
      );
    }
    await dbRun(
      t.app,
      sql`INSERT INTO ${appTable(t.app, 'repo_cache')} (project_id, kind, sha, value, read_at) VALUES (${alone.id}, 'blob', 's', 'v', 1)`,
    );
    await dbRun(
      t.app,
      sql`INSERT INTO ${appTable(t.app, 'notice')} (id, person_id, project_id, kind, created_at) VALUES ('n', ${leaver.personId}, ${theirs.id}, 'sharing-off', 1)`,
    );
    // A draft of theirs, in the project that passes on: a draft is the project's (§8), so it stays there, not with them.
    await dbRun(
      t.app,
      sql`INSERT INTO ${appTable(t.app, 'draft')} (id, project_id, collection, path, kind, base_sha, fields, version, created_by, updated_by, created_at, updated_at)
          VALUES ('d', ${shared.id}, 'posts', 'posts/one.md', 'edit', 'sha', '{}', 1, ${leaver.personId}, ${leaver.personId}, 1, 1)`,
    );
    // A publish of theirs: history of the project, which keeps who made it by name and nothing else of them (§16).
    await dbRun(
      t.app,
      sql`INSERT INTO ${appTable(t.app, 'publish')} (id, project_id, commit_sha, published_by, token_id, paths, message, state, created_at)
          VALUES ('pb', ${shared.id}, ${'c'.repeat(40)}, ${leaver.personId}, NULL, '[]', 'Publish: Post', 'published', 1)`,
    );
    await dbRun(
      t.app,
      sql`INSERT INTO ${appTable(t.app, 'rate_bucket')} (key, window_start, count) VALUES (${`invite-make:${leaver.personId}`}, 1, 1)`,
    );
    await seedSignIn(leaver.accountId);

    // Every table holds something, so that a table not seeded here, and perhaps not handled, is noticed.
    const before = await allOf();
    for (const [name, rows] of Object.entries(before)) {
      if (!OF_NOBODY(name)) expect(rows.length, name).toBeGreaterThan(0);
    }

    await deleteAccount({ app: t.app, auth: t.store }, leaver.accountId);
    await finishDeletions(t.app);

    const after = await allOf();
    const text = JSON.stringify(after).toLowerCase();
    for (const personal of [
      EMAIL,
      COMMIT,
      SUB,
      leaver.accountId,
      'leaver-login',
      `session-${leaver.accountId}`,
    ]) {
      expect(text).not.toContain(personal.toLowerCase());
    }
    // Their name stays on their person, and their person's id on nothing that acts for them.
    expect(after['app person']).toContainEqual(
      expect.objectContaining({ id: leaver.personId, name: 'Leaving Person', email: '' }),
    );
    // They hold no place, token or notice. (Who added a member stays as an id, which names only them.)
    for (const table of ['member', 'github_token', 'notice']) {
      const theirsStill = (after[`app ${table}`] as { person_id: string }[]).filter(
        (row) => row.person_id === leaver.personId,
      );
      expect(theirsStill, table).toEqual([]);
    }

    // The shared project passed to the editor, the alone one is gone, and the other is as it was.
    await expect(getProject(t.app, editor.personId, shared.id)).resolves.toMatchObject({
      role: 'owner',
    });
    // Their draft in the kept project stays: it is the project's, not theirs (§8). The alone project's would go with it.
    expect(after['app draft']).toContainEqual(
      expect.objectContaining({ id: 'd', project_id: shared.id }),
    );
    await expect(getProject(t.app, writer.personId, shared.id)).resolves.toMatchObject({
      role: 'contributor',
    });
    expect(JSON.stringify(after['app project'])).not.toContain(alone.id);
    expect((await listProjects(t.app, editor.personId)).map((p) => p.name)).toEqual([
      'Elsewhere',
      'Shared',
      'Theirs',
    ]);
    // Neither link they made nor the one made for them works.
    for (const token of [waitingByThem.token, waitingForThem.token]) {
      await expect(invitationIsWaiting(t.app, token)).resolves.toBe(false);
    }
    expect(JSON.stringify(after['app github_token'])).toContain('token-c');
    expect(after['auth users']).toHaveLength(2);

    // Run again, it changes nothing.
    await deleteAccount({ app: t.app, auth: t.store }, leaver.accountId, Date.now() + 1000);
    await expect(allOf()).resolves.toEqual(after);
  });

  it('can be finished by running it again, whatever it had done when it stopped', async () => {
    const leaver = await account('Half Gone', 'half@example.com');
    value(await createProject(t.app, leaver.personId, 'Mine', LIMITS));
    const broken = {
      app: t.app,
      auth: {
        ...t.store,
        // The sessions end, and the last step fails.
        transaction: (() => {
          let calls = 0;
          return <T>(work: Parameters<typeof t.store.transaction<T>>[0]) => {
            calls += 1;
            if (calls === 2) return Promise.reject<T>(new Error('the store went'));
            return t.store.transaction(work);
          };
        })(),
      },
    };
    await expect(deleteAccount(broken, leaver.accountId)).rejects.toThrow('the store went');
    // The account is still there to ask again, and again asking finishes it.
    expect(
      (await t.store.run('SELECT id FROM users WHERE id = ?', [leaver.accountId])).rows,
    ).toHaveLength(1);
    await deleteAccount({ app: t.app, auth: t.store }, leaver.accountId);
    expect(
      (await t.store.run('SELECT id FROM users WHERE id = ?', [leaver.accountId])).rows,
    ).toHaveLength(0);
    await expect(personOfAccount(t.app, leaver.accountId)).resolves.toBeUndefined();
  });
});
