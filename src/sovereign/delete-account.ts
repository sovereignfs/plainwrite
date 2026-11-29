import type { Database as AuthStore } from '@sovereignfs/auth/database';
import { sql } from 'drizzle-orm';
import { holdAsOwner } from '../access/hold';
import type { Database } from '../db/client';
import { dbAll, dbRun, transaction } from '../db/exec';
import { appTable } from '../db/tables';
import { forgetPerson, personOfAccount } from '../people/people';
import { markDeleted, transferOwnership } from '../projects/lifecycle';

/**
 * **Deleting an account** (DESIGN.md §16): one routine, for a person who asks on their account page and for core's notice that they
 * deleted theirs. It is safe to run twice, and cut short it can be run again: the sessions end first, so that nothing is made for the
 * account meanwhile; then everything of the person in the app's store; and last the sign-in's rows, **the account and its link to core
 * among them in one transaction,** so that whoever asked can ask again until it is all gone.
 */
export interface Stores {
  readonly app: Database;
  /** The sign-in's store. */
  readonly auth: AuthStore;
}

export async function deleteAccount(
  { app, auth }: Stores,
  accountId: string,
  now = Date.now(),
): Promise<void> {
  await endSessions(auth, accountId);
  await deletePersonOf(app, accountId, now);
  await deleteSignIn(auth, accountId);
}

async function endSessions(auth: AuthStore, userId: string): Promise<void> {
  await auth.transaction(async (tx) => {
    for (const table of ['sv_core_sign_ins', 'sv_key_secrets']) {
      await tx.run(
        `DELETE FROM ${table} WHERE session_id IN (SELECT id FROM sessions WHERE user_id = ?)`,
        [userId],
      );
    }
    await tx.run('DELETE FROM sessions WHERE user_id = ?', [userId]);
  });
}

/** Every table of the sign-in's that names an account by its id, children before the account itself. */
const OF_AN_ACCOUNT = [
  'passkeys',
  'two_factors',
  'sv_legacy_passwords',
  'sv_key_wraps',
  'sv_key_apps',
  'sv_key_accounts',
  'accounts',
] as const;

async function deleteSignIn(auth: AuthStore, userId: string): Promise<void> {
  await auth.transaction(async (tx) => {
    // The person at core, while the account still says who that is.
    const links = await tx.run(
      "SELECT account_id FROM accounts WHERE user_id = ? AND provider_id = 'sovereign'",
      [userId],
    );
    for (const link of links.rows) {
      const sub = String(link.account_id);
      await tx.run('DELETE FROM sv_tokens WHERE sub = ?', [sub]);
      await tx.run('DELETE FROM sv_sessions WHERE sub = ?', [sub]);
      await tx.run('DELETE FROM sv_core_sign_ins WHERE sub = ?', [sub]);
    }
    // A reset asked for and not yet used, and the count of passwords confirmed.
    await tx.run('DELETE FROM verifications WHERE value = ?', [userId]);
    await tx.run('DELETE FROM rate_limits WHERE key = ?', [`confirm-password|${userId}`]);
    for (const table of OF_AN_ACCOUNT) {
      await tx.run(`DELETE FROM ${table} WHERE user_id = ?`, [userId]);
    }
    await tx.run('DELETE FROM users WHERE id = ?', [userId]);
  });
}

/**
 * Everything of the person in the app's store, in one transaction (§16). A project they own passes to the member who has been an editor
 * longest, or, with no other editor, to whoever has been a member longest; one with no other member is deleted. Their name stays.
 */
async function deletePersonOf(database: Database, accountId: string, now: number): Promise<void> {
  await transaction(database, async (tx) => {
    const person = await personOfAccount(tx, accountId);
    if (!person) return;
    const { id } = person;
    // Their own row first: it makes this and anything being made for them take turns.
    await dbRun(tx, sql`UPDATE ${appTable(tx, 'person')} SET updated_at = ${now} WHERE id = ${id}`);
    const members = appTable(tx, 'member');
    const owned = await dbAll<{ id: string }>(
      tx,
      sql`SELECT id FROM ${appTable(tx, 'project')} WHERE owner_id = ${id} AND deleted_at IS NULL`,
    );
    for (const project of owned) {
      // Held as theirs before anything is decided: it may have been handed over, or deleted, since the list was read.
      if (!(await holdAsOwner(tx, id, project.id, now))) continue;
      const [next] = await dbAll<{ personId: string }>(
        tx,
        sql`SELECT person_id AS "personId" FROM ${members}
            WHERE project_id = ${project.id} AND person_id <> ${id}
            ORDER BY CASE role WHEN 'editor' THEN 0 ELSE 1 END, added_at, person_id
            LIMIT 1`,
      );
      // However many the next owner has already: the project must be somebody's.
      if (next) await transferOwnership(tx, project.id, id, next.personId, now);
      else await markDeleted(tx, project.id, now);
    }
    const invitations = appTable(tx, 'invitation');
    // Invitations they made, and ones waiting for their address, are taken back.
    await dbRun(
      tx,
      sql`UPDATE ${invitations} SET revoked_at = ${now}
          WHERE (created_by = ${id} OR lower(email) = lower(${person.email}))
            AND accepted_at IS NULL AND revoked_at IS NULL`,
    );
    await dbRun(
      tx,
      sql`UPDATE ${invitations} SET email = ''
          WHERE lower(email) = lower(${person.email}) OR accepted_by = ${id}`,
    );
    for (const table of ['member', 'github_token', 'notice']) {
      await dbRun(tx, sql`DELETE FROM ${appTable(tx, table)} WHERE person_id = ${id}`);
    }
    await forgetPerson(tx, id, now);
  });
}
