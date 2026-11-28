import { sql } from 'drizzle-orm';
import { memberMay } from '../access/membership';
import type { Database } from '../db/client';
import { dbAll, dbGet, dbRun, transaction } from '../db/exec';
import { appTable } from '../db/tables';
import type { Limits } from '../limits/config';
import { raiseNotice } from '../notices/raise';
import { NOT_FOUND, type Outcome } from './projects';

/**
 * Leaving a project, removing a member, handing it over and deleting it (DESIGN.md §12). Nothing here calls the repository. Each statement
 * is held to the acting person's role, and each act is one transaction that writes the project's row first, so that two take turns.
 */

/** Writes the project's row for someone who manages it; nothing, for anyone else. */
export async function holdAsOwner(
  tx: Database,
  actingId: string,
  projectId: string,
  now: number,
): Promise<boolean> {
  const held = await dbAll(
    tx,
    sql`UPDATE ${appTable(tx, 'project')} SET updated_at = ${now}
        WHERE id = ${projectId} AND ${memberMay(tx, sql`${projectId}`, actingId, 'manage')}
        RETURNING id`,
  );
  return held.length > 0;
}

/** Forgets a person's token for a project, inside the act that ends their use for it. */
export async function dropToken(tx: Database, projectId: string, personId: string): Promise<void> {
  await dbRun(
    tx,
    sql`DELETE FROM ${appTable(tx, 'github_token')} WHERE project_id = ${projectId} AND person_id = ${personId}`,
  );
}

/** Takes a member who is not the owner out of a project, with their token for it. Their drafts stay with the project. */
async function takeOut(tx: Database, projectId: string, personId: string): Promise<boolean> {
  const gone = await dbAll(
    tx,
    sql`DELETE FROM ${appTable(tx, 'member')}
        WHERE project_id = ${projectId} AND person_id = ${personId} AND role <> 'owner' RETURNING person_id`,
  );
  if (gone.length === 0) return false;
  await dropToken(tx, projectId, personId);
  return true;
}

export async function removeMember(
  database: Database,
  actingId: string,
  projectId: string,
  personId: string,
  now = Date.now(),
): Promise<Outcome<null>> {
  return transaction(database, async (tx) => {
    const removed =
      (await holdAsOwner(tx, actingId, projectId, now)) && (await takeOut(tx, projectId, personId));
    return removed ? { ok: true, value: null } : { ok: false, error: NOT_FOUND };
  });
}

/** A member leaves. The owner does not: they hand the project over first, or delete it. */
export async function leaveProject(
  database: Database,
  personId: string,
  projectId: string,
  now = Date.now(),
): Promise<Outcome<null>> {
  return transaction(database, async (tx) => {
    const held = await dbAll(
      tx,
      sql`UPDATE ${appTable(tx, 'project')} SET updated_at = ${now}
          WHERE id = ${projectId} AND owner_id <> ${personId}
            AND ${memberMay(tx, sql`${projectId}`, personId, 'view')}
          RETURNING id`,
    );
    return held.length > 0 && (await takeOut(tx, projectId, personId))
      ? { ok: true, value: null }
      : { ok: false, error: NOT_FOUND };
  });
}

/**
 * Makes `to`, a member, the owner in place of `from`, who becomes an editor. **No token is lent that its holder did not choose to lend:**
 * where the old owner's was shared, it is removed, and sharing stays on only if the new owner has none yet, so that the one they give is
 * given to a project that says it shares it. The new owner is told, and told if the project now has no token of theirs to read with.
 */
export async function transferOwnership(
  tx: Database,
  projectId: string,
  from: string,
  to: string,
  now: number,
): Promise<void> {
  const project = appTable(tx, 'project');
  const members = appTable(tx, 'member');
  const tokens = appTable(tx, 'github_token');
  const row = await dbGet<{ shared: number | string }>(
    tx,
    sql`SELECT token_shared AS shared FROM ${project} WHERE id = ${projectId}`,
  );
  const shared = Number(row?.shared) === 1;
  if (shared) {
    await dbRun(
      tx,
      sql`DELETE FROM ${tokens} WHERE project_id = ${projectId} AND person_id = ${from}`,
    );
  }
  const held = await dbGet<{ works: number | string }>(
    tx,
    sql`SELECT CASE WHEN state = 'working' AND (expires_at IS NULL OR expires_at > ${now}) THEN 1 ELSE 0 END AS works
        FROM ${tokens} WHERE project_id = ${projectId} AND person_id = ${to}`,
  );
  await dbRun(
    tx,
    sql`UPDATE ${project} SET owner_id = ${to}, token_shared = ${shared && !held ? 1 : 0}, updated_at = ${now}
        WHERE id = ${projectId}`,
  );
  await dbRun(
    tx,
    sql`UPDATE ${members} SET role = 'editor' WHERE project_id = ${projectId} AND person_id = ${from}`,
  );
  await dbRun(
    tx,
    sql`UPDATE ${members} SET role = 'owner' WHERE project_id = ${projectId} AND person_id = ${to}`,
  );
  await raiseNotice(tx, { personId: to, projectId, kind: 'owner-now' }, now);
  if (!held || Number(held.works) !== 1) {
    await raiseNotice(tx, { personId: to, projectId, kind: 'owner-token-needed' }, now);
  }
}

/** The owner hands the project to a member, within the number one person may own. */
export async function handOver(
  database: Database,
  actingId: string,
  projectId: string,
  newOwnerId: string,
  limits: Pick<Limits, 'projectsPerPerson'>,
  now = Date.now(),
): Promise<Outcome<null>> {
  return transaction(database, async (tx) => {
    if (!(await holdAsOwner(tx, actingId, projectId, now))) return { ok: false, error: NOT_FOUND };
    const member = await dbGet(
      tx,
      sql`SELECT person_id FROM ${appTable(tx, 'member')}
          WHERE project_id = ${projectId} AND person_id = ${newOwnerId} AND role <> 'owner'`,
    );
    if (!member) return { ok: false, error: NOT_FOUND };
    // Their own row first, as when they make a project, so that the count below holds.
    await dbRun(
      tx,
      sql`UPDATE ${appTable(tx, 'person')} SET updated_at = updated_at WHERE id = ${newOwnerId}`,
    );
    const owned = await dbGet<{ n: number | string }>(
      tx,
      sql`SELECT COUNT(*) AS n FROM ${appTable(tx, 'project')} WHERE owner_id = ${newOwnerId} AND deleted_at IS NULL`,
    );
    if (Number(owned?.n) >= limits.projectsPerPerson) {
      return {
        ok: false,
        error: `They own ${owned?.n} projects, and ${limits.projectsPerPerson} is the most one person may own here.`,
      };
    }
    await transferOwnership(tx, projectId, actingId, newOwnerId, now);
    return { ok: true, value: null };
  });
}

/**
 * Marks a project deleted and takes away at once everything that reaches it or holds a secret: its members, its invitations and its
 * tokens. The job (`finishDeletions`) takes the rest.
 */
export async function markDeleted(tx: Database, projectId: string, now: number): Promise<void> {
  await dbRun(
    tx,
    sql`UPDATE ${appTable(tx, 'project')} SET deleted_at = ${now}, updated_at = ${now} WHERE id = ${projectId}`,
  );
  for (const table of ['member', 'invitation', 'github_token']) {
    await dbRun(tx, sql`DELETE FROM ${appTable(tx, table)} WHERE project_id = ${projectId}`);
  }
}

/** Deletes a project, for its owner, once they have typed its name. The repository is not touched. */
export async function deleteProject(
  database: Database,
  actingId: string,
  projectId: string,
  typedName: string,
  now = Date.now(),
): Promise<Outcome<null>> {
  return transaction(database, async (tx) => {
    if (!(await holdAsOwner(tx, actingId, projectId, now))) return { ok: false, error: NOT_FOUND };
    const row = await dbGet<{ name: string }>(
      tx,
      sql`SELECT name FROM ${appTable(tx, 'project')} WHERE id = ${projectId}`,
    );
    if (typedName.trim() !== row?.name) {
      return { ok: false, error: 'Type the project’s name exactly as it is to delete it.' };
    }
    await markDeleted(tx, projectId, now);
    return { ok: true, value: null };
  });
}

/** Every table whose rows belong to a project, by its `project_id`. A test holds this to the schema. */
export const PROJECT_TABLES = [
  'member',
  'invitation',
  'github_token',
  'repo_cache',
  'notice',
] as const;

/**
 * Removes what is left of every project marked deleted, each in one transaction, so that a run cut short leaves a project either whole to
 * be removed next time or gone. Safe to run twice and from two processes.
 */
export async function finishDeletions(
  database: Database,
  /** Told before each table is emptied: how a test cuts a run short. */
  before: (table: string) => void = () => undefined,
): Promise<void> {
  const marked = await dbAll<{ id: string }>(
    database,
    sql`SELECT id FROM ${appTable(database, 'project')} WHERE deleted_at IS NOT NULL`,
  );
  for (const { id } of marked) {
    await transaction(database, async (tx) => {
      for (const table of PROJECT_TABLES) {
        before(table);
        await dbRun(tx, sql`DELETE FROM ${appTable(tx, table)} WHERE project_id = ${id}`);
      }
      await dbRun(
        tx,
        sql`DELETE FROM ${appTable(tx, 'project')} WHERE id = ${id} AND deleted_at IS NOT NULL`,
      );
    });
  }
}
