import { readEntry } from '../entries/file';
import { EntryError } from '../entries/error';
import { defaultsOf } from '../entries/defaults';
import { checkPath } from '../entries/filename';
import { LARGEST_ENTRY } from '../entries/find';
import { cachedReads } from '../provider/cache';
import { ProviderError } from '../provider/errors';
import { folderPath } from '../provider/names';
import { NOT_FOUND } from '../projects/projects';
import { readSite, type Repository } from '../site/model';
import type { Collection } from '../site/schema';
import { unreachableWords } from '../site/service';
import type { TokenDeps } from '../tokens/service';
import { withRepository } from '../tokens/use';
import {
  countDrafts,
  type Draft,
  draftOfEntry,
  type DraftSave,
  type DraftStart,
  planDraft,
  saveDraft,
  startDraft,
} from './store';

/**
 * **Drafts for the people in a project** (DESIGN.md §7.5, §8): beginning one from a file or from nothing, saving it within the operator's
 * limits, and planning what publishing does with it (a rename, a deletion). What touches the repository reads with the owner's token,
 * so a member without a token of their own can draft; what is only the draft's own is the store's, held to membership in its statement.
 */
export interface DraftLimits {
  /** Bytes of a draft's body (`PLAINWRITE_LIMIT_DRAFT_BODY_KB`). */
  readonly bodyBytes: number;
  /** Drafts a project holds. */
  readonly projectDrafts: number;
}

export type Drafted =
  | { readonly ok: true; readonly draft: Draft }
  /** `newer` is the draft as it now is, when a save was made on an older version of it. */
  | { readonly ok: false; readonly error: string; readonly newer?: Draft };

/** The most a draft's fields may take as JSON: far above any entry's, below what would fill a database. */
export const LARGEST_FIELDS = 256 * 1024;

const FULL = 'This project holds as many drafts as it may. Publish or discard some first.';
const STALE = 'Someone else saved this draft meanwhile. Their version is shown; yours is kept.';

type Found<T> =
  { readonly found: true; readonly value: T } | { readonly found: false; readonly error: string };

/** The site's collection of this name, read at the branch's head, and the repository to read more with. */
async function inCollection<T>(
  deps: TokenDeps,
  personId: string,
  projectId: string,
  name: string,
  work: (collection: Collection, head: string, repository: Repository) => Promise<Found<T>>,
): Promise<Found<T>> {
  try {
    const used = await withRepository(
      deps,
      personId,
      projectId,
      'read',
      async (provider, project): Promise<Found<T>> => {
        const repository: Repository = {
          provider,
          cache: cachedReads(deps.database, project.id, provider),
          branch: project.repository?.branch ?? '',
        };
        const state = await readSite(repository);
        if (state.status !== 'ready') {
          return {
            found: false,
            error: 'Set the site up first: its plainwrite.json is not in use.',
          };
        }
        const collection = state.site.collections.find((each) => each.name === name);
        if (!collection) return { found: false, error: NOT_FOUND };
        return work(collection, state.head, repository);
      },
    );
    if (used.status === 'done') return used.value;
    if (used.status === 'needs-token') {
      return { found: false, error: 'The project’s owner has to give a GitHub token first.' };
    }
    if (used.status === 'no-repository') {
      return { found: false, error: 'The project has no repository yet.' };
    }
    return { found: false, error: NOT_FOUND };
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    return { found: false, error: unreachableWords(error) };
  }
}

/** A draft's `format` is the file's extension: `md` or `mdx`. */
const formatOf = (path: string): 'md' | 'mdx' => (path.endsWith('.mdx') ? 'mdx' : 'md');

async function begin(
  deps: TokenDeps,
  limits: DraftLimits,
  personId: string,
  projectId: string,
  start: DraftStart,
): Promise<Drafted> {
  if (start.body !== null && Buffer.byteLength(start.body) > limits.bodyBytes) {
    return { ok: false, error: 'The body is larger than this instance takes for a draft.' };
  }
  if ((await countDrafts(deps.database, projectId)) >= limits.projectDrafts) {
    // An entry that has a draft already is given it, so that the limit never shuts anyone out of what is there.
    const existing =
      start.path === null
        ? undefined
        : await draftOfEntry(deps.database, personId, projectId, start.collection, start.path);
    return existing ? { ok: true, draft: existing } : { ok: false, error: FULL };
  }
  const draft = await startDraft(deps.database, personId, projectId, start);
  return draft ? { ok: true, draft } : { ok: false, error: NOT_FOUND };
}

/**
 * Begins a draft of an entry's file as it is now, its **base blob SHA** being that file's, which publishing checks against the branch
 * (§10.2). Where the entry has a draft already, that is given back, unchanged.
 */
export async function beginEdit(
  deps: TokenDeps,
  limits: DraftLimits,
  personId: string,
  projectId: string,
  input: { collection: string; path: string },
): Promise<Drafted> {
  const read = await inCollection(
    deps,
    personId,
    projectId,
    input.collection,
    async (collection, head, repository) => {
      const checked = checkPath(collection, input.path);
      if (!checked.ok) return { found: false, error: NOT_FOUND };
      const folder = folderPath(collection.folder) ?? '';
      const listing = await repository.cache.tree(head, [folder]);
      const file = listing.files.find((each) => each.path === input.path);
      if (!file) return { found: false, error: 'That file is not on the branch any more.' };
      if (file.size > LARGEST_ENTRY)
        return { found: false, error: 'That file is too large to edit here.' };
      let entry;
      try {
        entry = readEntry(await repository.cache.blob(file.sha));
      } catch (error) {
        if (error instanceof EntryError)
          return { found: false, error: 'That file is not text that can be edited here.' };
        throw error;
      }
      if (entry.fields === undefined) {
        return {
          found: false,
          error: 'The fields at the top of that file cannot be read here. Edit it on GitHub.',
        };
      }
      return {
        found: true,
        value: {
          collection: collection.name,
          path: input.path,
          kind: 'edit',
          baseSha: file.sha,
          fields: entry.fields,
          body: entry.body,
          format: formatOf(input.path),
        } satisfies DraftStart,
      };
    },
  );
  if (!read.found) return { ok: false, error: read.error };
  return begin(deps, limits, personId, projectId, read.value);
}

/** Begins a draft of a new entry: the collection's defaults and an empty body, with no file and no base. */
export async function beginNew(
  deps: TokenDeps,
  limits: DraftLimits,
  personId: string,
  projectId: string,
  input: { collection: string },
): Promise<Drafted> {
  const read = await inCollection(deps, personId, projectId, input.collection, (collection) =>
    Promise.resolve({
      found: true,
      value: {
        collection: collection.name,
        path: null,
        kind: 'create',
        baseSha: null,
        fields: defaultsOf(collection.fields),
        body: '',
        format: collection.create?.format ?? 'md',
      } satisfies DraftStart,
    } as const),
  );
  if (!read.found) return { ok: false, error: read.error };
  return begin(deps, limits, personId, projectId, read.value);
}

/** Saves what a person typed, on the version they began from, within the limits. A save beside a newer one is refused and shown it. */
export async function saveEdits(
  deps: Pick<TokenDeps, 'database'>,
  limits: DraftLimits,
  personId: string,
  projectId: string,
  draftId: string,
  save: DraftSave,
): Promise<Drafted> {
  if (save.body !== null && Buffer.byteLength(save.body) > limits.bodyBytes) {
    return { ok: false, error: 'The body is larger than this instance takes for a draft.' };
  }
  if (JSON.stringify(save.fields).length > LARGEST_FIELDS) {
    return { ok: false, error: 'The fields hold more than a draft may.' };
  }
  const saved = await saveDraft(deps.database, personId, projectId, draftId, save);
  if (saved.status === 'not-found') return { ok: false, error: NOT_FOUND };
  if (saved.status === 'stale') return { ok: false, error: STALE, newer: saved.draft };
  return { ok: true, draft: saved.draft };
}

/**
 * Plans a rename: the draft will publish as removing its file and adding it at `path`, in one commit (§7.5). A path the same as the
 * file's is no rename, and takes the plan back. The path must be one of the collection's entries.
 */
export async function planRename(
  deps: TokenDeps,
  personId: string,
  projectId: string,
  draft: Pick<Draft, 'id' | 'collection' | 'path' | 'kind'>,
  input: { version: number; path: string },
): Promise<Drafted> {
  if (draft.kind === 'create' || draft.path === null) {
    return { ok: false, error: 'A new entry is named when it is published.' };
  }
  const path = input.path.trim();
  const planned = await inCollection(
    deps,
    personId,
    projectId,
    draft.collection,
    async (collection) => {
      const checked = checkPath(collection, path);
      return checked.ok
        ? { found: true, value: checked.path }
        : { found: false, error: checked.error };
    },
  );
  if (!planned.found) return { ok: false, error: planned.error };
  const result = await planDraft(deps.database, personId, projectId, draft.id, {
    version: input.version,
    kind: planned.value === draft.path ? 'edit' : 'move',
    newPath: planned.value === draft.path ? null : planned.value,
  });
  if (result.status === 'not-found') return { ok: false, error: NOT_FOUND };
  if (result.status === 'stale') return { ok: false, error: STALE, newer: result.draft };
  return { ok: true, draft: result.draft };
}

/** Plans a deletion of the entry's file, or takes the plan back (`remove: false`). A new entry is discarded, not deleted. */
export async function planDeletion(
  deps: Pick<TokenDeps, 'database'>,
  personId: string,
  projectId: string,
  draftId: string,
  input: { version: number; remove: boolean },
): Promise<Drafted> {
  const result = await planDraft(deps.database, personId, projectId, draftId, {
    version: input.version,
    kind: input.remove ? 'delete' : 'edit',
    newPath: null,
  });
  if (result.status === 'not-found') return { ok: false, error: NOT_FOUND };
  if (result.status === 'stale') return { ok: false, error: STALE, newer: result.draft };
  return { ok: true, draft: result.draft };
}
