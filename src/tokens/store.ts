import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { holdAsOwner, holdMember } from '../access/hold';
import { memberMay } from '../access/membership';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { dbAll, dbGet, dbRun, transaction } from '../db/exec';
import { appTable } from '../db/tables';
import type { Limits } from '../limits/config';
import { insertProject, NOT_FOUND, type Outcome } from '../projects/projects';
import type { CheckedToken } from './check';
import { sealToken } from './secret';

/**
 * The tokens members keep for projects (DESIGN.md §11.2), one a member a project. **Every statement is the acting person's own token,**
 * held to what their role may do; a token is written only once `check.ts` has found it good, and nothing read here holds it.
 */
export interface TokenSummary {
  readonly id: string;
  readonly login: string;
  readonly kind: 'fine_grained' | 'classic';
  readonly last4: string;
  readonly expiresAt: number | null;
  readonly lastUsedAt: number | null;
  /** `refused` once GitHub has not accepted it. */
  readonly state: 'working' | 'refused';
}

export async function ownToken(
  database: Database,
  personId: string,
  projectId: string,
): Promise<TokenSummary | undefined> {
  const row = await dbGet<TokenSummary>(
    database,
    sql`SELECT id, login, kind, last4, expires_at AS "expiresAt", last_used_at AS "lastUsedAt", state
        FROM ${appTable(database, 'github_token')}
        WHERE project_id = ${projectId} AND person_id = ${personId}
          AND ${memberMay(database, sql`${projectId}`, personId, 'publish')}`,
  );
  return (
    row && {
      ...row,
      expiresAt: row.expiresAt === null ? null : Number(row.expiresAt),
      lastUsedAt: row.lastUsedAt === null ? null : Number(row.lastUsedAt),
    }
  );
}

/** Writes the person's token for the project, in the place of the one they had, sealed to the row it ends up in. */
async function write(
  tx: Database,
  ring: KeyRing,
  personId: string,
  projectId: string,
  token: string,
  { info }: CheckedToken,
  now: number,
): Promise<void> {
  const table = appTable(tx, 'github_token');
  // The row's id is what the token is sealed to, so a token that replaces another is sealed to the id that stays.
  const kept = await dbGet<{ id: string }>(
    tx,
    sql`SELECT id FROM ${table} WHERE project_id = ${projectId} AND person_id = ${personId}`,
  );
  const id = kept?.id ?? randomUUID();
  const secret = sealToken(token, id, ring);
  const last4 = token.slice(-4);
  const expiresAt = info.expiresAt ?? null;
  if (kept) {
    await dbRun(
      tx,
      sql`UPDATE ${table}
          SET secret = ${secret}, kind = ${info.kind}, login = ${info.login}, github_id = ${info.id}, last4 = ${last4},
              expires_at = ${expiresAt}, state = 'working', checked_at = ${now}, last_used_at = NULL,
              warned_week_at = NULL, warned_day_at = NULL, refused_told_at = NULL, created_at = ${now}
          WHERE id = ${id}`,
    );
    return;
  }
  await dbRun(
    tx,
    sql`INSERT INTO ${table} (id, project_id, person_id, secret, kind, login, github_id, last4, expires_at, state, checked_at, created_at)
        VALUES (${id}, ${projectId}, ${personId}, ${secret}, ${info.kind}, ${info.login}, ${info.id}, ${last4}, ${expiresAt}, 'working', ${now}, ${now})`,
  );
}

/**
 * Connects the project to the repository and branch the token was checked against, for whoever manages it, and keeps their token.
 * **Pointed at another repository, the project drops every member's token** and what was read of the old one: a token is given for a
 * project to use on its repository, and was never given for the new one.
 */
export async function connectRepository(
  database: Database,
  ring: KeyRing,
  personId: string,
  projectId: string,
  token: string,
  checked: CheckedToken,
  now = Date.now(),
): Promise<Outcome<{ replacedRepository: boolean }>> {
  return transaction(database, (tx) =>
    connectIn(tx, ring, personId, projectId, token, checked, now),
  );
}

/** `connectRepository`'s work, in a transaction the caller holds. */
async function connectIn(
  tx: Database,
  ring: KeyRing,
  personId: string,
  projectId: string,
  token: string,
  checked: CheckedToken,
  now: number,
): Promise<Outcome<{ replacedRepository: boolean }>> {
  const { owner, name } = checked.repository;
  const project = appTable(tx, 'project');
  // Writing to the project's row first makes this and a member saving a token take turns.
  if (!(await holdAsOwner(tx, personId, projectId, now))) return { ok: false, error: NOT_FOUND };
  const before = await dbGet<{ owner: string | null; name: string | null }>(
    tx,
    sql`SELECT repo_owner AS owner, repo_name AS name FROM ${project} WHERE id = ${projectId}`,
  );
  const replacedRepository =
    before?.owner != null &&
    `${before.owner}/${before.name}`.toLowerCase() !== `${owner}/${name}`.toLowerCase();
  if (replacedRepository) {
    for (const table of ['github_token', 'repo_cache']) {
      await dbRun(tx, sql`DELETE FROM ${appTable(tx, table)} WHERE project_id = ${projectId}`);
    }
    // Nor was the new one chosen to be shared.
    await dbRun(tx, sql`UPDATE ${project} SET token_shared = 0 WHERE id = ${projectId}`);
  }
  await dbRun(
    tx,
    sql`UPDATE ${project} SET provider = 'github', repo_owner = ${owner}, repo_name = ${name}, branch = ${checked.branch}
        WHERE id = ${projectId}`,
  );
  await write(tx, ring, personId, projectId, token, checked, now);
  return { ok: true, value: { replacedRepository } };
}

/**
 * Makes a project, its maker its owner, and connects it to the repository and branch their token was checked against, keeping the token,
 * shared or not as its maker chose (DESIGN.md §11.3): all in one transaction, so that a project is never left made and not connected, nor a
 * token kept for a project that was not made.
 */
export async function createConnectedProject(
  database: Database,
  ring: KeyRing,
  personId: string,
  details: { name: string; description: string | null },
  token: string,
  checked: CheckedToken,
  shared: boolean,
  limits: Pick<Limits, 'projectsPerPerson'>,
  now = Date.now(),
): Promise<Outcome<{ id: string }>> {
  return transaction(database, async (tx) => {
    const made = await insertProject(tx, personId, details, limits, now);
    if (!made.ok) return made;
    const { id } = made.value;
    const connected = await connectIn(tx, ring, personId, id, token, checked, now);
    // Its maker is its owner, so this is not refused; were it, nothing of the project would be kept.
    if (!connected.ok) throw new Error('A project just made could not be connected.');
    await dbRun(
      tx,
      sql`UPDATE ${appTable(tx, 'project')} SET token_shared = ${shared ? 1 : 0} WHERE id = ${id}`,
    );
    return { ok: true, value: { id } };
  });
}

/** Keeps a member's token for the project's repository, for whoever may publish. */
export async function saveToken(
  database: Database,
  ring: KeyRing,
  personId: string,
  projectId: string,
  token: string,
  checked: CheckedToken,
  now = Date.now(),
): Promise<Outcome<null>> {
  const { owner, name } = checked.repository;
  return transaction(database, async (tx) => {
    // One statement holds the project to its member's role and to the repository the token was checked against, and takes its turn.
    const held = await dbAll(
      tx,
      sql`UPDATE ${appTable(tx, 'project')} SET updated_at = ${now}
          WHERE id = ${projectId} AND lower(repo_owner) = lower(${owner}) AND lower(repo_name) = lower(${name})
            AND ${memberMay(tx, sql`${projectId}`, personId, 'publish')}
          RETURNING id`,
    );
    if (held.length === 0) {
      return {
        ok: false,
        error: 'The project’s repository changed while the token was being checked. Try again.',
      };
    }
    // The statement above may have waited, so the role is asked again of the member's own row (`access/membership.ts`).
    if (!(await holdMember(tx, projectId, personId, 'publish'))) {
      return { ok: false, error: NOT_FOUND };
    }
    await write(tx, ring, personId, projectId, token, checked, now);
    return { ok: true, value: null };
  });
}

/** Forgets the person's own token for the project. */
export async function removeToken(
  database: Database,
  personId: string,
  projectId: string,
): Promise<Outcome<null>> {
  const removed = await dbAll(
    database,
    sql`DELETE FROM ${appTable(database, 'github_token')}
        WHERE project_id = ${projectId} AND person_id = ${personId}
          AND ${memberMay(database, sql`${projectId}`, personId, 'publish')}
        RETURNING id`,
  );
  return removed.length > 0 ? { ok: true, value: null } : { ok: false, error: NOT_FOUND };
}
