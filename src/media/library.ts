import { createHash } from 'node:crypto';
import type { CachedReads } from '../provider/cache';
import { ProviderError } from '../provider/errors';
import type { Provider, TreeFile } from '../provider/types';
import { kindOfName } from './kinds';
import { MEDIA_BRANCH } from './names';

/**
 * **The project's library** (DESIGN.md §9): the images under `media.folder` on the site's branch, and those uploaded to the media branch and
 * not on the site yet. Pure over what the provider answers; the service reads, this decides.
 */
export type LibraryState =
  /** The same file is at that path on the site. */
  | 'on-site'
  /** Uploaded, and not on the site yet: a publish that uses it brings it. */
  | 'not-on-site'
  /** The site has another file at that path: a publish that uses this one is a conflict (§10.2). */
  | 'differs';

export interface LibraryItem {
  readonly path: string;
  readonly name: string;
  /** The blob shown: the uploaded one where there is one, otherwise the site's. */
  readonly sha: string;
  readonly size: number;
  readonly state: LibraryState;
}

/** The git blob SHA of these bytes: what GitHub will call the file, so a publish can name it without sending it again. */
export function blobSha(bytes: Uint8Array): string {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

const inside = (folder: string) => `${folder.replace(/^(\.\/)+/u, '').replace(/\/+$/u, '')}/`;

/** Whether a path is a library file: an image under the media folder. */
export function inLibrary(folder: string, path: string): boolean {
  return path.startsWith(inside(folder)) && kindOfName(path) !== undefined;
}

/** The files of a listing that are images under the media folder. */
function imagesUnder(files: readonly TreeFile[], folder: string): readonly TreeFile[] {
  return files.filter((file) => inLibrary(folder, file.path));
}

/** The library as the two branches have it, in the order of its paths. */
export function libraryOf(
  folder: string,
  siteFiles: readonly TreeFile[],
  mediaFiles: readonly TreeFile[],
): readonly LibraryItem[] {
  const onSite = new Map(imagesUnder(siteFiles, folder).map((file) => [file.path, file]));
  const items = new Map<string, LibraryItem>();
  for (const file of onSite.values()) items.set(file.path, itemOf(file, 'on-site'));
  for (const file of imagesUnder(mediaFiles, folder)) {
    const there = onSite.get(file.path);
    const state: LibraryState =
      there === undefined ? 'not-on-site' : there.sha === file.sha ? 'on-site' : 'differs';
    items.set(file.path, itemOf(file, state));
  }
  return [...items.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

const itemOf = (file: TreeFile, state: LibraryState): LibraryItem => ({
  path: file.path,
  name: file.path.slice(file.path.lastIndexOf('/') + 1),
  sha: file.sha,
  size: file.size,
  state,
});

/** What the media branch holds under the folder: nothing where the branch is not begun yet (the first upload begins it). */
export async function readMediaBranch(
  provider: Pick<Provider, 'head'>,
  cache: Pick<CachedReads, 'tree'>,
  folder: string,
): Promise<{ readonly head: string | null; readonly files: readonly TreeFile[] }> {
  let head: string;
  try {
    head = await provider.head(MEDIA_BRANCH);
  } catch (error) {
    if (error instanceof ProviderError && error.kind === 'not-found') {
      return { head: null, files: [] };
    }
    throw error;
  }
  const listing = await cache.tree(head, [folder.replace(/^(\.\/)+/u, '').replace(/\/+$/u, '')]);
  return { head, files: listing.files };
}

/** The file names taken in one folder on either branch, for numbering a name. */
export function namesIn(
  directory: string,
  ...listings: readonly (readonly TreeFile[])[]
): ReadonlySet<string> {
  const prefix = `${directory}/`;
  const names = new Set<string>();
  for (const files of listings) {
    for (const file of files) {
      if (file.path.startsWith(prefix) && !file.path.slice(prefix.length).includes('/')) {
        names.add(file.path.slice(prefix.length));
      }
    }
  }
  return names;
}
