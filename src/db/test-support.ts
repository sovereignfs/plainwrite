import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { is } from 'drizzle-orm';
import { getTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { type Env, processEnv } from '../config/env';
import * as sqliteApp from './schema/sqlite/app';
import { type Database, openDatabase } from './client';
import {
  APP_STORE,
  AUTH_STORE,
  type DatabaseConfig,
  type DatabaseSettings,
  resolveDatabase,
} from './config';
import { runMigrations } from './migrate';
import { provisionStores } from './provision';
import { createSqldClient, provisionNamespace } from './sqld';

/**
 * What the data-layer tests run against, and a way to start each from nothing.
 *
 * CI runs the data-layer tests three times (sqld, a `file:` database, PostgreSQL) by setting the PLAINWRITE_TEST_* variables below. They
 * are deliberately **not** the variables the app reads: these tests drop whole schemas and namespaces, and a developer with a real
 * instance's PLAINWRITE_DB_DIALECT and PLAINWRITE_POSTGRES_URL exported in a shell must never find them wiped. With none of them set the
 * tests use a throwaway SQLite file, so `pnpm test` needs no database service.
 *
 *   PLAINWRITE_TEST_DB_DIALECT, PLAINWRITE_TEST_SQLITE_URL, PLAINWRITE_TEST_SQLD_ADMIN_URL, PLAINWRITE_TEST_POSTGRES_DB_URL
 *
 * A dialect of `sqlite` or `postgres`, and one SQLite URL that is an sqld service's address or a `file:`.
 */
export type Leg = 'sqld' | 'file' | 'postgres';

export interface TestTarget {
  readonly leg: Leg;
  readonly config: DatabaseConfig;
}

let target: TestTarget | undefined;

export function testTarget(env: Env = processEnv()): TestTarget {
  if (target) return target;
  const configured = Boolean(
    env.PLAINWRITE_TEST_DB_DIALECT ||
    env.PLAINWRITE_TEST_SQLITE_URL ||
    env.PLAINWRITE_TEST_POSTGRES_DB_URL,
  );
  const config = databaseFor(
    configured
      ? fromTestVariables(env)
      : {
          PLAINWRITE_DB_DIALECT: 'sqlite',
          PLAINWRITE_SQLITE_URL: `file:${join(mkdtempSync(join(tmpdir(), 'plainwrite-test-')), 'plainwrite.db')}`,
        },
  );
  target = { leg: config.dialect === 'postgres' ? 'postgres' : config.form, config };
  return target;
}

/** The database settings an environment describes, as the server would read them. */
export function settingsFrom(env: Env): DatabaseSettings {
  const problems: string[] = [];
  const settings = resolveDatabase((name) => env[name] || undefined, undefined, problems);
  if (!settings) throw new Error(problems.join(' '));
  return settings;
}

export const databaseFor = (env: Env): DatabaseConfig => settingsFrom(env).database;

/** Remove everything the two stores hold, so the next test starts from empty. */
export async function resetStores(config: DatabaseConfig): Promise<void> {
  if (config.dialect === 'sqlite' && config.form === 'file') {
    for (const path of [config.path, config.authPath]) {
      for (const suffix of ['', '-wal', '-shm', '-journal']) {
        await rm(`${path}${suffix}`, { force: true });
      }
    }
    return;
  }

  if (config.dialect === 'sqlite') {
    // Empty each namespace by dropping what is in it. Deleting the namespace through the admin API is not a reset: sqld (v0.24) keeps
    // serving the data of a namespace it reports as destroyed. A namespace has to exist to be emptied, so make it.
    for (const namespace of [APP_STORE, AUTH_STORE]) {
      await provisionNamespace(config.adminUrl, namespace);
      const client = await createSqldClient(config.url, namespace);
      try {
        const objects = await client.execute(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'",
        );
        // Children first would need their order; with foreign keys off, any order drops.
        await client.execute('PRAGMA foreign_keys = OFF');
        for (const row of objects.rows) {
          await client.execute(`DROP TABLE IF EXISTS "${String(row.name)}"`);
        }
      } finally {
        client.close();
      }
    }
    return;
  }

  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: config.url });
  await client.connect();
  try {
    // `drizzle` is where Drizzle keeps its record of applied migrations.
    for (const schema of [APP_STORE, AUTH_STORE, 'drizzle']) {
      await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    }
  } finally {
    await client.end();
  }
}

/** An empty, provisioned database: the app's store, opened but not migrated. */
export async function freshDatabase(): Promise<{ database: Database } & TestTarget> {
  const { config, leg } = testTarget();
  await resetStores(config);
  await provisionStores(config, 15_000);
  return { database: await openDatabase(config), config, leg };
}

/** The app's variables for what the PLAINWRITE_TEST_* variables name. */
function fromTestVariables(env: Env): Env {
  if (env.PLAINWRITE_TEST_DB_DIALECT === 'postgres') {
    return {
      PLAINWRITE_DB_DIALECT: 'postgres',
      PLAINWRITE_POSTGRES_URL: env.PLAINWRITE_TEST_POSTGRES_DB_URL,
    };
  }
  const url = (env.PLAINWRITE_TEST_SQLITE_URL ?? '').trim();
  if (url.startsWith('file:')) {
    return { PLAINWRITE_DB_DIALECT: 'sqlite', PLAINWRITE_SQLITE_URL: url };
  }
  return {
    PLAINWRITE_DB_DIALECT: 'sqld',
    PLAINWRITE_SQLD_URL: url,
    PLAINWRITE_SQLD_ADMIN_URL: env.PLAINWRITE_TEST_SQLD_ADMIN_URL,
  };
}

/** The settings that start the database on this target, as the app would be given them. */
export function settingsFor(config: DatabaseConfig): DatabaseSettings {
  return { database: config, connectTimeoutMs: 15_000, migrationsDir: undefined };
}

/** What the app store holds once it is migrated, by its schema, so that a test need not list tables by hand. */
export const APP_TABLES: readonly string[] = (Object.values(sqliteApp) as unknown[])
  .filter((value): value is SQLiteTable => is(value, SQLiteTable))
  .map((table) => getTableConfig(table).name)
  .sort();

/**
 * What the sign-in's store holds once the server has started: `@sovereignfs/auth`'s tables, core sign-in's, the SDK's stores, the vault's,
 * and each one's migration history (`src/auth/migrate.ts`).
 */
export const AUTH_TABLES: readonly string[] = [
  'accounts',
  'passkeys',
  'plainwrite_sdk_store_migrations',
  'rate_limits',
  'sessions',
  'sv_auth_migrations',
  'sv_core_notices',
  'sv_core_sign_in_migrations',
  'sv_core_sign_ins',
  'sv_key_accounts',
  'sv_key_apps',
  'sv_key_migrations',
  'sv_key_secrets',
  'sv_key_settings',
  'sv_key_wraps',
  'sv_legacy_passwords',
  'sv_sessions',
  'sv_tokens',
  'two_factors',
  'users',
  'verifications',
];

/** A migrated app store, from empty, for the tests of what the server writes there; `close` it afterwards. */
export async function makeStore(): Promise<{ database: Database; close(): Promise<void> }> {
  const { database } = await freshDatabase();
  await runMigrations(database);
  return { database, close: () => database.close() };
}
