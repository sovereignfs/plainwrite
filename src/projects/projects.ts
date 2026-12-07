import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { holdAsOwner } from '../access/hold';
import { memberMay, type Role } from '../access/membership';
import type { Database } from '../db/client';
import { dbAll, dbGet, dbRun, transaction } from '../db/exec';
import { appTable } from '../db/tables';
import type { Limits } from '../limits/config';
import { checkProjectDescription, checkProjectName } from './name';

/**
 * Projects (DESIGN.md §12): one site each, under a name, with its members. Every statement reaches a project through the membership of the
 * person acting (`src/access/membership.ts`), whose id is the session's, never the request's.
 */
export interface Project {
  readonly id: string;
  readonly name: string;
  /** What the site is, in a line; `null` where its owner gave none. */
  readonly description: string | null;
  /** What the site is built with, as its model last said (`astro`); `null` until a model has been read (`recordEngine`). */
  readonly engine: string | null;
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
  description: string | null;
  engine: string | null;
  role: Role;
  repoOwner: string | null;
  repoName: string | null;
  branch: string | null;
  tokenShared: number | string;
}

export const projectOf = ({
  id,
  name,
  description,
  engine,
  role,
  repoOwner,
  repoName,
  branch,
  tokenShared,
}: ProjectRow): Project => ({
  id,
  name,
  description,
  engine,
  role,
  tokenShared: Number(tokenShared) === 1,
  repository:
    repoOwner !== null && repoName !== null && branch !== null
      ? { owner: repoOwner, name: repoName, branch }
      : null,
});

/** What a statement over a person's `member` row, as `m`, and its `project`, as `p`, selects to make a `Project` of. */
export const PROJECT_COLUMNS = sql`p.id AS id, p.name AS name, p.description AS description, p.engine AS engine, m.role AS role, p.repo_owner AS "repoOwner", p.repo_name AS "repoName", p.branch AS branch, p.token_shared AS "tokenShared"`;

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

/** What a person gives a project when they make it: its name, and what it is in a line, if they say. */
export interface ProjectDetails {
  readonly name: string;
  readonly description?: string | undefined;
}

/** The details as given, checked: the name and description the project is made with or changed to. */
export function checkProjectDetails(
  details: ProjectDetails,
): Outcome<{ name: string; description: string | null }> {
  const name = checkProjectName(details.name);
  if (!name.ok) return name;
  const description = checkProjectDescription(details.description ?? '');
  if (!description.ok) return description;
  return { ok: true, value: { name: name.value, description: description.value } };
}

/** Why a person may make no other project: they own as many as one person may (§17). */
const tooMany = (owned: number | string, limit: number) =>
  `You own ${owned} projects, and ${limit} is the most one person may own here.`;

/** Whether the person may own one more project, read before anything slower is asked; `insertProject` asks again where it counts. */
export async function roomForProject(
  database: Database,
  personId: string,
  limits: Pick<Limits, 'projectsPerPerson'>,
): Promise<Outcome<null>> {
  const owned = await dbGet<{ n: number | string }>(
    database,
    sql`SELECT COUNT(*) AS n FROM ${appTable(database, 'project')} WHERE owner_id = ${personId} AND deleted_at IS NULL`,
  );
  return Number(owned?.n) >= limits.projectsPerPerson
    ? { ok: false, error: tooMany(owned?.n ?? 0, limits.projectsPerPerson) }
    : { ok: true, value: null };
}

/**
 * Writes a project and its maker's membership as its owner, in a transaction the caller holds, within the number of projects one person
 * may own (§17). The details are already checked (`checkProjectDetails`).
 */
export async function insertProject(
  tx: Database,
  personId: string,
  details: { name: string; description: string | null },
  limits: Pick<Limits, 'projectsPerPerson'>,
  now: number,
): Promise<Outcome<Project>> {
  const id = randomUUID();
  const table = appTable(tx, 'project');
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
    return { ok: false, error: tooMany(owned?.n ?? 0, limits.projectsPerPerson) };
  }
  await dbRun(
    tx,
    sql`INSERT INTO ${table} (id, name, description, owner_id, created_at, updated_at)
        VALUES (${id}, ${details.name}, ${details.description}, ${personId}, ${now}, ${now})`,
  );
  await dbRun(
    tx,
    sql`INSERT INTO ${appTable(tx, 'member')} (project_id, person_id, role, added_by, added_at)
        VALUES (${id}, ${personId}, 'owner', ${personId}, ${now})`,
  );
  return {
    ok: true,
    value: { id, ...details, engine: null, role: 'owner', tokenShared: false, repository: null },
  };
}

/**
 * Makes a project with a name, and its maker as its owner, within the number of projects one person may own (§17). It is not connected to
 * a repository: a person makes one through `src/tokens/service.ts#createConnected`, which checks their token first; this is the seed's and
 * the tests'.
 */
export async function createProject(
  database: Database,
  personId: string,
  name: string,
  limits: Pick<Limits, 'projectsPerPerson'>,
  now = Date.now(),
): Promise<Outcome<Project>> {
  const checked = checkProjectDetails({ name });
  if (!checked.ok) return checked;
  return transaction(database, (tx) => insertProject(tx, personId, checked.value, limits, now));
}

/** Changes a project's name and description, for whoever manages it. */
export async function editProject(
  database: Database,
  personId: string,
  projectId: string,
  details: ProjectDetails,
  now = Date.now(),
): Promise<Outcome<{ name: string; description: string | null }>> {
  const checked = checkProjectDetails(details);
  if (!checked.ok) return checked;
  const { name, description } = checked.value;
  return transaction(database, async (tx) => {
    if (!(await holdAsOwner(tx, personId, projectId, now))) return { ok: false, error: NOT_FOUND };
    await dbRun(
      tx,
      sql`UPDATE ${appTable(tx, 'project')} SET name = ${name}, description = ${description} WHERE id = ${projectId}`,
    );
    return { ok: true, value: checked.value };
  });
}

/**
 * Keeps what the site is built with, as its model says when it is read: `astro` from a `plainwrite.json`, nothing from a branch that has none.
 * The home's tiles show it, and ask GitHub nothing (DESIGN.md §14). Read for a member, and written only when it changed, so that a page read
 * again writes nothing.
 */
export async function recordEngine(
  database: Database,
  personId: string,
  projectId: string,
  engine: string | null,
): Promise<void> {
  const changed =
    engine === null ? sql`engine IS NOT NULL` : sql`(engine IS NULL OR engine <> ${engine})`;
  await dbRun(
    database,
    sql`UPDATE ${appTable(database, 'project')} SET engine = ${engine}
        WHERE id = ${projectId} AND ${changed} AND ${memberMay(database, sql`${projectId}`, personId, 'view')}`,
  );
}
