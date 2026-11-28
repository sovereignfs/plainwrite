import type { Database as AuthStore } from '@sovereignfs/auth/database';
import { migrateAuthStore } from '../auth/migrate';
import { openAuthStore } from '../auth/store';
import { getConfig } from '../config/current';
import { type Database, openDatabase } from './client';
import { type DatabaseSettings, describeDatabase } from './config';
import { migrationsFolder, runMigrations } from './migrate';
import { provisionStores } from './provision';

/**
 * Bring the database up: make sure the two stores exist, open them, and apply each one's migrations. It runs once at server start
 * (`instrumentation-node.ts`) and fails loudly, so an instance that cannot reach or migrate its database does not start. Anything that
 * later needs a database asks `getDatabase()` (the app's tables) or `getAuthStore()` (the sign-in's, as `@sovereignfs/auth` takes it),
 * which return the ones this opened.
 */
export interface Stores {
  readonly app: Database;
  readonly auth: AuthStore;
  close(): Promise<void>;
}

const KEY = Symbol.for('plainwrite.database');
type Holder = { [KEY]?: Promise<Stores> | undefined };

export function getStores(settings: DatabaseSettings = getConfig().database): Promise<Stores> {
  // On `globalThis`, because the development server reloads modules and a second copy of this one must not open a second pool.
  const holder = globalThis as Holder;
  holder[KEY] ??= boot(settings).catch((error: unknown) => {
    // Forget a failure, so the next call tries again rather than failing forever.
    holder[KEY] = undefined;
    throw error;
  });
  return holder[KEY];
}

export async function getDatabase(settings?: DatabaseSettings): Promise<Database> {
  return (await getStores(settings)).app;
}

export async function getAuthStore(settings?: DatabaseSettings): Promise<AuthStore> {
  return (await getStores(settings)).auth;
}

async function boot(settings: DatabaseSettings): Promise<Stores> {
  const { database: config, connectTimeoutMs, migrationsDir } = settings;
  console.info(`[plainwrite] database: ${describeDatabase(config)}`);
  await provisionStores(config, connectTimeoutMs);

  const app = await openDatabase(config);
  const auth = await openAuthStore(config, app);
  const close = async () => {
    // On PostgreSQL the two stores share the app's pool, which closing the app's store ends.
    if (config.dialect === 'sqlite') await auth.close();
    await app.close();
  };
  try {
    await runMigrations(app, migrationsFolder(app.dialect, migrationsDir));
    await migrateAuthStore(auth);
  } catch (error) {
    await close();
    throw error;
  }
  console.info('[plainwrite] database: ready, migrations applied');
  return { app, auth, close };
}
