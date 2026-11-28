import { CORE_SIGN_IN_MIGRATIONS_TABLE, coreSignInMigrations } from '@sovereignfs/auth/core';
import { runMigrations, type Database } from '@sovereignfs/auth/database';
import { ACCOUNT_MIGRATIONS_TABLE, accountMigrations } from '@sovereignfs/auth/server';
import { VAULT_MIGRATIONS_TABLE, vaultMigrations } from '@sovereignfs/sdk/vault';
import { SDK_STORE_MIGRATIONS_TABLE, sdkStoreMigrations } from './sdk-stores';

/**
 * The sign-in's store's tables, each under its own history, applied at every start (auth.md §10): the package's accounts, core's sign-in
 * (made whether or not core is a way in now, since it can be turned on later), the SDK's stores, and the vault, whose id salts the value a
 * page derives from a password. The package locks a PostgreSQL store while it migrates, and every step is safe to run again.
 */
export async function migrateAuthStore(database: Database): Promise<void> {
  const histories = [
    { migrations: accountMigrations(database.family), table: ACCOUNT_MIGRATIONS_TABLE },
    { migrations: coreSignInMigrations(database.family), table: CORE_SIGN_IN_MIGRATIONS_TABLE },
    { migrations: sdkStoreMigrations(database.family), table: SDK_STORE_MIGRATIONS_TABLE },
    { migrations: vaultMigrations(database.family), table: VAULT_MIGRATIONS_TABLE },
  ];
  for (const { migrations, table } of histories) {
    await runMigrations(database, migrations, { table });
  }
}
