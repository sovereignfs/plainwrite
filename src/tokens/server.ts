import { getConfig } from '../config/current';
import { getDatabase } from '../db/boot';
import { providerFor } from './provider';
import type { TokenDeps } from './service';

/** What reaching a repository needs, in this server: its database, its key and GitHub. */
export async function tokenDeps(): Promise<TokenDeps> {
  return { database: await getDatabase(), ring: getConfig().keys, provider: providerFor };
}
