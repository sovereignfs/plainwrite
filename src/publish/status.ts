import { sql } from 'drizzle-orm';
import { roleMay } from '../access/membership';
import type { Database } from '../db/client';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';
import { raiseNotice } from '../notices/raise';
import { type BuildState, type BuildStatus, buildStatus } from '../provider/build-status';
import { cachedReads } from '../provider/cache';
import { ProviderError } from '../provider/errors';
import { readSite, type Repository } from '../site/model';
import { unreachableWords } from '../site/service';
import type { TokenDeps } from '../tokens/service';
import { withRepository } from '../tokens/use';

/**
 * **After publishing: the host's build** (DESIGN.md §10.3): what GitHub knows of a commit (its statuses, check runs and deployments, each
 * read with the owner's token, since reading is every member's), reduced to building, live, failed or no build reported, with the address
 * the host reports or the site's own. A fine-grained token cannot read check runs, so a host that reports only those (Cloudflare) shows
 * nothing, which is said in words and the commit linked, never taken for a failure. Read when a page is open, and after a publish every few
 * seconds for a few minutes (`poll.ts`), then not again. What a publish's history row last said is kept.
 */
export type BuildView =
  | { readonly status: 'not-found' }
  | { readonly status: 'no-repository' }
  | { readonly status: 'needs-token'; readonly whose: 'own' | 'owners' }
  | { readonly status: 'unreachable'; readonly message: string }
  | {
      readonly status: 'read';
      /** The commit it is of. */
      readonly sha: string;
      readonly state: BuildState;
      /** Where the site is: the host's address for it, else the model's `site.url`; only ever an http or https address. */
      readonly url: string | undefined;
      /** Nothing is reported and only a fine-grained token read: this host's build needs a classic token. */
      readonly needsClassicToken: boolean;
      /** The commit on GitHub, which is always where to look. */
      readonly commitUrl: string;
    };

const SHA = /^[0-9a-f]{40}$/u;

const isWebAddress = (url: string | undefined): url is string => {
  if (url === undefined) return false;
  try {
    const { protocol, username, password } = new URL(url);
    return (protocol === 'http:' || protocol === 'https:') && username === '' && password === '';
  } catch {
    return false;
  }
};

/** What a history row says of a state: the words, since `none` is not a failure. */
const KEPT: Readonly<Record<BuildState, string>> = {
  building: 'building',
  live: 'live',
  failed: 'failed',
  none: 'unreported',
};

/**
 * The build state of a commit, or of the branch's head with `'head'`, for a member of the project. The state is also kept on the publish
 * that made the commit, if there is one.
 */
export async function readBuild(
  deps: TokenDeps,
  personId: string,
  projectId: string,
  commit: string,
): Promise<BuildView> {
  if (commit !== 'head' && !SHA.test(commit)) return { status: 'not-found' };
  try {
    const used = await withRepository(
      deps,
      personId,
      projectId,
      'read',
      async (provider, project, token) => {
        const repository: Repository = {
          provider,
          cache: cachedReads(deps.database, project.id, provider),
          branch: project.repository?.branch ?? '',
        };
        const sha = commit === 'head' ? await provider.head(repository.branch) : commit;
        // One at a time: each is a request on the owner's token, and these are asked of often.
        const statuses = await provider.statuses(sha);
        const checkRuns = await provider.checkRuns(sha);
        const deployments = await provider.deployments(sha);
        const built: BuildStatus = buildStatus({ statuses, checkRuns, deployments });
        let site: string | undefined;
        if (built.url === undefined) {
          const state = await readSite(repository);
          site = state.status === 'ready' ? state.site.site?.url : undefined;
        }
        const repo = project.repository;
        return {
          sha,
          state: built.state,
          url: built.url ?? (isWebAddress(site) ? site : undefined),
          needsClassicToken:
            built.state === 'none' && checkRuns === null && token.kind === 'fine_grained',
          commitUrl: repo ? `https://github.com/${repo.owner}/${repo.name}/commit/${sha}` : '',
        };
      },
    );
    if (used.status === 'needs-token' || used.status === 'no-repository') return used;
    if (used.status !== 'done') return { status: 'not-found' };
    await keepState(deps.database, personId, projectId, used.value.sha, used.value.state);
    return { status: 'read', ...used.value };
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    if (error.kind === 'not-found') return { status: 'not-found' };
    return { status: 'unreachable', message: unreachableWords(error) };
  }
}

/**
 * Keeps what the build last said on the publish of that commit, held to a member who may view the project, and **tells the one who published
 * it, once, when it first turns out failed**: the statement that sets the state is the one that finds it was not failed before, so that two
 * readers at once raise one notice.
 */
async function keepState(
  database: Database,
  personId: string,
  projectId: string,
  sha: string,
  state: BuildState,
): Promise<void> {
  const changed = await dbAll<{ publishedBy: string }>(
    database,
    sql`UPDATE ${appTable(database, 'publish')} SET state = ${KEPT[state]}, error = ${state === 'failed' ? 'The host reported a failed build.' : null}
        WHERE project_id = ${projectId} AND commit_sha = ${sha} AND state <> ${KEPT[state]}
          AND EXISTS (SELECT 1 FROM ${appTable(database, 'member')} AS m
                      WHERE m.project_id = ${projectId} AND m.person_id = ${personId} AND ${roleMay(sql`m.role`, 'view')})
        RETURNING published_by AS "publishedBy"`,
  );
  if (state !== 'failed') return;
  for (const row of changed) {
    // A notice is worth failing nothing: the read that found the failure is what the person came for. A build that turns out failed twice (over a
    // branch that moves, or a host that reports again) tells them twice, which is better than saying nothing the second time.
    await raiseNotice(database, {
      personId: row.publishedBy,
      projectId,
      kind: 'build-failed',
    }).catch(() => undefined);
  }
}

/** One of the project's publishes, for its history (DESIGN.md §14): who, what, the commit and what its build said. */
export interface PublishRecord {
  readonly id: string;
  readonly commit: string;
  readonly publishedBy: string;
  /** The publisher's name, which stays when they leave (their account does not). */
  readonly publisherName: string;
  readonly message: string;
  readonly paths: readonly { readonly path: string; readonly action: string }[];
  readonly state: string;
  readonly error: string | null;
  readonly at: number;
}

interface PublishRow {
  id: string;
  commit: string;
  publishedBy: string;
  publisherName: string | null;
  message: string;
  paths: string;
  state: string;
  error: string | null;
  at: number | string;
}

/** The project's publishes, newest first, for a member who may view it; nobody else is told of any. */
export async function listPublishes(
  database: Database,
  personId: string,
  projectId: string,
  limit = 50,
): Promise<PublishRecord[]> {
  const rows = await dbAll<PublishRow>(
    database,
    sql`SELECT p.id AS id, p.commit_sha AS "commit", p.published_by AS "publishedBy", who.name AS "publisherName", p.message AS message,
               p.paths AS paths, p.state AS state, p.error AS error, p.created_at AS at
        FROM ${appTable(database, 'publish')} AS p
        LEFT JOIN ${appTable(database, 'person')} AS who ON who.id = p.published_by
        WHERE p.project_id = ${projectId}
          AND EXISTS (SELECT 1 FROM ${appTable(database, 'member')} AS m
                      WHERE m.project_id = p.project_id AND m.person_id = ${personId} AND ${roleMay(sql`m.role`, 'view')})
        ORDER BY p.created_at DESC, p.id
        LIMIT ${limit}`,
  );
  return rows.map((row) => ({
    id: row.id,
    commit: row.commit,
    publishedBy: row.publishedBy,
    publisherName: row.publisherName ?? 'A former member',
    message: row.message,
    paths: JSON.parse(row.paths) as PublishRecord['paths'],
    state: row.state,
    error: row.error,
    at: Number(row.at),
  }));
}
