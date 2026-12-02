import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { makeStore, testTarget } from '../db/test-support';
import type { Changes, FakeRepository } from '../testing/github/repository';
import type { FakeGitHub } from '../testing/github/server';
import { connect } from '../tokens/service';
import { depsFor, startGitHub, team, testRing, TOKENS } from '../tokens/test-support';
import { viewEntries } from './service';

const { leg } = testTarget();

const MODEL = JSON.stringify({
  version: 1,
  engine: 'astro',
  collections: [
    {
      name: 'blog',
      folder: 'src/content/blog',
      fields: [{ name: 'title', type: 'text' }],
      summary: ['title'],
    },
  ],
});

describe(`a collection’s entries for a project’s people (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  let github: FakeGitHub;
  let ring: KeyRing;
  let made = 0;
  beforeAll(async () => {
    store = await makeStore();
    database = store.database;
    github = await startGitHub();
    ring = testRing();
  });
  afterAll(async () => {
    await github.close();
    await store.close();
  });
  const deps = () => depsFor(database, github, ring);

  /** The SHA of the folder at a path of the head's tree. */
  function folderSha({ repo }: { repo: FakeRepository | undefined }, path: string): string {
    const commit = repo?.objects.get(repo.head() ?? '');
    let sha = commit?.type === 'commit' ? commit.tree : '';
    for (const name of path.split('/')) {
      const tree = repo?.objects.get(sha);
      sha =
        (tree?.type === 'tree' ? tree.entries.find((e) => e.name === name)?.sha : undefined) ?? '';
    }
    if (!sha) throw new Error(`no folder ${path}`);
    return sha;
  }
  /** A project, connected to a repository of its own where files are given. */
  async function site(files?: Changes) {
    made += 1;
    const t = await team(database);
    const name = `listed-${made}`;
    const repo = files
      ? github.createRepository({ owner: 'asha', name, collaborators: ['ben'], files })
      : undefined;
    if (repo) {
      const connected = await connect(deps(), t.owner.id, t.projectId, {
        repository: `asha/${name}`,
        branch: '',
        token: TOKENS.owner,
      });
      if (!connected.ok) throw new Error(connected.error);
    }
    const view = (who = t.owner, collection = 'blog') =>
      viewEntries(deps(), who.id, t.projectId, collection);
    return { ...t, repo, name, view };
  }
  const FILES: Changes = {
    'plainwrite.json': MODEL,
    'src/content/blog/first.md': '---\ntitle: First\n---\n',
  };

  it('are listed for every member, and not found for anyone else', async () => {
    const s = await site(FILES);
    for (const person of [s.owner, s.editor, s.contributor]) {
      await expect(s.view(person)).resolves.toMatchObject({
        status: 'listed',
        head: s.repo?.head(),
        collection: { name: 'blog' },
        entries: [{ id: 'first', fields: { title: 'First' } }],
      });
    }
    const from = github.requests.length;
    await expect(s.view(s.stranger)).resolves.toEqual({ status: 'not-found' });
    // Nothing was asked of GitHub for them.
    expect(github.requests).toHaveLength(from);
  });

  it('ask only for the branch’s head when nothing has moved, whoever looks', async () => {
    const s = await site(FILES);
    const first = await s.view();
    const from = github.requests.length;
    await expect(s.view(s.contributor)).resolves.toStrictEqual(first);
    expect(github.requests.slice(from).map((request) => request.path)).toEqual([
      `/repos/asha/${s.name}/git/ref/heads/main`,
    ]);
  });

  it('read the collections’ folders only, where the tree is too large to list at once', async () => {
    const s = await site({
      ...FILES,
      'src/pages/about.md': 'About',
      'src/components/card/notes.md': 'Card',
      'vendor/one/x.md': 'X',
    });
    github.truncateTreesOver(1);
    const from = github.requests.length;
    await expect(s.view()).resolves.toMatchObject({ entries: [{ id: 'first' }] });
    const asked = github.requests.slice(from).map((request) => request.path);
    for (const outside of ['src/pages', 'src/components', 'src/components/card', 'vendor']) {
      expect(asked, outside).not.toContain(
        `/repos/asha/${s.name}/git/trees/${folderSha(s, outside)}`,
      );
    }
    expect(asked).toContain(`/repos/asha/${s.name}/git/trees/${folderSha(s, 'src/content/blog')}`);
    const again = github.requests.length;
    await s.view();
    expect(github.requests.slice(again)).toHaveLength(1);
  });

  it('are those of the head as it is now', async () => {
    const s = await site(FILES);
    await s.view();
    s.repo?.commit({ 'src/content/blog/second.md': '---\ntitle: Second\n---\n' });
    await expect(s.view()).resolves.toMatchObject({
      head: s.repo?.head(),
      entries: [{ id: 'first' }, { id: 'second' }],
    });
  });

  it('are not found for a collection the model does not name', async () => {
    const s = await site(FILES);
    await expect(s.view(s.owner, 'notes')).resolves.toEqual({ status: 'not-found' });
  });

  it.each([
    ['no model', {}],
    ['a model that is not right', { 'plainwrite.json': '{}' }],
  ])('are not listed for a site with %s', async (_, files) => {
    const s = await site({ 'src/content/blog/first.md': 'First', ...files });
    await expect(s.view()).resolves.toEqual({ status: 'no-model' });
  });

  it('are not listed for a project with no repository', async () => {
    const s = await site();
    await expect(s.view()).resolves.toEqual({ status: 'no-repository' });
  });

  it('say in words what GitHub did not do', async () => {
    const s = await site(FILES);
    github.failNext({ path: /\/git\/blobs\//, status: 500 });
    await expect(s.view()).resolves.toEqual({
      status: 'unreachable',
      message: 'GitHub could not be reached.',
    });
    s.repo?.refs.delete('main');
    await expect(s.view()).resolves.toEqual({
      status: 'unreachable',
      message: 'The repository or its branch is not there any more.',
    });
  });
});
