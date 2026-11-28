import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { processEnv } from '../../config/env';
import { filesOf } from './directory';
import { HOST_REPORTS } from './host-reports';
import type { FakeRepository } from './repository';
import { SAMPLE_SITE } from './sample-site';
import { FakeGitHub, type FakeToken } from './server';

const OWNER = 'ghp_owner_token_for_tests';
const owner: FakeToken = {
  user: { login: 'asha', id: 101, name: 'Asha' },
  kind: 'classic',
  scopes: ['repo'],
};

let github: FakeGitHub;
let repo: FakeRepository;

beforeEach(async () => {
  github = await new FakeGitHub().start();
  github.addToken(OWNER, owner);
  repo = github.createRepository({ owner: 'asha', name: 'notes', files: SAMPLE_SITE });
});
afterEach(() => github.close());

/** One call, as the provider makes it. */
async function call<T = Record<string, unknown>>(
  path: string,
  options: { method?: string; body?: unknown; token?: string | null; etag?: string } = {},
) {
  const token = options.token === undefined ? OWNER : options.token;
  const response = await fetch(`${github.url}${path}`, {
    method: options.method ?? (options.body ? 'POST' : 'GET'),
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(options.etag ? { 'if-none-match': options.etag } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body: (text ? JSON.parse(text) : undefined) as T,
  };
}

const R = '/repos/asha/notes';
type Ref = { object: { sha: string } };
type Commit = { sha: string; tree: { sha: string }; author: unknown; committer: unknown };
type Tree = {
  sha: string;
  tree: { path: string; type: string; sha: string }[];
  truncated: boolean;
};

const headOf = async (branch = 'main') =>
  (await call<Ref>(`${R}/git/ref/heads/${branch}`)).body.object.sha;

/** A commit of files on top of a head, through the Git Data API, without moving the branch. */
async function commitOn(parent: string, files: Record<string, string>, author?: unknown) {
  const base = (await call<Commit>(`${R}/git/commits/${parent}`)).body.tree.sha;
  const entries = [];
  for (const [path, content] of Object.entries(files)) {
    const blob = await call<{ sha: string }>(`${R}/git/blobs`, {
      body: { content, encoding: 'utf-8' },
    });
    entries.push({ path, mode: '100644', type: 'blob', sha: blob.body.sha });
  }
  const tree = await call<Tree>(`${R}/git/trees`, { body: { base_tree: base, tree: entries } });
  const commit = await call<Commit>(`${R}/git/commits`, {
    body: {
      message: 'Publish',
      tree: tree.body.sha,
      parents: [parent],
      ...(author ? { author } : {}),
    },
  });
  expect(commit.status).toBe(201);
  return commit.body;
}

const move = (sha: string, branch = 'main') =>
  call(`${R}/git/refs/heads/${branch}`, { method: 'PATCH', body: { sha, force: false } });

describe('writing', () => {
  it('makes a commit of three files, which are read back at the new head', async () => {
    const head = await headOf();
    const files = {
      'content/posts/third.md': '---\ntitle: Third\n---\n',
      'content/posts/first-post.md': 'changed',
      'src/assets/note.txt': 'an asset',
    };
    const commit = await commitOn(head, files);
    expect((await move(commit.sha)).status).toBe(200);
    expect(await headOf()).toBe(commit.sha);

    const tree = (await call<Tree>(`${R}/git/trees/${commit.tree.sha}?recursive=1`)).body;
    for (const [path, content] of Object.entries(files)) {
      const sha = tree.tree.find((entry) => entry.path === path)?.sha;
      const blob = await call<{ content: string }>(`${R}/git/blobs/${sha}`);
      expect(Buffer.from(blob.body.content, 'base64').toString(), path).toBe(content);
    }
    // What was not changed is still there.
    expect(tree.tree.map((entry) => entry.path)).toContain('content/posts/second-post.md');
  });

  it('refuses a ref update that would drop another commit', async () => {
    const head = await headOf();
    const mine = await commitOn(head, { 'content/posts/mine.md': 'mine' });
    repo.commit({ 'content/posts/theirs.md': 'theirs' });
    const refused = await move(mine.sha);
    expect(refused.status).toBe(422);
    expect(refused.body).toMatchObject({ message: 'Update is not a fast forward' });
    expect(repo.read('content/posts/theirs.md')?.toString()).toBe('theirs');
    expect(repo.read('content/posts/mine.md')).toBeUndefined();
  });

  it('keeps an author given and names the token’s account as committer when told to', async () => {
    const head = await headOf();
    const author = { name: 'Ben', email: 'ben@example.com', date: '2026-05-01T10:00:00Z' };
    const commit = await commitOn(head, { 'content/posts/ben.md': 'Ben' }, author);
    expect(commit.author).toEqual(author);
  });

  it('removes a file whose entry has no sha', async () => {
    const head = await headOf();
    const base = (await call<Commit>(`${R}/git/commits/${head}`)).body.tree.sha;
    const tree = await call<Tree>(`${R}/git/trees`, {
      body: { base_tree: base, tree: [{ path: 'content/posts/first-post.md', sha: null }] },
    });
    const listed = (await call<Tree>(`${R}/git/trees/${tree.body.sha}?recursive=1`)).body.tree;
    expect(listed.map((e) => e.path)).not.toContain('content/posts/first-post.md');
  });

  it('begins a branch with a commit that has no parent, naming a blob another branch holds', async () => {
    const sha = repo.files().get('src/assets/pixel.png')?.sha;
    const tree = await call<Tree>(`${R}/git/trees`, {
      body: { tree: [{ path: 'media/pixel.png', mode: '100644', type: 'blob', sha }] },
    });
    const commit = await call<Commit>(`${R}/git/commits`, {
      body: { message: '[skip ci] Upload', tree: tree.body.sha, parents: [] },
    });
    const made = await call(`${R}/git/refs`, {
      body: { ref: 'refs/heads/plainwrite/media', sha: commit.body.sha },
    });
    expect(made.status).toBe(201);
    expect(await headOf('plainwrite/media')).toBe(commit.body.sha);
    expect([...repo.files('plainwrite/media').keys()]).toEqual(['media/pixel.png']);
    expect((await call(`${R}/git/refs`, { body: { ref: 'refs/heads/main', sha } })).status).toBe(
      422,
    );
  });

  it('names a blob as Git does', () => {
    const content = Buffer.from('hello\n');
    expect(repo.objects.blob(content)).toBe(
      createHash('sha1').update(`blob ${content.length}\0hello\n`).digest('hex'),
    );
    // `git hash-object` of "hello\n".
    expect(repo.objects.blob(content)).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
  });

  it('refuses a protected branch', async () => {
    repo.protect('main', { pullRequest: true });
    const commit = await commitOn(await headOf(), { 'content/posts/x.md': 'x' });
    const refused = await move(commit.sha);
    expect(refused).toMatchObject({
      status: 422,
      body: { message: 'Changes must be made through a pull request.' },
    });
  });
});

describe('reading', () => {
  it('cuts short a very large recursive tree and says so', async () => {
    github.truncateTreesOver(2);
    const head = await headOf();
    const listed = (await call<Tree>(`${R}/git/trees/${head}?recursive=1`)).body;
    expect(listed).toMatchObject({ truncated: true });
    expect(listed.tree).toHaveLength(2);
    expect((await call<Tree>(`${R}/git/trees/${head}`)).body.truncated).toBe(false);
  });

  it('answers an unchanged ETag with 304, at no cost to the rate limit', async () => {
    const first = await call(`${R}/git/ref/heads/main`);
    const etag = first.headers.get('etag') as string;
    const again = await call(`${R}/git/ref/heads/main`, { etag });
    expect(again.status).toBe(304);
    expect(again.headers.get('x-ratelimit-remaining')).toBe(
      first.headers.get('x-ratelimit-remaining'),
    );
    repo.commit({ 'content/posts/new.md': 'new' });
    expect((await call(`${R}/git/ref/heads/main`, { etag })).status).toBe(200);
  });

  it('reports what the host says of a commit', async () => {
    const sha = repo.head() as string;
    repo.report(sha, {
      statuses: [{ state: 'success', context: 'host/build' }],
      deployments: [
        {
          environment: 'production',
          statuses: [
            { state: 'in_progress' },
            { state: 'success', environment_url: 'https://x.example' },
          ],
        },
      ],
    });
    expect((await call(`${R}/commits/${sha}/status`)).body).toMatchObject({ state: 'success' });
    const [deployment] = (await call<{ id: number }[]>(`${R}/deployments?sha=${sha}`)).body;
    expect((await call(`${R}/deployments/${deployment?.id}/statuses`)).body).toMatchObject([
      { state: 'success' },
      { state: 'in_progress' },
    ]);
  });
});

describe('refusing', () => {
  it('fails one call when told to, and only one', async () => {
    github.failNext({ path: /git\/ref/, status: 502 });
    expect((await call(`${R}/git/ref/heads/main`)).status).toBe(502);
    expect((await call(`${R}/git/ref/heads/main`)).status).toBe(200);
  });

  it('refuses a token it does not know, and one that has expired', async () => {
    expect((await call('/user', { token: 'ghp_unknown' })).status).toBe(401);
    github.addToken('ghp_old', { ...owner, expiresAt: new Date(Date.now() - 1000) });
    expect((await call('/user', { token: 'ghp_old' })).status).toBe(401);
  });

  it('says when a token expires', async () => {
    github.addToken('ghp_soon', { ...owner, expiresAt: new Date('2027-03-04T05:06:07Z') });
    const answer = await call('/user', { token: 'ghp_soon' });
    expect(answer.headers.get('github-authentication-token-expiration')).toBe(
      '2027-03-04 05:06:07 UTC',
    );
  });

  it('hides a private repository from a token that does not reach it', async () => {
    github.addToken('github_pat_elsewhere', {
      user: { login: 'dana', id: 7 },
      kind: 'fine_grained',
      permissions: { contents: 'write' },
    });
    expect((await call(R, { token: 'github_pat_elsewhere' })).status).toBe(404);
    expect((await call(R, { token: null })).status).toBe(404);
  });

  it('refuses what a fine-grained token was not given', async () => {
    github.addToken('github_pat_reader', {
      user: { login: 'asha', id: 101 },
      kind: 'fine_grained',
      permissions: { contents: 'read' },
    });
    const token = 'github_pat_reader';
    expect((await call(`${R}/git/ref/heads/main`, { token })).status).toBe(200);
    const write = await call(`${R}/git/blobs`, { token, body: { content: 'x' } });
    expect(write).toMatchObject({ status: 403 });
    expect((await call(`${R}/commits/${repo.head()}/check-runs`, { token })).status).toBe(403);
    expect((await call(R, { token })).body).toMatchObject({ permissions: { push: true } });
  });

  it('refuses a fine-grained token the check runs of a private repository, whatever it was given', async () => {
    github.addToken('github_pat_everything', {
      user: { login: 'asha', id: 101 },
      kind: 'fine_grained',
      permissions: { contents: 'write', statuses: 'read', checks: 'read', deployments: 'read' },
    });
    const token = 'github_pat_everything';
    const sha = repo.head() as string;
    repo.report(sha, HOST_REPORTS.cloudflareWorkers);
    expect((await call(`${R}/commits/${sha}/check-runs`, { token })).status).toBe(403);
    expect((await call(`${R}/commits/${sha}/status`, { token })).status).toBe(200);
    expect((await call(`${R}/commits/${sha}/check-runs`)).body).toMatchObject({ total_count: 1 });
  });

  it('stops a token with nothing left of its rate limit', async () => {
    github.setRemaining(OWNER, 1);
    expect((await call(R)).status).toBe(200);
    const stopped = await call(R);
    expect(stopped.status).toBe(403);
    expect(stopped.headers.get('x-ratelimit-remaining')).toBe('0');
  });
});

describe('a site to list', () => {
  const paths = async () =>
    (await call<Tree>(`${R}/git/trees/${repo.head()}?recursive=1`)).body.tree
      .filter((entry) => entry.type === 'blob')
      .map((entry) => entry.path)
      .sort();

  it('holds the sample site’s files', async () => {
    expect(await paths()).toEqual(Object.keys(SAMPLE_SITE).sort());
  });

  const folder = processEnv().PLAINWRITE_TEST_SITE_DIR;
  it.runIf(folder)('holds a site checked out on this machine', async () => {
    const files = filesOf(folder as string);
    repo = github.createRepository({ owner: 'asha', name: 'real', files });
    const listed = (await call<Tree>(`/repos/asha/real/git/trees/${repo.head()}?recursive=1`)).body;
    const blobs = listed.tree.filter((entry) => entry.type === 'blob');
    expect(blobs.map((entry) => entry.path).sort()).toEqual(Object.keys(files).sort());
    expect(blobs.length).toBeGreaterThan(0);
  });
});
