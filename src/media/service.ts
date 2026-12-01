import { may } from '../access/membership';
import { commitIdentity } from '../people/identity';
import type { Person } from '../people/people';
import { cachedReads } from '../provider/cache';
import { ProviderError } from '../provider/errors';
import { getProject, NOT_FOUND } from '../projects/projects';
import { committerOf, writeCommit } from '../publish/commit';
import { readSite, type Repository } from '../site/model';
import type { Site } from '../site/schema';
import { unreachableWords } from '../site/service';
import type { TokenDeps } from '../tokens/service';
import { withRepository } from '../tokens/use';
import { IMAGE_TYPES, imageKind } from './kinds';
import {
  blobSha,
  inLibrary,
  type LibraryItem,
  libraryOf,
  namesIn,
  readMediaBranch,
} from './library';
import { MEDIA_BRANCH, mediaPathOf, numbered, type Placement, safeName } from './names';

/** The library for the people in a project (DESIGN.md §9): every member sees it, editors and owners add to it. */
export type LibraryView =
  | { readonly status: 'not-found' }
  | { readonly status: 'no-repository' }
  | { readonly status: 'needs-token'; readonly whose: 'own' | 'owners' }
  | { readonly status: 'unreachable'; readonly message: string }
  /** The site has no model that can be used, or its model names no media folder. */
  | { readonly status: 'no-media'; readonly reason: 'no-model' | 'no-folder' }
  | {
      readonly status: 'listed';
      readonly folder: string;
      readonly items: readonly LibraryItem[];
    };

type Ready = Extract<Awaited<ReturnType<typeof readSite>>, { status: 'ready' }>;

/** The folder the site's model names for media, if it names one. */
const folderOf = (site: Site): string | undefined => site.media?.folder;

/** Runs `work` against the repository with the owner's token (reads), as `view` allows, and says in a `LibraryView` why it could not. */
async function reading<T>(
  deps: TokenDeps,
  personId: string,
  projectId: string,
  work: (repository: Repository, state: Ready, folder: string) => Promise<T>,
): Promise<
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly view: Exclude<LibraryView, { status: 'listed' }> }
> {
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
        if (state.status !== 'ready') return { kind: 'no-media', reason: 'no-model' } as const;
        const folder = folderOf(state.site);
        if (folder === undefined) return { kind: 'no-media', reason: 'no-folder' } as const;
        return { kind: 'ok', value: await work(repository, state, folder) } as const;
      },
    );
    if (used.status === 'needs-token') return { ok: false, view: used };
    if (used.status === 'no-repository') return { ok: false, view: used };
    if (used.status === 'not-found') return { ok: false, view: { status: 'not-found' } };
    if (used.value.kind === 'no-media') {
      return { ok: false, view: { status: 'no-media', reason: used.value.reason } };
    }
    return { ok: true, value: used.value.value };
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    return { ok: false, view: { status: 'unreachable', message: unreachableWords(error) } };
  }
}

/** What the library holds: the site's images under the media folder and the media branch's, each saying whether it is on the site. */
export async function viewLibrary(
  deps: TokenDeps,
  personId: string,
  projectId: string,
): Promise<LibraryView> {
  const read = await reading(deps, personId, projectId, async (repository, state, folder) => {
    const site = await repository.cache.tree(state.head, [folder]);
    const media = await readMediaBranch(repository.provider, repository.cache, folder);
    return { folder, items: libraryOf(folder, site.files, media.files) };
  });
  return read.ok ? { status: 'listed', ...read.value } : read.view;
}

/** A file of the library, for showing it: its bytes and the type they are, judged by the bytes. */
export type MediaFile =
  | { readonly status: 'found'; readonly bytes: Uint8Array; readonly type: string }
  | { readonly status: 'not-found' };

const NOTHING: MediaFile = { status: 'not-found' };

/**
 * One file of the library by its blob, for a member who may view the project. **Only a blob the library lists is served,** so the
 * address cannot be made to read any other file of the repository; and only an image, as its bytes say it is.
 */
export async function readMedia(
  deps: TokenDeps,
  personId: string,
  projectId: string,
  sha: string,
): Promise<MediaFile> {
  if (!/^[0-9a-f]{40}$/u.test(sha)) return NOTHING;
  const read = await reading(deps, personId, projectId, async (repository, state, folder) => {
    const site = await repository.cache.tree(state.head, [folder]);
    const media = await readMediaBranch(repository.provider, repository.cache, folder);
    const held = [...site.files, ...media.files].some(
      (file) => file.sha === sha && inLibrary(folder, file.path),
    );
    if (!held) return NOTHING;
    const bytes = await repository.cache.blob(sha);
    const kind = imageKind(bytes);
    return kind === undefined
      ? NOTHING
      : ({ status: 'found', bytes, type: IMAGE_TYPES[kind] } as const);
  });
  return read.ok ? read.value : NOTHING;
}

/** What an upload is: a file's name as it came, its bytes, and the entry it is for. */
export interface Upload {
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly placement?: Placement | undefined;
}

export type Uploaded =
  | {
      readonly ok: true;
      /** Where it is in the repository, on both branches once published. */
      readonly path: string;
      readonly sha: string;
      readonly commit: string;
    }
  | { readonly ok: false; readonly error: string };

export const ONLY_IMAGES =
  'Only images are taken: PNG, JPEG, GIF, WebP and AVIF. SVG is not, since it can carry script.';

/**
 * Puts a file in the library, for an editor or owner: **one commit of one file on the media branch**, begun at the first upload with no
 * history of the site's, its message starting with `[skip ci]`, the author the person and the committer the token's account. Nothing is
 * written to the site's branch (DESIGN.md §9). A branch that moves meanwhile is read again once.
 */
export async function uploadMedia(
  deps: TokenDeps,
  person: Person,
  projectId: string,
  appUrl: string,
  maxBytes: number,
  upload: Upload,
): Promise<Uploaded> {
  const project = await getProject(deps.database, person.id, projectId);
  if (!project || !may(project.role, 'upload')) return { ok: false, error: NOT_FOUND };
  if (upload.bytes.length === 0) return { ok: false, error: 'The file is empty.' };
  if (upload.bytes.length > maxBytes) {
    return {
      ok: false,
      error: `The file is larger than ${Math.floor(maxBytes / (1024 * 1024))} MB, the most this instance takes.`,
    };
  }
  const kind = imageKind(upload.bytes);
  if (kind === undefined) return { ok: false, error: ONLY_IMAGES };
  const name = safeName(upload.name, kind);
  try {
    const used = await withRepository(
      deps,
      person.id,
      projectId,
      'upload',
      async (provider, held, token): Promise<Uploaded> => {
        const cache = cachedReads(deps.database, projectId, provider);
        const repository: Repository = {
          provider,
          cache,
          branch: held.repository?.branch ?? '',
        };
        const state = await readSite(repository);
        const folder = state.status === 'ready' ? folderOf(state.site) : undefined;
        if (state.status !== 'ready') {
          return { ok: false, error: 'Set the site up before adding to its library.' };
        }
        if (folder === undefined) {
          return { ok: false, error: 'The site’s plainwrite.json names no media folder.' };
        }
        for (let attempt = 1; ; attempt++) {
          const site = await cache.tree(state.head, [folder]);
          const media = await readMediaBranch(provider, cache, folder);
          const directory = mediaPathOf(folder, '', upload.placement).replace(/\/$/u, '');
          const path = mediaPathOf(
            folder,
            numbered(name, namesIn(directory, site.files, media.files)),
            upload.placement,
          );
          try {
            const commit = await writeCommit(provider, {
              branch: MEDIA_BRANCH,
              head: media.head,
              changes: [{ path, content: upload.bytes }],
              author: commitIdentity(person, appUrl),
              committer: committerOf(token),
              message: `[skip ci] Add ${path.slice(path.lastIndexOf('/') + 1)} to the library`,
            });
            return { ok: true, path, sha: blobSha(upload.bytes), commit };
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
      return { ok: false, error: 'Save a GitHub token for this project first.' };
    }
    if (used.status === 'no-repository') {
      return { ok: false, error: 'The project has no repository yet.' };
    }
    return { ok: false, error: NOT_FOUND };
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    const said =
      error.kind === 'protected' && error.details.said ? ` GitHub says: ${error.details.said}` : '';
    return { ok: false, error: `${error.message}${said}` };
  }
}
