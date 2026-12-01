import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';
import type { NoticeKind } from './raise';

/**
 * **A person's own notices** (DESIGN.md §13.2), for Plainwrite's bell: every statement names the person, from the session and never from the
 * request, so that nobody reads or marks another's.
 */
export interface Listed {
  readonly id: string;
  readonly kind: NoticeKind;
  readonly project: { readonly id: string; readonly name: string } | undefined;
  readonly createdAt: number;
  readonly read: boolean;
}

interface Row {
  id: string;
  kind: NoticeKind;
  projectId: string | null;
  projectName: string | null;
  createdAt: number | string;
  readAt: number | string | null;
}

/** The person's newest notices, unread first among those of one time. */
export async function listNotices(
  database: Database,
  personId: string,
  limit = 20,
): Promise<Listed[]> {
  const rows = await dbAll<Row>(
    database,
    sql`SELECT n.id AS id, n.kind AS kind, n.project_id AS "projectId", p.name AS "projectName", n.created_at AS "createdAt", n.read_at AS "readAt"
        FROM ${appTable(database, 'notice')} AS n
        LEFT JOIN ${appTable(database, 'project')} AS p ON p.id = n.project_id AND p.deleted_at IS NULL
        WHERE n.person_id = ${personId}
        ORDER BY n.created_at DESC, n.id
        LIMIT ${limit}`,
  );
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    project:
      row.projectId !== null && row.projectName !== null
        ? { id: row.projectId, name: row.projectName }
        : undefined,
    createdAt: Number(row.createdAt),
    read: row.readAt !== null,
  }));
}

/** Marks the person's own unread notices read. How many. */
export async function markAllRead(
  database: Database,
  personId: string,
  now: number = Date.now(),
): Promise<number> {
  const marked = await dbAll(
    database,
    sql`UPDATE ${appTable(database, 'notice')} SET read_at = ${now}
        WHERE person_id = ${personId} AND read_at IS NULL RETURNING id`,
  );
  return marked.length;
}

/** Takes away one of the person's own notices, as the bell's dismiss does. Whether there was one. */
export async function dismiss(database: Database, personId: string, id: string): Promise<boolean> {
  const gone = await dbAll(
    database,
    sql`DELETE FROM ${appTable(database, 'notice')} WHERE id = ${id} AND person_id = ${personId} RETURNING id`,
  );
  return gone.length > 0;
}
