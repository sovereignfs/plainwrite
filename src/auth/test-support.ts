import { createHash } from 'node:crypto';
import type { Sovereign } from '@sovereignfs/sdk';
import type { Database as AuthStore } from '@sovereignfs/auth/database';
import { resolveSignIn, type SignInConfig } from '../config/sign-in';
import type { Database } from '../db/client';
import { runMigrations } from '../db/migrate';
import { freshDatabase } from '../db/test-support';
import type { Mailer } from '../mail/mailer';
import { type Account, ensurePerson } from '../people/people';
import { migrateAuthStore } from './migrate';
import type { HoldsInvitation } from './policy';
import { type Auth, createAuth } from './server';
import { openAuthStore } from './store';

/**
 * What a test of the sign-in's flows needs: the instance the server makes, on both stores freshly migrated on whichever database the leg
 * is running, and a client that talks to it as a browser does, with real requests through `auth.handler`, an Origin, and cookies kept
 * between them.
 */
export interface TestAuth {
  readonly auth: Auth;
  readonly config: SignInConfig;
  /** The app's store. */
  readonly app: Database;
  /** The sign-in's store, as `@sovereignfs/auth` takes it. */
  readonly store: AuthStore;
  client(): TestClient;
  /** Waits for every message the instance started sending in the background, as a request never does. */
  settled(): Promise<void>;
  close(): Promise<void>;
}

const ADDRESS = 'http://localhost:3012';

export async function makeAuth(
  options: {
    signUp?: 'open' | 'closed' | 'invite';
    mailer?: Mailer;
    holdsInvitation?: HoldsInvitation;
    onAccountCreated?: (account: Account) => Promise<void>;
    /** Suite mode, with core where this is: the instance signs people in through it and no other way. */
    core?: { url: string; clientId: string; clientSecret: string; sovereign: Sovereign };
  } = {},
): Promise<TestAuth> {
  const env: Record<string, string> = {
    PLAINWRITE_AUTH_SECRET: 'test-secret-'.padEnd(40, 'x'),
    PLAINWRITE_AUTH_LOCAL: 'true',
    PLAINWRITE_AUTH_SIGNUP: options.signUp ?? 'open',
    ...(options.core
      ? {
          PLAINWRITE_CORE_URL: options.core.url,
          PLAINWRITE_CORE_CLIENT_ID: options.core.clientId,
          PLAINWRITE_CORE_CLIENT_SECRET: options.core.clientSecret,
        }
      : {}),
  };
  const problems: string[] = [];
  const config = resolveSignIn((name) => env[name], ADDRESS, problems);
  if (!config) throw new Error(problems.join(' '));

  const { database: app, config: target } = await freshDatabase();
  await runMigrations(app);
  const store = await openAuthStore(target, app);
  await migrateAuthStore(store);

  const pending: Promise<unknown>[] = [];
  const settled = async () => {
    while (pending.length > 0) await Promise.all(pending.splice(0));
  };
  const auth = createAuth({
    config,
    database: store,
    mailer: options.mailer,
    holdsInvitation: options.holdsInvitation ?? (() => Promise.resolve(false)),
    onAccountCreated:
      options.onAccountCreated ??
      (async (account) => {
        await ensurePerson(app, account);
      }),
    background: (task) => void pending.push(task.catch(() => undefined)),
    sovereign: options.core?.sovereign,
  });
  return {
    auth,
    config,
    app,
    store,
    client: () => new TestClient(auth, ADDRESS),
    settled,
    close: async () => {
      await settled();
      // On PostgreSQL the two stores share the app's pool, which closing the app's store ends.
      if (target.dialect === 'sqlite') await store.close();
      await app.close();
    },
  };
}

export interface Reply {
  readonly status: number;
  readonly headers: Headers;
  readonly body: Record<string, unknown> | null;
}

/** A browser, in miniature: it keeps the cookies it is given and sends them back. */
export class TestClient {
  readonly jar = new Map<string, string>();
  private ip = '203.0.113.7';

  constructor(
    private readonly auth: { handler(request: Request): Promise<Response> },
    private readonly origin: string,
  ) {}

  /** Sends from another address, so that the rate limit of one visitor does not reach another's test. */
  from(ip: string): this {
    this.ip = ip;
    return this;
  }

  /**
   * Posts as a page does: a password in the body is sent as the sign-in value a page derives from it (`derivedFor`), never as itself
   * (auth.md §4). `postRaw` sends the body as it is.
   */
  post(path: string, body: Record<string, unknown>): Promise<Reply> {
    const sent = { ...body };
    for (const key of ['password', 'newPassword', 'currentPassword']) {
      const value = sent[key];
      if (typeof value === 'string') sent[key] = derivedFor(value);
    }
    return this.request('POST', path, sent);
  }

  postRaw(path: string, body: Record<string, unknown>): Promise<Reply> {
    return this.request('POST', path, body);
  }

  get(path: string): Promise<Reply> {
    return this.request('GET', path);
  }

  signedIn(): boolean {
    return [...this.jar.keys()].some((name) => name.includes('session_token'));
  }

  private async request(
    method: string,
    path: string,
    body?: Record<string, unknown>,
  ): Promise<Reply> {
    const cookie = [...this.jar].map(([name, value]) => `${name}=${value}`).join('; ');
    const response = await this.auth.handler(
      new Request(new URL(path, this.origin), {
        method,
        redirect: 'manual',
        headers: {
          origin: this.origin,
          'x-forwarded-for': this.ip,
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(cookie ? { cookie } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';')[0] ?? '';
      const at = pair.indexOf('=');
      const name = pair.slice(0, at);
      const value = pair.slice(at + 1);
      if (value === '' || /max-age=0/i.test(line)) this.jar.delete(name);
      else this.jar.set(name, value);
    }
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = (await response.json()) as Record<string, unknown> | null;
    } catch {
      // Not JSON: a redirect, say.
    }
    return { status: response.status, headers: response.headers, body: parsed };
  }
}

/**
 * What a page sends for `password`: a sign-in value of the right shape, the same for the same password. A stand-in for the page's
 * derivation, which takes a second, since the server sees only the value: it checks the shape and hashes what it is given.
 */
export const derivedFor = (password: string): string =>
  `svp1.${createHash('sha256').update(password).digest('base64url')}`;
