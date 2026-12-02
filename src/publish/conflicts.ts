import { LARGEST_FIELDS } from '../drafts/service';
import { discardDraft, draftsByIds, type Draft, rebaseDraft } from '../drafts/store';
import { readEntry } from '../entries/file';
import { checkPath, newEntryPath } from '../entries/filename';
import { cachedReads } from '../provider/cache';
import { ProviderError } from '../provider/errors';
import { folderPath } from '../provider/names';
import { NOT_FOUND } from '../projects/projects';
import { type Repository, readSite } from '../site/model';
import { unreachableWords } from '../site/service';
import type { TokenDeps } from '../tokens/service';
import { withRepository } from '../tokens/use';
import { type Choices, type Comparison, compare, resolve, type Values } from './compare';

/**
 * **A draft whose file changed elsewhere** (DESIGN.md §10.2): what the conflict screen shows, and what resolving does. A conflict is read
 * from the branch's head as it is when asked, so what is resolved is never what it was a while ago: the person chooses, the draft's base is
 * moved onto the file as it now is, with the values chosen, and publishing can go on. **Nothing is written to the repository here,** and
 * nothing to the draft until every field and every stretch of the body is settled. For editors and owners, who publish.
 */
export type ConflictView =
  | { readonly status: 'not-found' }
  | { readonly status: 'no-repository' }
  | { readonly status: 'needs-token'; readonly whose: 'own' | 'owners' }
  | { readonly status: 'unreachable'; readonly message: string }
  | { readonly status: 'no-model' }
  /** The draft's file is as it was when it began: there is nothing to settle. */
  | { readonly status: 'none' }
  /** The file's fields or body could not be read, so they cannot be compared. */
  | { readonly status: 'unreadable'; readonly draft: Draft }
  | {
      readonly status: 'changed';
      readonly draft: Draft;
      readonly path: string;
      readonly comparison: Comparison;
      /** The file as it is now, which the draft is moved onto. */
      readonly theirs: Values;
    }
  | { readonly status: 'deleted'; readonly draft: Draft; readonly path: string }
  | { readonly status: 'path-taken'; readonly draft: Draft; readonly path: string };

type Found =
  | Exclude<ConflictView, { status: 'none' | 'changed' | 'deleted' | 'path-taken' | 'unreadable' }>
  | {
      readonly status: 'at';
      readonly draft: Draft;
      readonly view: ConflictView;
      readonly sha: string | null;
      readonly path: string;
    };

/** Reads the draft's conflict at the branch's head, in the repository the person publishes to. */
async function read(
  deps: TokenDeps,
  personId: string,
  projectId: string,
  draftId: string,
): Promise<Found> {
  try {
    const used = await withRepository(
      deps,
      personId,
      projectId,
      'publish',
      async (provider, project): Promise<Found> => {
        const repository: Repository = {
          provider,
          cache: cachedReads(deps.database, project.id, provider),
          branch: project.repository?.branch ?? '',
        };
        const state = await readSite(repository);
        if (state.status !== 'ready') return { status: 'no-model' };
        const [draft] = await draftsByIds(deps.database, personId, projectId, [draftId]);
        const collection =
          draft && state.site.collections.find((each) => each.name === draft.collection);
        if (!draft || !collection) return { status: 'not-found' };
        const folders = [folderPath(collection.folder) ?? ''];
        const listing = await repository.cache.tree(state.head, folders);
        const files = new Map(listing.files.map((file) => [file.path, file]));
        const path = draft.path ?? draft.newPath ?? '';
        const at = (view: ConflictView, sha: string | null): Found => ({
          status: 'at',
          draft,
          view,
          sha,
          path,
        });
        if (draft.kind === 'create' || draft.kind === 'move') {
          // Where it would be written: the path it was given, or, for a new entry, the one its fields make at publish.
          const made =
            draft.newPath !== null
              ? { ok: true as const, path: draft.newPath }
              : draft.kind === 'create'
                ? newEntryPath(collection, draft.fields, new Date())
                : { ok: false as const };
          if (made.ok && files.has(made.path)) {
            return at({ status: 'path-taken', draft, path: made.path }, null);
          }
        }
        if (draft.kind === 'create' || draft.path === null) return at({ status: 'none' }, null);
        const file = files.get(draft.path);
        if (!file) return at({ status: 'deleted', draft, path: draft.path }, null);
        if (file.sha === draft.baseSha) return at({ status: 'none' }, file.sha);
        try {
          const base = readEntry(await repository.cache.blob(draft.baseSha ?? ''));
          const theirs = readEntry(await repository.cache.blob(file.sha));
          if (base.fields === undefined || theirs.fields === undefined) {
            return at({ status: 'unreadable', draft }, file.sha);
          }
          const mine: Values = { fields: draft.fields, body: draft.body ?? base.body };
          const comparison = compare({ fields: base.fields, body: base.body }, mine, {
            fields: theirs.fields,
            body: theirs.body,
          });
          return at(
            {
              status: 'changed',
              draft,
              path: draft.path,
              comparison,
              theirs: { fields: theirs.fields, body: theirs.body },
            },
            file.sha,
          );
        } catch (error) {
          if (error instanceof ProviderError) throw error;
          return at({ status: 'unreadable', draft }, file.sha);
        }
      },
    );
    if (used.status === 'done') return used.value;
    if (used.status === 'needs-token' || used.status === 'no-repository') return used;
    return { status: 'not-found' };
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    return { status: 'unreachable', message: unreachableWords(error) };
  }
}

export async function viewConflict(
  deps: TokenDeps,
  personId: string,
  projectId: string,
  draftId: string,
): Promise<ConflictView> {
  const found = await read(deps, personId, projectId, draftId);
  return found.status === 'at' ? found.view : found;
}

/** What a person decides about one draft's conflict. */
export interface Resolving {
  /** The version of the draft the screen showed: a resolution on another is refused, since the draft changed meanwhile. */
  readonly version: number;
  /** For a changed file: a choice for each field both changed, and for each stretch of the body. */
  readonly choices?: Choices | undefined;
  /** For a deleted file: keep the draft, which writes the file again, or discard it. */
  readonly deleted?: 'keep' | 'discard' | undefined;
  /** For a path that is taken: another path of the collection. */
  readonly path?: string | undefined;
}

export type Resolved =
  | { readonly ok: true; readonly draft?: Draft }
  | {
      readonly ok: false;
      readonly error: string;
      /** What is still to choose. */
      readonly openFields?: readonly string[];
      readonly openBody?: number;
    };

const STALE = 'The draft changed while you were choosing. Open the conflict again.';

/** What a draft may be, as the instance that asked says it is (`PLAINWRITE_LIMIT_DRAFT_BODY_KB`). */
export interface DraftSize {
  readonly bodyBytes: number;
}

/**
 * Settles a draft's conflict as the person chose, by moving the draft onto the file as it is now. Nothing is changed until every choice is
 * made; a draft that is not in conflict is left alone. `limits` is the instance's own, as a save is given: settling is another way to put
 * text into a draft, and is held to the same size.
 */
export async function resolveConflict(
  deps: TokenDeps,
  personId: string,
  projectId: string,
  draftId: string,
  input: Resolving,
  limits: DraftSize,
): Promise<Resolved> {
  const found = await read(deps, personId, projectId, draftId);
  if (found.status !== 'at') return { ok: false, error: NOT_FOUND };
  const { draft, view, sha } = found;
  if (draft.version !== input.version) return { ok: false, error: STALE };
  const { database } = deps;

  if (view.status === 'changed') {
    const settled = resolve(view.comparison, view.theirs, input.choices);
    if (settled.values === null) {
      return {
        ok: false,
        error: 'Choose for each difference first.',
        openFields: settled.openFields,
        openBody: settled.openBody,
      };
    }
    // What the person typed or chose is held to a draft's limits, as a save is: a resolution is another way to put text in a draft.
    if (
      Buffer.byteLength(settled.values.body) > limits.bodyBytes ||
      JSON.stringify(settled.values.fields).length > LARGEST_FIELDS
    ) {
      return { ok: false, error: 'What is chosen is larger than a draft may be.' };
    }
    const moved = await rebaseDraft(database, personId, projectId, draft.id, {
      version: draft.version,
      baseSha: sha,
      kind: draft.kind,
      newPath: draft.newPath,
      fields: settled.values.fields,
      body: settled.values.body,
    });
    return moved.status === 'saved'
      ? { ok: true, draft: moved.draft }
      : { ok: false, error: moved.status === 'stale' ? STALE : NOT_FOUND };
  }

  if (view.status === 'deleted') {
    if (input.deleted === 'discard') {
      return (await discardDraft(database, personId, projectId, draft.id))
        ? { ok: true }
        : { ok: false, error: NOT_FOUND };
    }
    if (input.deleted !== 'keep')
      return { ok: false, error: 'Choose to keep the entry or to discard the draft.' };
    // The file is written again: a new entry at its old path, from what the draft holds.
    const moved = await rebaseDraft(database, personId, projectId, draft.id, {
      version: draft.version,
      baseSha: null,
      kind: 'create',
      newPath: view.path,
      fields: draft.fields,
      body: draft.body,
    });
    return moved.status === 'saved'
      ? { ok: true, draft: moved.draft }
      : { ok: false, error: moved.status === 'stale' ? STALE : NOT_FOUND };
  }

  if (view.status === 'path-taken') {
    const collection = await collectionOf(deps, personId, projectId, draft.collection);
    if (!collection) return { ok: false, error: NOT_FOUND };
    const chosen = checkPath(collection, (input.path ?? '').trim());
    if (!chosen.ok) return { ok: false, error: chosen.error };
    const moved = await rebaseDraft(database, personId, projectId, draft.id, {
      version: draft.version,
      baseSha: draft.baseSha,
      kind: draft.kind,
      newPath: chosen.path,
      fields: draft.fields,
      body: draft.body,
    });
    return moved.status === 'saved'
      ? { ok: true, draft: moved.draft }
      : { ok: false, error: moved.status === 'stale' ? STALE : NOT_FOUND };
  }

  return { ok: false, error: 'There is nothing to settle for this draft.' };
}

async function collectionOf(deps: TokenDeps, personId: string, projectId: string, name: string) {
  const used = await withRepository(
    deps,
    personId,
    projectId,
    'publish',
    async (provider, project) => {
      const repository: Repository = {
        provider,
        cache: cachedReads(deps.database, project.id, provider),
        branch: project.repository?.branch ?? '',
      };
      const state = await readSite(repository);
      return state.status === 'ready'
        ? state.site.collections.find((each) => each.name === name)
        : undefined;
    },
  );
  return used.status === 'done' ? used.value : undefined;
}
