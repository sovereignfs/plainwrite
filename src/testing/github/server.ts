import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { FOLDER, type FileEntry, type GitObject, type Identity } from './objects.ts';
import { FakeRepository, type RepositoryOptions } from './repository.ts';

/**
 * A GitHub for tests (DESIGN.md §10.1, §11.1): an HTTP server holding repositories in memory that answers the calls Plainwrite's provider
 * makes, so that every task is tested without the network. Its answers follow GitHub's documentation of the REST API; where the spike
 * (research 0001) finds GitHub to differ, the fake is corrected to what was recorded. Nothing here is shipped: only tests start it.
 */
export type PermissionName = 'metadata' | 'contents' | 'statuses' | 'checks' | 'deployments';

export interface FakeUser {
  readonly login: string;
  readonly id: number;
  readonly name?: string;
}

export interface FakeToken {
  readonly user: FakeUser;
  readonly kind: 'classic' | 'fine_grained';
  /** A classic token's scopes: `repo` reaches everything, `public_repo` public repositories. */
  readonly scopes?: readonly string[];
  /** A fine-grained token's repository permissions; `metadata` is always read. */
  readonly permissions?: Partial<Record<PermissionName, 'read' | 'write'>>;
  /** The repositories it reaches, as `owner/name`; every one the user can, when not given. */
  readonly repositories?: readonly string[];
  readonly expiresAt?: Date;
}

/** A failure planted for a call to come: the first request that matches is answered with it, once. */
export interface PlantedFailure {
  readonly method?: string;
  readonly path?: RegExp;
  readonly status: number;
  readonly message?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface Seen {
  readonly method: string;
  readonly path: string;
  readonly status: number;
}

const SUBMODULE = '160000';
const RATE_LIMIT = 5000;
const NOT_FOUND = 'Not Found';
const NOT_ALLOWED = 'Resource not accessible by personal access token';

class Refusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Body = Record<string, unknown>;

interface Call {
  readonly repo: FakeRepository;
  readonly token: FakeToken | undefined;
  readonly params: readonly string[];
  readonly query: URLSearchParams;
  readonly body: Body;
}

interface Route {
  readonly method: 'GET' | 'POST' | 'PATCH';
  /** Matched against what follows `/repos/{owner}/{name}`. */
  readonly path: RegExp;
  readonly needs: [PermissionName, 'read' | 'write'];
  readonly answer: (call: Call) => { status?: number; body: unknown };
}

const string = (value: unknown, what: string): string => {
  if (typeof value !== 'string' || value === '') throw new Refusal(422, `Invalid request: ${what}`);
  return value;
};

function object<T extends GitObject['type']>(
  repo: FakeRepository,
  sha: string,
  type: T,
  status = 404,
): Extract<GitObject, { type: T }> {
  const found = repo.objects.get(sha);
  if (found?.type !== type) {
    throw new Refusal(status, status === 404 ? NOT_FOUND : `${type} ${sha} does not exist`);
  }
  return found as Extract<GitObject, { type: T }>;
}

const commitBody = (sha: string, commit: Extract<GitObject, { type: 'commit' }>) => ({
  sha,
  tree: { sha: commit.tree },
  parents: commit.parents.map((parent) => ({ sha: parent })),
  author: commit.author,
  committer: commit.committer,
  message: commit.message,
  verification: { verified: false, reason: 'unsigned' },
});

const refBody = (branch: string, sha: string) => ({
  ref: `refs/heads/${branch}`,
  object: { type: 'commit', sha },
});

function identity(value: unknown, fallback: Identity): Identity {
  if (value === undefined) return fallback;
  const given = value as Partial<Identity>;
  return {
    name: string(given.name, 'a name'),
    email: string(given.email, 'an email'),
    date: given.date ?? fallback.date,
  };
}

/** A tree as GitHub lists it: folders as entries of their own, and, `recursive`, everything under them. */
function listTree(repo: FakeRepository, tree: string, recursive: boolean, prefix = ''): Body[] {
  return object(repo, tree, 'tree').entries.flatMap((entry) => {
    const path = `${prefix}${entry.name}`;
    if (entry.mode === FOLDER) {
      const folder = { path, mode: entry.mode, type: 'tree', sha: entry.sha };
      return recursive ? [folder, ...listTree(repo, entry.sha, true, `${path}/`)] : [folder];
    }
    // A submodule is a commit of another repository, which this one does not hold.
    if (entry.mode === SUBMODULE)
      return [{ path, mode: entry.mode, type: 'commit', sha: entry.sha }];
    const size = object(repo, entry.sha, 'blob').content.length;
    return [{ path, mode: entry.mode, type: 'blob', sha: entry.sha, size }];
  });
}

export class FakeGitHub {
  private readonly tokens = new Map<string, FakeToken>();
  private readonly repositories = new Map<string, FakeRepository>();
  private readonly remaining = new Map<string, number>();
  private failures: PlantedFailure[] = [];
  private server: Server | undefined;
  private truncateOver: number | undefined;
  /**
   * Repositories a test of the running server may ask for, by a template's name: `POST /__fake/repositories` with `{ template, name }`.
   * Not part of GitHub.
   */
  readonly templates = new Map<string, Omit<RepositoryOptions, 'name'>>();
  /** Every request answered, in order, for a test that counts calls. */
  readonly requests: Seen[] = [];
  url = '';

  addToken(secret: string, token: FakeToken): void {
    this.tokens.set(secret, token);
  }

  /** A repository by its full name, as a test that begins from one already made (the seed) asks for it. */
  repository(fullName: string): FakeRepository | undefined {
    return this.repositories.get(fullName.toLowerCase());
  }

  createRepository(options: RepositoryOptions): FakeRepository {
    const repo = new FakeRepository(this.repositories.size + 1, options);
    this.repositories.set(repo.fullName.toLowerCase(), repo);
    return repo;
  }

  failNext(failure: PlantedFailure): void {
    this.failures.push(failure);
  }

  /** What is left of a token's rate limit; at 0 it is refused as GitHub refuses it. */
  setRemaining(secret: string, remaining: number): void {
    this.remaining.set(secret, remaining);
  }

  /** A recursive tree of more entries than this is cut short and says so, as GitHub does with a very large one. */
  truncateTreesOver(entries: number): void {
    this.truncateOver = entries;
  }

  async start(port = 0): Promise<this> {
    this.server = createServer((request, response) => {
      void this.handle(request, response);
    });
    await new Promise<void>((resolve) => this.server?.listen(port, '127.0.0.1', resolve));
    const address = this.server.address() as AddressInfo;
    this.url = `http://127.0.0.1:${address.port}`;
    return this;
  }

  async close(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise<void>((resolve) =>
      this.server ? this.server.close(() => resolve()) : resolve(),
    );
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://fake');
    const method = request.method ?? 'GET';
    const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      this.requests.push({ method, path: url.pathname, status });
      response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers });
      response.end(body === undefined ? undefined : JSON.stringify(body));
    };
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const text = Buffer.concat(chunks).toString('utf8');

      // For whatever waits for the server to be up; not part of GitHub.
      if (url.pathname === '/__fake/health') {
        send(200, { status: 'ok' });
        return;
      }
      if (method === 'POST' && url.pathname === '/__fake/repositories') {
        const { template, name } = JSON.parse(text) as { template: string; name: string };
        const options = this.templates.get(template);
        if (!options || this.repositories.has(`${options.owner}/${name}`.toLowerCase())) {
          send(422, { message: 'no such template, or the name is taken' });
          return;
        }
        this.createRepository({ ...options, name });
        send(201, { name });
        return;
      }

      // Someone pushing to a repository from elsewhere, for a test of the running server: `POST /__fake/commit` with `{ repository, changes }`,
      // each change a path and its new text, or null to delete it. Not part of GitHub.
      if (method === 'POST' && url.pathname === '/__fake/commit') {
        const { repository, changes, branch } = JSON.parse(text) as {
          repository: string;
          changes: Record<string, string | null>;
          branch?: string;
        };
        const repo = this.repositories.get(repository.toLowerCase());
        if (!repo) {
          send(404, { message: 'no such repository' });
          return;
        }
        send(201, { commit: repo.commit(changes, branch === undefined ? {} : { branch }) });
        return;
      }

      const planted = this.failures.findIndex(
        (f) => (!f.method || f.method === method) && (!f.path || f.path.test(url.pathname)),
      );
      if (planted !== -1) {
        const [failure] = this.failures.splice(planted, 1) as [PlantedFailure];
        send(failure.status, { message: failure.message ?? 'Server Error' }, failure.headers);
        return;
      }

      if (!request.headers['user-agent']) {
        send(403, {
          message:
            'Request forbidden by administrative rules. Please make sure your request has a User-Agent header.',
        });
        return;
      }

      const secret = /^(?:Bearer|token) (.+)$/i.exec(request.headers.authorization ?? '')?.[1];
      const token = secret === undefined ? undefined : this.tokens.get(secret);
      if (secret !== undefined && (!token || (token.expiresAt && token.expiresAt < new Date()))) {
        send(401, { message: 'Bad credentials' });
        return;
      }

      const left = secret === undefined ? 60 : (this.remaining.get(secret) ?? RATE_LIMIT);
      const rate = (remaining: number) => ({
        'x-ratelimit-limit': String(RATE_LIMIT),
        'x-ratelimit-remaining': String(remaining),
        'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600),
        'x-ratelimit-resource': 'core',
        ...(token?.expiresAt
          ? {
              'github-authentication-token-expiration': `${token.expiresAt.toISOString().slice(0, 19).replace('T', ' ')} UTC`,
            }
          : {}),
        ...(token?.kind === 'classic' ? { 'x-oauth-scopes': (token.scopes ?? []).join(', ') } : {}),
      });
      if (left <= 0) {
        send(403, { message: 'API rate limit exceeded' }, rate(0));
        return;
      }

      const answer = this.answer(method, url, token, text ? (JSON.parse(text) as Body) : {});
      const payload = JSON.stringify(answer.body);
      const etag = `W/"${createHash('sha1').update(payload).digest('hex')}"`;
      // An unchanged answer asked for with its ETag costs nothing of the rate limit.
      if (method === 'GET' && request.headers['if-none-match'] === etag) {
        send(304, undefined, { etag, ...rate(left) });
        return;
      }
      if (secret !== undefined) this.remaining.set(secret, left - 1);
      send(answer.status ?? 200, answer.body, {
        ...rate(left - 1),
        ...(method === 'GET' ? { etag } : {}),
      });
    } catch (error) {
      if (error instanceof Refusal) send(error.status, { message: error.message });
      else send(500, { message: error instanceof Error ? error.message : 'Server Error' });
    }
  }

  private answer(method: string, url: URL, token: FakeToken | undefined, body: Body) {
    if (method === 'GET' && url.pathname === '/user') {
      if (!token) throw new Refusal(401, 'Requires authentication');
      const { login, id, name } = token.user;
      return { status: 200, body: { login, id, name: name ?? null } };
    }
    const match = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(url.pathname);
    if (!match) throw new Refusal(404, NOT_FOUND);
    const [, owner, name, rest = ''] = match as unknown as [string, string, string, string?];
    const repo = this.repositories.get(`${owner}/${name}`.toLowerCase());
    const route = ROUTES.find((r) => r.method === method && r.path.test(rest));
    if (!repo || !route || !this.reaches(token, repo)) throw new Refusal(404, NOT_FOUND);
    const [permission, level] = route.needs;
    if (!this.allows(token, repo, permission, level)) {
      throw new Refusal(token ? 403 : 404, token ? NOT_ALLOWED : NOT_FOUND);
    }
    const params = (route.path.exec(rest) ?? []).slice(1).map((p) => decodeURIComponent(p ?? ''));
    const answered = route.answer({ repo, token, params, query: url.searchParams, body });
    if (route.path.source.includes('git\\/trees\\/')) this.truncate(answered.body, url);
    if (rest === '') Object.assign(answered.body as Body, { permissions: this.can(token, repo) });
    return answered;
  }

  private truncate(body: unknown, url: URL): void {
    const listing = body as { tree?: unknown[]; truncated?: boolean };
    const limit = this.truncateOver;
    if (limit === undefined || !url.searchParams.has('recursive') || !listing.tree) return;
    if (listing.tree.length > limit) {
      listing.tree = listing.tree.slice(0, limit);
      listing.truncated = true;
    }
  }

  /** Whether the repository is there for this token at all: a private one a token does not reach is not found. */
  private reaches(token: FakeToken | undefined, repo: FakeRepository): boolean {
    if (!repo.private) return true;
    if (!token) return false;
    if (token.repositories && !token.repositories.includes(repo.fullName)) return false;
    return repo.pushers.has(token.user.login);
  }

  private allows(
    token: FakeToken | undefined,
    repo: FakeRepository,
    permission: PermissionName,
    level: 'read' | 'write',
  ): boolean {
    const publicRead = !repo.private && level === 'read' && permission !== 'deployments';
    if (!token) return publicRead;
    // A fine-grained token cannot call the Checks API at all (research 0001 §3.2).
    if (permission === 'checks' && token.kind === 'fine_grained') return publicRead;
    if (level === 'write' && !repo.pushers.has(token.user.login)) return false;
    if (token.repositories && !token.repositories.includes(repo.fullName)) return publicRead;
    if (token.kind === 'classic') {
      const scopes = token.scopes ?? [];
      return (
        scopes.includes('repo') || (!repo.private && scopes.includes('public_repo')) || publicRead
      );
    }
    const granted = permission === 'metadata' ? 'read' : token.permissions?.[permission];
    return granted === 'write' || (granted === 'read' && level === 'read') || publicRead;
  }

  private can(token: FakeToken | undefined, repo: FakeRepository) {
    const push = token !== undefined && repo.pushers.has(token.user.login);
    return { pull: true, push, admin: token?.user.login === repo.owner };
  }
}

const ROUTES: readonly Route[] = [
  {
    method: 'GET',
    path: /^$/,
    needs: ['metadata', 'read'],
    answer: ({ repo }) => ({
      body: {
        id: repo.id,
        name: repo.name,
        full_name: repo.fullName,
        owner: { login: repo.owner },
        private: repo.private,
        default_branch: repo.defaultBranch,
      },
    }),
  },
  {
    method: 'GET',
    path: /^\/git\/ref\/heads\/(.+)$/,
    needs: ['contents', 'read'],
    answer: ({ repo, params: [branch = ''] }) => {
      if (repo.refs.size === 0) throw new Refusal(409, 'Git Repository is empty.');
      const sha = repo.refs.get(branch);
      if (sha === undefined) throw new Refusal(404, NOT_FOUND);
      return { body: refBody(branch, sha) };
    },
  },
  {
    method: 'GET',
    path: /^\/git\/commits\/([0-9a-f]{40})$/,
    needs: ['contents', 'read'],
    answer: ({ repo, params: [sha = ''] }) => ({
      body: commitBody(sha, object(repo, sha, 'commit')),
    }),
  },
  {
    method: 'GET',
    path: /^\/git\/trees\/([0-9a-f]{40})$/,
    needs: ['contents', 'read'],
    answer: ({ repo, params: [sha = ''], query }) => {
      // A commit's SHA names its tree, as it does on GitHub.
      const found = repo.objects.get(sha);
      const tree = found?.type === 'commit' ? found.tree : sha;
      return {
        body: { sha: tree, tree: listTree(repo, tree, query.has('recursive')), truncated: false },
      };
    },
  },
  {
    method: 'GET',
    path: /^\/git\/blobs\/([0-9a-f]{40})$/,
    needs: ['contents', 'read'],
    answer: ({ repo, params: [sha = ''] }) => {
      const { content } = object(repo, sha, 'blob');
      return {
        body: {
          sha,
          size: content.length,
          encoding: 'base64',
          content: content.toString('base64'),
        },
      };
    },
  },
  {
    method: 'POST',
    path: /^\/git\/blobs$/,
    needs: ['contents', 'write'],
    answer: ({ repo, body }) => {
      if (typeof body.content !== 'string') throw new Refusal(422, 'Invalid request: content');
      const encoding = body.encoding === 'base64' ? 'base64' : 'utf8';
      return { status: 201, body: { sha: repo.objects.blob(Buffer.from(body.content, encoding)) } };
    },
  },
  {
    method: 'POST',
    path: /^\/git\/trees$/,
    needs: ['contents', 'write'],
    answer: ({ repo, body }) => {
      let files = new Map<string, FileEntry>();
      if (typeof body.base_tree === 'string') {
        object(repo, body.base_tree, 'tree', 422);
        files = repo.objects.files(body.base_tree);
      }
      if (!Array.isArray(body.tree)) throw new Refusal(422, 'Invalid request: tree');
      for (const entry of body.tree as Body[]) {
        const path = string(entry.path, 'a path');
        if (entry.sha === null) {
          // Removing a path removes whatever is under it.
          let removed = files.delete(path);
          for (const key of [...files.keys()]) {
            if (key.startsWith(`${path}/`)) removed = files.delete(key);
          }
          if (!removed) throw new Refusal(422, 'GitRPC::BadObjectState');
          continue;
        }
        const mode = typeof entry.mode === 'string' ? entry.mode : '100644';
        if (typeof entry.content === 'string') {
          files.set(path, { mode, sha: repo.objects.blob(Buffer.from(entry.content)) });
          continue;
        }
        const sha = string(entry.sha, 'a sha');
        object(repo, sha, 'blob', 422);
        files.set(path, { mode, sha });
      }
      const sha = repo.objects.tree(files);
      return { status: 201, body: { sha, tree: listTree(repo, sha, false), truncated: false } };
    },
  },
  {
    method: 'POST',
    path: /^\/git\/commits$/,
    needs: ['contents', 'write'],
    answer: ({ repo, token, body }) => {
      const tree = string(body.tree, 'a tree');
      object(repo, tree, 'tree', 422);
      const parents = Array.isArray(body.parents) ? (body.parents as string[]) : [];
      for (const parent of parents) object(repo, parent, 'commit', 422);
      const { user } = token as FakeToken;
      // With none given, GitHub names the account the token belongs to.
      const self: Identity = {
        name: user.name ?? user.login,
        email: `${user.id}+${user.login}@users.noreply.github.com`,
        date: repo.now(),
      };
      const author = identity(body.author, self);
      const sha = repo.objects.put({
        type: 'commit',
        tree,
        parents,
        author,
        committer: identity(body.committer, body.author === undefined ? self : author),
        message: string(body.message, 'a message'),
      });
      return { status: 201, body: commitBody(sha, object(repo, sha, 'commit')) };
    },
  },
  {
    method: 'POST',
    path: /^\/git\/refs$/,
    needs: ['contents', 'write'],
    answer: ({ repo, body }) => {
      const branch = /^refs\/heads\/(.+)$/.exec(string(body.ref, 'a ref'))?.[1];
      if (!branch) throw new Refusal(422, 'Reference name must start with refs/heads/');
      if (repo.refs.has(branch)) throw new Refusal(422, 'Reference already exists');
      const sha = string(body.sha, 'a sha');
      object(repo, sha, 'commit', 422);
      repo.refs.set(branch, sha);
      return { status: 201, body: refBody(branch, sha) };
    },
  },
  {
    method: 'PATCH',
    path: /^\/git\/refs\/heads\/(.+)$/,
    needs: ['contents', 'write'],
    answer: ({ repo, params: [branch = ''], body }) => {
      const current = repo.refs.get(branch);
      if (current === undefined) throw new Refusal(422, 'Reference does not exist');
      const sha = string(body.sha, 'a sha');
      object(repo, sha, 'commit', 422);
      const protection = repo.protections.get(branch);
      if (protection?.pullRequest) {
        throw new Refusal(422, 'Changes must be made through a pull request.');
      }
      if (protection?.signedCommits) {
        throw new Refusal(422, 'Commits must have verified signatures.');
      }
      if (body.force !== true && !repo.objects.isAncestor(current, sha)) {
        throw new Refusal(422, 'Update is not a fast forward');
      }
      repo.refs.set(branch, sha);
      return { body: refBody(branch, sha) };
    },
  },
  {
    method: 'GET',
    path: /^\/commits\/([0-9a-f]{40})\/status$/,
    needs: ['statuses', 'read'],
    answer: ({ repo, params: [sha = ''] }) => {
      const statuses = repo.statuses.get(sha) ?? [];
      const failed = statuses.some((s) => s.state === 'failure' || s.state === 'error');
      const waiting = statuses.length === 0 || statuses.some((s) => s.state === 'pending');
      const state = failed ? 'failure' : waiting ? 'pending' : 'success';
      return { body: { sha, state, statuses, total_count: statuses.length } };
    },
  },
  {
    method: 'GET',
    path: /^\/commits\/([0-9a-f]{40})\/check-runs$/,
    needs: ['checks', 'read'],
    answer: ({ repo, params: [sha = ''] }) => {
      const runs = repo.checkRuns.get(sha) ?? [];
      return { body: { total_count: runs.length, check_runs: runs } };
    },
  },
  {
    method: 'GET',
    path: /^\/deployments$/,
    needs: ['deployments', 'read'],
    answer: ({ repo, query }) => {
      const sha = query.get('sha');
      return {
        body: repo.deployments
          .filter((d) => sha === null || d.sha === sha)
          .map(({ id, sha: of, environment }) => ({ id, sha: of, environment })),
      };
    },
  },
  {
    method: 'GET',
    path: /^\/deployments\/(\d+)\/statuses$/,
    needs: ['deployments', 'read'],
    answer: ({ repo, params: [id = ''] }) => {
      const deployment = repo.deployments.find((d) => d.id === Number(id));
      if (!deployment) throw new Refusal(404, NOT_FOUND);
      // Newest first, as GitHub lists them.
      return { body: [...deployment.statuses].reverse() };
    },
  },
];
