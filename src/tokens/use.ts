import { sql } from 'drizzle-orm';
import { may, type Operation, roleMay } from '../access/membership';
import type { Database } from '../db/client';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';
import { ProviderError } from '../provider/errors';
import type { Provider } from '../provider/types';
import {
  NOT_FOUND,
  type Project,
  PROJECT_COLUMNS,
  type ProjectRow,
  projectOf,
} from '../projects/projects';
import { type Candidate, chooseToken, type Purpose } from './choose';
import { openToken } from './secret';
import type { TokenDeps } from './service';

/**
 * **The one way to a project's repository** (DESIGN.md §11.4): one statement reads the acting person's role, the project's repository and
 * the tokens that may be chosen, so that **no token reaches a repository other than the one the project had when it was read**, however
 * the project changes meanwhile. One token is chosen and opened for the work, and what GitHub says of it on the way is kept. A caller
 * never holds a token, only a provider.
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
  /** Fine-grained tokens may not read check runs, classic ones may (DESIGN.md §10.3). */
  readonly kind: 'fine_grained' | 'classic';
}

interface TokenRow {
  tokenId: string;
  kind: 'fine_grained' | 'classic';
  login: string;
  githubId: number | string;
  holderId: string;
  secret: string;
  state: Candidate['state'];
  expiresAt: number | string | null;
  lastUsedAt: number | string | null;
  isOwners: number | boolean;
}

/** The project, once for each token read with it; once, with nothing in a token's columns, where none was. */
type Row = ProjectRow & (TokenRow | { [Column in keyof TokenRow]: null });

const holdsToken = (row: Row): row is ProjectRow & TokenRow => row.tokenId !== null;

/**
 * What a repository is reached for: to read it, to publish to it, to commit the site's model, which only the owner may (§6.3), or to
 * upload a file to the media branch, which editors and owners may (§9).
 */
export type Act = Purpose | 'model' | 'upload';

/** What the person's role must allow for each. */
const NEEDS: Readonly<Record<Act, Operation>> = {
  read: 'view',
  publish: 'publish',
  model: 'manage',
  upload: 'upload',
};

/** `last_used_at` is written again only when it is this old: a use need not be a write. */
const TOUCH_AFTER_MS = 60 * 60 * 1000;

export async function withRepository<T>(
  deps: TokenDeps,
  personId: string,
  projectId: string,
  act: Act,
  work: (provider: Provider, project: Project, token: UsedToken) => Promise<T>,
  now: () => number = Date.now,
): Promise<WithRepository<T>> {
  const { database } = deps;
  const operation = NEEDS[act];
  // Only the two tokens that may be chosen are read, and only for someone whose role allows the operation.
  const rows = await dbAll<Row>(
    database,
    sql`SELECT ${PROJECT_COLUMNS}, t.id AS "tokenId", t.kind AS kind, t.login AS login, t.github_id AS "githubId", t.person_id AS "holderId",
               t.secret AS secret, t.state AS state, t.expires_at AS "expiresAt", t.last_used_at AS "lastUsedAt",
               CASE WHEN t.person_id = p.owner_id THEN 1 ELSE 0 END AS "isOwners"
        FROM ${appTable(database, 'member')} AS m
        JOIN ${appTable(database, 'project')} AS p ON p.id = m.project_id
        LEFT JOIN ${appTable(database, 'github_token')} AS t
          ON t.project_id = p.id AND (t.person_id = m.person_id OR t.person_id = p.owner_id)
            AND ${roleMay(sql`m.role`, operation)}
        WHERE m.person_id = ${personId} AND m.project_id = ${projectId}`,
  );
  const [first] = rows;
  if (!first || !may(first.role, operation)) return { status: 'not-found', error: NOT_FOUND };
  const project = projectOf(first);
  if (!project.repository) return { status: 'no-repository' };
  const tokens = rows.filter(holdsToken);
  const candidate = (row: TokenRow | undefined): Candidate | undefined =>
    row && {
      id: row.tokenId,
      state: row.state,
      expiresAt: row.expiresAt === null ? null : Number(row.expiresAt),
    };
  const owners = tokens.find((row) => Number(row.isOwners) === 1);
  const own = tokens.find((row) => row.holderId === personId);
  // The model's commit is a write, made with the token a publish would use.
  const choice = chooseToken(
    act === 'read' ? 'read' : 'publish',
    { shared: project.tokenShared, owners: candidate(owners), own: candidate(own) },
    now(),
  );
  if ('needs' in choice) return { status: 'needs-token', whose: choice.needs };
  const row = tokens.find((each) => each.tokenId === choice.use);
  if (!row) throw new Error('the token chosen is not among those read');

  const provider = deps.provider(openToken(row.secret, row.tokenId, deps.ring), project.repository);
  try {
    const value = await work(provider, project, {
      id: row.tokenId,
      login: row.login,
      githubId: Number(row.githubId),
      kind: row.kind,
    });
    await noteUse(database, row, provider.expiresAt(), now());
    return { status: 'done', value, tokenId: row.tokenId };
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
            WHERE id = ${row.tokenId} AND secret = ${row.secret} RETURNING id`,
      );
    }
    throw error;
  }
}

/** Keeps when the token was used, and its end as GitHub now reports it; a new end is warned of afresh. */
async function noteUse(
  database: Database,
  row: TokenRow,
  expiresAt: number | undefined,
  now: number,
): Promise<void> {
  const table = appTable(database, 'github_token');
  const stored = row.expiresAt === null ? null : Number(row.expiresAt);
  if (expiresAt !== undefined && expiresAt !== stored) {
    await dbAll(
      database,
      sql`UPDATE ${table} SET expires_at = ${expiresAt}, warned_week_at = NULL, warned_day_at = NULL, last_used_at = ${now}
          WHERE id = ${row.tokenId} AND secret = ${row.secret} RETURNING id`,
    );
    return;
  }
  const used = row.lastUsedAt === null ? null : Number(row.lastUsedAt);
  if (used !== null && now - used < TOUCH_AFTER_MS) return;
  await dbAll(
    database,
    sql`UPDATE ${table} SET last_used_at = ${now} WHERE id = ${row.tokenId} AND secret = ${row.secret} RETURNING id`,
  );
}
