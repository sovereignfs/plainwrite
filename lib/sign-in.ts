import { betterAuth } from 'better-auth';
import { nextCookies } from 'better-auth/next-js';
import { sovereignSignIn } from '@sovereignfs/auth/core';
import {
  accountTables,
  createAuthPreset,
  keySecrets,
  signUpPolicy,
} from '@sovereignfs/auth/server';
import { AppVault } from '@sovereignfs/sdk/vault';
import { getConfig } from '@/src/config/current';
import { getAuthStore } from '@/src/db/boot';
import { sovereign } from './sovereign';

/** How this app signs people in (DESIGN.md §13.1): core only, or accounts of its own, as its settings say (src/config/sign-in.ts). */
export function waysIn() {
  return getConfig().signIn.ways;
}

/** The password policy and the rest of the sign-in's settings (auth.md §5). */
export function signInSettings() {
  return getConfig().signIn.settings;
}

async function make() {
  // The sign-in's store, a database of its own beside the app's (DESIGN.md §18.1), migrated when the server started.
  const database = await getAuthStore();
  const ways = waysIn();
  const settings = signInSettings();
  const auth = betterAuth(
    createAuthPreset({
      appName: 'Plainwrite',
      database,
      tables: accountTables(database.family),
      settings,
      // This app sends no mail, so it cannot verify an address or send a reset link, and says so before anything is looked up.
      mail: {
        unavailable: () => Promise.resolve('This app does not send mail.'),
        verification: () => Promise.resolve(),
        passwordReset: () => Promise.resolve(),
        accountCreated: () => Promise.resolve(),
      },
      // `invite` admits the first account only, as `closed` does, until there are invitations to claim.
      registration: signUpPolicy(database, ways.signUp === 'open' ? 'open' : 'closed'),
      localAccounts: ways.local,
      plugins: [
        ...(ways.core ? [sovereignSignIn({ sovereign: sovereign(), database })] : []),
        // The session's key secret for the pages that keep a person's keys (auth.md §8.1): made only when a page asks.
        keySecrets({ database, core: Boolean(ways.core) }),
        // Last: it turns the cookies a server action sets into the response's.
        nextCookies(),
      ],
    }),
  );
  return { auth, database, ways, vault: new AppVault(database) };
}

let made: ReturnType<typeof make> | undefined;

/** The app's sign-in for this process: its better-auth on the package's preset, its database, its ways in and its vault. */
export function signIn(): ReturnType<typeof make> {
  made ??= make().catch((error: unknown) => {
    made = undefined;
    throw error;
  });
  return made;
}
