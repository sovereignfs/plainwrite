import { inspect } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HOST_REPORTS, type HostReport } from '../../testing/github/host-reports';
import type { FakeRepository } from '../../testing/github/repository';
import { FakeGitHub } from '../../testing/github/server';
import { ProviderError } from '../errors';
import type { Provider } from '../types';
import { type ClientMemory, LOW_REMAINING, newMemory, parseExpiry } from './client';
import { githubProvider, type GitHubOptions } from './index';

/** The provider against the fake GitHub: what it reads, what it asks, and what it says when it cannot. */
const OWNER = 'ghp_owner_secret_token';
const FINE = 'github_pat_fine_secret_token';

let github: FakeGitHub;
let repo: FakeRepository;
let memory: ClientMemory;
let made = 0;

beforeAll(async () => {
  github = await new FakeGitHub().start();
  github.addToken(OWNER, {
    user: { login: 'asha', id: 101, name: 'Asha' },
    kind: 'classic',
    scopes: ['repo'],
  });
  github.addToken(FINE, {
    user: { login: 'asha', id: 101 },
    kind: 'fine_grained',
    permissions: { contents: 'read' },
  });
});
afterAll(async () => github.close());

// A repository of its own for each test.
beforeEach(() => {
  memory = newMemory();
  github.setRemaining(OWNER, 5000);
  repo = github.createRepository({
    owner: 'asha',
    name: `site-${++made}`,
    files: {
      'plainwrite.json': '{}\n',
      'src/content.config.ts': 'export const collections = {};\n',
      'src/content/blog/first.md': '---\ntitle: First\n---\nHello\n',
      'src/content/blog/2026/second.md': '# Second\n',
      'src/content/notes/note.md': 'note\n',
      'public/images/a.svg': '<svg/>\n',
    },
  });
});

const provider = (options: Partial<GitHubOptions> = {}): Provider =>
  githubProvider({
    apiUrl: github.url,
    token: OWNER,
    repository: { owner: 'asha', name: repo.name },
    memory,
    ...options,
  });

const asked = () => github.requests.length;
const since = (from: number) => github.requests.slice(from);

async function failure(work: Promise<unknown>): Promise<ProviderError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof ProviderError) return error;
    throw error;
  }
  throw new Error('nothing failed');
}

describe('reading a repository', () => {
  it('says who a token is, of what kind, and what a repository is', async () => {
    await expect(provider().token()).resolves.toEqual({
      login: 'asha',
      id: 101,
      kind: 'classic',
      expiresAt: undefined,
    });
    await expect(provider({ token: FINE }).token()).resolves.toMatchObject({
      kind: 'fine_grained',
    });
    await expect(provider().repository()).resolves.toEqual({
      id: repo.id,
      owner: 'asha',
      name: repo.name,
      private: true,
      defaultBranch: 'main',
    });
  });

  it('writes a file’s bytes on no branch, where the token may write', async () => {
    const head = repo.head();
    const sha = await provider().createBlob(Buffer.from([0, 1, 255]));
    expect(Buffer.from(await provider().blob(sha))).toEqual(Buffer.from([0, 1, 255]));
    expect(repo.head()).toBe(head);
    const refused = failure(provider({ token: FINE }).createBlob(Buffer.from('x')));
    await expect(refused).resolves.toMatchObject({ kind: 'no-access' });
  });

  it('reads a branch’s head and the commit there', async () => {
    const head = await provider().head('main');
    expect(head).toBe(repo.head());
    await expect(provider().commit(head)).resolves.toMatchObject({
      sha: head,
      parents: [],
      message: 'Initial commit',
      author: { name: 'Someone', email: 'someone@example.com' },
    });
  });

  it('reads a branch whose name has a slash and marks of its own', async () => {
    repo.commit({ 'a.md': 'a' }, { branch: 'feature/new-look#2', message: 'On a branch' });
    await expect(provider().head('feature/new-look#2')).resolves.toBe(
      repo.head('feature/new-look#2'),
    );
  });

  it('lists the files of a commit, without folders, links or submodules', async () => {
    repo.link('src/content/blog/alias.md', 'first.md');
    const head = repo.submodule('themes/paper');
    const listing = await provider().tree(head, []);
    expect(listing.folders).toBeNull();
    expect(listing.files.map((file) => file.path).sort()).toEqual([
      'plainwrite.json',
      'public/images/a.svg',
      'src/content.config.ts',
      'src/content/blog/2026/second.md',
      'src/content/blog/first.md',
      'src/content/notes/note.md',
    ]);
    const first = listing.files.find((file) => file.path === 'src/content/blog/first.md');
    expect(first).toMatchObject({
      sha: repo.files().get(first?.path ?? '')?.sha,
      executable: false,
    });
  });

  it('reads a file’s bytes exactly, whatever they are', async () => {
    const bytes = Buffer.from([0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a, 0xff, 0x00, 0x62]);
    repo.commit({ 'raw.md': bytes });
    const sha = repo.files().get('raw.md')?.sha ?? '';
    expect(Buffer.from(await provider().blob(sha))).toEqual(bytes);
  });

  it('reads the folders asked of a tree too large to list at once, and each of them whole', async () => {
    github.truncateTreesOver(2);
    const head = repo.head() ?? '';
    const listing = await provider().tree(head, ['src/content/blog/', './public', 'not/there']);
    expect(listing.folders).toEqual(['not/there', 'public', 'src/content/blog']);
    expect(listing.files.map((file) => file.path)).toEqual([
      // The root's files and those on the way to each folder are listed too.
      'plainwrite.json',
      'public/images/a.svg',
      'src/content.config.ts',
      'src/content/blog/2026/second.md',
      'src/content/blog/first.md',
    ]);
    github.truncateTreesOver(1_000_000);
  });

  it.each(Object.entries(HOST_REPORTS) as [string, HostReport][])(
    'reads what %s reports on a commit, as recorded',
    async (_host, report) => {
      const head = repo.head() ?? '';
      repo.report(head, report);
      await expect(provider().statuses(head)).resolves.toEqual(
        (report.statuses ?? []).map((status) => ({
          context: status.context,
          state: status.state,
          url: status.target_url,
          description: status.description,
        })),
      );
      await expect(provider().checkRuns(head)).resolves.toEqual(
        (report.checkRuns ?? []).map((run) => ({
          name: run.name,
          status: run.status,
          conclusion: run.conclusion,
          url: run.html_url,
        })),
      );
      await expect(provider().deployments(head)).resolves.toEqual(
        (report.deployments ?? []).map((deployment) => ({
          environment: deployment.environment,
          state: deployment.statuses.at(-1)?.state,
          url: deployment.statuses.at(-1)?.environment_url,
          logUrl: undefined,
        })),
      );
    },
  );

  it('says which reports a token may not read, and reads the rest', async () => {
    const head = repo.head() ?? '';
    const fine = provider({ token: FINE });
    await expect(fine.statuses(head)).resolves.toBeNull();
    await expect(fine.checkRuns(head)).resolves.toBeNull();
    await expect(fine.deployments(head)).resolves.toBeNull();
    await expect(fine.head('main')).resolves.toBe(head);
  });
});

describe('when a token ends', () => {
  it.each([
    ['2027-01-31 09:00:00 UTC', Date.UTC(2027, 0, 31, 9)],
    ['2027-01-31 14:30:00 +0530', Date.UTC(2027, 0, 31, 9)],
    ['2027-01-31 04:00:00 -05:00', Date.UTC(2027, 0, 31, 9)],
    ['soon', undefined],
    ['2027-13-45 99:00:00 UTC', undefined],
  ])('reads %s', (header, at) => {
    expect(parseExpiry(header)).toBe(at);
  });

  it('is told from what GitHub says beside its answer', async () => {
    const ends = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
    ends.setUTCMilliseconds(0);
    github.addToken('ghp_ending', {
      user: { login: 'asha', id: 101 },
      kind: 'classic',
      scopes: ['repo'],
      expiresAt: ends,
    });
    await expect(provider({ token: 'ghp_ending' }).token()).resolves.toMatchObject({
      expiresAt: ends.getTime(),
    });
  });
});

describe('asking GitHub as little as it can', () => {
  it('asks again with the last answer’s ETag, which costs nothing of the limit', async () => {
    const first = await provider().head('main');
    const from = asked();
    await expect(provider().head('main')).resolves.toBe(first);
    expect(since(from)).toEqual([expect.objectContaining({ status: 304 })]);
    repo.commit({ 'new.md': 'new' });
    await expect(provider().head('main')).resolves.toBe(repo.head());
    expect(since(from).at(-1)?.status).toBe(200);
  });

  it('remembers only what can change, and no more of it than it has room for', async () => {
    const small = newMemory(4_000);
    const one = () => provider({ memory: small });
    const head = await one().head('main');
    const commit = await one().commit(head);
    const listing = await one().tree(head, []);
    await one().blob(listing.files[0]?.sha ?? '');
    expect(commit.sha).toBe(head);
    expect([...small.answers.keys()].map((key) => key.split(' ')[1])).toEqual([
      `/repos/asha/${repo.name}/git/ref/heads/main`,
    ]);
    for (let n = 0; n < 40; n++) {
      repo.commit({ [`b${n}.md`]: 'b' }, { branch: `b${n}` });
      await one().head(`b${n}`);
    }
    expect(small.held).toBeLessThanOrEqual(4_000);
    expect(small.held).toBe(
      [...small.answers.values()].reduce((sum, answer) => sum + answer.body.length, 0),
    );
    expect(small.answers.size).toBeLessThan(41);
  });

  it('keeps one token’s answers from another', async () => {
    await provider().head('main');
    const from = asked();
    await provider({ token: FINE }).head('main');
    expect(since(from)).toEqual([expect.objectContaining({ status: 200 })]);
  });

  it('stops asking when the token’s requests are spent, and says when to try again', async () => {
    github.setRemaining(OWNER, 1);
    await provider().head('main');
    const from = asked();
    const refused = await failure(provider().repository());
    expect(refused.kind).toBe('rate-limited');
    expect(refused.details.retryAt).toBeGreaterThan(Date.now());
    expect(asked()).toBe(from);
  });

  it('slows down when few requests are left', async () => {
    const slept: number[] = [];
    const slow = () =>
      provider({ sleep: (ms) => (slept.push(ms), Promise.resolve()) }).head('main');
    github.setRemaining(OWNER, LOW_REMAINING + 1);
    await slow();
    await slow();
    expect(slept).toEqual([]);
    repo.commit({ 'a.md': 'a' });
    await slow();
    repo.commit({ 'b.md': 'b' });
    await slow();
    expect(slept).toHaveLength(1);
  });
});

describe('when GitHub does not do as asked', () => {
  it('says no access for a token it does not know', async () => {
    const refused = await failure(provider({ token: 'ghp_revoked' }).head('main'));
    expect(refused).toMatchObject({ kind: 'no-access', details: { status: 401 } });
  });

  it('says no access for what a token may not do', async () => {
    github.failNext({ status: 403, message: 'Resource not accessible by personal access token' });
    await expect(failure(provider().repository())).resolves.toMatchObject({ kind: 'no-access' });
  });

  it('says not found for a repository, a branch or a commit that is not there', async () => {
    // One at a time: a call made before it is awaited could fail with nothing yet listening.
    for (const ask of [
      () => provider({ repository: { owner: 'asha', name: 'nothing' } }).repository(),
      () => provider().head('nothing'),
      () => provider().commit('0'.repeat(40)),
    ]) {
      await expect(failure(ask())).resolves.toMatchObject({ kind: 'not-found' });
    }
  });

  it('says not found for a repository with no commit', async () => {
    github.createRepository({ owner: 'asha', name: `empty-${made}` });
    const empty = provider({ repository: { owner: 'asha', name: `empty-${made}` } });
    await expect(failure(empty.head('main'))).resolves.toMatchObject({
      kind: 'not-found',
      details: { status: 409 },
    });
  });

  it('says protected for a branch that does not take the commit', async () => {
    github.failNext({ status: 422, message: 'Changes must be made through a pull request.' });
    await expect(failure(provider().repository())).resolves.toMatchObject({
      kind: 'protected',
      details: { said: 'Changes must be made through a pull request.' },
    });
  });

  it.each([
    [403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '2000000000' }, 2_000_000_000_000],
    [429, { 'retry-after': '60' }, 1_000_000 + 60_000],
    [403, { 'retry-after': '30' }, 1_000_000 + 30_000],
    [429, {}, 1_000_000 + 60_000],
  ])('says rate limited for a %i with %o', async (status, headers, retryAt) => {
    github.failNext({ status, headers, message: 'You have exceeded a secondary rate limit.' });
    const refused = await failure(provider({ now: () => 1_000_000 }).repository());
    expect(refused).toMatchObject({ kind: 'rate-limited', details: { retryAt } });
  });

  it('says unavailable for a server’s failure, an answer that is not one, and no answer', async () => {
    github.failNext({ status: 502 });
    await expect(failure(provider().repository())).resolves.toMatchObject({
      kind: 'unavailable',
      details: { status: 502 },
    });
    const gone = provider({ apiUrl: 'http://127.0.0.1:9' });
    await expect(failure(gone.repository())).resolves.toMatchObject({ kind: 'unavailable' });
    const silent = provider({
      timeoutMs: 20,
      fetch: (_input, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
        ),
    });
    await expect(failure(silent.repository())).resolves.toMatchObject({ kind: 'unavailable' });
  });

  it('never carries the token, in the provider or in what it throws', async () => {
    const one = provider();
    github.failNext({ status: 500 });
    const failed = await failure(one.repository());
    const thrown = await failure(provider({ apiUrl: 'http://127.0.0.1:9' }).repository());
    for (const value of [one, failed, thrown]) {
      expect(inspect(value, { depth: 10, showHidden: true })).not.toContain(OWNER);
      expect(JSON.stringify(value)).not.toContain(OWNER);
    }
    expect(inspect(memory, { depth: 10 })).not.toContain(OWNER);
  });
});

describe('names that go into a request’s address', () => {
  it.each([
    ['..', 'user'],
    ['asha', '..'],
    ['asha', '../../user'],
    ['asha', 'a/b'],
    ['asha', 'a?b'],
    ['as ha', 'site'],
  ])('refuses the repository %s/%s without asking', (owner, name) => {
    const from = asked();
    expect(() => provider({ repository: { owner, name } })).toThrow(ProviderError);
    expect(asked()).toBe(from);
  });

  it('refuses a branch, a commit or a folder that is not one, without asking', async () => {
    const from = asked();
    for (const ask of [
      () => provider().head('../../user'),
      () => provider().head('a b'),
      () => provider().head('a/.b'),
      () => provider().head(''),
      () => provider().commit('main'),
      () => provider().blob('../../user'),
      () => provider().statuses('x'.repeat(40)),
      () => provider().tree(repo.head() ?? '', ['../up']),
    ]) {
      await expect(failure(ask())).resolves.toMatchObject({ kind: 'not-found' });
    }
    expect(asked()).toBe(from);
  });
});

describe('asking for no folder of a tree too large to list at once', () => {
  it('lists the root’s files all the same', async () => {
    github.truncateTreesOver(2);
    const listing = await provider().tree(repo.head() ?? '', []);
    expect(listing.folders).toEqual([]);
    expect(listing.files.map((file) => file.path)).toEqual(['plainwrite.json']);
    github.truncateTreesOver(1_000_000);
  });
});
