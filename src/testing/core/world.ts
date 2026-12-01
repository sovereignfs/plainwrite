import { createSovereign, type Sovereign, type TokenStore } from '@sovereignfs/sdk';
import { createFakeCore, type FakeCore, memorySessionStore } from '@sovereignfs/sdk/testing';

/**
 * **A core for the tests of suite mode** (DESIGN.md §13): the SDK's fake core, which answers as core does with no server, and an SDK client
 * for Plainwrite on it, with the sessions and the refresh tokens kept in memory. `appUrl` is where this app is.
 */
export interface CoreWorld {
  readonly core: FakeCore;
  readonly sovereign: Sovereign;
  readonly tokens: Map<string, string>;
}

/** A refresh token store in memory: core takes one used twice for theft, so a write is conditional on what it replaces. */
function memoryTokens(tokens: Map<string, string>): TokenStore {
  return {
    read: (sub) => tokens.get(sub),
    write: (sub, next, previous) => {
      if (tokens.get(sub) !== previous) return false;
      tokens.set(sub, next);
      return true;
    },
    delete: (sub) => void tokens.delete(sub),
  };
}

export function coreWorld(appUrl = 'http://localhost:3012'): CoreWorld {
  const core = createFakeCore();
  const tokens = new Map<string, string>();
  const sovereign = createSovereign({
    appUrl,
    coreUrl: core.url,
    clientId: core.credentials.clientId,
    clientSecret: core.credentials.clientSecret,
    redirectPath: '/api/auth/callback/sovereign',
    postLogoutPath: '/sign-in',
    sessionStore: memorySessionStore(),
    tokenStore: memoryTokens(tokens),
    fetch: core.fetch,
  });
  return { core, sovereign, tokens };
}
