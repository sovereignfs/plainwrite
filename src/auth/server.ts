import { betterAuth } from 'better-auth';
import { nextCookies } from 'better-auth/next-js';
import { sovereignSignIn } from '@sovereignfs/auth/core';
import type { Database } from '@sovereignfs/auth/database';
import { accountTables, createAuthPreset, keySecrets } from '@sovereignfs/auth/server';
import { AppVault } from '@sovereignfs/sdk/vault';
import { app } from '../brand';
import type { SignInConfig } from '../config/sign-in';
import { getConfig } from '../config/current';
import { getAuthStore, getDatabase } from '../db/boot';
import type { Mailer } from '../mail/mailer';
import { getMailer } from '../mail/current';
import { resetMessage, verificationMessage } from '../mail/templates';
import { type Account, ensurePerson } from '../people/people';
import { invitationAdmits, invitationIsWaiting } from '../projects/invitations';
import { invitationIn } from '../projects/invite-path';
import { heldInRequest, type HoldsInvitation, registrationFor } from './policy';
import { sovereign as serverSovereign } from './sovereign';
import type { Sovereign } from '@sovereignfs/sdk';

/**
 * Sign-in (DESIGN.md §13.1) on `@sovereignfs/auth`: better-auth on the package's preset, in the sign-in's store. The package holds every
 * rule a sign-in keeps (auth.md §4): the server is sent the sign-in value the page derives and never a password, and a session is opened
 * only through better-auth. Built from what it is given, so that a test makes one against any of the three databases; the server makes the
 * one it serves (`signIn`).
 */
export interface AuthDependencies {
  readonly config: SignInConfig;
  /** The sign-in's store, as the package takes it. */
  readonly database: Database;
  /**
   * Where mail goes, if anywhere. **With a mailer, a new address is verified before the first sign-in and a forgotten password is reset by a
   * single-use link; without one, neither exists** and their routes answer 404 (`mail-routes.ts`).
   */
  readonly mailer?: Mailer | undefined;
  /** Whether a sign-up holds an invitation (`PLAINWRITE_AUTH_SIGNUP=invite`). */
  readonly holdsInvitation: HoldsInvitation;
  /** Run once an account has been made, whichever way, with the account as stored: Plainwrite's own records of it. */
  readonly onAccountCreated: (account: Account) => Promise<void>;
  /** Runs a send without the request waiting for it; a test passes one it can wait on. */
  readonly background?: ((task: Promise<unknown>) => void) | undefined;
  /** The SDK's client for core, in suite mode: the server's own unless a test gives one that talks to a fake core. */
  readonly sovereign?: Sovereign | undefined;
}

export function createAuth({
  config,
  database,
  mailer,
  holdsInvitation,
  onAccountCreated,
  background,
  sovereign = undefined,
}: AuthDependencies) {
  const { ways } = config;
  // Mail is for accounts with a password: an address is verified, and a password reset, only where there is one.
  const mail = ways.local ? mailer : undefined;
  return betterAuth(
    createAuthPreset({
      appName: app.name,
      database,
      tables: accountTables(database.family),
      settings: { ...config.settings, requireEmailVerification: mail !== undefined },
      mail: {
        unavailable: () => Promise.resolve(mail ? undefined : 'This Plainwrite sends no mail.'),
        verification: async (to, link) => {
          await mail?.send(verificationMessage(to.email, link));
        },
        passwordReset: async (to, link) => {
          await mail?.send(resetMessage(to.email, link));
        },
        accountCreated: () => Promise.resolve(),
      },
      registration: registrationFor(database, ways.signUp, holdsInvitation),
      localAccounts: ways.local,
      ...(background ? { background } : {}),
      hooks: {
        userCreated: async (user) => {
          const { rows } = await database.run(
            'SELECT id, name, email FROM users WHERE lower(email) = lower(?)',
            [user.email],
          );
          const made = rows[0];
          if (!made) return;
          const account = {
            id: String(made.id),
            name: String(made.name),
            email: String(made.email),
          };
          // Never the account's failure: the sign-up has happened, and the next signed-in request makes what is missing (session.ts).
          await onAccountCreated(account).catch(() =>
            console.error('[plainwrite] an account was made and its person was not (it will be)'),
          );
        },
      },
      plugins: [
        ...(ways.core
          ? [sovereignSignIn({ sovereign: sovereign ?? serverSovereign(), database })]
          : []),
        // The session's key secret (auth.md §8.1): made only when a page asks for it.
        keySecrets({ database, core: Boolean(ways.core) }),
        // Last: it turns the cookies a server action sets into the response's.
        nextCookies(),
      ],
    }),
  );
}

export type Auth = ReturnType<typeof createAuth>;

/** How this server signs people in: core only, or accounts of its own, as its settings say (src/config/sign-in.ts). */
export function waysIn() {
  return getConfig().signIn.ways;
}

/** The password policy and the rest of the sign-in's settings (auth.md §5). */
export function signInSettings() {
  return getConfig().signIn.settings;
}

/** Whether this server sends mail for its own accounts: then addresses are verified and a forgotten password is reset by a link. */
export function mailAvailable(): boolean {
  return getConfig().mail !== undefined && waysIn().local;
}

async function make() {
  // The sign-in's store, a database of its own beside the app's (DESIGN.md §18.1), migrated when the server started.
  const database = await getAuthStore();
  const config = getConfig();
  const auth = createAuth({
    config: config.signIn,
    database,
    mailer: getMailer(),
    holdsInvitation: heldInRequest(async (token, email) =>
      invitationAdmits(await getDatabase(), token, email),
    ),
    onAccountCreated: async (account) => {
      await ensurePerson(await getDatabase(), account);
    },
  });
  return { auth, database, ways: config.signIn.ways, vault: new AppVault(database) };
}

const KEY = Symbol.for('plainwrite.sign-in');
type Holder = { [KEY]?: ReturnType<typeof make> | undefined };

/** The sign-in for this process: its better-auth, its store, its ways in and its vault. */
export function signIn(): ReturnType<typeof make> {
  // On `globalThis`, because the development server reloads modules and a second instance must not be made.
  const holder = globalThis as Holder;
  holder[KEY] ??= make().catch((error: unknown) => {
    holder[KEY] = undefined;
    throw error;
  });
  return holder[KEY];
}

/**
 * Whether the pages offer making an account to someone on their way to `returnTo`: sign-up is open, or there is no account yet, or it is by
 * invitation and they are on their way to one that is waiting. The server decides again when the account is made (`policy.ts`).
 */
export async function signUpOffered(returnTo: string): Promise<boolean> {
  const ways = waysIn();
  if (!ways.local) return false;
  if (ways.signUp === 'open') return true;
  const { database } = await signIn();
  if ((await database.run('SELECT 1 AS found FROM users LIMIT 1')).rows.length === 0) return true;
  const token = invitationIn(returnTo);
  return (
    ways.signUp === 'invite' &&
    token !== undefined &&
    (await invitationIsWaiting(await getDatabase(), token))
  );
}
