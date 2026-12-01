import { sql } from 'drizzle-orm';
import { roleMay } from '../access/membership';
import type { Database } from '../db/client';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';

/**
 * **Who wrote the drafts, by name** (DESIGN.md §8: "with who changed it last and when"). The names of the project's members and nobody else's,
 * asked by a member of it; a person who has left is not here, and the page says "a former member".
 */
export async function memberNames(
  database: Database,
  personId: string,
  projectId: string,
): Promise<Map<string, string>> {
  const rows = await dbAll<{ id: string; name: string }>(
    database,
    sql`SELECT p.id AS id, p.name AS name
        FROM ${appTable(database, 'member')} AS m
        JOIN ${appTable(database, 'person')} AS p ON p.id = m.person_id
        WHERE m.project_id = ${projectId}
          AND EXISTS (SELECT 1 FROM ${appTable(database, 'member')} AS me
                      WHERE me.project_id = ${projectId} AND me.person_id = ${personId} AND ${roleMay(sql`me.role`, 'view')})`,
  );
  return new Map(rows.map((row) => [row.id, row.name]));
}
