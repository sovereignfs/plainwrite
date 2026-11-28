import { sql } from 'drizzle-orm';
import { may, memberMay } from '../access/membership';
import type { Database } from '../db/client';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';
import { ProviderError } from '../provider/errors';
import type { Provider } from '../provider/types';
import { getProject, NOT_FOUND, type Project } from '../projects/projects';
import { type Candidate, chooseToken, type Purpose } from './choose';
import { openToken } from './secret';
import type { TokenDeps } from './service';

/**
 * **The one way to a project's repository** (DESIGN.md §11.4): the acting person's role is asked first, in the statement that reads the
 * tokens, then one token is chosen and opened for the work, and what GitHub says of it on the way is kept. A caller never holds a token,
 * only a provider.
 */
export type WithRepository<T> =
  | {
      readonly status: 'done';
      readonly value: T;
      /** Whose token did it: the row, which a publish records. */
      readonly tokenId: string;
    }
  | { readonly status: 'needs-token'; readonly whose: 'own' | 'owners' }
  | { readonly status: 'no-repository' }
  /** Not a member, or a role that may not: one answer, and no token is looked for. */
  | { readonly status: 'not-found'; readonly error: typeof NOT_FOUND };

/** What a caller may know of the token chosen for it: enough to name a commit's committer, and to record whose it was. */
export interface UsedToken {
  readonly id: string;
  readonly login: string;
  readonly githubId: number;
}

interface Row {
  id: string;
  login: string;
  githubId: number | string;
  personId: string;
  secret: string;
  state: Candidate['state'];
  expiresAt: number | string | null;
  lastUsedAt: number | string | null;
  isOwners: number | boolean;
}

/** `last_used_at` is written again only when it is this old: a use need not be a write. */
const TOUCH_AFTER_MS = 60 * 60 * 1000;

export async function withRepository<T>(
  deps: TokenDeps,
  personId: string,
  projectId: string,
  purpose: Purpose,
  work: (provider: Provider, project: Project, token: UsedToken) => Promise<T>,
  now: () => number = Date.now,
): Promise<WithRepository<T>> {
  const { database } = deps;
  const operation = purpose === 'publish' ? 'publish' : 'view';
  // Only the two tokens that may be chosen are read, and only for someone whose role allows the operation.
  const rows = await dbAll<Row>(
    database,
    sql`SELECT t.id AS id, t.login AS login, t.github_id AS "githubId", t.person_id AS "personId", t.secret AS secret,
               t.state AS state, t.expires_at AS "expiresAt",
               t.last_used_at AS "lastUsedAt", CASE WHEN t.person_id = p.owner_id THEN 1 ELSE 0 END AS "isOwners"
        FROM ${appTable(database, 'github_token')} AS t
        JOIN ${appTable(database, 'project')} AS p ON p.id = t.project_id
        WHERE t.project_id = ${projectId} AND (t.person_id = ${personId} OR t.person_id = p.owner_id)
          AND ${memberMay(database, sql`${projectId}`, personId, operation)}`,
  );
  const project = await getProject(database, personId, projectId);
  if (!project || !may(project.role, operation)) return { status: 'not-found', error: NOT_FOUND };
  if (!project.repository) return { status: 'no-repository' };
  const candidate = (row: Row | undefined): Candidate | undefined =>
    row && {
      id: row.id,
      state: row.state,
      expiresAt: row.expiresAt === null ? null : Number(row.expiresAt),
    };
  const owners = rows.find((row) => Number(row.isOwners) === 1);
  const own = rows.find((row) => row.personId === personId);
  const choice = chooseToken(
    purpose,
    { shared: project.tokenShared, owners: candidate(owners), own: candidate(own) },
    now(),
  );
  if ('needs' in choice) return { status: 'needs-token', whose: choice.needs };
  const row = rows.find((each) => each.id === choice.use);
  if (!row) throw new Error('the token chosen is not among those read');

  const provider = deps.provider(openToken(row.secret, row.id, deps.ring), project.repository);
  try {
    const value = await work(provider, project, {
      id: row.id,
      login: row.login,
      githubId: Number(row.githubId),
    });
    await noteUse(database, row, provider.expiresAt(), now());
    return { status: 'done', value, tokenId: row.id };
  } catch (error) {
    // GitHub does not accept it: marked, and its owner told by the job. Only while it is still the token that was refused.
    if (
      error instanceof ProviderError &&
      error.kind === 'no-access' &&
      error.details.status === 401
    ) {
      await dbAll(
        database,
        sql`UPDATE ${appTable(database, 'github_token')} SET state = 'refused'
            WHERE id = ${row.id} AND secret = ${row.secret} RETURNING id`,
      );
    }
    throw error;
  }
}

/** Keeps when the token was used, and its end as GitHub now reports it; a new end is warned of afresh. */
async function noteUse(
  database: Database,
  row: Row,
  expiresAt: number | undefined,
  now: number,
): Promise<void> {
  const table = appTable(database, 'github_token');
  const stored = row.expiresAt === null ? null : Number(row.expiresAt);
  if (expiresAt !== undefined && expiresAt !== stored) {
    await dbAll(
      database,
      sql`UPDATE ${table} SET expires_at = ${expiresAt}, warned_week_at = NULL, warned_day_at = NULL, last_used_at = ${now}
          WHERE id = ${row.id} AND secret = ${row.secret} RETURNING id`,
    );
    return;
  }
  const used = row.lastUsedAt === null ? null : Number(row.lastUsedAt);
  if (used !== null && now - used < TOUCH_AFTER_MS) return;
  await dbAll(
    database,
    sql`UPDATE ${table} SET last_used_at = ${now} WHERE id = ${row.id} AND secret = ${row.secret} RETURNING id`,
  );
}
