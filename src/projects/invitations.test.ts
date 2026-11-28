import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';
import { makeStore, testTarget } from '../db/test-support';
import { ensurePerson } from '../people/people';
import { invitationIn, TOKEN_PATTERN } from './invite-path';
import {
  acceptInvitation,
  createInvitation,
  hashToken,
  INVITATION_TTL_MS,
  invitationAdmits,
  invitationIsWaiting,
  MAX_WAITING_INVITATIONS,
  previewInvitation,
  revokeInvitation,
  waitingInvitations,
} from './invitations';
import { changeRole, listMembers } from './members';
import { createProject, getProject, NOT_FOUND } from './projects';

const { leg } = testTarget();
const LIMITS = { projectMembers: 3 };
const NOW = 1_700_000_000_000;

describe(`invitations (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  let made = 0;
  beforeAll(async () => {
    store = await makeStore();
    database = store.database;
  });
  afterAll(async () => store.close());

  async function someone(name: string) {
    made += 1;
    const account = { id: `account-${made}`, name, email: `person${made}@example.com` };
    return ensurePerson(database, account);
  }
  async function setUp() {
    const asha = await someone('Asha');
    const project = await createProject(database, asha.id, 'Secret site', {
      projectsPerPerson: 50,
    });
    if (!project.ok) throw new Error(project.error);
    return { asha, projectId: project.value.id };
  }
  async function invite(
    actingId: string,
    projectId: string,
    role = 'editor',
    email = `invited${++made}@example.com`,
  ) {
    const outcome = await createInvitation(database, actingId, projectId, { email, role }, NOW);
    if (!outcome.ok) throw new Error(outcome.error);
    return outcome.value;
  }
  const accept = (personId: string, token: string, now = NOW + 1) =>
    acceptInvitation(database, personId, token, LIMITS, now);

  it('has a token that is given once and stored only as its hash', async () => {
    const { asha, projectId } = await setUp();
    const invitation = await invite(asha.id, projectId);
    expect(invitation.token).toMatch(TOKEN_PATTERN);
    expect(invitationIn(`/invite/${invitation.token}`)).toBe(invitation.token);
    const rows = await dbAll(
      database,
      sql`SELECT * FROM ${appTable(database, 'invitation')} WHERE id = ${invitation.id}`,
    );
    expect(JSON.stringify(rows)).not.toContain(invitation.token);
    expect(rows[0]).toMatchObject({ token_hash: hashToken(invitation.token) });
    const [listed] = await waitingInvitations(database, asha.id, projectId, NOW);
    expect(listed).toEqual({
      id: invitation.id,
      email: invitation.email,
      role: 'editor',
      expiresAt: NOW + INVITATION_TTL_MS,
    });
  });

  it('is claimed once, by whoever holds it, with the role it names', async () => {
    const { asha, projectId } = await setUp();
    const { token } = await invite(asha.id, projectId, 'contributor');
    const ben = await someone('Ben');
    await expect(accept(ben.id, token)).resolves.toEqual({ status: 'joined', projectId });
    await expect(getProject(database, ben.id, projectId)).resolves.toMatchObject({
      role: 'contributor',
    });
    for (const again of [ben.id, (await someone('Chen')).id]) {
      await expect(accept(again, token)).resolves.toEqual({ status: 'invalid' });
    }
    await expect(listMembers(database, asha.id, projectId)).resolves.toHaveLength(2);
    await expect(waitingInvitations(database, asha.id, projectId, NOW)).resolves.toEqual([]);
  });

  it('shows who invited and nothing else, while it waits', async () => {
    const { asha, projectId } = await setUp();
    const { token } = await invite(asha.id, projectId);
    await expect(previewInvitation(database, token, NOW)).resolves.toEqual({ invitedBy: 'Asha' });
    await expect(invitationIsWaiting(database, token, NOW)).resolves.toBe(true);
  });

  it('admits a new account only for the address it was sent to, while it waits', async () => {
    const { asha, projectId } = await setUp();
    const { token } = await invite(asha.id, projectId, 'editor', 'Ben.Silva@example.com');
    const admits = (email: string, now = NOW) => invitationAdmits(database, token, email, now);
    await expect(admits('ben.silva@example.com')).resolves.toBe(true);
    await expect(admits('chen@example.com')).resolves.toBe(false);
    await expect(admits('ben.silva@example.com', NOW + INVITATION_TTL_MS)).resolves.toBe(false);
    await accept((await someone('Ben')).id, token);
    await expect(admits('ben.silva@example.com')).resolves.toBe(false);
  });

  it('does not work once expired, revoked, used or made up, and says nothing of which', async () => {
    const { asha, projectId } = await setUp();
    const expired = await invite(asha.id, projectId);
    const revoked = await invite(asha.id, projectId);
    const used = await invite(asha.id, projectId);
    await revokeInvitation(database, asha.id, projectId, revoked.id, NOW);
    await accept((await someone('Ben')).id, used.token);
    const end = NOW + INVITATION_TTL_MS;
    await expect(invitationIsWaiting(database, expired.token, end - 1)).resolves.toBe(true);
    const chen = await someone('Chen');
    for (const [token, now] of [
      [expired.token, end],
      [revoked.token, NOW],
      [used.token, NOW],
      ['a'.repeat(43), NOW],
      ['short', NOW],
      [`${expired.token} `, NOW],
    ] as const) {
      await expect(previewInvitation(database, token, now)).resolves.toBeUndefined();
      await expect(accept(chen.id, token, now)).resolves.toEqual({ status: 'invalid' });
    }
    await expect(getProject(database, chen.id, projectId)).resolves.toBeUndefined();
  });

  it.each(['editor', 'contributor', 'stranger'])(
    'is made, listed and revoked by the owner alone, not by a %s',
    async (who) => {
      const { asha, projectId } = await setUp();
      const ben = await someone('Ben');
      if (who !== 'stranger') {
        await accept(ben.id, (await invite(asha.id, projectId, who)).token);
      }
      const waiting = await invite(asha.id, projectId);
      await expect(
        createInvitation(database, ben.id, projectId, { email: 'x@example.com', role: 'editor' }),
      ).resolves.toEqual({ ok: false, error: NOT_FOUND });
      await expect(waitingInvitations(database, ben.id, projectId, NOW)).resolves.toEqual([]);
      await expect(revokeInvitation(database, ben.id, projectId, waiting.id, NOW)).resolves.toEqual(
        { ok: false, error: NOT_FOUND },
      );
      await expect(invitationIsWaiting(database, waiting.token, NOW)).resolves.toBe(true);
    },
  );

  it('is revoked only through its own project', async () => {
    const one = await setUp();
    const two = await setUp();
    const theirs = await invite(two.asha.id, two.projectId);
    await expect(
      revokeInvitation(database, one.asha.id, one.projectId, theirs.id, NOW),
    ).resolves.toEqual({ ok: false, error: NOT_FOUND });
    await expect(invitationIsWaiting(database, theirs.token, NOW)).resolves.toBe(true);
  });

  it('wants an address and a role that can be given, and not a member’s address', async () => {
    const { asha, projectId } = await setUp();
    const ask = (email: string, role = 'editor') =>
      createInvitation(database, asha.id, projectId, { email, role }, NOW);
    for (const email of ['', 'ben', 'ben@example', 'a b@example.com', 'a@b.co, c@d.co']) {
      await expect(ask(email)).resolves.toMatchObject({
        ok: false,
        error: expect.stringContaining('email address'),
      });
    }
    await expect(ask('ben@example.com', 'owner')).resolves.toMatchObject({ ok: false });
    await expect(ask(asha.email.toUpperCase())).resolves.toEqual({
      ok: false,
      error: 'Someone with that address is a member already.',
    });
    await expect(waitingInvitations(database, asha.id, projectId, NOW)).resolves.toEqual([]);
  });

  it('waits in no greater number than the most, even when made at once', async () => {
    const { asha, projectId } = await setUp();
    const outcomes = await Promise.all(
      Array.from({ length: MAX_WAITING_INVITATIONS + 4 }, (_, n) =>
        createInvitation(
          database,
          asha.id,
          projectId,
          { email: `many${n}@example.com`, role: 'editor' },
          NOW,
        ),
      ),
    );
    expect(outcomes.filter((each) => each.ok)).toHaveLength(MAX_WAITING_INVITATIONS);
    await expect(waitingInvitations(database, asha.id, projectId, NOW)).resolves.toHaveLength(
      MAX_WAITING_INVITATIONS,
    );
  });

  it('is left waiting for someone else when a member opens it', async () => {
    const { asha, projectId } = await setUp();
    const { token } = await invite(asha.id, projectId, 'contributor');
    await expect(accept(asha.id, token)).resolves.toEqual({ status: 'already', projectId });
    await expect(getProject(database, asha.id, projectId)).resolves.toMatchObject({
      role: 'owner',
    });
    await expect(invitationIsWaiting(database, token, NOW)).resolves.toBe(true);
  });

  it('is accepted by one of two who try at once', async () => {
    const { asha, projectId } = await setUp();
    const { token } = await invite(asha.id, projectId);
    const people = [await someone('Ben'), await someone('Chen')];
    const outcomes = await Promise.all(people.map((person) => accept(person.id, token)));
    expect(outcomes.map((each) => each.status).sort()).toEqual(['invalid', 'joined']);
    await expect(listMembers(database, asha.id, projectId)).resolves.toHaveLength(2);
  });

  it('is refused, and left waiting, when the project has the most members it may, even for several at once', async () => {
    const { asha, projectId } = await setUp();
    const links: Awaited<ReturnType<typeof invite>>[] = [];
    for (let n = 0; n < 4; n++) links.push(await invite(asha.id, projectId));
    const people: Awaited<ReturnType<typeof someone>>[] = [];
    for (let n = 0; n < 4; n++) people.push(await someone(`p${n}`));
    const outcomes = await Promise.all(
      people.map((person, n) => accept(person.id, links[n]?.token ?? '')),
    );
    expect(outcomes.filter((each) => each.status === 'joined')).toHaveLength(2);
    const refused = outcomes.findIndex((each) => each.status === 'refused');
    expect(outcomes[refused]).toMatchObject({
      message: expect.stringContaining('3 is the most'),
    });
    await expect(listMembers(database, asha.id, projectId)).resolves.toHaveLength(3);
    await expect(invitationIsWaiting(database, links[refused]?.token ?? '', NOW)).resolves.toBe(
      true,
    );
  });

  it('gives a role the owner can change afterwards', async () => {
    const { asha, projectId } = await setUp();
    const ben = await someone('Ben');
    await accept(ben.id, (await invite(asha.id, projectId, 'contributor')).token);
    await expect(changeRole(database, asha.id, projectId, ben.id, 'editor')).resolves.toMatchObject(
      { ok: true },
    );
  });
});
