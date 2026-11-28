import { type FileEntry, type Identity, ObjectStore } from './objects.ts';

/** A repository of the fake GitHub, and what a test does to it as someone else would: commit, protect a branch, report a build. */
export interface Status {
  readonly state: 'error' | 'failure' | 'pending' | 'success';
  readonly context: string;
  readonly target_url?: string;
  readonly description?: string;
}

export interface CheckRun {
  readonly name: string;
  readonly status: 'queued' | 'in_progress' | 'completed';
  readonly conclusion?: 'success' | 'failure' | 'neutral' | 'cancelled' | 'skipped' | 'timed_out';
  readonly html_url?: string;
}

export interface Deployment {
  readonly id: number;
  readonly sha: string;
  readonly environment: string;
  readonly statuses: readonly {
    readonly state:
      'success' | 'failure' | 'error' | 'pending' | 'in_progress' | 'queued' | 'inactive';
    readonly environment_url?: string;
    readonly log_url?: string;
  }[];
}

export interface Protection {
  /** A change must come through a pull request. */
  readonly pullRequest?: boolean;
  /** Commits must carry a verified signature, which the API's commits do not. */
  readonly signedCommits?: boolean;
}

/** What a commit made by a test changes: a file's new content, or `null` to remove it. */
export type Changes = Readonly<Record<string, string | Buffer | null>>;

export interface RepositoryOptions {
  readonly owner: string;
  readonly name: string;
  readonly private?: boolean;
  readonly defaultBranch?: string;
  /** The files of the first commit; none leaves the repository empty. */
  readonly files?: Changes;
  /** Logins besides the owner who may push. */
  readonly collaborators?: readonly string[];
}

const SOMEONE: Omit<Identity, 'date'> = { name: 'Someone', email: 'someone@example.com' };

export class FakeRepository {
  readonly objects = new ObjectStore();
  readonly refs = new Map<string, string>();
  readonly protections = new Map<string, Protection>();
  readonly statuses = new Map<string, Status[]>();
  readonly checkRuns = new Map<string, CheckRun[]>();
  readonly deployments: Deployment[] = [];
  readonly id: number;
  readonly owner: string;
  readonly name: string;
  readonly private: boolean;
  readonly defaultBranch: string;
  readonly pushers: Set<string>;
  /** Commits made a second apart, so that two of the same content are two commits. */
  private clock = Date.parse('2026-01-01T00:00:00Z');

  constructor(id: number, options: RepositoryOptions) {
    this.id = id;
    this.owner = options.owner;
    this.name = options.name;
    this.private = options.private ?? true;
    this.defaultBranch = options.defaultBranch ?? 'main';
    this.pushers = new Set([options.owner, ...(options.collaborators ?? [])]);
    if (options.files) this.commit(options.files, { message: 'Initial commit' });
  }

  get fullName(): string {
    return `${this.owner}/${this.name}`;
  }

  now(): string {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }

  head(branch = this.defaultBranch): string | undefined {
    return this.refs.get(branch);
  }

  /** The files at a branch's head, by path. */
  files(branch = this.defaultBranch): Map<string, FileEntry> {
    const head = this.head(branch);
    const commit = head === undefined ? undefined : this.objects.get(head);
    return commit?.type === 'commit' ? this.objects.files(commit.tree) : new Map();
  }

  /** A file's content at a branch's head. */
  read(path: string, branch = this.defaultBranch): Buffer | undefined {
    const file = this.files(branch).get(path);
    const blob = file && this.objects.get(file.sha);
    return blob?.type === 'blob' ? blob.content : undefined;
  }

  /** Commits changes to a branch, as someone pushing from elsewhere does, and returns the new commit. */
  commit(
    changes: Changes,
    options: { branch?: string; message?: string; author?: Omit<Identity, 'date'> } = {},
  ): string {
    const branch = options.branch ?? this.defaultBranch;
    const files = this.files(branch);
    for (const [path, content] of Object.entries(changes)) {
      if (content === null) files.delete(path);
      else files.set(path, { mode: '100644', sha: this.objects.blob(Buffer.from(content)) });
    }
    const parent = this.head(branch);
    const who = { ...(options.author ?? SOMEONE), date: this.now() };
    const sha = this.objects.put({
      type: 'commit',
      tree: this.objects.tree(files),
      parents: parent === undefined ? [] : [parent],
      author: who,
      committer: who,
      message: options.message ?? 'Change',
    });
    this.refs.set(branch, sha);
    return sha;
  }

  protect(branch: string, protection: Protection): void {
    this.protections.set(branch, protection);
  }

  /** Commits a symbolic link, which GitHub lists as a blob holding the path it points to. */
  link(path: string, target: string): string {
    return this.entry(path, { mode: '120000', sha: this.objects.blob(Buffer.from(target)) });
  }

  /** Commits a submodule: an entry naming a commit of another repository. */
  submodule(path: string, sha = 'f'.repeat(40)): string {
    return this.entry(path, { mode: '160000', sha });
  }

  private entry(path: string, entry: FileEntry): string {
    const files = this.files();
    files.set(path, entry);
    const parent = this.head();
    const who = { ...SOMEONE, date: this.now() };
    const sha = this.objects.put({
      type: 'commit',
      tree: this.objects.tree(files),
      parents: parent === undefined ? [] : [parent],
      author: who,
      committer: who,
      message: 'Change',
    });
    this.refs.set(this.defaultBranch, sha);
    return sha;
  }

  /** What the site's host says of a commit. */
  report(
    sha: string,
    results: {
      statuses?: readonly Status[];
      checkRuns?: readonly CheckRun[];
      deployments?: readonly Omit<Deployment, 'id' | 'sha'>[];
    },
  ): void {
    if (results.statuses) this.statuses.set(sha, [...results.statuses]);
    if (results.checkRuns) this.checkRuns.set(sha, [...results.checkRuns]);
    for (const deployment of results.deployments ?? []) {
      this.deployments.push({ ...deployment, id: this.deployments.length + 1, sha });
    }
  }
}
