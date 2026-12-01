import { sql } from 'drizzle-orm';
import { roleMay } from '../access/membership';
import type { Database } from '../db/client';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';

/**
 * **What home shows of each project** (DESIGN.md §14): how many drafts it holds and what the host's build last said of its newest publish.
 * Both are Plainwrite's own records, so home asks GitHub nothing: a build's state is kept on its publish when it is read (`publish/status.ts`).
 * Only the projects the person is a member of are asked about, in the statement.
 */
export interface ProjectSummary {
  readonly drafts: number;
  readonly ready: number;
  /** The newest publish's state: `published` (not read yet), `building`, `live`, `failed` or `unreported`; nothing where nothing was published. */
  readonly build: string | undefined;
}

interface Row {
  id: string;
  drafts: number | string;
  ready: number | string | null;
  build: string | null;
}

export async function summaries(
  database: Database,
  personId: string,
): Promise<Map<string, ProjectSummary>> {
  const rows = await dbAll<Row>(
    database,
    sql`SELECT m.project_id AS id,
               (SELECT COUNT(*) FROM ${appTable(database, 'draft')} AS d WHERE d.project_id = m.project_id) AS drafts,
               (SELECT COALESCE(SUM(d.ready), 0) FROM ${appTable(database, 'draft')} AS d WHERE d.project_id = m.project_id) AS ready,
               (SELECT p.state FROM ${appTable(database, 'publish')} AS p WHERE p.project_id = m.project_id ORDER BY p.created_at DESC, p.id LIMIT 1) AS build
        FROM ${appTable(database, 'member')} AS m
        WHERE m.person_id = ${personId} AND ${roleMay(sql`m.role`, 'view')}`,
  );
  return new Map(
    rows.map((row) => [
      row.id,
      { drafts: Number(row.drafts), ready: Number(row.ready ?? 0), build: row.build ?? undefined },
    ]),
  );
}
