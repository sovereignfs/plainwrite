import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { dbRun } from '../db/exec';
import { appTable } from '../db/tables';

/**
 * Something a person is to be told (DESIGN.md §13.2), kept by its kind and never in words of anyone's. Raised in the transaction that
 * makes it true, or by the job that finds it; shown in the bell and carried by mail when those are built.
 */
export type NoticeKind =
  | 'token-expires-week'
  | 'token-expires-day'
  | 'token-refused'
  | 'sharing-off'
  /** A project is now the person's. */
  | 'owner-now'
  /** The project that is now theirs has no token of theirs to read it with. */
  | 'owner-token-needed'
  /** A contributor marked a draft ready for an editor to look at. */
  | 'draft-ready'
  /** The host's build of a commit the person published failed. */
  | 'build-failed';

export async function raiseNotice(
  database: Database,
  notice: { personId: string; projectId: string; kind: NoticeKind },
  now = Date.now(),
): Promise<void> {
  await dbRun(
    database,
    sql`INSERT INTO ${appTable(database, 'notice')} (id, person_id, project_id, kind, created_at)
        VALUES (${randomUUID()}, ${notice.personId}, ${notice.projectId}, ${notice.kind}, ${now})`,
  );
}
