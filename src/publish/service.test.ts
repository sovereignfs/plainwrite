import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { makeStore, testTarget } from '../db/test-support';
import { beginEdit, beginNew, type DraftLimits, saveEdits } from '../drafts/service';
import { getDraft, listDrafts } from '../drafts/store';
import { uploadMedia } from '../media/service';
import { NOT_FOUND } from '../projects/projects';
import { ProviderError } from '../provider/errors';
import type { Provider } from '../provider/types';
import type { Changes, FakeRepository } from '../testing/github/repository';
import type { FakeGitHub } from '../testing/github/server';
import { connect, saveOwnToken } from '../tokens/service';
import { setSharing } from '../tokens/sharing';
import { depsFor, rowsOf, startGitHub, team, testRing, TOKENS } from '../tokens/test-support';
import { messageOf, previewPublish, publish } from './service';

const { leg } = testTarget();
const APP = 'https://write.example.org';
const DRAFTS: DraftLimits = { bodyBytes: 1_000_000, projectDrafts: 100 };
const LIMITS = { publishFiles: 100 };
const MAX = 10 * 1024 * 1024;

const MODEL = JSON.stringify({
  version: 1,
  engine: 'astro',
  media: { folder: 'src/assets', reference: 'relative' },
  collections: [
    {
      name: 'blog',
      folder: 'src/content/blog',
      create: { format: 'md', filename: '{slug}' },
      fields: [
        { name: 'title', type: 'text', required: true },
        { name: 'cover', type: 'image' },
        { name: 'tags', type: 'list', of: 'text' },
      ],
    },
  ],
});
const POST = '---\ntitle: First post\ntags:\n  - a\n---\n\nHello.\n';
const POST_PATH = 'src/content/blog/first-post.md';
const png = (tag: string) =>
  Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(tag)]);

describe(`publishing (${leg})`, () => {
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

  async function site(extra: Changes = {}) {
    made += 1;
    const repo: FakeRepository = github.createRepository({
      owner: 'asha',
      name: `publish-${made}`,
      collaborators: ['ben'],
      files: { 'plainwrite.json': MODEL, [POST_PATH]: POST, 'README.md': '# Site\n', ...extra },
    });
    const t = await team(database);
    const connected = await connect(deps(), t.owner.id, t.projectId, {
      repository: `asha/${repo.name}`,
      branch: '',
      token: TOKENS.owner,
    });
    if (!connected.ok) throw new Error(connected.error);
    const draftOf = async (who: typeof t.owner, path: string) => {
      const begun = await beginEdit(deps(), DRAFTS, who.id, t.projectId, {
        collection: 'blog',
        path,
      });
      if (!begun.ok) throw new Error(begun.error);
      return begun.draft;
    };
    const newDraft = async (who: typeof t.owner, fields: Record<string, unknown>, body: string) => {
      const begun = await beginNew(deps(), DRAFTS, who.id, t.projectId, { collection: 'blog' });
      if (!begun.ok) throw new Error(begun.error);
      const saved = await saveEdits(deps(), DRAFTS, who.id, t.projectId, begun.draft.id, {
        version: 1,
        fields,
        body,
      });
      if (!saved.ok) throw new Error(saved.error);
      return saved.draft;
    };
    const publishAs = (
      who: typeof t.owner,
      ids: string[],
      over: Parameters<typeof publish>[5] extends infer R ? Partial<R> : never = {},
      d = deps(),
    ) => publish(d, LIMITS, who, t.projectId, APP, { draftIds: ids, ...over });
    return { ...t, repo, draftOf, newDraft, publishAs };
  }
  type Site = Awaited<ReturnType<typeof site>>;

  const treeOf = (repo: FakeRepository, branch = 'main') =>
    Object.fromEntries([...repo.files(branch)].map(([path, entry]) => [path, entry.sha]));
  const commitAt = (repo: FakeRepository, sha: string) => {
    const commit = repo.objects.get(sha);
    if (commit?.type !== 'commit') throw new Error('no commit');
    return commit;
  };
  /** What a commit changed against its parent: the files it added or changed, and those it removed. */
  const changedBy = (repo: FakeRepository, sha: string) => {
    const commit = commitAt(repo, sha);
    const after = repo.objects.files(commit.tree);
    const before = commit.parents[0]
      ? repo.objects.files(commitAt(repo, commit.parents[0]).tree)
      : new Map();
    const touched = [...after]
      .filter(([path, file]) => before.get(path)?.sha !== file.sha)
      .map(([path]) => path);
    const removed = [...before.keys()].filter((path) => !after.has(path));
    return { touched: touched.sort(), removed: removed.sort() };
  };

  describe('a post with two images (journey 2)', () => {
    async function journey(s: Site) {
      const one = await uploadMedia(deps(), s.owner, s.projectId, APP, MAX, {
        name: 'one.png',
        bytes: png('one'),
        placement: { collection: 'blog' },
      });
      const two = await uploadMedia(deps(), s.owner, s.projectId, APP, MAX, {
        name: 'two.png',
        bytes: png('two'),
        placement: { collection: 'blog' },
      });
      if (!one.ok || !two.ok) throw new Error('upload');
      // The references are written from where a new entry's are: its collection's folder.
      const draft = await s.newDraft(
        s.owner,
        { title: 'Two Photos' },
        `Look: ![one](../../assets/one.png) and ![two](../../assets/two.png)\n`,
      );
      return { draft, one, two };
    }

    it('is one commit on the site’s branch holding exactly the post and both photos', async () => {
      const s = await site();
      const { draft } = await journey(s);
      const before = treeOf(s.repo);
      const headBefore = s.repo.head('main');
      const result = await s.publishAs(s.owner, [draft.id]);
      if (result.status !== 'published') throw new Error(JSON.stringify(result));
      expect(commitAt(s.repo, result.commit).parents).toEqual([headBefore]);
      expect(s.repo.head('main')).toBe(result.commit);
      const changed = changedBy(s.repo, result.commit);
      expect(changed).toEqual({
        touched: ['src/assets/one.png', 'src/assets/two.png', 'src/content/blog/two-photos.md'],
        removed: [],
      });
      // Nothing else of the tree moved.
      const after = treeOf(s.repo);
      for (const path of Object.keys(before)) expect(after[path]).toBe(before[path]);
      expect(s.repo.read('src/content/blog/two-photos.md')?.toString()).toBe(
        '---\ntitle: Two Photos\n---\nLook: ![one](../../assets/one.png) and ![two](../../assets/two.png)\n',
      );
      expect(s.repo.read('src/assets/one.png')).toEqual(png('one'));
      expect(commitAt(s.repo, result.commit).message).toBe('Publish: Two Photos');
    });

    it('names the person as author and plainwrite_bot as committer, and records the publish without content', async () => {
      const s = await site();
      const { draft } = await journey(s);
      const result = await s.publishAs(s.owner, [draft.id]);
      if (result.status !== 'published') throw new Error(result.status);
      const commit = commitAt(s.repo, result.commit);
      expect(commit.author).toMatchObject({
        name: 'Asha',
        email: `${s.owner.id}@users.noreply.write.example.org`,
      });
      expect(commit.committer).toMatchObject({
        name: 'plainwrite_bot',
        email: 'plainwrite_bot@users.noreply.write.example.org',
      });
      const rows = await rowsOf(database, 'publish', s.projectId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        commit_sha: result.commit,
        published_by: s.owner.id,
        message: 'Publish: Two Photos',
      });
      expect(JSON.parse(String(rows[0]?.paths))).toEqual([
        { path: 'src/content/blog/two-photos.md', action: 'added' },
        { path: 'src/assets/one.png', action: 'media' },
        { path: 'src/assets/two.png', action: 'media' },
      ]);
      expect(String(rows[0]?.paths)).not.toContain('Look');
    });

    it('deletes the drafts it published, and leaves other drafts alone', async () => {
      const s = await site();
      const { draft } = await journey(s);
      const other = await s.newDraft(s.owner, { title: 'Not yet' }, 'x\n');
      const result = await s.publishAs(s.owner, [draft.id]);
      expect(result.status).toBe('published');
      expect((await listDrafts(database, s.owner.id, s.projectId)).map((each) => each.id)).toEqual([
        other.id,
      ]);
    });

    it('is described first by a preview that writes nothing', async () => {
      const s = await site();
      const { draft } = await journey(s);
      const head = s.repo.head('main');
      const preview = await previewPublish(deps(), LIMITS, s.owner, s.projectId, {
        draftIds: [draft.id],
      });
      expect(preview).toMatchObject({ status: 'ready', head, message: 'Publish: Two Photos' });
      expect(preview.status === 'ready' && preview.files.map((file) => file.action)).toEqual([
        'added',
        'media',
        'media',
      ]);
      expect(s.repo.head('main')).toBe(head);
      expect(await listDrafts(database, s.owner.id, s.projectId)).toHaveLength(1);
    });
  });

  describe('who may publish', () => {
    it('is an editor or owner: a contributor cannot, and a stranger finds nothing', async () => {
      const s = await site();
      await setSharing(database, s.owner.id, s.projectId, true);
      const draft = await s.draftOf(s.contributor, POST_PATH);
      await saveEdits(deps(), DRAFTS, s.contributor.id, s.projectId, draft.id, {
        version: 1,
        fields: { ...draft.fields, title: 'Changed' },
        body: draft.body,
      });
      const head = s.repo.head('main');
      expect(await s.publishAs(s.contributor, [draft.id])).toEqual({ status: 'not-found' });
      expect(await s.publishAs(s.stranger, [draft.id])).toEqual({ status: 'not-found' });
      expect(s.repo.head('main')).toBe(head);
      expect(await getDraft(database, s.owner.id, s.projectId, draft.id)).toBeDefined();
    });

    it('is asked for a token by an editor of a project that is not shared, and writes nothing', async () => {
      const s = await site();
      const draft = await s.newDraft(s.owner, { title: 'Mine' }, 'x\n');
      expect(await s.publishAs(s.editor, [draft.id])).toEqual({
        status: 'needs-token',
        whose: 'own',
      });
    });

    it('is the owner’s token, shared, for an editor with none of their own: they are the author, and the owner’s token is recorded', async () => {
      const s = await site();
      await setSharing(database, s.owner.id, s.projectId, true);
      const draft = await s.newDraft(s.editor, { title: 'By Ben' }, 'x\n');
      const result = await s.publishAs(s.editor, [draft.id]);
      if (result.status !== 'published') throw new Error(result.status);
      const commit = commitAt(s.repo, result.commit);
      expect(commit.author.name).toBe('Ben');
      expect(commit.committer.name).toBe('plainwrite_bot');
      const [owners] = await rowsOf(database, 'github_token', s.projectId);
      expect(owners?.person_id).toBe(s.owner.id);
      const [row] = await rowsOf(database, 'publish', s.projectId);
      expect(row).toMatchObject({ published_by: s.editor.id, token_id: owners?.id });
    });

    it('is the editor’s own token where they bring one: they are the author, and their token is recorded', async () => {
      const s = await site();
      await setSharing(database, s.owner.id, s.projectId, true);
      await saveOwnToken(deps(), s.editor.id, s.projectId, { token: TOKENS.editor });
      const draft = await s.newDraft(s.editor, { title: 'By Ben' }, 'x\n');
      const result = await s.publishAs(s.editor, [draft.id]);
      if (result.status !== 'published') throw new Error(result.status);
      const commit = commitAt(s.repo, result.commit);
      expect(commit.author.name).toBe('Ben');
      expect(commit.committer.name).toBe('plainwrite_bot');
      const tokens = await rowsOf(database, 'github_token', s.projectId);
      const bens = tokens.find((token) => token.person_id === s.editor.id);
      const [row] = await rowsOf(database, 'publish', s.projectId);
      expect(row?.token_id).toBe(bens?.id);
    });

    it('names a contributor as the author of the draft they wrote, and plainwrite_bot as the committer (journey 3)', async () => {
      const s = await site();
      await setSharing(database, s.owner.id, s.projectId, true);
      const draft = await s.newDraft(s.contributor, { title: 'By Chen' }, 'x\n');
      const result = await s.publishAs(s.owner, [draft.id]);
      if (result.status !== 'published') throw new Error(result.status);
      const commit = commitAt(s.repo, result.commit);
      expect(commit.author.name).toBe('Chen');
      expect(commit.committer.name).toBe('plainwrite_bot');
    });

    it('names the other writers of several drafts as co-authors, and the publisher as the author', async () => {
      const s = await site();
      await setSharing(database, s.owner.id, s.projectId, true);
      const mine = await s.newDraft(s.owner, { title: 'Mine' }, 'x\n');
      const theirs = await s.newDraft(s.contributor, { title: 'Theirs' }, 'y\n');
      const result = await s.publishAs(s.owner, [mine.id, theirs.id]);
      if (result.status !== 'published') throw new Error(result.status);
      const commit = commitAt(s.repo, result.commit);
      expect(commit.author.name).toBe('Asha');
      expect(commit.message).toBe(
        `Publish 2 entries\n\n- Mine\n- Theirs\n\nCo-authored-by: Chen <${s.contributor.id}@users.noreply.write.example.org>`,
      );
      expect(changedBy(s.repo, result.commit).touched).toEqual([
        'src/content/blog/mine.md',
        'src/content/blog/theirs.md',
      ]);
    });
  });

  describe('what is refused before anything is written', () => {
    it('says every draft’s problems at once, and writes nothing for any of them', async () => {
      const s = await site();
      const good = await s.newDraft(s.owner, { title: 'Fine' }, 'x\n');
      const bad = await s.newDraft(s.owner, { title: 'Bad', tags: 'not a list' }, 'y\n');
      const head = s.repo.head('main');
      const result = await s.publishAs(s.owner, [good.id, bad.id]);
      expect(result).toMatchObject({ status: 'problems', problems: [{ draftId: bad.id }] });
      expect(s.repo.head('main')).toBe(head);
      expect(await listDrafts(database, s.owner.id, s.projectId)).toHaveLength(2);
      expect(await rowsOf(database, 'publish', s.projectId)).toHaveLength(0);
    });

    it('is a conflict where the file changed on GitHub since the draft began, and nothing is written over it', async () => {
      const s = await site();
      const draft = await s.draftOf(s.owner, POST_PATH);
      await saveEdits(deps(), DRAFTS, s.owner.id, s.projectId, draft.id, {
        version: 1,
        fields: { ...draft.fields, title: 'Mine' },
        body: draft.body,
      });
      s.repo.commit({ [POST_PATH]: `${POST}A typo fixed on GitHub.\n` });
      const head = s.repo.head('main');
      const result = await s.publishAs(s.owner, [draft.id]);
      expect(result).toMatchObject({
        status: 'conflicts',
        conflicts: [{ kind: 'changed', draftId: draft.id, path: POST_PATH }],
      });
      expect(s.repo.head('main')).toBe(head);
      expect((await getDraft(database, s.owner.id, s.projectId, draft.id))?.fields).toMatchObject({
        title: 'Mine',
      });
    });

    it('is a conflict where a new entry’s path is taken by publish', async () => {
      const s = await site();
      const draft = await s.newDraft(s.owner, { title: 'First Post' }, 'x\n');
      const result = await s.publishAs(s.owner, [draft.id]);
      expect(result).toMatchObject({
        status: 'conflicts',
        conflicts: [{ kind: 'path-taken', path: POST_PATH }],
      });
    });

    it('says there is nothing to publish where a draft changes nothing, and asks for drafts that are there', async () => {
      const s = await site();
      const draft = await s.draftOf(s.owner, POST_PATH);
      expect(await s.publishAs(s.owner, [draft.id])).toEqual({ status: 'nothing' });
      expect(await s.publishAs(s.owner, [])).toEqual({ status: 'not-found' });
      expect(await s.publishAs(s.owner, [draft.id, 'no-such-draft'])).toEqual({
        status: 'not-found',
      });
    });

    it('refuses more files than the instance allows in one publish', async () => {
      const s = await site();
      const a = await s.newDraft(s.owner, { title: 'A' }, 'x\n');
      const b = await s.newDraft(s.owner, { title: 'B' }, 'x\n');
      const result = await publish(deps(), { publishFiles: 1 }, s.owner, s.projectId, APP, {
        draftIds: [a.id, b.id],
      });
      expect(result).toEqual({ status: 'too-many', files: 2, most: 1 });
      expect(await rowsOf(database, 'publish', s.projectId)).toHaveLength(0);
    });

    it('does not take another project’s draft', async () => {
      const mine = await site();
      const theirs = await site();
      const draft = await theirs.newDraft(theirs.owner, { title: 'Theirs' }, 'x\n');
      expect(await mine.publishAs(mine.owner, [draft.id])).toEqual({ status: 'not-found' });
    });
  });

  describe('a failure at any step leaves the branch and the drafts as they were', () => {
    const steps = ['createBlob', 'createTree', 'createCommit', 'moveBranch'] as const;
    it.each(steps)('at %s', async (step) => {
      const s = await site();
      const draft = await s.newDraft(s.owner, { title: 'Fails' }, 'text\n');
      const failing = {
        ...deps(),
        provider: (token: string, repository: { owner: string; name: string }): Provider => {
          const real = deps().provider(token, repository);
          return {
            ...real,
            [step]: () => Promise.reject(new ProviderError('unavailable', { status: 503 })),
          } as Provider;
        },
      };
      const before = treeOf(s.repo);
      const head = s.repo.head('main');
      const result = await s.publishAs(s.owner, [draft.id], {}, failing);
      expect(result.status).toBe('unreachable');
      expect(s.repo.head('main')).toBe(head);
      expect(treeOf(s.repo)).toEqual(before);
      expect(await listDrafts(database, s.owner.id, s.projectId)).toHaveLength(1);
      expect(await rowsOf(database, 'publish', s.projectId)).toHaveLength(0);
    });

    it('says a protected branch cannot be published to, in words, and leaves everything', async () => {
      const s = await site();
      s.repo.protect('main', { pullRequest: true });
      const draft = await s.newDraft(s.owner, { title: 'Blocked' }, 'x\n');
      const head = s.repo.head('main');
      const result = await s.publishAs(s.owner, [draft.id]);
      expect(result).toMatchObject({
        status: 'refused',
        message: expect.stringContaining('protected'),
      });
      expect(s.repo.head('main')).toBe(head);
      expect(await listDrafts(database, s.owner.id, s.projectId)).toHaveLength(1);
    });
  });

  describe('when the branch moves meanwhile', () => {
    const racing = (s: Site, onMove: () => void) => {
      let raced = false;
      return {
        ...deps(),
        provider: (token: string, repository: { owner: string; name: string }): Provider => {
          const real = deps().provider(token, repository);
          return {
            ...real,
            async moveBranch(branch, sha) {
              if (!raced) {
                raced = true;
                onMove();
              }
              return real.moveBranch(branch, sha);
            },
          } as Provider;
        },
        raced: () => raced,
      };
    };

    it('is tried again once at the new head, where the new commits touch none of the drafts’ files', async () => {
      const s = await site();
      const draft = await s.newDraft(s.owner, { title: 'Retried' }, 'x\n');
      const other = racing(
        s,
        () => void s.repo.commit({ 'README.md': '# Site, edited elsewhere\n' }),
      );
      const result = await s.publishAs(s.owner, [draft.id], {}, other);
      if (result.status !== 'published') throw new Error(JSON.stringify(result));
      expect(other.raced()).toBe(true);
      expect(s.repo.read('README.md')?.toString()).toBe('# Site, edited elsewhere\n');
      expect(changedBy(s.repo, result.commit).touched).toEqual(['src/content/blog/retried.md']);
    });

    it('is a conflict where the new commits changed a file a draft is against', async () => {
      const s = await site();
      const draft = await s.draftOf(s.owner, POST_PATH);
      await saveEdits(deps(), DRAFTS, s.owner.id, s.projectId, draft.id, {
        version: 1,
        fields: { ...draft.fields, title: 'Mine' },
        body: draft.body,
      });
      const other = racing(s, () => void s.repo.commit({ [POST_PATH]: `${POST}Elsewhere.\n` }));
      const result = await s.publishAs(s.owner, [draft.id], {}, other);
      expect(result).toMatchObject({ status: 'conflicts', conflicts: [{ kind: 'changed' }] });
      expect(s.repo.read(POST_PATH)?.toString()).toBe(`${POST}Elsewhere.\n`);
      expect(await rowsOf(database, 'publish', s.projectId)).toHaveLength(0);
    });
  });

  describe('edits, renames and deletions', () => {
    it('publishes an edit with only the edited lines changed, and a rename and a deletion in the same commit', async () => {
      const s = await site({
        'src/content/blog/second.md': '---\ntitle: Second\n---\nTwo\n',
        'src/content/blog/third.md': '---\ntitle: Third\n---\nThree\n',
      });
      const edit = await s.draftOf(s.owner, POST_PATH);
      await saveEdits(deps(), DRAFTS, s.owner.id, s.projectId, edit.id, {
        version: 1,
        fields: { ...edit.fields, title: 'First, edited' },
        body: edit.body,
      });
      const move = await s.draftOf(s.owner, 'src/content/blog/second.md');
      const { planRename, planDeletion } = await import('../drafts/service');
      await planRename(deps(), s.owner.id, s.projectId, move, {
        version: 1,
        path: 'src/content/blog/moved.md',
      });
      const del = await s.draftOf(s.owner, 'src/content/blog/third.md');
      await planDeletion(deps(), s.owner.id, s.projectId, del.id, { version: 1, remove: true });
      const result = await s.publishAs(s.owner, [edit.id, move.id, del.id]);
      if (result.status !== 'published') throw new Error(JSON.stringify(result));
      expect(changedBy(s.repo, result.commit)).toEqual({
        touched: [POST_PATH, 'src/content/blog/moved.md'],
        removed: ['src/content/blog/second.md', 'src/content/blog/third.md'],
      });
      expect(s.repo.read(POST_PATH)?.toString()).toBe(
        '---\ntitle: First, edited\ntags:\n  - a\n---\n\nHello.\n',
      );
      expect(s.repo.read('src/content/blog/moved.md')?.toString()).toBe(
        '---\ntitle: Second\n---\nTwo\n',
      );
    });
  });
});

describe('a commit message', () => {
  it('is “Publish: title” for one, and a count with the titles listed for several', () => {
    expect(messageOf(['One'])).toBe('Publish: One');
    expect(messageOf(['One', 'Two'])).toBe('Publish 2 entries\n\n- One\n- Two');
    expect(messageOf([''])).toBe('Publish 1 entry');
    expect(messageOf(['', ''])).toBe('Publish 2 entries');
  });

  it('is the person’s own line where they wrote one, and has no control character or line break in a title', () => {
    expect(messageOf(['One', 'Two'], 'Spring posts')).toBe('Spring posts\n\n- One\n- Two');
    expect(messageOf(['One'], '  Mine  ')).toBe('Mine');
    expect(messageOf(['Bad\ntitle\u0000here'])).toBe('Publish: Bad title here');
  });
});

void NOT_FOUND;
