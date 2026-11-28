import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';
import { makeStore, testTarget } from '../db/test-support';
import { ensurePerson, personOfAccount } from './people';

const { leg } = testTarget();

describe(`a person (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  beforeAll(async () => {
    store = await makeStore();
  });
  afterAll(async () => store.close());

  const rows = (accountId: string) =>
    dbAll<{ id: string; updated_at: number }>(
      store.database,
      sql`SELECT id, updated_at FROM ${appTable(store.database, 'person')} WHERE account_id = ${accountId}`,
    );
  const asha = { id: 'account-asha', name: 'Asha', email: 'asha@example.com' };

  it('is made once for an account, however often it is asked for', async () => {
    const made = await ensurePerson(store.database, asha, 1_000);
    const again = await ensurePerson(store.database, asha, 2_000);
    expect(again).toEqual(made);
    expect(made).toMatchObject({
      accountId: asha.id,
      name: 'Asha',
      email: asha.email,
      commitName: null,
      commitEmail: null,
    });
    // Nothing changed, so nothing was written.
    expect(await rows(asha.id)).toEqual([{ id: made.id, updated_at: 1_000 }]);
  });

  it('keeps the account’s name and address as they now are, under the same id', async () => {
    const before = await ensurePerson(store.database, asha);
    const renamed = { ...asha, name: 'Asha K', email: 'asha.k@example.com' };
    const after = await ensurePerson(store.database, renamed);
    expect(after).toMatchObject({ id: before.id, name: 'Asha K', email: 'asha.k@example.com' });
    await expect(personOfAccount(store.database, asha.id)).resolves.toEqual(after);
  });

  it('is one person when two requests make it at once', async () => {
    const ben = { id: 'account-ben', name: 'Ben', email: 'ben@example.com' };
    const [a, b] = await Promise.all([
      ensurePerson(store.database, ben),
      ensurePerson(store.database, ben),
    ]);
    expect(a.id).toBe(b.id);
    expect(await rows(ben.id)).toHaveLength(1);
  });

  it('is nobody’s for an account that has none', async () => {
    await expect(personOfAccount(store.database, 'account-nobody')).resolves.toBeUndefined();
  });
});
