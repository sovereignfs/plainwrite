import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { memberMay, type Role } from '../access/membership';
import type { Database } from '../db/client';
import { dbAll, dbGet, dbRun, transaction } from '../db/exec';
import { appTable } from '../db/tables';
import type { Limits } from '../limits/config';
import { checkProjectName } from './name';

/**
 * Projects (DESIGN.md §12): one site each, under a name, with its members. Every statement reaches a project through the membership of the
 * person acting (`src/access/membership.ts`), whose id is the session's, never the request's.
 */
export interface Project {
  readonly id: string;
  readonly name: string;
  /** The role of the person it was read for. */
  readonly role: Role;
  /** Whether the owner's token is lent to members who may publish (§11.3). */
  readonly tokenShared: boolean;
  /** The repository and branch it is connected to, once its owner has connected one (§11.2). */
  readonly repository: {
    readonly owner: string;
    readonly name: string;
    readonly branch: string;
  } | null;
}

/** A row of a statement that selects `PROJECT_COLUMNS`. */
export interface ProjectRow {
  id: string;
  name: string;
  role: Role;
  repoOwner: string | null;
  repoName: string | null;
  branch: string | null;
  tokenShared: number | string;
}

export const projectOf = ({
  id,
  name,
  role,
  repoOwner,
  repoName,
  branch,
  tokenShared,
}: ProjectRow): Project => ({
  id,
  name,
  role,
  tokenShared: Number(tokenShared) === 1,
  repository:
    repoOwner !== null && repoName !== null && branch !== null
      ? { owner: repoOwner, name: repoName, branch }
      : null,
});

/** What a statement over a person's `member` row, as `m`, and its `project`, as `p`, selects to make a `Project` of. */
export const PROJECT_COLUMNS = sql`p.id AS id, p.name AS name, m.role AS role, p.repo_owner AS "repoOwner", p.repo_name AS "repoName", p.branch AS branch, p.token_shared AS "tokenShared"`;

/** What an act did, or why not, in words for the person. `not-found` is also every refusal. */
export type Outcome<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

export const NOT_FOUND = 'That project was not found.';

/** The person's projects, by name. */
export async function listProjects(database: Database, personId: string): Promise<Project[]> {
  const rows = await dbAll<ProjectRow>(
    database,
    sql`SELECT ${PROJECT_COLUMNS}
        FROM ${appTable(database, 'member')} AS m
        JOIN ${appTable(database, 'project')} AS p ON p.id = m.project_id
        WHERE m.person_id = ${personId}
        ORDER BY lower(p.name), p.id`,
  );
  return rows.map(projectOf);
}

/** One project, for a member of it; nothing for anyone else. */
export async function getProject(
  database: Database,
  personId: string,
  projectId: string,
): Promise<Project | undefined> {
  const row = await dbGet<ProjectRow>(
    database,
    sql`SELECT ${PROJECT_COLUMNS}
        FROM ${appTable(database, 'member')} AS m
        JOIN ${appTable(database, 'project')} AS p ON p.id = m.project_id
        WHERE m.person_id = ${personId} AND m.project_id = ${projectId}`,
  );
  return row && projectOf(row);
}

/** Makes a project with a name, and its maker as its owner, within the number of projects one person may own (§17). */
export async function createProject(
  database: Database,
  personId: string,
  name: string,
  limits: Pick<Limits, 'projectsPerPerson'>,
  now = Date.now(),
): Promise<Outcome<Project>> {
  const checked = checkProjectName(name);
  if (!checked.ok) return checked;
  const id = randomUUID();
  const table = appTable(database, 'project');
  return transaction(database, async (tx) => {
    // Writing to the person's own row first makes two projects being made at once take turns, on every database, so the count below
    // cannot be read by both before either has added to it.
    await dbRun(
      tx,
      sql`UPDATE ${appTable(tx, 'person')} SET updated_at = updated_at WHERE id = ${personId}`,
    );
    const owned = await dbGet<{ n: number | string }>(
      tx,
      sql`SELECT COUNT(*) AS n FROM ${table} WHERE owner_id = ${personId} AND deleted_at IS NULL`,
    );
    if (Number(owned?.n) >= limits.projectsPerPerson) {
      return {
        ok: false,
        error: `You own ${owned?.n} projects, and ${limits.projectsPerPerson} is the most one person may own here.`,
      };
    }
    await dbRun(
      tx,
      sql`INSERT INTO ${table} (id, name, owner_id, created_at, updated_at)
          VALUES (${id}, ${checked.value}, ${personId}, ${now}, ${now})`,
    );
    await dbRun(
      tx,
      sql`INSERT INTO ${appTable(tx, 'member')} (project_id, person_id, role, added_by, added_at)
          VALUES (${id}, ${personId}, 'owner', ${personId}, ${now})`,
    );
    return {
      ok: true,
      value: { id, name: checked.value, role: 'owner', tokenShared: false, repository: null },
    };
  });
}

/** Renames a project, for whoever manages it. */
export async function renameProject(
  database: Database,
  personId: string,
  projectId: string,
  name: string,
  now = Date.now(),
): Promise<Outcome<{ name: string }>> {
  const checked = checkProjectName(name);
  if (!checked.ok) return checked;
  const table = appTable(database, 'project');
  const changed = await dbAll(
    database,
    sql`UPDATE ${table} SET name = ${checked.value}, updated_at = ${now}
        WHERE id = ${projectId} AND ${memberMay(database, sql`${projectId}`, personId, 'manage')}
        RETURNING id`,
  );
  return changed.length > 0
    ? { ok: true, value: { name: checked.value } }
    : { ok: false, error: NOT_FOUND };
}
