import { sql } from 'drizzle-orm';
import { ROLES } from '../access/membership';
import type { Database } from '../db/client';
import { dbAll, transaction } from '../db/exec';
import { appTable } from '../db/tables';
import { raiseNotice } from '../notices/raise';
import { setReady } from './store';

/**
 * **Ready for review** (DESIGN.md §8, §13.2): a contributor tells the project's editors that a draft is ready for them. Kept to a flag, and
 * a notice to each editor: full review is phase 2. The mark is set by a member who may draft and cleared by any edit (`store.ts`); the
 * notice is raised in the transaction that sets it, **once for each time it is set**, and not for a mark already there or for being
 * taken away. Whether the mark changed.
 */
export async function markReady(
  database: Database,
  personId: string,
  projectId: string,
  draftId: string,
  ready: boolean,
  now: number = Date.now(),
): Promise<boolean> {
  return transaction(database, async (tx) => {
    if (!(await setReady(tx, personId, projectId, draftId, ready))) return false;
    if (!ready) return true;
    const editors = sql.join(
      ROLES.publish.map((role) => sql`${role}`),
      sql`, `,
    );
    // Those who may publish, but not the one who marked it: they know.
    const told = await dbAll<{ personId: string }>(
      tx,
      sql`SELECT person_id AS "personId" FROM ${appTable(tx, 'member')}
          WHERE project_id = ${projectId} AND role IN (${editors}) AND person_id <> ${personId}`,
    );
    for (const editor of told) {
      await raiseNotice(tx, { personId: editor.personId, projectId, kind: 'draft-ready' }, now);
    }
    return true;
  });
}
