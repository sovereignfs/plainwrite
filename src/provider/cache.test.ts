import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';
import { makeStore, testTarget } from '../db/test-support';
import { FakeGitHub } from '../testing/github/server';
import { cachedReads, KEEP_UNREAD_MS, LARGEST_CACHED_BLOB, pruneRepoCache } from './cache';
import { newMemory } from './github/client';
import { githubProvider } from './github/index';

const { leg } = testTarget();
const DAY = 24 * 60 * 60 * 1000;

describe(`reads kept by commit (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  let github: FakeGitHub;
  beforeAll(async () => {
    store = await makeStore();
    database = store.database;
    github = await new FakeGitHub().start();
    github.addToken('ghp_t', { user: { login: 'asha', id: 1 }, kind: 'classic', scopes: ['repo'] });
  });
  afterAll(async () => {
    await github.close();
    await store.close();
  });

  let made = 0;
  function site() {
    made += 1;
    const repo = github.createRepository({
      owner: 'asha',
      name: `cached-${made}`,
      files: {
        'a.md': 'a',
        'content/b.md': 'b',
        'other/c.md': 'c',
        'big.bin': Buffer.alloc(LARGEST_CACHED_BLOB + 1),
      },
    });
    // A memory of its own each time, so that nothing is spared by an ETag.
    const provider = () =>
      githubProvider({
        apiUrl: github.url,
        token: 'ghp_t',
        repository: { owner: 'asha', name: repo.name },
        memory: newMemory(),
      });
    return { repo, provider, project: `project-${made}` };
  }
  const paths = (from: number) => github.requests.slice(from).map((request) => request.path);
  const rows = (project: string) =>
    dbAll<{ kind: string; sha: string }>(
      database,
      sql`SELECT kind, sha FROM ${appTable(database, 'repo_cache')} WHERE project_id = ${project} ORDER BY kind, sha`,
    );

  it('asks only for the branch’s head when nothing has moved', async () => {
    const { repo, provider, project } = site();
    const read = async () => {
      const head = await provider().head('main');
      const cache = cachedReads(database, project, provider());
      const listing = await cache.tree(head, []);
      const file = listing.files.find((each) => each.path === 'a.md');
      return Buffer.from(await cache.blob(file?.sha ?? '')).toString();
    };
    await expect(read()).resolves.toBe('a');
    const from = github.requests.length;
    await expect(read()).resolves.toBe('a');
    expect(paths(from)).toEqual([`/repos/asha/${repo.name}/git/ref/heads/main`]);
  });

  it('keeps each project’s reads its own', async () => {
    const { provider, project } = site();
    const head = await provider().head('main');
    await cachedReads(database, project, provider()).tree(head, []);
    const from = github.requests.length;
    await cachedReads(database, 'another-project', provider()).tree(head, []);
    expect(paths(from)).toHaveLength(1);
  });

  it('keeps no file larger than text is', async () => {
    const { repo, provider, project } = site();
    const sha = repo.files().get('big.bin')?.sha ?? '';
    const cache = cachedReads(database, project, provider());
    expect(await cache.blob(sha)).toHaveLength(LARGEST_CACHED_BLOB + 1);
    await expect(rows(project)).resolves.toEqual([]);
  });

  it('reads more folders of a large tree when more are asked, and none again', async () => {
    const { repo, provider, project } = site();
    github.truncateTreesOver(1);
    const head = repo.head() ?? '';
    const cache = cachedReads(database, project, provider());
    const names = async (folders: string[]) =>
      (await cache.tree(head, folders)).files.map((file) => file.path);
    await expect(names(['content'])).resolves.toEqual(['a.md', 'big.bin', 'content/b.md']);
    await expect(names(['other'])).resolves.toEqual([
      'a.md',
      'big.bin',
      'content/b.md',
      'other/c.md',
    ]);
    const from = github.requests.length;
    await expect(names(['content/', 'other'])).resolves.toHaveLength(4);
    expect(paths(from)).toEqual([]);
    github.truncateTreesOver(1_000_000);
  });

  it('forgets what has not been read for a month, and keeps what has', async () => {
    const { repo, provider, project } = site();
    const head = repo.head() ?? '';
    const sha = repo.files().get('a.md')?.sha ?? '';
    const start = Date.now();
    await cachedReads(database, project, provider(), () => start).tree(head, []);
    await cachedReads(database, project, provider(), () => start).blob(sha);
    // Read again three weeks on: the file, and not the tree.
    await cachedReads(database, project, provider(), () => start + 21 * DAY).blob(sha);
    await pruneRepoCache(database, start + KEEP_UNREAD_MS + DAY);
    await expect(rows(project)).resolves.toEqual([{ kind: 'blob', sha }]);
    await pruneRepoCache(database, start + KEEP_UNREAD_MS + DAY);
    await expect(rows(project)).resolves.toHaveLength(1);
  });
});
