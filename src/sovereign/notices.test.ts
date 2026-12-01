import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CORE_PROVIDER } from '@sovereignfs/auth/core';
import { makeAuth, type TestAuth } from '../auth/test-support';
import { testTarget } from '../db/test-support';
import { RateLimiter, type Limiter } from '../limits/rate';
import { ensurePerson, personOfAccount } from '../people/people';
import { createProject } from '../projects/projects';
import { coreWorld, type CoreWorld } from '../testing/core/world';
import { sql } from 'drizzle-orm';
import { dbAll, dbRun } from '../db/exec';
import { appTable } from '../db/tables';
import { buildNotices, type Notices } from './notices';
import { MAX_BODY_BYTES } from './guards';

/**
 * **Core's notices** (DESIGN.md §13.3), end to end through the real wiring (`buildNotices`): `@sovereignfs/auth`'s `coreNotices` against the
 * SDK's fake core, behind Plainwrite's guards, ending sessions through better-auth's store and deleting the person with the routine
 * of 2.4. What is checked is what the notices promise: whose sessions end and nobody else's, that a deletion leaves nothing personal, that
 * core's retry is harmless, that a notice cannot be replayed even by another process, and that a forged or oversized one does nothing.
 */
const { leg } = testTarget();
let n = 0;

describe(`core’s notices (${leg})`, () => {
  let world: CoreWorld;
  let t: TestAuth;
  const dropped: string[] = [];
  beforeAll(async () => {
    world = coreWorld();
    t = await makeAuth({
      core: {
        url: world.core.url,
        clientId: world.core.credentials.clientId,
        clientSecret: world.core.credentials.clientSecret,
        sovereign: world.sovereign,
      },
    });
  });
  afterAll(() => t.close());

  /** As the server makes them: a restarted process is another call, with nothing of the first in memory. */
  const make = (limiter: Limiter | undefined = new RateLimiter(t.app)): Notices =>
    buildNotices({
      auth: t.auth,
      authStore: t.store,
      app: t.app,
      coreUrl: world.core.url,
      clientId: world.core.credentials.clientId,
      limiter,
      fetch: world.core.fetch,
      dropRefreshToken: (sub) => {
        dropped.push(sub);
        return Promise.resolve();
      },
    });

  const at = () => (t.store.family === 'postgres' ? new Date() : Date.now());
  const later = () =>
    t.store.family === 'postgres' ? new Date(Date.now() + 86_400_000) : Date.now() + 86_400_000;

  /** An account that came in through core as `sub`, with its person here and `sessions` sessions, each with the record a sign-in through core leaves. */
  async function viaCore(name: string, sub: string, sessions = 2) {
    n += 1;
    const accountId = `account-${n}`;
    const email = `${name.toLowerCase()}${n}@core.test`;
    await t.store.run(
      'INSERT INTO users (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [accountId, name, email, t.store.family === 'postgres' ? true : 1, at(), at()],
    );
    await t.store.run(
      'INSERT INTO accounts (id, account_id, provider_id, user_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [`a-${accountId}`, sub, CORE_PROVIDER, accountId, at(), at()],
    );
    for (let i = 0; i < sessions; i++) {
      await t.store.run(
        'INSERT INTO sessions (id, expires_at, token, created_at, updated_at, user_id) VALUES (?, ?, ?, ?, ?, ?)',
        [`s${i}-${accountId}`, later(), `t${i}-${accountId}`, at(), at(), accountId],
      );
      await t.store.run(
        'INSERT INTO sv_core_sign_ins (session_id, sub, sid, checked_at) VALUES (?, ?, ?, ?)',
        [`s${i}-${accountId}`, sub, `sid-${i}-${accountId}`, Date.now()],
      );
    }
    const person = await ensurePerson(t.app, { id: accountId, name, email });
    return { accountId, person };
  }
  const sessionsOf = async (accountId: string) =>
    (await t.store.run('SELECT id FROM sessions WHERE user_id = ?', [accountId])).rows.length;

  const form = (field: string, token: string) =>
    new Request('https://write.example.org/api/sovereign/notice', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ [field]: token }).toString(),
    });

  it('a logout notice ends every session of the person it names, and no one else’s, and drops their refresh token', async () => {
    const notices = make();
    const ada = await viaCore('Ada', 'sub-ada', 3);
    const grace = await viaCore('Grace', 'sub-grace', 2);
    const reply = await notices.backChannelLogout(
      form('logout_token', await world.core.logoutToken({ sub: 'sub-ada' })),
    );
    expect(reply.status).toBe(200);
    expect(await sessionsOf(ada.accountId)).toBe(0);
    expect(await sessionsOf(grace.accountId)).toBe(2);
    expect(dropped).toContain('sub-ada');
    // The account is theirs still: they can sign in again.
    const account = await t.store.run('SELECT id FROM accounts WHERE user_id = ?', [ada.accountId]);
    expect(account.rows).toHaveLength(1);
  });

  it('a logout notice for a person nobody here knows is answered 200 and ends nothing', async () => {
    const lin = await viaCore('Lin', 'sub-lin', 1);
    const reply = await make().backChannelLogout(
      form('logout_token', await world.core.logoutToken({ sub: 'sub-nobody' })),
    );
    expect(reply.status).toBe(200);
    expect(await sessionsOf(lin.accountId)).toBe(1);
  });

  it('a logout notice that names only a core session ends that session, and the person’s others stay', async () => {
    const ada = await viaCore('AdaS', 'sub-ada-s', 2);
    const reply = await make().backChannelLogout(
      form('logout_token', await world.core.logoutToken({ sid: `sid-0-${ada.accountId}` })),
    );
    expect(reply.status).toBe(200);
    expect(await sessionsOf(ada.accountId)).toBe(1);
  });

  it('an account-deleted notice leaves nothing personal, a project of theirs with others passes on, and one of theirs alone is deleted', async () => {
    const notices = make();
    const ada = await viaCore('AdaD', 'sub-ada-d', 2);
    const grace = await viaCore('GraceD', 'sub-grace-d', 1);
    const shared = await createProject(t.app, ada.person.id, 'Shared', { projectsPerPerson: 100 });
    const alone = await createProject(t.app, ada.person.id, 'Alone', { projectsPerPerson: 100 });
    if (!shared.ok || !alone.ok) throw new Error('no project');
    await dbRun(
      t.app,
      sql`INSERT INTO ${appTable(t.app, 'member')} (project_id, person_id, role, added_at) VALUES (${shared.value.id}, ${grace.person.id}, 'editor', 1)`,
    );

    const reply = await notices.accountDeleted(
      form('account_deleted_token', await world.core.accountDeletedToken({ sub: 'sub-ada-d' })),
    );
    expect(reply.status).toBe(200);

    // The sign-in's store: nothing of Ada's.
    for (const [table, column] of [
      ['users', 'id'],
      ['accounts', 'user_id'],
      ['sessions', 'user_id'],
    ] as const) {
      expect(
        (await t.store.run(`SELECT 1 FROM ${table} WHERE ${column} = ?`, [ada.accountId])).rows,
        table,
      ).toHaveLength(0);
    }
    expect(
      (await t.store.run('SELECT 1 FROM sv_core_sign_ins WHERE sub = ?', ['sub-ada-d'])).rows,
    ).toHaveLength(0);
    // The person: a name and no account, and no address.
    expect(await personOfAccount(t.app, ada.accountId)).toBeUndefined();
    const left = await dbAll<{ name: string; email: string | null }>(
      t.app,
      sql`SELECT name, email FROM ${appTable(t.app, 'person')} WHERE id = ${ada.person.id}`,
    );
    expect(left[0]?.name).toBe('AdaD');
    expect(left[0]?.email ?? '').toBe('');
    // The project with another member passes to them; the one with no one else is gone.
    const owner = await dbAll<{ owner_id: string }>(
      t.app,
      sql`SELECT owner_id FROM ${appTable(t.app, 'project')} WHERE id = ${shared.value.id} AND deleted_at IS NULL`,
    );
    expect(owner[0]?.owner_id).toBe(grace.person.id);
    const gone = await dbAll(
      t.app,
      sql`SELECT 1 FROM ${appTable(t.app, 'project')} WHERE id = ${alone.value.id} AND deleted_at IS NULL`,
    );
    expect(gone).toHaveLength(0);
    expect(await sessionsOf(grace.accountId)).toBe(1);

    // Core sends a deletion until it is answered, with a new token each time: the second finds nobody and is answered 200 too.
    const again = await notices.accountDeleted(
      form('account_deleted_token', await world.core.accountDeletedToken({ sub: 'sub-ada-d' })),
    );
    expect(again.status).toBe(200);
  });

  it('a notice cannot be replayed, even to another process that has just started', async () => {
    const ada = await viaCore('AdaR', 'sub-ada-r', 1);
    const token = await world.core.logoutToken({ sub: 'sub-ada-r' });
    expect((await make().backChannelLogout(form('logout_token', token))).status).toBe(200);
    expect(await sessionsOf(ada.accountId)).toBe(0);
    // They sign in through core again; the same token, to a process that has just started, must not end that session.
    await t.store.run(
      'INSERT INTO sessions (id, expires_at, token, created_at, updated_at, user_id) VALUES (?, ?, ?, ?, ?, ?)',
      [
        `again-${ada.accountId}`,
        later(),
        `again-token-${ada.accountId}`,
        at(),
        at(),
        ada.accountId,
      ],
    );
    await t.store.run(
      'INSERT INTO sv_core_sign_ins (session_id, sub, sid, checked_at) VALUES (?, ?, ?, ?)',
      [`again-${ada.accountId}`, 'sub-ada-r', 'sid-again', Date.now()],
    );
    const replay = await make().backChannelLogout(form('logout_token', token));
    expect(replay.status).toBe(400);
    expect(await sessionsOf(ada.accountId)).toBe(1);
  });

  it('a notice that is wrong in any way ends and deletes nothing', async () => {
    const notices = make();
    const ada = await viaCore('AdaW', 'sub-ada-w', 2);
    for (const wrong of ['signature', 'audience', 'expired', 'type'] as const) {
      const logout = await notices.backChannelLogout(
        form('logout_token', await world.core.logoutToken({ sub: 'sub-ada-w' }, { wrong })),
      );
      const deleted = await notices.accountDeleted(
        form(
          'account_deleted_token',
          await world.core.accountDeletedToken({ sub: 'sub-ada-w' }, { wrong }),
        ),
      );
      expect([logout.status, deleted.status], wrong).toEqual([400, 400]);
    }
    expect(await sessionsOf(ada.accountId)).toBe(2);
    expect(
      (await t.store.run('SELECT id FROM users WHERE id = ?', [ada.accountId])).rows,
    ).toHaveLength(1);
  });

  it('refuses a body larger than a notice can be, unread, and ends nothing', async () => {
    const ada = await viaCore('AdaB', 'sub-ada-b', 1);
    const token = await world.core.logoutToken({ sub: 'sub-ada-b' });
    const big = await make().backChannelLogout(
      new Request('https://write.example.org/api/sovereign/backchannel-logout', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: `${new URLSearchParams({ logout_token: token }).toString()}&pad=${'x'.repeat(MAX_BODY_BYTES + 1024)}`,
      }),
    );
    expect(big.status).toBe(413);
    expect(await sessionsOf(ada.accountId)).toBe(1);
  });

  it('answers 429 with when to try again once the rate is used up, and ends nothing', async () => {
    const ada = await viaCore('AdaL', 'sub-ada-l', 1);
    const refusing: Limiter = { take: () => Promise.resolve({ ok: false, retryAfterMs: 12_000 }) };
    const reply = await make(refusing).backChannelLogout(
      form('logout_token', await world.core.logoutToken({ sub: 'sub-ada-l' })),
    );
    expect(reply.status).toBe(429);
    expect(reply.headers.get('retry-after')).toBe('12');
    expect(await sessionsOf(ada.accountId)).toBe(1);
  });
});
