import { may } from '../access/membership';
import { findEntries } from '../entries/find';
import type { ListedEntry } from '../entries/list';
import { cachedReads } from '../provider/cache';
import { ProviderError } from '../provider/errors';
import type { Person } from '../people/people';
import { commitIdentity } from '../people/identity';
import { getProject, NOT_FOUND, recordEngine } from '../projects/projects';
import { committerOf, writeCommit } from '../publish/commit';
import type { TokenDeps } from '../tokens/service';
import { withRepository } from '../tokens/use';
import { type Loaded, SITE_FILE } from './load';
import type { Draft } from './draft';
import type { Collection } from './schema';
import { compare, type Drift } from './drift';
import {
  draftSite,
  loadFor,
  readContentConfig,
  readSite,
  type Repository,
  type SiteState,
} from './model';

/**
 * A project's site for the people in it, and the one write to it that is not a publish of drafts: committing `plainwrite.json`
 * (DESIGN.md §6.3), which is its owner's alone.
 */
export type SiteView =
  | { readonly status: 'not-found' }
  | { readonly status: 'no-repository' }
  | { readonly status: 'needs-token'; readonly whose: 'own' | 'owners' }
  /** What GitHub did not do, in words. */
  | { readonly status: 'unreachable'; readonly message: string }
  | (SiteState & {
      readonly draft?: Draft;
      readonly drift?: readonly Drift[];
      /** Where `entries` was asked for and the site is ready: each collection's entries, in its list's order. */
      readonly entries?: readonly CollectionEntries[];
    });

/** A collection's entries at the branch's head, as its own list has them. */
export interface CollectionEntries {
  readonly collection: Collection;
  readonly entries: readonly ListedEntry[];
}

/** What GitHub did not do while a site was read, in words. */
export const unreachableWords = (error: ProviderError): string =>
  error.kind === 'not-found'
    ? 'The repository or its branch is not there any more.'
    : error.message;

/**
 * The site as it is; where `drafting` and it has no model yet, a draft of one; where `entries`, every collection's entries (the project's
 * page, §14); and for its owner, where its model and its content config differ (§6.5). What the model says the site is built with is kept
 * for the home's tile when it changed (`recordEngine`). Reads with the owner's token.
 */
export async function viewSite(
  deps: TokenDeps,
  personId: string,
  projectId: string,
  options: { drafting?: string; entries?: boolean } = {},
): Promise<SiteView> {
  try {
    const used = await withRepository(
      deps,
      personId,
      projectId,
      'read',
      async (provider, project) => {
        const repository: Repository = {
          provider,
          cache: cachedReads(deps.database, project.id, provider),
          branch: project.repository?.branch ?? '',
        };
        const state = await readSite(repository);
        // A model that cannot be read says nothing new of the engine: the last one read stands.
        const engine =
          state.status === 'ready'
            ? state.site.engine
            : state.status === 'unset'
              ? null
              : project.engine;
        if (engine !== project.engine)
          await recordEngine(deps.database, personId, project.id, engine);
        if (state.status === 'ready') {
          // One after another: the first reads the tree every collection's folder is in, and the rest find it kept.
          const entries: CollectionEntries[] = [];
          if (options.entries) {
            for (const collection of state.site.collections) {
              entries.push({
                collection,
                entries: await findEntries(repository, state.head, state.site, collection),
              });
            }
          }
          const withEntries = options.entries ? { ...state, entries } : state;
          if (!may(project.role, 'manage')) return withEntries;
          const listing = await repository.cache.tree(state.head, ['src']);
          // Read again only when the config's file has changed (`repo_cache`).
          const astro = await readContentConfig(repository.cache, listing.files);
          return { ...withEntries, drift: astro ? compare(state.site, astro) : [] };
        }
        if (state.status !== 'unset' || options.drafting === undefined) return state;
        return { ...state, draft: await draftSite(repository, state.head, options.drafting) };
      },
    );
    if (used.status === 'done') return used.value;
    if (used.status === 'needs-token') return used;
    return used.status === 'no-repository' ? used : { status: 'not-found' };
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    return { status: 'unreachable', message: unreachableWords(error) };
  }
}

export type SiteCommit =
  | { readonly ok: true; readonly commit: string }
  | {
      readonly ok: false;
      readonly error: string;
      readonly problems?: Extract<Loaded, { ok: false }>['problems'];
    };

const CHANGED =
  'plainwrite.json changed on GitHub since this page was opened. Open it again to see what is there now.';

/**
 * Commits `plainwrite.json` with this text, for the owner, **against the file the owner saw** (`base`, its blob, or nothing for a site
 * with none): where it is something else by now, nothing is written. A branch that moves meanwhile is read again once.
 */
export async function commitSite(
  deps: TokenDeps,
  person: Person,
  projectId: string,
  appUrl: string,
  input: { text: string; base: string | null },
): Promise<SiteCommit> {
  const project = await getProject(deps.database, person.id, projectId);
  // The model is the owner's: not even an editor, who may publish entries, writes it. Asked again with the token, below.
  if (!project || !may(project.role, 'manage')) return { ok: false, error: NOT_FOUND };
  if (!project.repository) return { ok: false, error: 'The project has no repository yet.' };
  const { branch } = project.repository;
  const text = `${input.text.replace(/\r\n/g, '\n').trimEnd()}\n`;
  const loaded = loadFor(text, branch);
  if (!loaded.ok) {
    return { ok: false, error: 'The file is not right yet.', problems: loaded.problems };
  }
  try {
    const used = await withRepository(
      deps,
      person.id,
      projectId,
      'model',
      async (provider, _project, token): Promise<SiteCommit> => {
        const cache = cachedReads(deps.database, projectId, provider);
        for (let attempt = 1; ; attempt++) {
          const head = await provider.head(branch);
          const listing = await cache.tree(head, []);
          const there = listing.files.find((file) => file.path === SITE_FILE)?.sha ?? null;
          if (there !== input.base) return { ok: false, error: CHANGED };
          try {
            const commit = await writeCommit(provider, {
              branch,
              head,
              changes: [{ path: SITE_FILE, content: Buffer.from(text) }],
              author: commitIdentity(person, appUrl),
              committer: committerOf(token),
              message: `${input.base === null ? 'Add' : 'Update'} ${SITE_FILE}`,
            });
            return { ok: true, commit };
          } catch (error) {
            if (!(error instanceof ProviderError && error.kind === 'moved') || attempt > 1) {
              throw error;
            }
          }
        }
      },
    );
    if (used.status === 'done') return used.value;
    if (used.status === 'needs-token') {
      return { ok: false, error: 'Save your GitHub token in the settings first.' };
    }
    return { ok: false, error: NOT_FOUND };
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    const said =
      error.kind === 'protected' && error.details.said ? ` GitHub says: ${error.details.said}` : '';
    return { ok: false, error: `${error.message}${said}` };
  }
}
