import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { dbGet, dbRun } from '../db/exec';
import { appTable } from '../db/tables';
import type { Provider, TreeListing } from './types';

/**
 * **Reads cached by commit** (DESIGN.md §5, §7.1). A tree is kept under its commit's SHA and a file under its blob's, which never change, so
 * moving to a new head costs one call (the branch's) and everything under an unchanged SHA is reused. The rows are a project's: the caller
 * has found that the person may see that project (`src/access/`), and the provider reads with that project's token.
 */
export interface CachedReads {
  tree(commitSha: string, folders: readonly string[]): Promise<TreeListing>;
  /** A file's bytes, exactly as they are. */
  blob(sha: string): Promise<Uint8Array>;
  /**
   * What was made of a file, kept under its blob's SHA: `config` for a loaded `plainwrite.json`, `astro` for a content config read,
   * `entry` for what a list reads of an entry. The `version` is the maker's, changed when it would make something else of the same file.
   */
  made<T>(kind: Made, sha: string, version: number, make: () => Promise<T>): Promise<T>;
}

type Made = 'config' | 'astro' | 'entry';

/** Text and its like: nothing larger is kept, so that no media fills the database. */
export const LARGEST_CACHED_BLOB = 1024 * 1024;
/** A tree's listing of more than this is read each time. */
const LARGEST_CACHED_TREE = 4 * 1024 * 1024;
/** `read_at` is written again only when it is this old: a read need not be a write. */
const TOUCH_AFTER_MS = 24 * 60 * 60 * 1000;
export const KEEP_UNREAD_MS = 30 * 24 * 60 * 60 * 1000;

type Kind = 'tree' | 'blob' | Made;

export function cachedReads(
  database: Database,
  projectId: string,
  provider: Pick<Provider, 'tree' | 'blob'>,
  now: () => number = Date.now,
): CachedReads {
  const table = appTable(database, 'repo_cache');

  async function find(kind: Kind, sha: string): Promise<string | undefined> {
    const row = await dbGet<{ value: string; readAt: number | string }>(
      database,
      sql`SELECT value, read_at AS "readAt" FROM ${table}
          WHERE project_id = ${projectId} AND kind = ${kind} AND sha = ${sha}`,
    );
    if (row && now() - Number(row.readAt) > TOUCH_AFTER_MS) {
      await dbRun(
        database,
        sql`UPDATE ${table} SET read_at = ${now()}
            WHERE project_id = ${projectId} AND kind = ${kind} AND sha = ${sha}`,
      );
    }
    return row?.value;
  }

  async function keep(kind: Kind, sha: string, value: string): Promise<void> {
    await dbRun(
      database,
      sql`INSERT INTO ${table} (project_id, kind, sha, value, read_at)
          VALUES (${projectId}, ${kind}, ${sha}, ${value}, ${now()})
          ON CONFLICT (project_id, kind, sha) DO UPDATE SET value = excluded.value, read_at = excluded.read_at`,
    );
  }

  return {
    async tree(commitSha, folders) {
      const kept = await find('tree', commitSha);
      const listing = kept === undefined ? undefined : (JSON.parse(kept) as TreeListing);
      const listed = listing?.folders;
      if (listing && (listed === null || folders.every((folder) => covers(listed ?? [], folder)))) {
        return listing;
      }
      // Of a tree too large to list at once, what was read before is read again with what is new, as one listing.
      const read = await provider.tree(commitSha, [...(listed ?? []), ...folders]);
      const value = JSON.stringify(read);
      if (value.length <= LARGEST_CACHED_TREE) await keep('tree', commitSha, value);
      return read;
    },

    async made<T>(kind: Made, sha: string, version: number, make: () => Promise<T>) {
      const key = `${sha}:${version}`;
      const kept = await find(kind, key);
      if (kept !== undefined) return JSON.parse(kept) as T;
      const value = await make();
      const text = JSON.stringify(value);
      if (text.length <= LARGEST_CACHED_BLOB) await keep(kind, key, text);
      return value;
    },

    async blob(sha) {
      const kept = await find('blob', sha);
      if (kept !== undefined) return new Uint8Array(Buffer.from(kept, 'base64'));
      const bytes = await provider.blob(sha);
      if (bytes.length <= LARGEST_CACHED_BLOB) {
        await keep('blob', sha, Buffer.from(bytes).toString('base64'));
      }
      return bytes;
    },
  };
}

/** Whether a listing of these folders lists `folder` whole: it is one of them, or inside one. */
function covers(listed: readonly string[], folder: string): boolean {
  const path = folder.replace(/^(\.\/)+/, '').replace(/^\/+|\/+$/g, '');
  return listed.some((each) => each === '' || path === each || path.startsWith(`${each}/`));
}

/** Forgets what has not been read for a long while. Safe to run twice and from two processes: it deletes what is old. */
export async function pruneRepoCache(database: Database, now = Date.now()): Promise<void> {
  await dbRun(
    database,
    sql`DELETE FROM ${appTable(database, 'repo_cache')} WHERE read_at < ${now - KEEP_UNREAD_MS}`,
  );
}
