import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { makeStore, testTarget } from '../db/test-support';
import { ProviderError } from '../provider/errors';
import type { Provider } from '../provider/types';
import { NOT_FOUND } from '../projects/projects';
import type { Changes, FakeRepository } from '../testing/github/repository';
import type { FakeGitHub } from '../testing/github/server';
import { connect, saveOwnToken } from '../tokens/service';
import { setSharing } from '../tokens/sharing';
import { depsFor, rowsOf, startGitHub, team, testRing, TOKENS } from '../tokens/test-support';
import { blobSha } from './library';
import { MEDIA_BRANCH } from './names';
import { ONLY_IMAGES, readMedia, uploadMedia, viewLibrary } from './service';

const { leg } = testTarget();
const APP = 'https://write.example.org';
const MAX = 10 * 1024 * 1024;

const MODEL = JSON.stringify({
  version: 1,
  engine: 'astro',
  media: { folder: 'src/assets', reference: 'relative' },
  collections: [
    {
      name: 'blog',
      folder: 'src/content/blog',
      fields: [{ name: 'title', type: 'text', required: true }],
    },
  ],
});

/** Bytes that begin as a PNG does, and are told apart by a few more. */
const png = (tag: string) =>
  Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(tag)]);

describe(`the media library (${leg})`, () => {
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
      name: `media-${made}`,
      collaborators: ['ben'],
      files: {
        'plainwrite.json': MODEL,
        'src/content/blog/post.md': '---\ntitle: Post\n---\n',
        'README.md': '# Secret notes\n',
        ...extra,
      },
    });
    const t = await team(database);
    const connected = await connect(deps(), t.owner.id, t.projectId, {
      repository: `asha/${repo.name}`,
      branch: '',
      token: TOKENS.owner,
    });
    if (!connected.ok) throw new Error(connected.error);
    const upload = (who = t.owner, name = 'Photo.PNG', bytes: Uint8Array = png('one'), max = MAX) =>
      uploadMedia(deps(), who, t.projectId, APP, max, { name, bytes });
    return { ...t, repo, upload };
  }

  const names = (repo: FakeRepository, branch: string) => [...repo.files(branch).keys()].sort();

  it('commits one file to the media branch and nothing to the site’s, under the person’s name', async () => {
    const s = await site();
    const before = s.repo.head('main');
    const done = await s.upload();
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    expect(done.path).toBe('src/assets/photo.png');
    expect(s.repo.head('main')).toBe(before);
    expect(names(s.repo, MEDIA_BRANCH)).toEqual(['src/assets/photo.png']);
    expect(s.repo.read('src/assets/photo.png', MEDIA_BRANCH)).toEqual(png('one'));
    const commit = s.repo.objects.get(s.repo.head(MEDIA_BRANCH) as string);
    if (commit?.type !== 'commit') throw new Error('no commit');
    expect(commit.parents).toEqual([]);
    expect(commit.message.startsWith('[skip ci]')).toBe(true);
    expect(commit.author.name).toBe('Asha');
    expect(commit.author.email).toBe(`${s.owner.id}@users.noreply.write.example.org`);
    expect(commit.committer).toMatchObject({
      name: 'plainwrite_bot',
      email: 'plainwrite_bot@users.noreply.write.example.org',
    });
    expect(done.sha).toBe(blobSha(png('one')));
  });

  it('follows the branch it began: a second upload is one more commit on top of the first', async () => {
    const s = await site();
    const first = await s.upload();
    const second = await s.upload(s.owner, 'other.png', png('two'));
    expect(first.ok && second.ok).toBe(true);
    const head = s.repo.objects.get(s.repo.head(MEDIA_BRANCH) as string);
    if (head?.type !== 'commit' || !first.ok) throw new Error('no commit');
    expect(head.parents).toEqual([first.commit]);
    expect(names(s.repo, MEDIA_BRANCH)).toEqual(['src/assets/other.png', 'src/assets/photo.png']);
  });

  it('numbers a name taken on either branch', async () => {
    const s = await site({ 'src/assets/photo.png': png('on the site') });
    const first = await s.upload();
    const second = await s.upload();
    expect(first.ok && first.path).toBe('src/assets/photo-2.png');
    expect(second.ok && second.path).toBe('src/assets/photo-3.png');
  });

  it('puts a file for an entry in that entry’s folder', async () => {
    const s = await site();
    const done = await uploadMedia(deps(), s.owner, s.projectId, APP, MAX, {
      name: 'hero.png',
      bytes: png('hero'),
      placement: { collection: 'blog', entry: 'post' },
    });
    expect(done.ok && done.path).toBe('src/assets/blog/post/hero.png');
  });

  it('lets an editor upload with the owner’s shared token, as the editor', async () => {
    const s = await site();
    await setSharing(database, s.owner.id, s.projectId, true);
    const done = await s.upload(s.editor);
    expect(done.ok).toBe(true);
    const commit = s.repo.objects.get(s.repo.head(MEDIA_BRANCH) as string);
    if (commit?.type !== 'commit') throw new Error('no commit');
    expect(commit.author.name).toBe('Ben');
    expect(commit.committer.name).toBe('plainwrite_bot');
  });

  it('lets an editor upload with a token of their own, which is the one used', async () => {
    const s = await site();
    expect(
      (await saveOwnToken(deps(), s.editor.id, s.projectId, { token: TOKENS.editor })).ok,
    ).toBe(true);
    expect((await s.upload(s.editor)).ok).toBe(true);
    const commit = s.repo.objects.get(s.repo.head(MEDIA_BRANCH) as string);
    if (commit?.type !== 'commit') throw new Error('no commit');
    expect(commit.author.name).toBe('Ben');
    expect(commit.committer.name).toBe('plainwrite_bot');
    // A token is marked used when it does something: Ben's, saved unused, now has been.
    const bens = (await rowsOf(database, 'github_token', s.projectId)).find(
      (token) => token.person_id === s.editor.id,
    );
    expect(bens?.last_used_at).not.toBeNull();
  });

  it('refuses a contributor and a stranger, and writes nothing', async () => {
    const s = await site();
    await setSharing(database, s.owner.id, s.projectId, true);
    for (const who of [s.contributor, s.stranger]) {
      expect(await s.upload(who)).toEqual({ ok: false, error: NOT_FOUND });
    }
    expect(s.repo.head(MEDIA_BRANCH)).toBeUndefined();
  });

  it('refuses what is not an image by its bytes, whatever the name or the type said', async () => {
    const s = await site();
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    const html = Buffer.from('<script>alert(1)</script>');
    expect(await s.upload(s.owner, 'logo.svg', svg)).toEqual({ ok: false, error: ONLY_IMAGES });
    expect(await s.upload(s.owner, 'photo.png', html)).toEqual({ ok: false, error: ONLY_IMAGES });
    expect(await s.upload(s.owner, 'empty.png', new Uint8Array())).toMatchObject({ ok: false });
    expect(s.repo.head(MEDIA_BRANCH)).toBeUndefined();
  });

  it('refuses a file over the instance’s limit', async () => {
    const s = await site();
    const done = await s.upload(s.owner, 'big.png', png('x'.repeat(2048)), 1024);
    expect(done).toMatchObject({ ok: false });
    expect(s.repo.head(MEDIA_BRANCH)).toBeUndefined();
  });

  it('names the extension its bytes have, so a script’s name never reaches the repository', async () => {
    const s = await site();
    const done = await s.upload(s.owner, '../../.github/workflows/evil.yml', png('x'));
    expect(done.ok && done.path).toBe('src/assets/evil.png');
    expect(names(s.repo, MEDIA_BRANCH)).toEqual(['src/assets/evil.png']);
  });

  it('is read again once when the media branch moves meanwhile', async () => {
    const s = await site();
    expect((await s.upload()).ok).toBe(true);
    let raced = false;
    const racing = {
      ...deps(),
      provider: (token: string, repository: { owner: string; name: string }): Provider => {
        const real = deps().provider(token, repository);
        return {
          ...real,
          token: () => real.token(),
          expiresAt: () => real.expiresAt(),
          async moveBranch(branch, sha) {
            if (branch === MEDIA_BRANCH && !raced) {
              raced = true;
              s.repo.commit(
                { 'src/assets/photo-2.png': png('someone else') },
                { branch: MEDIA_BRANCH },
              );
            }
            return real.moveBranch(branch, sha);
          },
        } as Provider;
      },
    };
    const done = await uploadMedia(racing, s.owner, s.projectId, APP, MAX, {
      name: 'photo.png',
      bytes: png('two'),
    });
    expect(raced).toBe(true);
    // The name taken by the one that got in first is not written over: this one is numbered after it.
    expect(done.ok && done.path).toBe('src/assets/photo-3.png');
    expect(s.repo.read('src/assets/photo-2.png', MEDIA_BRANCH)).toEqual(png('someone else'));
  });

  it('does not leave the site’s branch changed when GitHub refuses the upload', async () => {
    const s = await site();
    const refusing = {
      ...deps(),
      provider: (token: string, repository: { owner: string; name: string }): Provider => ({
        ...deps().provider(token, repository),
        createBranch: () => Promise.reject(new ProviderError('no-access', { status: 403 })),
      }),
    };
    const before = s.repo.head('main');
    const done = await uploadMedia(refusing, s.owner, s.projectId, APP, MAX, {
      name: 'a.png',
      bytes: png('a'),
    });
    expect(done).toMatchObject({ ok: false });
    expect(s.repo.head('main')).toBe(before);
    expect(s.repo.head(MEDIA_BRANCH)).toBeUndefined();
  });

  describe('listing', () => {
    it('shows every member the files of both branches, each saying whether it is on the site', async () => {
      const s = await site({
        'src/assets/on-site.png': png('on the site'),
        'src/assets/clash.png': png('site’s'),
        'src/assets/notes.txt': 'not an image',
      });
      s.repo.commit({ 'src/assets/clash.png': png('library’s') }, { branch: MEDIA_BRANCH });
      s.repo.commit({ 'src/assets/on-site.png': png('on the site') }, { branch: MEDIA_BRANCH });
      const done = await s.upload();
      expect(done.ok).toBe(true);
      for (const who of [s.owner, s.editor, s.contributor]) {
        const view = await viewLibrary(deps(), who.id, s.projectId);
        if (view.status !== 'listed') throw new Error(view.status);
        expect(view.folder).toBe('src/assets');
        expect(view.items.map((item) => [item.name, item.state])).toEqual([
          ['clash.png', 'differs'],
          ['on-site.png', 'on-site'],
          ['photo.png', 'not-on-site'],
        ]);
      }
    });

    it('is not found for a stranger, and needs the owner’s token to read', async () => {
      const s = await site();
      expect(await viewLibrary(deps(), s.stranger.id, s.projectId)).toEqual({
        status: 'not-found',
      });
    });

    it('says so when the model names no media folder', async () => {
      const s = await site({
        'plainwrite.json': JSON.stringify({ version: 1, engine: 'astro', collections: [] }),
      });
      expect(await viewLibrary(deps(), s.owner.id, s.projectId)).toEqual({
        status: 'no-media',
        reason: 'no-folder',
      });
    });
  });

  describe('showing a file', () => {
    it('serves a library file to a contributor as the type its bytes are', async () => {
      const s = await site();
      const done = await s.upload();
      if (!done.ok) throw new Error(done.error);
      const file = await readMedia(deps(), s.contributor.id, s.projectId, done.sha);
      expect(file).toEqual({
        status: 'found',
        bytes: new Uint8Array(png('one')),
        type: 'image/png',
      });
    });

    it('serves only a blob the library lists: not the README, not a file outside the folder', async () => {
      const s = await site({ 'src/other/hidden.png': png('hidden') });
      expect(
        await readMedia(deps(), s.owner.id, s.projectId, blobSha(Buffer.from('# Secret notes\n'))),
      ).toEqual({ status: 'not-found' });
      expect(await readMedia(deps(), s.owner.id, s.projectId, blobSha(png('hidden')))).toEqual({
        status: 'not-found',
      });
      expect(await readMedia(deps(), s.owner.id, s.projectId, '../../etc/passwd')).toEqual({
        status: 'not-found',
      });
    });

    it('does not serve a file named like an image that is not one', async () => {
      const s = await site({ 'src/assets/fake.png': '<script>alert(1)</script>' });
      const sha = blobSha(Buffer.from('<script>alert(1)</script>'));
      expect(await readMedia(deps(), s.owner.id, s.projectId, sha)).toEqual({
        status: 'not-found',
      });
    });

    it('is not found for a stranger', async () => {
      const s = await site();
      const done = await s.upload();
      if (!done.ok) throw new Error(done.error);
      expect(await readMedia(deps(), s.stranger.id, s.projectId, done.sha)).toEqual({
        status: 'not-found',
      });
    });
  });
});
