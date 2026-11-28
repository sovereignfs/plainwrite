import { createSovereign, type Sovereign } from '@sovereignfs/sdk';
import { sdkSessionStore, sdkTokenStore } from '@/src/auth/sdk-stores';
import { getAuthStore } from '@/src/db/boot';

let client: Sovereign | undefined;

/** A person's refresh token, kept sealed in the sign-in's store. */
export const tokenStore = () => sdkTokenStore(getAuthStore);

/**
 * The one client for this process, when the app signs people in through core. It reads PLAINWRITE_URL, PLAINWRITE_CORE_URL,
 * PLAINWRITE_CORE_CLIENT_ID and PLAINWRITE_CORE_CLIENT_SECRET, makes no call to core, and is made when first used, so building the app
 * needs none of them. Signing in through core is `@sovereignfs/auth/core` on it; the session is the app's own (lib/sign-in.ts), and a
 * session from core is checked against it every hour (lib/session.ts).
 */
export function sovereign(): Sovereign {
  client ??= createSovereign({
    prefix: 'PLAINWRITE',
    // The addresses `@sovereignfs/auth/core` answers at (auth.md §8); the pending sign-in stays in the SDK's store.
    redirectPath: '/api/auth/callback/sovereign',
    postLogoutPath: '/sign-in',
    sessionStore: sdkSessionStore(getAuthStore),
    tokenStore: tokenStore(),
  });
  return client;
}
