import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { dbGet, dbRun } from '../db/exec';
import { appTable } from '../db/tables';

/**
 * Someone who appears in projects (DESIGN.md §18.2): every account has exactly one, made with it, and it keeps the name on publish history
 * when the account is deleted. `account_id` is the sign-in's user id, a reference by value, since it lives in the other store.
 */
export interface Person {
  readonly id: string;
  readonly accountId: string;
  readonly name: string;
  readonly email: string;
  /** The name and email the member's commits carry, when they set their own (§11.5). */
  readonly commitName: string | null;
  readonly commitEmail: string | null;
}

export interface Account {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

interface Row {
  id: string;
  account_id: string;
  name: string;
  email: string;
  commit_name: string | null;
  commit_email: string | null;
}

const person = (row: Row): Person => ({
  id: row.id,
  accountId: row.account_id,
  name: row.name,
  email: row.email,
  commitName: row.commit_name,
  commitEmail: row.commit_email,
});

export async function personOfAccount(
  database: Database,
  accountId: string,
): Promise<Person | undefined> {
  const table = appTable(database, 'person');
  const row = await dbGet<Row>(
    database,
    sql`SELECT id, account_id, name, email, commit_name, commit_email FROM ${table} WHERE account_id = ${accountId}`,
  );
  return row && person(row);
}

/**
 * Forgets a person but for their name, which stays on what they published (DESIGN.md §16): no account, no address, no commit identity.
 * Part of deleting an account (`src/sovereign/delete-account.ts`).
 */
export async function forgetPerson(
  database: Database,
  personId: string,
  now: number,
): Promise<void> {
  await dbRun(
    database,
    sql`UPDATE ${appTable(database, 'person')}
        SET account_id = NULL, core_sub = NULL, email = '', commit_name = NULL, commit_email = NULL,
            deleted_at = ${now}, updated_at = ${now}
        WHERE id = ${personId}`,
  );
}

/**
 * The account's person, made if it is not there yet, with the account's name and address as they now are. Safe to run twice and from two
 * processes at once: the account id is unique, so only one person is ever made.
 */
export async function ensurePerson(
  database: Database,
  account: Account,
  now = Date.now(),
): Promise<Person> {
  const table = appTable(database, 'person');
  const found = await personOfAccount(database, account.id);
  if (found && found.name === account.name && found.email === account.email) return found;
  await dbRun(
    database,
    sql`INSERT INTO ${table} (id, account_id, name, email, created_at, updated_at)
        VALUES (${randomUUID()}, ${account.id}, ${account.name}, ${account.email}, ${now}, ${now})
        ON CONFLICT (account_id) DO UPDATE SET name = excluded.name, email = excluded.email, updated_at = excluded.updated_at`,
  );
  const made = await personOfAccount(database, account.id);
  if (!made) throw new Error('the person of an account could not be made');
  return made;
}

/** Sets what a person's commits carry (identity.ts); `null` is the default. The id is the session's person, never the request's. */
export async function setCommitIdentity(
  database: Database,
  personId: string,
  identity: { name: string | null; email: string | null },
  now = Date.now(),
): Promise<void> {
  await dbRun(
    database,
    sql`UPDATE ${appTable(database, 'person')}
        SET commit_name = ${identity.name}, commit_email = ${identity.email}, updated_at = ${now}
        WHERE id = ${personId}`,
  );
}
