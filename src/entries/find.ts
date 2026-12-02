import { folderPath } from '../provider/names';
import type { TreeFile } from '../provider/types';
import type { Repository } from '../site/model';
import { type Collection, DEFAULT_PATTERN, type Site } from '../site/schema';
import { type EntryRecord, entryList, type ListedEntry, readRecord } from './list';
import { entryFiles } from './match';

/**
 * **A collection's entries in a site's repository** (DESIGN.md §7.1): the files of the head's tree under its folder that its pattern names.
 * Every one is read once, for its `slug`, which is its id where it has one, and for the fields the list shows; what was read is kept under
 * the file's blob SHA (`provider/cache.ts`), so a file that has not changed is not read again, whatever the head or the model has become.
 * A symbolic link and a submodule are no files of a tree's listing (`provider/types.ts`), so neither is listed or followed.
 */

/** Changed when the same file would be read differently, so that what was kept is made anew. */
const READER = 1;
/** A file larger than this is listed without being read: far above any entry written by hand. */
export const LARGEST_ENTRY = 5 * 1024 * 1024;
/** So many files are asked of GitHub at once: each is a request on the owner's token, and GitHub limits what comes at once. */
export const READ_AT_ONCE = 6;

/** Runs `work` for each, so many at once. Where one fails no more are begun, those under way are waited for, and that failure is thrown. */
async function inTurns<T>(
  items: readonly T[],
  atOnce: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  let failed: { readonly error: unknown } | undefined;
  const turn = async () => {
    while (!failed && next < items.length) {
      try {
        await work(items[next++] as T);
      } catch (error) {
        failed ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, turn));
  if (failed) throw failed.error;
}

/** What is read of each file, by its blob's SHA: one read for files that are alike, and none for what has been read before. */
async function recordsOf(
  { provider, cache }: Repository,
  files: readonly TreeFile[],
): Promise<Map<string, EntryRecord>> {
  const records = new Map<string, EntryRecord>();
  const wanted = new Set<string>();
  for (const file of files) {
    if (file.size > LARGEST_ENTRY) records.set(file.sha, { problem: 'too_large' });
    else wanted.add(file.sha);
  }
  await inTurns([...wanted], READ_AT_ONCE, async (sha) => {
    // The file's bytes are not kept as well: what was read of them is all a list needs.
    const record = await cache.made('entry', sha, READER, async () =>
      readRecord(await provider.blob(sha)),
    );
    records.set(sha, record);
  });
  return records;
}

const folderOf = (collection: Collection) => folderPath(collection.folder) ?? '';

/**
 * The entries of one of the site's collections at a commit, in the list's order. Reads that GitHub does not answer are thrown as the
 * provider throws them (`ProviderError`); what was read before that stays read, so asking again goes on from there.
 */
export async function findEntries(
  repository: Repository,
  head: string,
  site: Site,
  collection: Collection,
): Promise<ListedEntry[]> {
  // Every collection's folder at once, so that where the tree is too large to list in one, going to another collection reads nothing more.
  const listing = await repository.cache.tree(head, [...new Set(site.collections.map(folderOf))]);
  const prefix = `${folderOf(collection)}/`;
  const under = new Map(
    listing.files
      .filter((file) => file.path.startsWith(prefix))
      .map((file) => [file.path.slice(prefix.length), file]),
  );
  const found = entryFiles([...under.keys()], collection.pattern ?? DEFAULT_PATTERN).map(
    (name) => ({ name, file: under.get(name) as TreeFile }),
  );
  const records = await recordsOf(
    repository,
    found.map(({ file }) => file),
  );
  return entryList(
    collection,
    found.map(({ name, file }) => ({
      path: file.path,
      file: name,
      sha: file.sha,
      record: records.get(file.sha) as EntryRecord,
    })),
  );
}
