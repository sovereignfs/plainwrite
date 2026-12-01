import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testTarget } from '../db/test-support';
import { coreWorld, type CoreWorld } from '../testing/core/world';
import { makeAuth, type TestAuth } from './test-support';

/**
 * **Signing in through core** (DESIGN.md §13.1), over real requests: better-auth's own handler on one side, the SDK's fake core on the other,
 * and whichever database the leg runs on between them. In suite mode everyone signs in through core and no other way; a person who is already
 * signed in at core is not asked again; and a failure at core says why and sends no one round in a circle.
 */
const { leg } = testTarget();

let addresses = 0;
const visitor = (t: TestAuth) =>
  t.client().from(`10.7.${Math.floor(addresses / 250)}.${(addresses++ % 250) + 1}`);

let people = 0;
const person = () => {
  const n = ++people;
  return { sub: `sovereign-user-${n}`, email: `person${n}@core.test`, name: `Person ${n}` };
};

describe(`signing in through core (${leg})`, () => {
  let world: CoreWorld;
  let t: TestAuth;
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
  afterAll(async () => {
    await t.close();
  });

  it('is suite mode, and says which settings of local sign-in it was given and ignores', () => {
    expect(t.config.mode).toBe('suite');
    expect(t.config.ways.local).toBeFalsy();
    expect(t.config.ways.core).toBeDefined();
    // The helper sets local sign-in too: both given, and the instance signs in one way only.
    expect(t.config.ignored).toEqual(['PLAINWRITE_AUTH_LOCAL', 'PLAINWRITE_AUTH_SIGNUP']);
  });

  /** The whole dance a browser does without the browser: start here, agree at core, come back. */
  async function login(
    who: { sub: string; email: string; name: string },
    client = visitor(t),
    query = 'returnTo=%2F',
  ) {
    world.core.addPerson({ sub: who.sub, email: who.email, name: who.name } as never);
    const start = await client.get(`/api/auth/sign-in/sovereign?${query}`);
    expect(start.status).toBe(302);
    const authorize = start.headers.get('location') ?? '';
    expect(authorize.startsWith(world.core.url)).toBe(true);
    const back = world.core.authorize(authorize, who.sub);
    const path = new URL(back);
    const callback = await client.get(`${path.pathname}${path.search}`);
    return { client, callback, location: callback.headers.get('location') ?? '' };
  }

  it('signs a person in as the account core says they are, with no second prompt', async () => {
    const who = person();
    const done = await login(who);
    expect(done.callback.status).toBe(302);
    expect(new URL(done.location, 'http://localhost:3008').pathname).toBe('/');
    expect(done.client.signedIn()).toBe(true);
    // The same person again, from another browser: they are the account they were, not another.
    const again = await login(who, visitor(t));
    expect(again.client.signedIn()).toBe(true);
  });

  it('keeps the person’s refresh token for calls as them, in the SDK’s store', async () => {
    const who = person();
    await login(who);
    expect(world.tokens.has(who.sub)).toBe(true);
  });

  it('refuses a callback that is not for a sign-in this browser began, and signs no one in', async () => {
    const client = visitor(t);
    const reply = await client.get('/api/auth/callback/sovereign?code=forged&state=forged');
    expect(client.signedIn()).toBe(false);
    // Back to the sign-in page with a reason, not on into the app.
    expect(reply.headers.get('location') ?? '').toContain('/sign-in');
  });

  it('shows core’s failure as a reason on the sign-in page, which does not send the person to core again', async () => {
    world.core.fail({ kind: 'status', status: 500 }, { target: 'token', times: 1 });
    const who = person();
    world.core.addPerson({ sub: who.sub, email: who.email, name: who.name } as never);
    const client = visitor(t);
    const start = await client.get('/api/auth/sign-in/sovereign?returnTo=%2F');
    const authorize = start.headers.get('location') ?? '';
    const back = world.core.authorize(authorize, who.sub);
    const callback = await client.get(`${new URL(back).pathname}${new URL(back).search}`);
    world.core.heal();
    expect(client.signedIn()).toBe(false);
    const where = new URL(callback.headers.get('location') ?? '/', 'http://localhost:3008');
    expect(where.pathname).toBe('/sign-in');
    expect(where.searchParams.get('error')).toBe('sovereign');
  });
});
