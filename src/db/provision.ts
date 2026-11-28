import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pgConnectionOptions } from './client';
import { APP_STORE, AUTH_STORE, type DatabaseConfig } from './config';
import { retryUntil } from './retry';
import { provisionNamespace } from './sqld';

/**
 * Make sure the places the two stores live in exist, before anything connects to them: the sqld namespaces, the folder of the SQLite files,
 * or, for PostgreSQL, that it can be reached and the sign-in's schema `plainwrite_auth` exists (the app's schema `plainwrite` is made by its
 * first migration). Idempotent, and it waits for a service that is still starting, up to `timeoutMs`, since the app and its database come
 * up together.
 */
export async function provisionStores(config: DatabaseConfig, timeoutMs = 30_000): Promise<void> {
  if (config.dialect === 'sqlite' && config.form === 'file') {
    await mkdir(dirname(config.path), { recursive: true });
    return;
  }

  if (config.dialect === 'sqlite') {
    try {
      await retryUntil(async () => {
        await provisionNamespace(config.adminUrl, APP_STORE);
        await provisionNamespace(config.adminUrl, AUTH_STORE);
      }, timeoutMs);
    } catch (error) {
      throw new Error(
        `could not reach the sqld admin API at ${config.adminUrl} (check PLAINWRITE_SQLD_ADMIN_URL): ${message(error)}`,
        { cause: error },
      );
    }
    return;
  }

  const { default: pg } = await import('pg');
  await retryUntil(async () => {
    const client = new pg.Client(pgConnectionOptions(config));
    await client.connect();
    try {
      // The sign-in's schema: the package's migrations name none. Two processes making it at once may clash once; the retry settles it.
      await client.query(`CREATE SCHEMA IF NOT EXISTS "${AUTH_STORE}"`);
    } finally {
      await client.end();
    }
  }, timeoutMs).catch((error: unknown) => {
    throw new Error(
      `could not reach PostgreSQL (check PLAINWRITE_POSTGRES_URL): ${message(error)}`,
    );
  });
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
