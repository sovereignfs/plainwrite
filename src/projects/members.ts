import { sql } from 'drizzle-orm';
import { memberMay, type Role } from '../access/membership';
import type { Database } from '../db/client';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';
import { NOT_FOUND, type Outcome } from './projects';

/** A project's members (DESIGN.md §12), for whoever manages it. Who joins, joins by an invitation. */
export interface Member {
  readonly personId: string;
  readonly name: string;
  readonly email: string;
  readonly role: Role;
}

/** The roles a member other than the owner may be given. Ownership is handed over, not set. */
export const GIVEN_ROLES = ['editor', 'contributor'] as const;
export type GivenRole = (typeof GIVEN_ROLES)[number];

export const givenRole = (value: string): GivenRole | undefined =>
  GIVEN_ROLES.find((each) => each === value);

/** The members, the owner first and then by name; nothing for anyone who does not manage the project. */
export function listMembers(
  database: Database,
  actingId: string,
  projectId: string,
): Promise<Member[]> {
  return dbAll<Member>(
    database,
    sql`SELECT p.id AS "personId", p.name AS name, p.email AS email, m.role AS role
        FROM ${appTable(database, 'member')} AS m
        JOIN ${appTable(database, 'person')} AS p ON p.id = m.person_id
        WHERE m.project_id = ${projectId} AND ${memberMay(database, sql`${projectId}`, actingId, 'manage')}
        ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END, lower(p.name), p.id`,
  );
}

/** Makes a member an editor or a contributor, for whoever manages the project. The owner's role is not one to change here. */
export async function changeRole(
  database: Database,
  actingId: string,
  projectId: string,
  personId: string,
  role: string,
): Promise<Outcome<{ role: GivenRole }>> {
  const given = givenRole(role);
  if (!given) return { ok: false, error: 'Choose editor or contributor.' };
  const changed = await dbAll(
    database,
    sql`UPDATE ${appTable(database, 'member')} SET role = ${given}
        WHERE project_id = ${projectId} AND person_id = ${personId} AND role <> 'owner'
          AND ${memberMay(database, sql`${projectId}`, actingId, 'manage')}
        RETURNING person_id`,
  );
  return changed.length > 0
    ? { ok: true, value: { role: given } }
    : { ok: false, error: NOT_FOUND };
}
