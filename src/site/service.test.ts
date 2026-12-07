import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { makeStore, testTarget } from '../db/test-support';
import { handOver } from '../projects/lifecycle';
import { getProject, NOT_FOUND } from '../projects/projects';
import { BLOG_CONFIG } from '../testing/astro/fixtures';
import type { Changes, FakeRepository } from '../testing/github/repository';
import type { FakeGitHub } from '../testing/github/server';
import { connect, saveOwnToken } from '../tokens/service';
import { depsFor, interrupted, startGitHub, team, testRing, TOKENS } from '../tokens/test-support';
import { applyFix } from './drift';
import { loadSite } from './load';
import { commitSite, viewSite } from './service';

const { leg } = testTarget();
const APP = 'https://write.example.org';
const SCHEMA = `${APP}/schema/v1.json`;

describe(`a project’s site (${leg})`, () => {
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

  /** A project connected to a repository of its own with these files. */
  async function site(files: Changes) {
    made += 1;
    const repo: FakeRepository = github.createRepository({
      owner: 'asha',
      name: `model-${made}`,
      collaborators: ['ben'],
      files,
    });
    const t = await team(database);
    const connected = await connect(deps(), t.owner.id, t.projectId, {
      repository: `asha/${repo.name}`,
      branch: '',
      token: TOKENS.owner,
    });
    if (!connected.ok) throw new Error(connected.error);
    const view = (who = t.owner) => viewSite(deps(), who.id, t.projectId, { drafting: SCHEMA });
    const commit = (text: string, base: string | null, who = t.owner) =>
      commitSite(deps(), who, t.projectId, APP, { text, base });
    return { ...t, repo, view, commit };
  }
  type Site = Awaited<ReturnType<typeof site>>;

  const draftOf = async (s: Site) => {
    const view = await s.view();
    if (view.status !== 'unset' || !view.draft) throw new Error(`not unset: ${view.status}`);
    return view.draft;
  };
  const text = (value: unknown) => JSON.stringify(value, null, 2);
  const minimal = text({ version: 1, engine: 'astro', collections: [] });

  it('is set up from the blog template’s config in one pass, and is then ready', async () => {
    const s = await site({
      'src/content.config.ts': BLOG_CONFIG,
      'src/content/blog/first-post.md': '---\ntitle: First\n---\n',
      'README.md': '# Blog\n',
    });
    const draft = await draftOf(s);
    expect(draft.notes).toEqual([]);
    expect(draft.site).toEqual({
      $schema: SCHEMA,
      version: 1,
      engine: 'astro',
      branch: 'main',
      media: { folder: 'src/assets', reference: 'relative' },
      collections: [
        {
          name: 'blog',
          label: 'Blog',
          folder: 'src/content/blog',
          pattern: '**/*.{md,mdx}',
          create: { format: 'md', filename: '{slug}' },
          fields: expect.any(Array) as unknown,
          summary: ['title', 'pubDate'],
          sort: { field: 'pubDate', order: 'desc' },
        },
      ],
    });
    const head = s.repo.head();
    const before = [...s.repo.files()].map(([path, file]) => [path, file.sha]);
    const committed = await s.commit(text(draft.site), null);
    expect(committed).toEqual({ ok: true, commit: s.repo.head() });

    // The commit adds the one file, and changes nothing else.
    expect(
      [...s.repo.files()]
        .filter(([path]) => path !== 'plainwrite.json')
        .map(([path, file]) => [path, file.sha]),
    ).toEqual(before);
    const commit = s.repo.objects.get(s.repo.head() ?? '');
    expect(commit).toMatchObject({
      parents: [head],
      message: 'Add plainwrite.json',
      author: { name: 'Asha', email: `${s.owner.id}@users.noreply.write.example.org` },
      committer: {
        name: 'plainwrite_bot',
        email: 'plainwrite_bot@users.noreply.write.example.org',
      },
    });
    expect(s.repo.read('plainwrite.json')?.toString()).toBe(`${text(draft.site)}\n`);

    for (const person of [s.owner, s.editor, s.contributor]) {
      await expect(s.view(person)).resolves.toMatchObject({
        status: 'ready',
        site: { collections: [{ name: 'blog' }] },
      });
    }
    await expect(s.view(s.stranger)).resolves.toEqual({ status: 'not-found' });
  });

  it('lists every collection’s entries where they are asked for, and keeps what the site is built with for its tile', async () => {
    const s = await site({
      'plainwrite.json': text({
        version: 1,
        engine: 'astro',
        collections: [
          {
            name: 'blog',
            folder: 'src/content/blog',
            fields: [
              { name: 'title', type: 'text' },
              { name: 'pubDate', type: 'date' },
            ],
            sort: { field: 'pubDate', order: 'desc' },
          },
          { name: 'notes', folder: 'src/content/notes', fields: [{ name: 'title', type: 'text' }] },
        ],
      }),
      'src/content/blog/first.md': '---\ntitle: First\npubDate: 2026-01-05\n---\n',
      'src/content/blog/second.md': '---\ntitle: Second\npubDate: 2026-02-01\n---\n',
      'src/content/notes/a-note.md': '---\ntitle: A note\n---\n',
    });
    const engine = async () => (await getProject(database, s.owner.id, s.projectId))?.engine;
    await expect(engine()).resolves.toBeNull();

    for (const person of [s.owner, s.contributor]) {
      const view = await viewSite(deps(), person.id, s.projectId, { entries: true });
      if (view.status !== 'ready') throw new Error(`not ready: ${view.status}`);
      expect(
        view.entries?.map(({ collection, entries }) => [
          collection.name,
          entries.map(({ title, when }) => [title, when]),
        ]),
      ).toEqual([
        [
          'blog',
          [
            ['Second', Date.UTC(2026, 1, 1)],
            ['First', Date.UTC(2026, 0, 5)],
          ],
        ],
        ['notes', [['A note', undefined]]],
      ]);
    }
    // Read by any member, it is kept, for the home's tile, which asks GitHub nothing.
    await expect(engine()).resolves.toBe('astro');
    // Not asked for, the entries are not read.
    expect(await s.view()).not.toHaveProperty('entries');
    await expect(viewSite(deps(), s.stranger.id, s.projectId, { entries: true })).resolves.toEqual({
      status: 'not-found',
    });

    // A branch with no plainwrite.json any more is a site not set up, built with nothing Plainwrite knows of.
    s.repo.commit({ 'plainwrite.json': null });
    await expect(s.view()).resolves.toMatchObject({ status: 'unset' });
    await expect(engine()).resolves.toBeNull();
  });

  it('is drafted from its folders where it has no content config', async () => {
    const s = await site({
      'src/content/posts/a.md': '---\ntitle: A\ndate: 2026-01-02\ntags: [x]\n---\nA\n',
      'src/content/posts/b.mdx': '---\ntitle: B\ndate: 2026-02-03\n---\nB\n',
      'notes/c.md': 'No frontmatter\n',
    });
    const draft = await draftOf(s);
    expect(draft.site.collections).toMatchObject([
      {
        name: 'posts',
        folder: 'src/content/posts',
        fields: [
          { name: 'title', type: 'text', required: true },
          { name: 'date', type: 'date', required: true },
          { name: 'tags', type: 'list', of: 'text' },
        ],
      },
      { name: 'notes', folder: 'notes', fields: [] },
    ]);
    expect(draft.notes.at(-1)?.message).toContain('folders of Markdown');
    expect(loadSite(text(draft.site)).ok).toBe(true);
  });

  it('says what its config would not let it read, and drafts the folders then', async () => {
    const s = await site({
      'src/content.config.ts': 'export const collections = makeThem();\n',
      'content/log/a.md': '---\ntitle: A\n---\n',
    });
    const draft = await draftOf(s);
    expect(draft.site.collections.map((each) => each.name)).toEqual(['log']);
    expect(draft.notes[0]?.message).toContain('not written out here');
  });

  it('says there are two content configs, and picks neither', async () => {
    const s = await site({
      'src/content.config.ts': BLOG_CONFIG,
      'src/content.config.mjs': BLOG_CONFIG,
    });
    const draft = await draftOf(s);
    expect(draft.site.collections).toEqual([]);
    expect(draft.notes[0]?.message).toContain('2 content configs');
  });

  it('reads the repository once while it has not moved', async () => {
    const s = await site({ 'src/content.config.ts': BLOG_CONFIG });
    await s.view();
    const from = github.requests.length;
    await s.view();
    expect(github.requests.slice(from).map((request) => request.path)).toEqual([
      `/repos/asha/${s.repo.name}/git/ref/heads/main`,
    ]);
  });

  it.each([
    ['{ not json', 'not JSON'],
    [text({ version: 1, engine: 'hugo', collections: [] }), 'astro'],
    [text({ version: 1, engine: 'astro', branch: 'other', collections: [] }), 'reads "main"'],
  ])('is read only, with the reasons, while the file is %s', async (broken, why) => {
    const s = await site({ 'plainwrite.json': broken });
    const view = await s.view();
    expect(view.status).toBe('invalid');
    expect(view.status === 'invalid' && view.problems.map((p) => p.message).join()).toContain(why);
    expect(view.status === 'invalid' && view.text).toBe(broken);
    // Its owner mends it, against what is there.
    if (view.status !== 'invalid') return;
    await expect(s.commit(minimal, view.sha)).resolves.toMatchObject({ ok: true });
    await expect(s.view()).resolves.toMatchObject({ status: 'ready' });
  });

  it('writes nothing that does not load', async () => {
    const s = await site({ a: 'a' });
    const head = s.repo.head();
    const refused = await s.commit('{"version":1}', null);
    expect(refused).toMatchObject({ ok: false, problems: expect.any(Array) as unknown });
    expect(s.repo.head()).toBe(head);
  });

  it.each(['editor', 'contributor', 'stranger'] as const)(
    'is not written by a %s, with a token of their own or not',
    async (who) => {
      const s = await site({ a: 'a' });
      await saveOwnToken(deps(), s.editor.id, s.projectId, { token: TOKENS.editor });
      const from = github.requests.length;
      // Nor is anyone else told what is wrong with a file.
      for (const given of [minimal, '{"version":1}']) {
        await expect(s.commit(given, null, s[who])).resolves.toEqual({
          ok: false,
          error: NOT_FOUND,
        });
      }
      expect(github.requests).toHaveLength(from);
    },
  );

  it('is not written by an owner who hands the project over while the commit is made ready', async () => {
    const s = await site({ a: 'a' });
    const head = s.repo.head();
    let handed = false;
    // As soon as the commit has first found them the owner.
    const meanwhile = interrupted(database, 1, async () => {
      const limits = { projectsPerPerson: 100 };
      handed = (await handOver(database, s.owner.id, s.projectId, s.editor.id, limits)).ok;
    });
    const from = github.requests.length;
    await expect(
      commitSite({ ...deps(), database: meanwhile }, s.owner, s.projectId, APP, {
        text: minimal,
        base: null,
      }),
    ).resolves.toEqual({ ok: false, error: NOT_FOUND });
    expect(handed).toBe(true);
    // Nothing is asked of GitHub with their token, which they keep as an editor.
    expect(github.requests).toHaveLength(from);
    expect(s.repo.head()).toBe(head);
  });

  it('overwrites nothing that changed since it was read', async () => {
    const s = await site({ a: 'a' });
    s.repo.commit({ 'plainwrite.json': minimal });
    const theirs = s.repo.head();
    // The page was opened when there was no file.
    const refused = await s.commit(minimal.replace('[]', '[ ]'), null);
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining('changed') });
    expect(s.repo.head()).toBe(theirs);
    const view = await s.view();
    if (view.status !== 'ready') throw new Error('not ready');
    s.repo.commit({ 'plainwrite.json': `${minimal}\n\n` });
    await expect(s.commit(minimal, view.sha)).resolves.toMatchObject({ ok: false });
  });

  // A commit made from a head no page has listed: the listing it checks against is its own.
  it('sees its file in a repository too large to list at once, after the branch has moved', async () => {
    const s = await site(
      Object.fromEntries([1, 2, 3, 4].map((n) => [`src/content/blog/${n}.md`, `${n}\n`])),
    );
    github.truncateTreesOver(2);
    try {
      await expect(s.view()).resolves.toMatchObject({ status: 'unset' });
      // Someone adds the file after the page was opened: theirs stays.
      s.repo.commit({ 'plainwrite.json': minimal });
      const theirs = s.repo.head();
      await expect(s.commit(minimal.replace('[]', '[ ]'), null)).resolves.toMatchObject({
        ok: false,
        error: expect.stringContaining('changed'),
      });
      expect(s.repo.head()).toBe(theirs);
      // And a push that leaves the file as it was is no reason to refuse a change to it.
      const view = await s.view();
      if (view.status !== 'ready') throw new Error(`not ready: ${view.status}`);
      s.repo.commit({ 'src/content/blog/5.md': '5\n' });
      await expect(s.commit(minimal.replace('[]', '[ ]'), view.sha)).resolves.toMatchObject({
        ok: true,
      });
    } finally {
      github.truncateTreesOver(1_000_000);
    }
  });

  it('is written when the branch moves under it once, where the file did not change', async () => {
    const s = await site({ a: 'a' });
    github.failNext({ method: 'PATCH', status: 422, message: 'Update is not a fast forward' });
    await expect(s.commit(minimal, null)).resolves.toMatchObject({ ok: true });
    for (let n = 0; n < 2; n++) {
      github.failNext({ method: 'PATCH', status: 422, message: 'Update is not a fast forward' });
    }
    const view = await s.view();
    if (view.status !== 'ready') throw new Error('not ready');
    await expect(s.commit(minimal.replace('[]', '[ ]'), view.sha)).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining('moved'),
    });
  });

  it('says a protected branch is, in GitHub’s words', async () => {
    const s = await site({ a: 'a' });
    s.repo.protect('main', { pullRequest: true });
    await expect(s.commit(minimal, null)).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining('pull request'),
    });
  });

  it('says when GitHub cannot be reached', async () => {
    const s = await site({ a: 'a' });
    github.failNext({ status: 503 });
    await expect(s.view()).resolves.toEqual({
      status: 'unreachable',
      message: 'GitHub could not be reached.',
    });
  });

  it('warns the owner of a field the config requires, with a change that commits and ends it', async () => {
    const model = text({
      version: 1,
      engine: 'astro',
      collections: [{ name: 'blog', folder: 'src/content/blog', fields: [] }],
    });
    const s = await site({ 'plainwrite.json': model, 'src/content.config.ts': BLOG_CONFIG });
    const view = await s.view();
    if (view.status !== 'ready') throw new Error('not ready');
    expect(view.drift?.map((drift) => drift.id)).toEqual([
      'field-missing:blog:title',
      'field-missing:blog:description',
      'field-missing:blog:pubDate',
    ]);
    // The others are not told: the model is the owner's.
    await expect(s.view(s.editor)).resolves.not.toHaveProperty('drift');

    // Nothing is applied by itself.
    expect(s.repo.read('plainwrite.json')?.toString()).toBe(model);
    const [first] = view.drift ?? [];
    const fixed = first && applyFix(view.text, first);
    await expect(s.commit(fixed ?? '', view.sha)).resolves.toMatchObject({ ok: true });
    const after = await s.view();
    expect(after.status === 'ready' && after.drift?.map((drift) => drift.id)).toEqual([
      'field-missing:blog:description',
      'field-missing:blog:pubDate',
    ]);

    // A field added to the config shows at the next head.
    s.repo.commit({
      'src/content.config.ts': BLOG_CONFIG.replace(
        'title: z.string(),',
        'title: z.string(), author: z.string(),',
      ),
    });
    const moved = await s.view();
    expect(moved.status === 'ready' && moved.drift?.map((drift) => drift.id)).toContain(
      'field-missing:blog:author',
    );
  });
});
