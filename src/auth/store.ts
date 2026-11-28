import { openDatabase, type Database } from '@sovereignfs/auth/database';
import { postgresDatabase } from '@sovereignfs/auth/postgres';
import type { Database as AppDatabase } from '../db/client';
import { AUTH_STORE, type DatabaseConfig } from '../db/config';

/**
 * The sign-in's store as `@sovereignfs/auth` takes it (DESIGN.md §13.1, §18.1): a store of its own, the `plainwrite_auth` file beside the
 * app's, the `plainwrite_auth` namespace on sqld, or the `plainwrite_auth` schema on PostgreSQL, which the package's unqualified tables
 * reach through the app's own pool, whose `search_path` names it (`src/db/client.ts`): closing the app's store closes it. The namespace
 * and the schema are made by `provisionStores` before this is used.
 */
export async function openAuthStore(config: DatabaseConfig, app: AppDatabase): Promise<Database> {
  if (config.dialect === 'postgres') {
    if (app.dialect !== 'postgres') throw new Error('the two stores are on different databases');
    return postgresDatabase(app.db.$client);
  }
  // A store opened by its own variables, with a prefix nothing else reads, so that the app's `PLAINWRITE_DB_*` stay the app store's.
  const prefix = 'PLAINWRITEAUTHSTORE';
  return openDatabase({
    prefix,
    env:
      config.form === 'file'
        ? {
            [`${prefix}_DB_DIALECT`]: 'sqlite',
            [`${prefix}_SQLITE_URL`]: `file:${config.authPath}`,
          }
        : {
            [`${prefix}_DB_DIALECT`]: 'sqld',
            [`${prefix}_SQLD_URL`]: config.url,
            [`${prefix}_SQLD_NAMESPACE`]: AUTH_STORE,
          },
  });
}
