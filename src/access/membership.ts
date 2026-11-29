import { sql, type SQL } from 'drizzle-orm';
import type { Database } from '../db/client';
import { appTable } from '../db/tables';

/**
 * **The permission is in the statement** (DESIGN.md §5.2, §12). A statement that reads or changes something of a project reaches it only
 * through `memberMay`, in the same statement: never checked first and then touched. A person who is not a member, or whose role may not,
 * matches nothing, so a refusal reads as not found.
 *
 * **A statement that waited for a row needs more.** PostgreSQL then judges the row it waited for as that row now is, but every other table,
 * memberships among them, as it stood when the statement began: a right taken away during the wait still passes. So an act that writes a
 * project's row first holds the acting member's own row next, with the role in that statement's condition, before it changes anything
 * (`hold.ts`).
 */
export type Role = 'owner' | 'editor' | 'contributor';

/**
 * What can be done in a project (DESIGN.md §12), and so what a statement is held to:
 *
 * - `view`: see the project, its drafts and its library.
 * - `draft`: make and edit drafts, and mark one ready.
 * - `discardOthers`: discard a draft someone else wrote.
 * - `upload`: put a file in the media library.
 * - `publish`: commit to the site. **An operation of its own,** whoever's token carries it: a shared token lends GitHub access, never
 *   the right to publish.
 * - `manage`: the repository and its token, sharing, the site's model, the members, deleting the project.
 */
export type Operation = 'view' | 'draft' | 'discardOthers' | 'upload' | 'publish' | 'manage';

const EVERYONE: readonly Role[] = ['owner', 'editor', 'contributor'];
const EDITORS: readonly Role[] = ['owner', 'editor'];

export const ROLES: Readonly<Record<Operation, readonly Role[]>> = {
  view: EVERYONE,
  draft: EVERYONE,
  discardOthers: EDITORS,
  upload: EDITORS,
  publish: EDITORS,
  manage: ['owner'],
};

export const may = (role: Role, operation: Operation): boolean => ROLES[operation].includes(role);

/** A role in words, for people. */
export const ROLE_NAMES: Readonly<Record<Role, string>> = {
  owner: 'Owner',
  editor: 'Editor',
  contributor: 'Contributor',
};

/**
 * The condition that a role allows `operation`. `role` is a column of the acting person's own membership, for a statement that already
 * reads that row.
 */
export function roleMay(role: SQL, operation: Operation): SQL {
  const roles = sql.join(
    ROLES[operation].map((each) => sql`${each}`),
    sql`, `,
  );
  return sql`${role} IN (${roles})`;
}

/**
 * The condition that holds a statement to the projects `personId` may do `operation` in. `projectId` is the statement's own column (or a
 * bound value) naming the project.
 */
export function memberMay(
  database: Database,
  projectId: SQL,
  personId: string,
  operation: Operation,
): SQL {
  return sql`EXISTS (SELECT 1 FROM ${appTable(database, 'member')} AS acting WHERE acting.project_id = ${projectId} AND acting.person_id = ${personId} AND ${roleMay(sql`acting.role`, operation)})`;
}
