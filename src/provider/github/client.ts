import { createHash } from 'node:crypto';
import { app } from '../../brand';
import { ProviderError } from '../errors';

/**
 * GitHub's REST API with one token (DESIGN.md §11.1): conditional requests, the rate limit, a timeout, and errors as the few kinds of
 * `errors.ts`. **This is the only code that holds a token in memory,** in a field nothing can read or print; what is remembered between
 * requests is keyed by the token's hash.
 */
const TIMEOUT_MS = 15_000;
const API_VERSION = '2022-11-28';
/** Below this many requests left, each one waits a moment first, so that a burst does not spend the last of them at once. */
export const LOW_REMAINING = 100;
const SLOWED_MS = 500;
/** Answers kept for asking again with their ETag: no more text than this in all, and no one answer larger than a tenth of it. */
export const KEPT_BYTES = 5 * 1024 * 1024;

/** What is remembered between requests, for every client of this process: what GitHub last said of each token, and answers to ask again. */
export interface ClientMemory {
  readonly limits: Map<string, { remaining: number; resetAt: number }>;
  readonly answers: Map<string, { etag: string; body: string }>;
  /** The most text the answers may hold, and what they hold now. */
  readonly room: number;
  held: number;
}

export const newMemory = (room = KEPT_BYTES): ClientMemory => ({
  limits: new Map(),
  answers: new Map(),
  room,
  held: 0,
});

const KEY = Symbol.for('plainwrite.github');
type Holder = { [KEY]?: ClientMemory };
const shared = (): ClientMemory => ((globalThis as Holder)[KEY] ??= newMemory());

export interface ClientOptions {
  /** With no slash at its end. */
  readonly apiUrl: string;
  readonly token: string;
  readonly timeoutMs?: number;
  readonly memory?: ClientMemory;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly fetch?: typeof fetch;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The expiry GitHub reports, such as `2027-01-31 09:00:00 UTC` or with an offset, `+0530`. Its form is not documented (research 0001
 * §3.2), so one that does not read is no expiry known rather than a failure.
 */
export function parseExpiry(value: string): number | undefined {
  const parts = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) (?:UTC|([+-]\d{2}):?(\d{2}))$/.exec(
    value.trim(),
  );
  if (!parts) return undefined;
  const [, date, time, hours, minutes] = parts;
  const at = Date.parse(`${date}T${time}${hours ? `${hours}:${minutes}` : 'Z'}`);
  return Number.isNaN(at) ? undefined : at;
}

export class GitHubClient {
  readonly #token: string;
  readonly #fingerprint: string;
  private readonly apiUrl: string;
  private readonly timeoutMs: number;
  private readonly memory: ClientMemory;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly fetch: typeof fetch;
  /** When the token ends, as the last answer that said so had it. */
  expiresAt: number | undefined;

  constructor(options: ClientOptions) {
    this.#token = options.token;
    this.#fingerprint = createHash('sha256').update(options.token).digest('hex');
    this.apiUrl = options.apiUrl;
    this.timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
    this.memory = options.memory ?? shared();
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? wait;
    this.fetch = options.fetch ?? fetch;
  }

  /** The answer to a `POST` or `PATCH` of a body as JSON, to a path as `get` takes one. */
  async send(path: string, body: unknown, method: 'POST' | 'PATCH' = 'POST'): Promise<unknown> {
    const headers = { 'content-type': 'application/json' };
    const response = await this.request(path, headers, { method, body });
    return this.parse(await this.read(response), response.status);
  }

  /**
   * The account the token belongs to, with what GitHub says of the token beside the answer: its kind, and when it ends. Never asked with
   * an ETag, so that the headers are this moment's.
   */
  async identify(): Promise<{
    account: unknown;
    kind: 'fine_grained' | 'classic';
    expiresAt: number | undefined;
  }> {
    const response = await this.request('/user', {});
    const account = this.parse(await this.read(response), response.status);
    // A fine-grained token says so in its first characters; of the others, those GitHub lists scopes for are the classic kind.
    const kind =
      !this.#token.startsWith('github_pat_') && response.headers.has('x-oauth-scopes')
        ? 'classic'
        : 'fine_grained';
    return { account, kind, expiresAt: this.expiresAt };
  }

  /**
   * The answer to a `GET` of a path under the API's address, which the caller has made of checked parts. For what **can change** (a
   * branch, a repository, what builds say), the answer is remembered and asked for again with its ETag: unchanged, it costs nothing of the
   * rate limit. What is named by its SHA never changes and is kept elsewhere (`cache.ts`), so it is not remembered here.
   */
  async get(path: string, { changes = true }: { changes?: boolean } = {}): Promise<unknown> {
    const key = `${this.#fingerprint} ${path}`;
    const kept = this.memory.answers.get(key);
    const response = await this.request(path, kept ? { 'if-none-match': kept.etag } : {});
    if (response.status === 304 && kept) return JSON.parse(kept.body) as unknown;
    const text = await this.read(response);
    const body = this.parse(text, response.status);
    const etag = response.headers.get('etag');
    if (changes && etag) this.keep(key, { etag, body: text });
    return body;
  }

  private async request(
    path: string,
    headers: Record<string, string>,
    write?: { method: 'POST' | 'PATCH'; body: unknown },
  ): Promise<Response> {
    const limit = this.memory.limits.get(this.#fingerprint);
    if (limit && limit.resetAt > this.now()) {
      // Known to be spent: GitHub is not asked, and counts nothing against the token.
      if (limit.remaining <= 0) {
        throw new ProviderError('rate-limited', { retryAt: limit.resetAt });
      }
      if (limit.remaining < LOW_REMAINING) await this.sleep(SLOWED_MS);
    }
    let response: Response;
    try {
      response = await this.fetch(`${this.apiUrl}${path}`, {
        ...(write ? { method: write.method, body: JSON.stringify(write.body) } : {}),
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${this.#token}`,
          'user-agent': app.name,
          'x-github-api-version': API_VERSION,
          ...headers,
        },
        // Never Next's cache of fetched answers: this one is one token's.
        cache: 'no-store',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      // What was thrown may hold the request: nothing of it is kept.
      throw new ProviderError('unavailable');
    }
    this.note(response.headers);
    const expiry = response.headers.get('github-authentication-token-expiration');
    if (expiry !== null) this.expiresAt = parseExpiry(expiry);
    if (response.ok || response.status === 304) return response;
    throw await this.refusal(response);
  }

  private async read(response: Response): Promise<string> {
    try {
      return await response.text();
    } catch {
      throw new ProviderError('unavailable', { status: response.status });
    }
  }

  private parse(text: string, status: number): unknown {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new ProviderError('unavailable', { status });
    }
  }

  private note(headers: Headers): void {
    const remaining = headers.get('x-ratelimit-remaining');
    const reset = headers.get('x-ratelimit-reset');
    if (remaining === null || reset === null) return;
    this.memory.limits.set(this.#fingerprint, {
      remaining: Number(remaining),
      resetAt: Number(reset) * 1000,
    });
  }

  private keep(key: string, answer: { etag: string; body: string }): void {
    const { memory } = this;
    const drop = (each: string) => {
      memory.held -= memory.answers.get(each)?.body.length ?? 0;
      memory.answers.delete(each);
    };
    drop(key);
    if (answer.body.length > memory.room / 10) return;
    memory.answers.set(key, answer);
    memory.held += answer.body.length;
    // Oldest first out: a map keeps the order its keys were set in.
    for (const oldest of memory.answers.keys()) {
      if (memory.held <= memory.room) break;
      drop(oldest);
    }
  }

  /** What an answer that is not a success means. A 403 is a limit when GitHub says so, and otherwise a refusal of the token. */
  private async refusal(response: Response): Promise<ProviderError> {
    const { status, headers } = response;
    let said: string | undefined;
    try {
      const { message } = (await response.json()) as { message?: unknown };
      if (typeof message === 'string') said = message.slice(0, 300);
    } catch {
      // No sentence of GitHub's own: the kind says enough.
    }
    const details = { status, said };
    // How a branch's protection words its refusal is GitHub's, and unconfirmed (research 0001 §4).
    const protection =
      /pull request|protected branch|verified signature|rule violation|required status check/i.test(
        said ?? '',
      );
    if ((status === 403 || status === 422 || status === 409) && protection) {
      return new ProviderError('protected', details);
    }
    if (status === 422 && /not a fast forward|reference already exists/i.test(said ?? '')) {
      return new ProviderError('moved', details);
    }
    if (status === 403 || status === 429) {
      const after = headers.get('retry-after');
      const spent = headers.get('x-ratelimit-remaining') === '0';
      if (status === 429 || spent || after !== null || /rate limit/i.test(said ?? '')) {
        const retryAt =
          after !== null
            ? this.now() + Number(after) * 1000
            : spent
              ? Number(headers.get('x-ratelimit-reset')) * 1000
              : this.now() + 60_000;
        return new ProviderError('rate-limited', { ...details, retryAt });
      }
      return new ProviderError('no-access', details);
    }
    if (status === 401 || status === 451) return new ProviderError('no-access', details);
    // 409 is how a repository with no commit answers for its branches and trees.
    if (status === 404 || status === 409 || status === 410) {
      return new ProviderError('not-found', details);
    }
    return new ProviderError('unavailable', details);
  }
}
