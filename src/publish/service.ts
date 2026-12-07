import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { dbAll, transaction } from '../db/exec';
import { appTable } from '../db/tables';
import { deletePublished, draftsByIds, type Draft } from '../drafts/store';
import { findEntries } from '../entries/find';
import { readMediaBranch } from '../media/library';
import { commitIdentity } from '../people/identity';
import type { Person } from '../people/people';
import { cachedReads } from '../provider/cache';
import { ProviderError } from '../provider/errors';
import { folderPath } from '../provider/names';
import type { Person as GitPerson, TreeFile } from '../provider/types';
import type { Project } from '../projects/projects';
import { type Repository, readSite } from '../site/model';
import type { Site } from '../site/schema';
import { unreachableWords } from '../site/service';
import type { TokenDeps } from '../tokens/service';
import { withRepository } from '../tokens/use';
import {
  buildPlan,
  type DraftConflict,
  type DraftProblem,
  type Plan,
  type PlannedFile,
} from './changes';
import { committerOf, writeCommit } from './commit';

/**
 * **Publishing** (DESIGN.md §10.1): one or more drafts made into one commit on the project's branch, or nothing. The branch's head is read,
 * every draft is checked against it (its base blob, its fields, the files it refers to), the change set is built, and one commit is written
 * through the provider **without force**: nothing on the branch changes until the last step, so a failure anywhere leaves it, and every
 * draft, as it was. Where the branch moved meanwhile the plan is made again at the new head, once, which is a conflict if the commits that
 * arrived changed any file the drafts are against. Who may publish is the role's (§12), decided before a token is chosen, and the commit
 * names the person as its author and `plainwrite_bot` as its committer (§11.5); the publish row keeps whose token pushed it.
 */
export interface PublishLimits {
  /** Files one publish writes (`PLAINWRITE_LIMIT_PUBLISH_FILES`). */
  readonly publishFiles: number;
}

export interface PublishRequest {
  readonly draftIds: readonly string[];
  /** The commit's first line, where the person wrote their own. */
  readonly message?: string | undefined;
  /** For a library file whose path holds another file on the site: kept as the site's, or replaced. */
  readonly mediaChoices?: Readonly<Record<string, 'keep-site' | 'replace'>> | undefined;
  /** Library files on the site to remove with a deletion, as the person chose. */
  readonly removeMedia?: readonly string[] | undefined;
}

/** What a publish would do, or why it cannot be done as asked. */
export type Preview =
  | { readonly status: 'not-found' }
  | { readonly status: 'no-repository' }
  | { readonly status: 'needs-token'; readonly whose: 'own' | 'owners' }
  | { readonly status: 'unreachable'; readonly message: string }
  | { readonly status: 'no-model' }
  | { readonly status: 'too-many'; readonly files: number; readonly most: number }
  /** Nothing in the drafts differs from the files: no commit to make. */
  | { readonly status: 'nothing' }
  | { readonly status: 'problems'; readonly problems: readonly DraftProblem[] }
  | { readonly status: 'conflicts'; readonly conflicts: readonly DraftConflict[] }
  | {
      readonly status: 'ready';
      readonly head: string;
      readonly files: readonly PlannedFile[];
      readonly message: string;
    };

export type Published =
  | Exclude<Preview, { status: 'ready' }>
  | {
      readonly status: 'published';
      readonly commit: string;
      readonly files: readonly PlannedFile[];
      /** False where the commit is on the branch and its history row could not be kept, which the person is told. */
      readonly recorded: boolean;
    }
  /** GitHub refused the commit, in words (a protected branch, no access); the branch and the drafts are as they were. */
  | { readonly status: 'refused'; readonly message: string };

/** A commit message from what is published: the first line, and, for several entries, a list of them. */
export function messageOf(titles: readonly string[], own?: string): string {
  const named = titles.map((title) => cleanLine(title)).filter((title) => title !== '');
  const subject = cleanLine(own ?? '');
  if (subject !== '')
    return named.length > 1 ? `${subject}\n\n${named.map((t) => `- ${t}`).join('\n')}` : subject;
  if (titles.length === 1) return named[0] ? `Publish: ${named[0]}` : 'Publish 1 entry';
  const heading = `Publish ${titles.length} entries`;
  return named.length === 0
    ? heading
    : `${heading}\n\n${named.map((title) => `- ${title}`).join('\n')}`;
}

/** A line as git carries it: no control characters, no longer than a title needs to be. */
const cleanLine = (text: string): string =>
  text
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);

/** The folders a plan reads: every collection's and the media folder, which are listed whole where a tree is too large to list at once. */
function foldersOf(site: Site): string[] {
  const folders = site.collections.map((collection) => folderPath(collection.folder) ?? '');
  if (site.media) folders.push(folderPath(site.media.folder) ?? '');
  return [...new Set(folders)];
}

const asMap = (files: readonly TreeFile[]): Map<string, TreeFile> =>
  new Map(files.map((file) => [file.path, file]));

interface Prepared {
  readonly head: string;
  readonly drafts: readonly Draft[];
  readonly plan: Plan;
  readonly site: Site;
}

/** The plan for these drafts at the branch's head now, or why there is none. */
async function prepare(
  deps: TokenDeps,
  limits: PublishLimits,
  repository: Repository,
  project: Project,
  person: Person,
  request: PublishRequest,
  now: Date,
): Promise<
  Prepared | Exclude<Preview, { status: 'ready' | 'conflicts' | 'problems' | 'nothing' }>
> {
  const state = await readSite(repository);
  if (state.status !== 'ready') return { status: 'no-model' };
  const unique = [...new Set(request.draftIds)];
  const drafts = await draftsByIds(deps.database, person.id, project.id, unique);
  if (unique.length === 0 || drafts.length !== unique.length) return { status: 'not-found' };

  const listing = await repository.cache.tree(state.head, foldersOf(state.site));
  const media = state.site.media
    ? await readMediaBranch(repository.provider, repository.cache, state.site.media.folder)
    : { files: [] as TreeFile[] };

  // The ids a `reference` field may name, for the collections the drafts' fields refer to.
  const wanted = new Set<string>();
  for (const draft of drafts) {
    const collection = state.site.collections.find((each) => each.name === draft.collection);
    const walk = (fields: NonNullable<typeof collection>['fields']) => {
      for (const field of fields) {
        if (field.type === 'reference') wanted.add(field.collection);
        else if (field.type === 'object') walk(field.fields);
      }
    };
    if (collection && draft.kind !== 'delete') walk(collection.fields);
  }
  const ids: Record<string, readonly string[]> = {};
  for (const name of wanted) {
    const collection = state.site.collections.find((each) => each.name === name);
    if (collection) {
      ids[name] = (await findEntries(repository, state.head, state.site, collection)).map(
        (entry) => entry.id,
      );
    }
  }

  const plan = await buildPlan({
    drafts,
    site: state.site,
    files: asMap(listing.files),
    complete: listing.folders === null,
    media: asMap(media.files),
    read: (sha) => repository.cache.blob(sha),
    today: now,
    ids,
    ...(request.mediaChoices ? { mediaChoices: request.mediaChoices } : {}),
    ...(request.removeMedia ? { removeMedia: request.removeMedia } : {}),
  });
  if (plan.changes.length > limits.publishFiles) {
    return { status: 'too-many', files: plan.changes.length, most: limits.publishFiles };
  }
  return { head: state.head, drafts, plan, site: state.site };
}

type Verdict =
  Exclude<Preview, { status: 'ready' }> | { readonly status: 'ok'; readonly prepared: Prepared };

function verdictOf(prepared: Awaited<ReturnType<typeof prepare>>): Verdict {
  if (!('plan' in prepared)) return prepared;
  const { plan } = prepared;
  if (plan.problems.length > 0) return { status: 'problems', problems: plan.problems };
  if (plan.conflicts.length > 0) return { status: 'conflicts', conflicts: plan.conflicts };
  if (plan.changes.length === 0) return { status: 'nothing' };
  return { status: 'ok', prepared };
}

/** What a publish of these drafts would write, for the dialog. Reaches the repository as a publish would, with the token one would use. */
export async function previewPublish(
  deps: TokenDeps,
  limits: PublishLimits,
  person: Person,
  projectId: string,
  request: PublishRequest,
  now: Date = new Date(),
): Promise<Preview> {
  try {
    const used = await withRepository(
      deps,
      person.id,
      projectId,
      'publish',
      async (provider, project) => {
        const repository: Repository = {
          provider,
          cache: cachedReads(deps.database, project.id, provider),
          branch: project.repository?.branch ?? '',
        };
        return verdictOf(await prepare(deps, limits, repository, project, person, request, now));
      },
    );
    if (used.status === 'not-found') return { status: 'not-found' };
    if (used.status !== 'done') return used;
    const verdict = used.value;
    return verdict.status === 'ok'
      ? {
          status: 'ready',
          head: verdict.prepared.head,
          files: verdict.prepared.plan.files,
          message: messageOf(verdict.prepared.plan.titles, request.message),
        }
      : verdict;
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    return { status: 'unreachable', message: unreachableWords(error) };
  }
}

interface Writer {
  readonly id: string;
  readonly name: string;
  readonly commitName: string | null;
  readonly commitEmail: string | null;
  readonly role: string;
}

/** The members who last wrote the drafts, with their commit identities and roles. */
async function writersOf(
  database: Database,
  projectId: string,
  ids: readonly string[],
): Promise<Writer[]> {
  if (ids.length === 0) return [];
  const wanted = sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
  return dbAll<Writer>(
    database,
    sql`SELECT p.id AS id, p.name AS name, p.commit_name AS "commitName", p.commit_email AS "commitEmail", m.role AS role
        FROM ${appTable(database, 'person')} AS p
        JOIN ${appTable(database, 'member')} AS m ON m.person_id = p.id AND m.project_id = ${projectId}
        WHERE p.id IN (${wanted})`,
  );
}

/**
 * Who a commit says wrote it (DESIGN.md §11.5): the member who published, or, where every draft's last writer is one contributor, who
 * cannot publish, that contributor; any other writer of the drafts is named as a co-author in the message, which GitHub reads.
 */
export async function authorshipOf(
  database: Database,
  projectId: string,
  publisher: Person,
  drafts: readonly Pick<Draft, 'updatedBy'>[],
  appUrl: string,
): Promise<{ readonly author: GitPerson; readonly coAuthors: readonly GitPerson[] }> {
  const writerIds = [...new Set(drafts.map((draft) => draft.updatedBy))];
  const writers = await writersOf(database, projectId, writerIds);
  const sole =
    writerIds.length === 1 ? writers.find((each) => each.role === 'contributor') : undefined;
  const author = commitIdentity(sole ?? publisher, appUrl);
  const coAuthors = writers
    .filter((each) => each.id !== (sole ?? publisher).id)
    .map((each) => commitIdentity(each, appUrl))
    .filter((each) => each.email !== author.email);
  return { author, coAuthors };
}

const withTrailers = (message: string, coAuthors: readonly GitPerson[]): string =>
  coAuthors.length === 0
    ? message
    : `${message}\n\n${coAuthors.map((who) => `Co-authored-by: ${who.name} <${who.email}>`).join('\n')}`;

/**
 * Publishes the drafts as one commit. Whether it did, and why not: a draft with a problem or a conflict stops it before anything is
 * written, and the person is told all of them at once. The drafts are deleted, and the publish recorded, once the commit is on the branch.
 */
export async function publish(
  deps: TokenDeps,
  limits: PublishLimits,
  person: Person,
  projectId: string,
  appUrl: string,
  request: PublishRequest,
  now: () => Date = () => new Date(),
): Promise<Published> {
  try {
    const used = await withRepository(
      deps,
      person.id,
      projectId,
      'publish',
      async (provider, project, token): Promise<Published> => {
        const repository: Repository = {
          provider,
          cache: cachedReads(deps.database, project.id, provider),
          branch: project.repository?.branch ?? '',
        };
        for (let attempt = 1; ; attempt++) {
          const verdict = verdictOf(
            await prepare(deps, limits, repository, project, person, request, now()),
          );
          if (verdict.status !== 'ok') return verdict;
          const { prepared } = verdict;
          const { author, coAuthors } = await authorshipOf(
            deps.database,
            projectId,
            person,
            prepared.drafts,
            appUrl,
          );
          const message = withTrailers(messageOf(prepared.plan.titles, request.message), coAuthors);
          let commit: string;
          try {
            commit = await writeCommit(provider, {
              branch: repository.branch,
              head: prepared.head,
              changes: prepared.plan.changes,
              author,
              committer: committerOf(appUrl),
              message,
            });
          } catch (error) {
            // The branch moved meanwhile: the plan is made again at the new head, which is a conflict where the new commits changed a file
            // a draft is against. Once.
            if (error instanceof ProviderError && error.kind === 'moved' && attempt === 1) continue;
            throw error;
          }
          const recorded = await record(deps.database, {
            projectId,
            commit,
            publishedBy: person.id,
            tokenId: token.id,
            files: prepared.plan.files,
            message,
            draftIds: prepared.drafts.map((draft) => draft.id),
            now: now().getTime(),
          });
          return { status: 'published', commit, files: prepared.plan.files, recorded };
        }
      },
    );
    if (used.status === 'not-found') return { status: 'not-found' };
    if (used.status !== 'done') return used;
    return used.value;
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    if (error.kind === 'protected' || error.kind === 'no-access' || error.kind === 'moved') {
      const said = error.details.said ? ` GitHub says: ${error.details.said}` : '';
      return {
        status: 'refused',
        message:
          error.kind === 'protected'
            ? `This project cannot publish to its branch: it is protected.${said}`
            : `${error.message}${said}`,
      };
    }
    return { status: 'unreachable', message: unreachableWords(error) };
  }
}

/** Keeps the publish and deletes its drafts together. Whether it was kept: the commit is on the branch either way. */
async function record(
  database: Database,
  input: {
    projectId: string;
    commit: string;
    publishedBy: string;
    tokenId: string;
    files: readonly PlannedFile[];
    message: string;
    draftIds: readonly string[];
    now: number;
  },
): Promise<boolean> {
  try {
    await transaction(database, async (tx) => {
      // Paths and what was done with them, and nothing of what was written.
      const paths = JSON.stringify(input.files.map(({ path, action }) => ({ path, action })));
      await dbAll(
        tx,
        sql`INSERT INTO ${appTable(tx, 'publish')} (id, project_id, commit_sha, published_by, token_id, paths, message, state, created_at)
            VALUES (${randomUUID()}, ${input.projectId}, ${input.commit}, ${input.publishedBy}, ${input.tokenId}, ${paths}, ${input.message}, 'published', ${input.now})
            RETURNING id`,
      );
      await deletePublished(tx, input.projectId, input.draftIds);
    });
    return true;
  } catch {
    return false;
  }
}
