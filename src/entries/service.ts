import { cachedReads } from '../provider/cache';
import { ProviderError } from '../provider/errors';
import { readSite, type Repository } from '../site/model';
import type { Collection } from '../site/schema';
import { unreachableWords } from '../site/service';
import type { TokenDeps } from '../tokens/service';
import { withRepository } from '../tokens/use';
import { findEntries } from './find';
import type { ListedEntry } from './list';

/** A collection's entries for the people in a project (DESIGN.md §7.1). Every member may see them, and they are read with the owner's token. */
export type EntriesView =
  /** No such project for this person, or no such collection in its model. */
  | { readonly status: 'not-found' }
  | { readonly status: 'no-repository' }
  | { readonly status: 'needs-token'; readonly whose: 'own' | 'owners' }
  /** What GitHub did not do, in words. */
  | { readonly status: 'unreachable'; readonly message: string }
  /** The site has no model that can be used; its own view says why (`site/service.ts`). */
  | { readonly status: 'no-model' }
  | {
      readonly status: 'listed';
      readonly head: string;
      readonly collection: Collection;
      readonly entries: readonly ListedEntry[];
    };

/** The entries of the collection of this name, at the branch's head, in the order its list has. */
export async function viewEntries(
  deps: TokenDeps,
  personId: string,
  projectId: string,
  name: string,
): Promise<EntriesView> {
  try {
    const used = await withRepository(
      deps,
      personId,
      projectId,
      'read',
      async (provider, project): Promise<EntriesView> => {
        const repository: Repository = {
          provider,
          cache: cachedReads(deps.database, project.id, provider),
          branch: project.repository?.branch ?? '',
        };
        const state = await readSite(repository);
        if (state.status !== 'ready') return { status: 'no-model' };
        const collection = state.site.collections.find((each) => each.name === name);
        if (!collection) return { status: 'not-found' };
        const entries = await findEntries(repository, state.head, state.site, collection);
        return { status: 'listed', head: state.head, collection, entries };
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
