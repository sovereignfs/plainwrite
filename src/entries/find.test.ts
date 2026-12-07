import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { parseContentConfig } from '../astro/parse';
import type { Database } from '../db/client';
import { makeStore, testTarget } from '../db/test-support';
import { cachedReads } from '../provider/cache';
import { newMemory } from '../provider/github/client';
import { githubProvider } from '../provider/github/index';
import type { Provider } from '../provider/types';
import { draftFromAstro } from '../site/draft';
import type { Repository } from '../site/model';
import type { Collection, Site } from '../site/schema';
import { BLOG_CONFIG, ENTRY_IDS, STARLIGHT_CONFIG } from '../testing/astro/fixtures';
import type { Changes, FakeRepository } from '../testing/github/repository';
import { FakeGitHub } from '../testing/github/server';
import { findEntries, LARGEST_ENTRY, READ_AT_ONCE } from './find';
import type { ListedEntry } from './list';

const { leg } = testTarget();

const entry = (frontmatter: string, body = 'Body') => `---\n${frontmatter}\n---\n${body}\n`;

/** The model Plainwrite drafts from a content config of the spike's, for a site with these files. */
function drafted(config: string, files: Changes): Site {
  const read = parseContentConfig(config, 'src/content.config.ts');
  return draftFromAstro(read, 'main', Object.keys(files), 'https://write.example.org/s.json').site;
}

const siteOf = (...collections: Partial<Collection>[]): Site => ({
  version: 1,
  engine: 'astro',
  collections: collections.map((each, at) => ({
    name: `c${at}`,
    folder: 'src/content/blog',
    fields: [{ name: 'title', type: 'text' }],
    summary: ['title'],
    ...each,
  })),
});

const ids = (list: readonly ListedEntry[]) => Object.fromEntries(list.map((e) => [e.file, e.id]));

describe(`a collection’s entries in a repository (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  let github: FakeGitHub;
  let made = 0;
  beforeAll(async () => {
    store = await makeStore();
    database = store.database;
    github = await new FakeGitHub().start();
    github.addToken('ghp_t', { user: { login: 'asha', id: 1 }, kind: 'classic', scopes: ['repo'] });
  });
  afterEach(() => github.truncateTreesOver(Number.MAX_SAFE_INTEGER));
  afterAll(async () => {
    await github.close();
    await store.close();
  });

  function repository(files: Changes) {
    made += 1;
    const repo: FakeRepository = github.createRepository({
      owner: 'asha',
      name: `entries-${made}`,
      files,
    });
    const project = `entries-project-${made}`;
    /** A provider and a cache as a new request makes them: nothing is spared but by the database. */
    const connect = (change: (provider: Provider) => Provider = (provider) => provider) => {
      const provider = change(
        githubProvider({
          apiUrl: github.url,
          token: 'ghp_t',
          repository: { owner: 'asha', name: repo.name },
          memory: newMemory(),
        }),
      );
      return { provider, cache: cachedReads(database, project, provider), branch: 'main' };
    };
    const list = (site: Site, at = 0, using: Repository = connect()) =>
      findEntries(using, repo.head() ?? '', site, site.collections[at] as Collection);
    return { repo, connect, list };
  }
  /** What was asked of GitHub since, with the repository's own part of each address left off. */
  const asked = (from: number) =>
    github.requests
      .slice(from)
      .map((request) => request.path.replace(/^\/repos\/[^/]+\/[^/]+/, ''));
  const blobsAsked = (from: number) => asked(from).filter((path) => path.startsWith('/git/blobs/'));
  const shaOf = (repo: FakeRepository, path: string) => repo.files().get(path)?.sha ?? '';
  /** The SHA of the folder at a path of the head's tree. */
  function folderSha(repo: FakeRepository, path: string): string {
    const commit = repo.objects.get(repo.head() ?? '');
    let sha = commit?.type === 'commit' ? commit.tree : '';
    for (const name of path.split('/')) {
      const tree = repo.objects.get(sha);
      sha =
        (tree?.type === 'tree' ? tree.entries.find((e) => e.name === name)?.sha : undefined) ?? '';
    }
    if (!sha) throw new Error(`no folder ${path}`);
    return sha;
  }

  it('are those the blog template’s build lists, with the ids it gives them', async () => {
    const files: Changes = {
      'src/content.config.ts': BLOG_CONFIG,
      ...Object.fromEntries(
        ENTRY_IDS.map(({ path, slug }) => [
          `src/content/blog/${path}`,
          entry(slug === undefined ? `title: ${path}` : `title: ${path}\nslug: ${slug}`),
        ]),
      ),
      // Not the collection's: a dot's file, a picture, what only begins like its folder, and what is outside it.
      'src/content/blog/.draft.md': entry('title: hidden'),
      'src/content/blog/hero.jpg': 'jpg',
      'src/content/blog-old/a.md': entry('title: old'),
      'src/content/blog.md': entry('title: beside'),
      'README.md': '# Blog\n',
    };
    const { list } = repository(files);
    const listed = await list(drafted(BLOG_CONFIG, files));
    expect(ids(listed)).toEqual(Object.fromEntries(ENTRY_IDS.map((e) => [e.path, e.id])));
    expect(listed.every((each) => !each.duplicate && !each.problem)).toBe(true);
    expect(listed.find((each) => each.file === 'Hello World.md')?.path).toBe(
      'src/content/blog/Hello World.md',
    );
  });

  it('are those Starlight’s loader takes, whose pattern leaves out names that begin with _', async () => {
    const at = (path: string) => `src/content/docs/${path}`;
    const files: Changes = {
      'src/content.config.ts': STARLIGHT_CONFIG,
      ...Object.fromEntries(
        [
          'index.mdx',
          '404.md',
          'guides/example.md',
          'reference/example.md',
          '_partials/note.md',
          '_partial.md',
          'guides/_draft.mdx',
          // Its pattern names this kind, and Astro reads no entry of it.
          'guides/old.markdown',
          'houston.webp',
        ].map((path) => [at(path), entry(`title: ${path}`)]),
      ),
    };
    const { list } = repository(files);
    expect(ids(await list(drafted(STARLIGHT_CONFIG, files)))).toEqual({
      'index.mdx': 'index',
      '404.md': '404',
      'guides/example.md': 'guides/example',
      'reference/example.md': 'reference/example',
      '_partials/note.md': '_partials/note',
    });
  });

  it('are matched under the folder however it is written, with ! leaving out folders too', async () => {
    const { list } = repository({
      'src/content/blog/a.md': entry('title: A'),
      'src/content/blog/_releases/v2.md': entry('title: V2'),
      'src/content/blog/_hidden.md': entry('title: H'),
    });
    const site = siteOf({ folder: './src/content/blog/', pattern: ['**/*.md', '!**/_*'] });
    expect(ids(await list(site))).toEqual({ 'a.md': 'a' });
  });

  it('come with the summary’s and the sort’s fields, in the sort’s order', async () => {
    const files: Changes = {
      'src/content.config.ts': BLOG_CONFIG,
      'src/content/blog/old.md': entry('title: Old\npubDate: Jul 08 2022\ndescription: unseen'),
      'src/content/blog/new.md': entry('title: New\npubDate: 2026-01-05'),
      'src/content/blog/middle.md': entry("title: Middle\npubDate: '2024-03-02T09:00:00+01:00'"),
    };
    const { repo, list } = repository(files);
    await expect(list(drafted(BLOG_CONFIG, files))).resolves.toEqual(
      (
        [
          ['new', 'New', '2026-01-05', Date.UTC(2026, 0, 5)],
          ['middle', 'Middle', '2024-03-02T09:00:00+01:00', Date.UTC(2024, 2, 2, 8)],
          ['old', 'Old', 'Jul 08 2022', Date.UTC(2022, 6, 8)],
        ] as const
      ).map(([id, title, pubDate, when]) => ({
        path: `src/content/blog/${id}.md`,
        file: `${id}.md`,
        sha: shaOf(repo, `src/content/blog/${id}.md`),
        id,
        title,
        when,
        duplicate: false,
        fields: { title, pubDate },
      })),
    );
  });

  it('are not read again at a head that has not moved', async () => {
    const files: Changes = {
      'src/content/blog/a.md': entry('title: A\nn: .nan'),
      'src/content/blog/b.md': entry('title: B\nslug: bee'),
      'src/content/blog/broken.md': entry('title: ['),
    };
    const { list } = repository(files);
    const site = siteOf({ summary: ['title'] });
    const from = github.requests.length;
    const first = await list(site);
    // The tree, and each file once.
    expect(asked(from)).toHaveLength(4);
    const again = github.requests.length;
    await expect(list(site)).resolves.toStrictEqual(first);
    expect(asked(again)).toEqual([]);
  });

  it('read only what has changed at a new head, and nothing when the list’s fields change', async () => {
    const { repo, list } = repository({
      'src/content/blog/a.md': entry('title: A\nauthor: asha'),
      'src/content/blog/b.md': entry('title: B\nauthor: ben'),
    });
    await list(siteOf({}));

    const model = github.requests.length;
    const byAuthor = siteOf({
      fields: [{ name: 'author', type: 'text' }],
      summary: ['author'],
      sort: { field: 'author', order: 'desc' },
    });
    await expect(list(byAuthor)).resolves.toMatchObject([
      { file: 'b.md', fields: { author: 'ben' } },
      { file: 'a.md', fields: { author: 'asha' } },
    ]);
    expect(asked(model)).toEqual([]);

    const head = repo.commit({ 'src/content/blog/b.md': entry('title: B again') });
    const from = github.requests.length;
    await expect(list(siteOf({}))).resolves.toMatchObject([
      { fields: { title: 'A' } },
      { fields: { title: 'B again' } },
    ]);
    expect(asked(from)).toEqual([
      `/git/trees/${head}`,
      `/git/blobs/${shaOf(repo, 'src/content/blog/b.md')}`,
    ]);
  });

  it('read files that are alike once', async () => {
    const same = entry('title: Same');
    const { repo, list } = repository({
      'src/content/blog/a.md': same,
      'src/content/blog/b.md': same,
    });
    const from = github.requests.length;
    await expect(list(siteOf({}))).resolves.toMatchObject([
      { id: 'a', fields: { title: 'Same' } },
      { id: 'b', fields: { title: 'Same' } },
    ]);
    expect(blobsAsked(from)).toEqual([`/git/blobs/${shaOf(repo, 'src/content/blog/a.md')}`]);
  });

  it('list a file that cannot be read, saying why, and ask for none that is too large', async () => {
    const full = entry('title: Full');
    const { repo, list } = repository({
      'src/content/blog/toml.md': '+++\ntitle = "T"\nslug = "elsewhere"\n+++\n',
      'src/content/blog/broken.md': entry('title: ['),
      'src/content/blog/latin.md': Buffer.from([0x2d, 0x2d, 0x2d, 0x0a, 0xe9]),
      'src/content/blog/huge.md': full + 'x'.repeat(LARGEST_ENTRY + 1 - full.length),
      'src/content/blog/full.md': full + 'x'.repeat(LARGEST_ENTRY - full.length),
    });
    const from = github.requests.length;
    const listed = await list(siteOf({}));
    expect(listed.map((e) => [e.id, e.problem, e.fields.title])).toEqual([
      ['broken', 'yaml', undefined],
      ['full', undefined, 'Full'],
      ['huge', 'too_large', undefined],
      ['latin', 'encoding', undefined],
      ['toml', 'toml', undefined],
    ]);
    expect(blobsAsked(from)).toHaveLength(4);
    expect(blobsAsked(from)).not.toContain(`/git/blobs/${shaOf(repo, 'src/content/blog/huge.md')}`);
    const again = github.requests.length;
    await list(siteOf({}));
    expect(asked(again)).toEqual([]);
  });

  const many = (count: number) =>
    Object.fromEntries(
      Array.from({ length: count }, (_, n) => [`src/content/blog/${n}.md`, entry(`title: ${n}`)]),
    );

  it('are read a few at a time', async () => {
    const { connect, list } = repository(many(25));
    let now = 0;
    let most = 0;
    const slow = connect((provider) => ({
      ...provider,
      async blob(sha) {
        most = Math.max(most, ++now);
        await new Promise((resolve) => setTimeout(resolve, 5));
        try {
          return await provider.blob(sha);
        } finally {
          now -= 1;
        }
      },
    }));
    await expect(list(siteOf({}), 0, slow)).resolves.toHaveLength(25);
    expect(most).toBe(READ_AT_ONCE);
  });

  it('keep what was read when GitHub stops answering, and go on from there', async () => {
    const { list } = repository(many(40));
    github.failNext({ path: /\/git\/blobs\//, status: 500 });
    const from = github.requests.length;
    await expect(list(siteOf({}))).rejects.toMatchObject({ kind: 'unavailable' });
    const first = blobsAsked(from).length;
    // No more were begun once one had failed, and none is still on its way.
    expect(first).toBeLessThan(40);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(blobsAsked(from)).toHaveLength(first);
    const again = github.requests.length;
    await expect(list(siteOf({}))).resolves.toHaveLength(40);
    // All but the ones answered the first time, the failed one among them.
    expect(blobsAsked(again)).toHaveLength(40 - (first - 1));
  });

  const LINKED: Changes = {
    'src/content/blog/real.md': entry('title: Real'),
    'src/content/blog/2026/also.md': entry('title: Also'),
    'elsewhere/secret.md': entry('title: Secret'),
  };

  it.each([
    ['whole', Number.MAX_SAFE_INTEGER],
    ['too large to list at once', 1],
  ])(
    'are never a symbolic link or a submodule, nor what is behind one, the tree being %s',
    async (_, most) => {
      const { repo, list } = repository(LINKED);
      repo.link('src/content/blog/linked.md', '../../../elsewhere/secret.md');
      repo.link('src/content/blog/linked-folder', '../../../elsewhere');
      repo.link('src/content/linked', '../../elsewhere');
      repo.submodule('src/content/blog/module.md');
      repo.submodule('src/content/module');
      github.truncateTreesOver(most);
      const site = siteOf(
        {},
        { folder: 'src/content/linked' },
        { folder: 'src/content/module' },
        { folder: 'src/content/blog/linked-folder' },
      );
      const from = github.requests.length;
      expect(ids(await list(site))).toEqual({ 'real.md': 'real', '2026/also.md': '2026/also' });
      for (const at of [1, 2, 3]) await expect(list(site, at)).resolves.toEqual([]);
      expect(blobsAsked(from).sort()).toEqual(
        ['src/content/blog/real.md', 'src/content/blog/2026/also.md']
          .map((path) => `/git/blobs/${shaOf(repo, path)}`)
          .sort(),
      );
      expect(asked(from).join('\n')).not.toContain('f'.repeat(40));
    },
  );

  it('are listed folder by folder where the tree is too large, reading the collections’ folders only', async () => {
    const { repo, list } = repository({
      'src/content/blog/a.md': entry('title: A'),
      'src/content/blog/2026/b.md': entry('title: B'),
      'src/content/blog/2026/deep/c.mdx': entry('title: C'),
      'content/notes/n.md': entry('title: N'),
      'src/pages/about.md': entry('title: About'),
      'src/content/other/o.md': entry('title: O'),
      'vendor/one/x.md': entry('title: X'),
      'docs/y.md': entry('title: Y'),
    });
    const site = siteOf({}, { folder: 'content/notes' });
    github.truncateTreesOver(1);
    const from = github.requests.length;
    const blog = await list(site);
    expect(ids(blog)).toEqual({
      'a.md': 'a',
      '2026/b.md': '2026/b',
      '2026/deep/c.mdx': '2026/deep/c',
    });
    const trees = asked(from).filter((path) => path.startsWith('/git/trees/'));
    for (const outside of ['src/pages', 'src/content/other', 'vendor', 'vendor/one', 'docs']) {
      expect(trees, outside).not.toContain(`/git/trees/${folderSha(repo, outside)}`);
    }
    expect(trees).toContain(`/git/trees/${folderSha(repo, 'src/content/blog/2026/deep')}`);

    // Another collection's folder came with the first listing.
    const second = github.requests.length;
    await expect(list(site, 1)).resolves.toMatchObject([{ id: 'n' }]);
    expect(asked(second)).toEqual([`/git/blobs/${shaOf(repo, 'content/notes/n.md')}`]);
    const again = github.requests.length;
    await expect(list(site)).resolves.toStrictEqual(blog);
    expect(asked(again)).toEqual([]);
  });
});
