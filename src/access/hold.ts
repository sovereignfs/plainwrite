import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';
import { memberMay, type Operation, roleMay } from './membership';

/**
 * What an act holds before it changes a project, inside its transaction, so that the right it was allowed by is still its own while it works
 * (`membership.ts`, on a statement that waited).
 */

/** Holds the person's own membership until the transaction ends, if their role allows `operation` as that row now is. */
export async function holdMember(
  tx: Database,
  projectId: string,
  personId: string,
  operation: Operation,
): Promise<boolean> {
  // The role is in the condition of the statement that writes its row: that row alone is certain to be judged as it now is.
  const held = await dbAll(
    tx,
    sql`UPDATE ${appTable(tx, 'member')} SET role = role
        WHERE project_id = ${projectId} AND person_id = ${personId} AND ${roleMay(sql`role`, operation)}
        RETURNING person_id`,
  );
  return held.length > 0;
}

/**
 * Writes to the project's row, so that acts on it take turns, and holds the acting person to managing it: first as the statement that asks for
 * the row sees them, and then, once it is held, as they are.
 */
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
  return held.length > 0 && holdMember(tx, projectId, actingId, 'manage');
}
