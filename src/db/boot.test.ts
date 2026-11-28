import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { getDatabase, getStores, type Stores } from './boot';
import { dbAll, dbGet } from './exec';
import {
  APP_TABLES,
  AUTH_TABLES,
  resetStores,
  settingsFor,
  settingsFrom,
  testTarget,
} from './test-support';

const { leg, config } = testTarget();
const KEY = Symbol.for('plainwrite.database');
const holder = globalThis as { [KEY]?: Promise<Stores> | undefined };

afterEach(async () => {
  const booted = holder[KEY];
  holder[KEY] = undefined;
  await (await booted?.catch(() => undefined))?.close();
});

/** The tables of the sign-in's store, on any form. */
async function authTables({ auth }: Stores): Promise<string[]> {
  const { rows } = await auth.run(
    auth.family === 'postgres'
      ? "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'plainwrite_auth'"
      : "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'",
  );
  return rows.map((r) => String(r.name)).sort();
}

/** The tables of the app's store. */
async function appTables({ app }: Stores): Promise<string[]> {
  const rows =
    app.dialect === 'postgres'
      ? await dbAll<{ name: string }>(
          app,
          sql`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'plainwrite'`,
        )
      : await dbAll<{ name: string }>(
          app,
          sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'`,
        );
  return rows.map((r) => r.name).sort();
}

describe(`booting an instance (${leg})`, () => {
  it('from an empty database: provisions, migrates both stores, and both answer', async () => {
    await resetStores(config);
    const stores = await getStores(settingsFor(config));
    expect(await dbGet(stores.app, sql`SELECT 1 AS ok`)).toMatchObject({ ok: 1 });
    await expect(stores.auth.ping(2000)).resolves.toBeUndefined();
  });

  // The two must be separate: the sign-in owns its tables and the app owns its own, and neither may see or collide with the other's. For
  // sqld this is the `x-namespace` header, which releases before 0.24.33 silently ignore; for a file, two files; for PostgreSQL, two schemas.
  it("keeps the app's tables and the sign-in's in separate stores", async () => {
    await resetStores(config);
    const stores = await getStores(settingsFor(config));
    expect(await appTables(stores)).toEqual([...APP_TABLES]);
    expect(await authTables(stores)).toEqual([...AUTH_TABLES]);
  });

  it('is booted once: later callers get the same database', async () => {
    await resetStores(config);
    const first = await getDatabase(settingsFor(config));
    expect(await getDatabase(settingsFor(config))).toBe(first);
  });

  it('starts from an already-migrated database without changing it', async () => {
    await resetStores(config);
    const first = await getStores(settingsFor(config));
    await first.close();
    holder[KEY] = undefined;
    const again = await getStores(settingsFor(config));
    expect(await appTables(again)).toEqual([...APP_TABLES]);
    expect(await authTables(again)).toEqual([...AUTH_TABLES]);
  });

  it('holds on the fewest connections an instance may give', async () => {
    if (config.dialect !== 'postgres') return;
    await resetStores(config);
    const stores = await getStores(settingsFor({ ...config, poolMax: 2 }));
    await stores.auth.transaction(async (tx) => {
      await tx.run('SELECT 1 AS one');
      expect(await dbGet(stores.app, sql`SELECT 1 AS ok`)).toMatchObject({ ok: 1 });
    });
  });

  it('fails when the database cannot be reached, says why, and tries again on the next call', async () => {
    const down = {
      ...settingsFrom({
        PLAINWRITE_SQLD_URL: 'http://127.0.0.1:1',
        PLAINWRITE_SQLD_ADMIN_URL: 'http://127.0.0.1:1',
      }),
      connectTimeoutMs: 100,
    };
    await expect(getStores(down)).rejects.toThrow(/PLAINWRITE_SQLD_ADMIN_URL/);
    await resetStores(config);
    await expect(getStores(settingsFor(config))).resolves.toBeDefined();
  });
});
