import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';
import { testTarget } from '../db/test-support';
import { MemoryMailer } from '../mail/memory';
import { ensurePerson } from '../people/people';
import {
  createInvitation,
  invitationAdmits,
  invitationIsWaiting,
  revokeInvitation,
} from '../projects/invitations';
import { createProject } from '../projects/projects';
import { heldInRequest, registrationFor } from './policy';
import { resetAddress } from './reset';
import { makeAuth, type TestAuth, type TestClient } from './test-support';

/**
 * Plainwrite's own accounts (DESIGN.md §13.1), over real requests through `auth.handler`, against whichever database the leg runs on:
 * who may make one, the person each makes, and what mail adds. The package's own rules are its own tests'.
 */
const { leg } = testTarget();
const PASSWORD = 'correct horse battery';
const NEW_PASSWORD = 'another long password here';
const HOUR = 60 * 60 * 1000;

let addresses = 0;
/** A visitor from an address of their own: the rate limit is per address. */
const visitor = (t: TestAuth): TestClient =>
  t.client().from(`10.${Math.floor(addresses / 250)}.${(addresses++ % 250) + 1}.1`);

async function signUp(t: TestAuth, email: string, name = 'Asha') {
  const client = visitor(t);
  const reply = await client.post('/api/auth/sign-up/email', { name, email, password: PASSWORD });
  return { client, reply };
}

const people = (t: TestAuth) =>
  dbAll<{ name: string; email: string }>(
    t.app,
    sql`SELECT name, email FROM ${appTable(t.app, 'person')} ORDER BY email`,
  );

const accounts = async (t: TestAuth): Promise<string[]> =>
  (await t.store.run('SELECT email FROM users ORDER BY email')).rows.map((row) =>
    String(row.email),
  );

describe(`open sign-up (${leg})`, () => {
  let t: TestAuth;
  beforeAll(async () => {
    t = await makeAuth({ signUp: 'open' });
  });
  afterAll(async () => t.close());

  it('makes any number of accounts, each signed in at once and with its person', async () => {
    const first = await signUp(t, 'asha@example.com', 'Asha');
    const second = await signUp(t, 'ben@example.com', 'Ben');
    expect([first.reply.status, second.reply.status]).toEqual([200, 200]);
    expect(first.client.signedIn()).toBe(true);
    expect(await people(t)).toEqual([
      { name: 'Asha', email: 'asha@example.com' },
      { name: 'Ben', email: 'ben@example.com' },
    ]);
  });

  it('never takes a password as typed', async () => {
    const reply = await visitor(t).postRaw('/api/auth/sign-up/email', {
      name: 'Cy',
      email: 'cy@example.com',
      password: PASSWORD,
    });
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({ code: 'PASSWORD_NOT_DERIVED' });
    expect(await accounts(t)).not.toContain('cy@example.com');
  });

  it('sends no mail and offers no reset without a mail server', async () => {
    const asked = await visitor(t).post('/api/auth/request-password-reset', {
      email: 'asha@example.com',
      redirectTo: '/reset-password',
    });
    expect(asked.status).toBe(503);
    expect(asked.body).toMatchObject({ code: 'EMAIL_NOT_AVAILABLE' });
    expect((await t.store.run('SELECT id FROM verifications')).rows).toEqual([]);
  });
});

describe(`first account only (${leg})`, () => {
  let t: TestAuth;
  beforeAll(async () => {
    t = await makeAuth({ signUp: 'closed', holdsInvitation: () => Promise.resolve(true) });
  });
  afterAll(async () => t.close());

  it('makes the first account and refuses the next, invitation or not', async () => {
    expect((await signUp(t, 'first@example.com')).reply.status).toBe(200);
    const refused = await signUp(t, 'second@example.com');
    expect(refused.reply.status).toBe(422);
    expect(refused.reply.body).toMatchObject({ code: 'SIGNUP_CLOSED' });
    expect(refused.client.signedIn()).toBe(false);
    expect(await accounts(t)).toEqual(['first@example.com']);
    expect(await people(t)).toHaveLength(1);
  });
});

describe(`sign-up by invitation (${leg})`, () => {
  let t: TestAuth;
  const asked: string[] = [];
  beforeAll(async () => {
    t = await makeAuth({
      signUp: 'invite',
      holdsInvitation: (_context, email) => {
        asked.push(email);
        return Promise.resolve(email === 'invited@example.com');
      },
    });
  });
  afterAll(async () => t.close());

  it('makes the first account, then only an invitation holder’s', async () => {
    expect((await signUp(t, 'first@example.com')).reply.status).toBe(200);
    const stranger = await signUp(t, 'stranger@example.com');
    expect(stranger.reply.status).toBe(422);
    expect(stranger.reply.body).toMatchObject({ code: 'INVITE_REQUIRED' });
    const invited = await signUp(t, 'invited@example.com');
    expect(invited.reply.status).toBe(200);
    expect(invited.client.signedIn()).toBe(true);
    expect(asked).toContain('stranger@example.com');
    expect(await accounts(t)).toEqual(['first@example.com', 'invited@example.com']);
    expect(await people(t)).toHaveLength(2);
  });

  it('lets a sign-in through core make an account without one', async () => {
    const decide = registrationFor(t.store, 'invite', () => Promise.resolve(false));
    const user = { email: 'core@example.com', name: 'Core' };
    await expect(decide(user, null, { name: 'Core' }, { via: 'core' })).resolves.toEqual({
      name: 'Core',
    });
    await expect(decide(user, null, { name: 'Core' }, { via: 'local' })).rejects.toMatchObject({
      body: { code: 'INVITE_REQUIRED' },
    });
  });
});

describe(`sign-up with an invitation’s link (${leg})`, () => {
  let t: TestAuth;
  beforeAll(async () => {
    t = await makeAuth({
      signUp: 'invite',
      holdsInvitation: heldInRequest((token, email) => invitationAdmits(t.app, token, email)),
    });
  });
  afterAll(async () => t.close());

  const join = (email: string, invitation?: unknown) =>
    visitor(t).post('/api/auth/sign-up/email', {
      name: 'Ben',
      email,
      password: PASSWORD,
      ...(invitation === undefined ? {} : { invitation }),
    });

  it('makes an account for the address a waiting invitation was sent to, with its token, and for no other', async () => {
    expect((await signUp(t, 'asha@example.com')).reply.status).toBe(200);
    const asha = await ensurePerson(t.app, {
      id: String((await t.store.run('SELECT id FROM users')).rows[0]?.id),
      name: 'Asha',
      email: 'asha@example.com',
    });
    const project = await createProject(t.app, asha.id, 'Field notes', { projectsPerPerson: 1 });
    if (!project.ok) throw new Error(project.error);
    const invite = async () => {
      const made = await createInvitation(t.app, asha.id, project.value.id, {
        email: 'invited@example.com',
        role: 'editor',
      });
      if (!made.ok) throw new Error(made.error);
      return made.value;
    };
    const taken = await invite();
    await revokeInvitation(t.app, asha.id, project.value.id, taken.id);
    const waiting = await invite();

    for (const [email, token] of [
      ['invited@example.com', undefined],
      ['invited@example.com', 'a'.repeat(43)],
      ['invited@example.com', taken.token],
      ['invited@example.com', 7],
      ['invited@example.com', [waiting.token]],
      // A link passed on to someone else makes them no account.
      ['elsewhere@example.com', waiting.token],
    ] as const) {
      const refused = await join(email, token);
      expect(refused.body, `${email} ${String(token)}`).toMatchObject({ code: 'INVITE_REQUIRED' });
    }
    const made = await join('Invited@Example.com', waiting.token);
    expect(made.status).toBe(200);
    // Making the account joins nothing: the link still waits to be accepted, and makes no second account.
    await expect(invitationIsWaiting(t.app, waiting.token)).resolves.toBe(true);
    expect((await join('another@example.com', waiting.token)).body).toMatchObject({
      code: 'INVITE_REQUIRED',
    });
    expect(await accounts(t)).toEqual(['asha@example.com', 'invited@example.com']);
  });
});

describe(`a person that could not be made (${leg})`, () => {
  let t: TestAuth;
  beforeAll(async () => {
    t = await makeAuth({ onAccountCreated: () => Promise.reject(new Error('the database went')) });
  });
  afterAll(async () => t.close());

  it('does not fail the sign-up, which has happened', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { client, reply } = await signUp(t, 'asha@example.com');
    expect(reply.status).toBe(200);
    expect(client.signedIn()).toBe(true);
    // Nothing of the person is logged.
    expect(logged.mock.calls.flat().join(' ')).not.toContain('asha');
    logged.mockRestore();
  });
});

describe(`with mail (${leg})`, () => {
  let t: TestAuth;
  const mailer = new MemoryMailer();
  beforeAll(async () => {
    t = await makeAuth({ mailer });
  });
  afterAll(async () => t.close());

  /** The path and query of the last link sent to an address, as the browser would ask for it. */
  async function linkTo(address: string): Promise<string> {
    await t.settled();
    const link = mailer.linkTo(address);
    if (!link) throw new Error('no link was sent');
    const url = new URL(link);
    return `${url.pathname}${url.search}`;
  }

  /** An account whose address is confirmed, signed in on the client returned. */
  async function confirmed(address: string) {
    const { client } = await signUp(t, address);
    await client.get(await linkTo(address));
    expect(client.signedIn()).toBe(true);
    return client;
  }

  /** Asks for a reset link and opens it, as far as the page: the token the page is given. */
  async function resetToken(address: string): Promise<string> {
    const client = visitor(t);
    await client.post('/api/auth/request-password-reset', {
      email: address,
      redirectTo: '/reset-password',
    });
    const opened = await client.get(await linkTo(address));
    const page = new URL(opened.headers.get('location') ?? '', 'http://localhost:3008');
    expect(page.pathname).toBe('/reset-password');
    const token = page.searchParams.get('token');
    if (!token) throw new Error('the link led to no token');
    return token;
  }

  const signIn = (address: string, password: string) =>
    visitor(t).post('/api/auth/sign-in/email', { email: address, password });

  it('signs nobody in until the address is confirmed by the link, which signs them in', async () => {
    const { client, reply } = await signUp(t, 'asha@example.com');
    expect(reply.status).toBe(200);
    expect(client.signedIn()).toBe(false);
    expect((await signIn('asha@example.com', PASSWORD)).body).toMatchObject({
      code: 'EMAIL_NOT_VERIFIED',
    });
    await client.get(await linkTo('asha@example.com'));
    expect(client.signedIn()).toBe(true);
    expect((await signIn('asha@example.com', PASSWORD)).status).toBe(200);
  });

  it('resets a password by a link, once, and ends every session', async () => {
    const elsewhere = await confirmed('ben@example.com');
    const token = await resetToken('ben@example.com');
    // The page finds the address the new password's sign-in value is made with, while the link is good.
    await expect(resetAddress(t.store, token)).resolves.toBe('ben@example.com');
    await expect(resetAddress(t.store, token, Date.now() + 2 * HOUR)).resolves.toBeUndefined();

    const reset = await visitor(t).post('/api/auth/reset-password', {
      newPassword: NEW_PASSWORD,
      token,
    });
    expect(reset.status).toBe(200);
    expect((await elsewhere.get('/api/auth/get-session')).body).toBeNull();
    expect((await signIn('ben@example.com', PASSWORD)).status).toBe(401);
    expect((await signIn('ben@example.com', NEW_PASSWORD)).status).toBe(200);

    // Used: it resets nothing and tells nothing.
    await expect(resetAddress(t.store, token)).resolves.toBeUndefined();
    const again = await visitor(t).post('/api/auth/reset-password', {
      newPassword: PASSWORD,
      token,
    });
    expect(again.status).toBe(400);
    expect((await signIn('ben@example.com', NEW_PASSWORD)).status).toBe(200);
  });

  it('answers a request for an unknown address as for a known one, and sends nothing', async () => {
    await confirmed('cy@example.com');
    const ask = (email: string) =>
      visitor(t).post('/api/auth/request-password-reset', {
        email,
        redirectTo: '/reset-password',
      });
    const known = await ask('cy@example.com');
    await t.settled();
    const sent = mailer.sent.length;
    const unknown = await ask('nobody@example.com');
    await t.settled();
    expect(mailer.sent).toHaveLength(sent);
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
  });

  it('finds no address for a token that was never made', async () => {
    for (const token of ['', 'short', 'a'.repeat(32), "x' OR '1'='1", 'a'.repeat(4000)]) {
      await expect(resetAddress(t.store, token)).resolves.toBeUndefined();
    }
  });
});
