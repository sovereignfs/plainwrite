import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newMemory } from '../provider/github/client';
import { githubProvider } from '../provider/github/index';
import { ProviderError } from '../provider/errors';
import type { FakeRepository } from '../testing/github/repository';
import { FakeGitHub } from '../testing/github/server';
import { type Change, ChangeSetError, committerOf, writeCommit } from './commit';
import { isWritablePath } from './paths';

/** One commit of many files, against the fake GitHub: what it holds, who it names, and what it leaves when it is refused. */
const TOKEN = 'ghp_test_commit_token';
const ASHA = { login: 'asha', id: 101 };
const author = { name: 'Ben', email: 'ben@example.com' };
const committer = committerOf('https://write.example.org:3008');

let github: FakeGitHub;
let made = 0;
beforeAll(async () => {
  github = await new FakeGitHub().start();
  github.addToken(TOKEN, { user: ASHA, kind: 'classic', scopes: ['repo'] });
});
afterAll(async () => github.close());

function site() {
  made += 1;
  const repo = github.createRepository({
    owner: 'asha',
    name: `commits-${made}`,
    files: {
      'README.md': '# Site\n',
      'src/content/blog/first.md': 'first\n',
      'src/content/blog/old.md': 'old\n',
      '.github/workflows/build.yml': 'on: push\n',
    },
  });
  const provider = githubProvider({
    apiUrl: github.url,
    token: TOKEN,
    repository: { owner: 'asha', name: repo.name },
    memory: newMemory(),
  });
  return { repo, provider, head: repo.head() as string };
}

const contents = (repo: FakeRepository, branch = 'main') =>
  Object.fromEntries(
    [...repo.files(branch).keys()]
      .sort()
      .map((path) => [path, repo.read(path, branch)?.toString('utf8')]),
  );

const commitAt = (repo: FakeRepository, sha: string) => {
  const commit = repo.objects.get(sha);
  if (commit?.type !== 'commit') throw new Error('no commit');
  return commit;
};

const bytes = (text: string) => Buffer.from(text);

describe(`a commit of many files`, () => {
  const changes: Change[] = [
    { path: 'src/content/blog/first.md', content: bytes('first, edited\n') },
    { path: 'src/content/blog/second.md', content: bytes('second\n') },
    { path: 'src/content/blog/old.md', remove: true },
  ];

  it('holds exactly its change set, follows the head, and names who wrote it and whose token did', async () => {
    const { repo, provider, head } = site();
    const sha = await writeCommit(provider, {
      branch: 'main',
      head,
      changes,
      author,
      committer,
      message: 'Publish 3 entries',
    });
    expect(repo.head()).toBe(sha);
    expect(contents(repo)).toEqual({
      '.github/workflows/build.yml': 'on: push\n',
      'README.md': '# Site\n',
      'src/content/blog/first.md': 'first, edited\n',
      'src/content/blog/second.md': 'second\n',
    });
    const commit = commitAt(repo, sha);
    expect(commit.parents).toEqual([head]);
    expect(commit.message).toBe('Publish 3 entries');
    expect(commit.author).toMatchObject(author);
    // Plainwrite, whoever's token it is (§11.5), at the instance's host without its port, where no mail goes.
    expect(commit.committer).toMatchObject({
      name: 'plainwrite_bot',
      email: 'plainwrite_bot@users.noreply.write.example.org',
    });
  });

  it('writes bytes as they are, keeps a file’s mode, and names a blob the repository already holds', async () => {
    const { repo, provider, head } = site();
    const raw = Buffer.from([0xef, 0xbb, 0xbf, 0x00, 0xff, 0x0d, 0x0a]);
    repo.commit({ 'photo.jpg': raw }, { branch: 'plainwrite/media' });
    const held = repo.files('plainwrite/media').get('photo.jpg')?.sha as string;
    const asked = github.requests.length;
    await writeCommit(provider, {
      branch: 'main',
      head,
      changes: [
        { path: 'public/photo.jpg', blob: held },
        { path: 'run.sh', content: bytes('echo\n'), executable: true },
        { path: 'raw.bin', content: raw },
      ],
      author,
      committer,
      message: 'Publish',
    });
    expect(repo.read('public/photo.jpg')).toEqual(raw);
    expect(repo.read('raw.bin')).toEqual(raw);
    expect(repo.files().get('run.sh')?.mode).toBe('100755');
    expect(repo.files().get('raw.bin')?.mode).toBe('100644');
    const blobs = github.requests.slice(asked).filter((r) => r.path.endsWith('/git/blobs'));
    expect(blobs).toHaveLength(2);
  });

  it('begins a branch with a history of its own, and adds to it after', async () => {
    const { repo, provider } = site();
    const request = { branch: 'plainwrite/media', author, committer, message: '[skip ci] Upload' };
    const first = await writeCommit(provider, {
      ...request,
      head: null,
      changes: [{ path: 'public/a.jpg', content: bytes('a') }],
    });
    expect(commitAt(repo, first).parents).toEqual([]);
    expect(contents(repo, 'plainwrite/media')).toEqual({ 'public/a.jpg': 'a' });
    await writeCommit(provider, {
      ...request,
      head: first,
      changes: [{ path: 'public/b.jpg', content: bytes('b') }],
    });
    expect(contents(repo, 'plainwrite/media')).toEqual({
      'public/a.jpg': 'a',
      'public/b.jpg': 'b',
    });
    // The site's branch is untouched.
    expect(repo.read('public/a.jpg')).toBeUndefined();
  });

  const refused = async (work: Promise<unknown>) => {
    try {
      await work;
    } catch (error) {
      if (error instanceof ProviderError) return error;
      throw error;
    }
    throw new Error('it was written');
  };

  it('is not written when the branch has moved, which it leaves where it is', async () => {
    const { repo, provider, head } = site();
    const theirs = repo.commit({ 'README.md': '# Changed elsewhere\n' });
    const error = await refused(
      writeCommit(provider, {
        branch: 'main',
        head,
        changes,
        author,
        committer,
        message: 'Publish',
      }),
    );
    expect(error.kind).toBe('moved');
    expect(repo.head()).toBe(theirs);
    expect(repo.read('src/content/blog/second.md')).toBeUndefined();
  });

  it('is not begun where the branch was begun meanwhile', async () => {
    const { repo, provider } = site();
    const theirs = repo.commit({ 'public/theirs.jpg': 't' }, { branch: 'plainwrite/media' });
    const error = await refused(
      writeCommit(provider, {
        branch: 'plainwrite/media',
        head: null,
        changes: [{ path: 'public/mine.jpg', content: bytes('m') }],
        author,
        committer,
        message: 'Upload',
      }),
    );
    expect(error.kind).toBe('moved');
    expect(repo.head('plainwrite/media')).toBe(theirs);
  });

  it.each([
    [{ pullRequest: true }, 'pull request'],
    [{ signedCommits: true }, 'verified signatures'],
  ])('says a branch protected by %o is, in GitHub’s words, and leaves it', async (rule, words) => {
    const { repo, provider, head } = site();
    repo.protect('main', rule);
    const error = await refused(
      writeCommit(provider, {
        branch: 'main',
        head,
        changes,
        author,
        committer,
        message: 'Publish',
      }),
    );
    expect(error.kind).toBe('protected');
    expect(error.details.said).toContain(words);
    expect(repo.head()).toBe(head);
  });

  it.each(['blobs', 'trees', 'commits', 'refs'])(
    'leaves the branch as it was when GitHub fails at its %s',
    async (step) => {
      const { repo, provider, head } = site();
      github.failNext({
        method: step === 'refs' ? 'PATCH' : 'POST',
        path: new RegExp(step),
        status: 502,
      });
      const error = await refused(
        writeCommit(provider, {
          branch: 'main',
          head,
          changes,
          author,
          committer,
          message: 'Publish',
        }),
      );
      expect(error.kind).toBe('unavailable');
      expect(repo.head()).toBe(head);
    },
  );

  it.each([
    '.github/workflows/steal.yml',
    '.GitHub/x',
    'a/.git/config',
    '../outside',
    '/etc/passwd',
    'a//b',
    'a\\b',
    'a\nb',
    '',
  ])('refuses to write to %j, asking GitHub nothing', async (path) => {
    expect(isWritablePath(path)).toBe(false);
    const { repo, provider, head } = site();
    const asked = github.requests.length;
    await expect(
      writeCommit(provider, {
        branch: 'main',
        head,
        changes: [{ path, content: bytes('x') }],
        author,
        committer,
        message: 'Publish',
      }),
    ).rejects.toBeInstanceOf(ChangeSetError);
    expect(github.requests).toHaveLength(asked);
    expect(repo.head()).toBe(head);
  });

  it('writes where a name only looks like one that is refused', () => {
    for (const path of ['src/content/a.md', '.gitignore', 'docs/.github-notes.md', '.astro/x']) {
      expect(isWritablePath(path)).toBe(true);
    }
  });

  it('refuses no change, one path twice, and a removal from a branch not begun', async () => {
    const { provider, head } = site();
    const base = { branch: 'main', head, author, committer, message: 'Publish' };
    const twice: Change[] = [
      { path: 'a', content: bytes('1') },
      { path: 'a', remove: true },
    ];
    for (const request of [
      { ...base, changes: [] },
      { ...base, changes: twice },
      { ...base, head: null, changes: [{ path: 'a', remove: true as const }] },
    ]) {
      await expect(writeCommit(provider, request)).rejects.toBeInstanceOf(ChangeSetError);
    }
  });
});
