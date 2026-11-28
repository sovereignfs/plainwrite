import { sql } from 'drizzle-orm';
import { memberMay, ROLES } from '../access/membership';
import type { Database } from '../db/client';
import { dbAll, transaction } from '../db/exec';
import { appTable } from '../db/tables';
import { raiseNotice } from '../notices/raise';
import { NOT_FOUND, type Outcome } from '../projects/projects';

/**
 * Lending the owner's token to the members who may publish, or taking it back (DESIGN.md §11.3), for whoever manages the project. It takes
 * effect at the next publish. Taken back, each member who may publish and has no working token of their own is told they now need one.
 * **Sharing lends GitHub access, never a role.**
 */
export async function setSharing(
  database: Database,
  personId: string,
  projectId: string,
  shared: boolean,
  now = Date.now(),
): Promise<Outcome<null>> {
  return transaction(database, async (tx) => {
    const project = appTable(tx, 'project');
    const manages = memberMay(tx, sql`${projectId}`, personId, 'manage');
    // The row is written first, so that two changes at once take turns and one notice is raised for one change.
    const held = await dbAll(
      tx,
      sql`UPDATE ${project} SET updated_at = ${now} WHERE id = ${projectId} AND ${manages} RETURNING id`,
    );
    if (held.length === 0) return { ok: false, error: NOT_FOUND };
    const changed = await dbAll(
      tx,
      sql`UPDATE ${project} SET token_shared = ${shared ? 1 : 0}
          WHERE id = ${projectId} AND token_shared <> ${shared ? 1 : 0} RETURNING id`,
    );
    if (changed.length === 0 || shared) return { ok: true, value: null };
    const publishers = sql.join(
      ROLES.publish.map((role) => sql`${role}`),
      sql`, `,
    );
    const without = await dbAll<{ personId: string }>(
      tx,
      sql`SELECT m.person_id AS "personId" FROM ${appTable(tx, 'member')} AS m
          WHERE m.project_id = ${projectId} AND m.role IN (${publishers}) AND m.person_id <> ${personId}
            AND NOT EXISTS (
              SELECT 1 FROM ${appTable(tx, 'github_token')} AS t
              WHERE t.project_id = m.project_id AND t.person_id = m.person_id AND t.state = 'working'
                AND (t.expires_at IS NULL OR t.expires_at > ${now}))`,
    );
    for (const member of without) {
      await raiseNotice(tx, { personId: member.personId, projectId, kind: 'sharing-off' }, now);
    }
    return { ok: true, value: null };
  });
}
