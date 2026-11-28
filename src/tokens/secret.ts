import { open, rewrap, seal } from '../crypto/envelope';
import type { KeyRing } from '../crypto/keys';

/**
 * **A GitHub token as it is stored** (DESIGN.md §11.2): sealed under the server's key to the row it is in. This is the one place a stored
 * token is opened, and only `src/tokens/` uses it (a test holds that): what it opens goes into a provider (`src/provider/`) and nowhere
 * else, never to a browser, a log or an error.
 */
const bindingOf = (rowId: string) => ({ id: rowId, purpose: 'github_token' });

export const sealToken = (token: string, rowId: string, ring: KeyRing): string =>
  seal(token, bindingOf(rowId), ring.current);

export const openToken = (sealed: string, rowId: string, ring: KeyRing): string =>
  open(sealed, bindingOf(rowId), ring);

/** Seals a token anew under the current key, from the previous one. */
export function moveToCurrentKey(sealed: string, rowId: string, ring: KeyRing): string {
  if (!ring.previous) throw new Error('there is no previous key to move from');
  return rewrap(sealed, bindingOf(rowId), ring.previous, ring.current);
}
