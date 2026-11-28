/**
 * **The one interface to where a site's repository is** (DESIGN.md §5, §11.1). GitHub is the only implementation in phase 1; another host
 * (phase 2) implements this and nothing above it changes. A provider is made for one repository and one token. What a call cannot do it
 * throws as a `ProviderError` (`errors.ts`).
 */
export interface RepositoryRef {
  readonly owner: string;
  readonly name: string;
}

/** The account a token belongs to. */
export interface Account {
  readonly login: string;
  readonly id: number;
}

/** What the host says of a token: whose it is, what kind, and when it ends, where it says. */
export interface TokenInfo extends Account {
  readonly kind: 'fine_grained' | 'classic';
  /** In milliseconds since the epoch; nothing where none is reported. */
  readonly expiresAt: number | undefined;
}

export interface RepositoryInfo extends RepositoryRef {
  readonly id: number;
  readonly private: boolean;
  readonly defaultBranch: string;
}

/** A file of a tree. Symbolic links and submodules are not files here: they are never listed, so never followed. */
export interface TreeFile {
  readonly path: string;
  /** The blob's SHA. */
  readonly sha: string;
  readonly size: number;
  readonly executable: boolean;
}

export interface TreeListing {
  readonly files: readonly TreeFile[];
  /**
   * `null` when every file of the commit is listed. Otherwise the tree was too large to list at once, and these folders are listed whole,
   * with the files of the folders on the way to them, and always those of the root, even when no folder was asked for.
   */
  readonly folders: readonly string[] | null;
}

export interface Person {
  readonly name: string;
  readonly email: string;
}

export interface Signature extends Person {
  /** ISO 8601. */
  readonly date: string;
}

/** What a new tree changes of the one it is made on. */
export type TreeChange =
  | { readonly path: string; readonly sha: string; readonly executable?: boolean }
  | { readonly path: string; readonly sha: null };

export interface NewCommit {
  readonly tree: string;
  /** None begins a history of its own. */
  readonly parents: readonly string[];
  readonly author: Person;
  readonly committer: Person;
  readonly message: string;
}

export interface Commit {
  readonly sha: string;
  readonly tree: string;
  readonly parents: readonly string[];
  readonly author: Signature;
  readonly committer: Signature;
  readonly message: string;
}

export interface CommitStatus {
  readonly context: string;
  readonly state: 'error' | 'failure' | 'pending' | 'success';
  readonly url: string | undefined;
  readonly description: string | undefined;
}

export interface CheckRun {
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | undefined;
  readonly url: string | undefined;
}

export interface Deployment {
  readonly environment: string;
  /** Its newest status, if it has one. */
  readonly state: string | undefined;
  /** The address it reports the site at. */
  readonly url: string | undefined;
  readonly logUrl: string | undefined;
}

export interface Provider {
  token(): Promise<TokenInfo>;
  /** When the token ends, as the last answer that said so had it. */
  expiresAt(): number | undefined;
  repository(): Promise<RepositoryInfo>;
  /** The commit a branch is at. */
  head(branch: string): Promise<string>;
  commit(sha: string): Promise<Commit>;
  /** A commit's files. `folders` are the ones that must be listed whole, should the tree be too large to list at once. */
  tree(commitSha: string, folders: readonly string[]): Promise<TreeListing>;
  /** A file's bytes, exactly as they are. */
  blob(sha: string): Promise<Uint8Array>;
  /** Writes a file's bytes to the repository, on no branch, and answers their SHA. */
  createBlob(bytes: Uint8Array): Promise<string>;
  /** A tree made of another's files with these changes, or of these alone. */
  createTree(base: string | undefined, changes: readonly TreeChange[]): Promise<string>;
  /** A commit on no branch yet. */
  createCommit(commit: NewCommit): Promise<string>;
  /**
   * Moves a branch to a commit that follows from where it is, and never by force: where it has moved meanwhile, it is left as it is and
   * this is `moved`.
   */
  moveBranch(branch: string, sha: string): Promise<void>;
  /** Begins a branch at a commit; `moved` where there is one of that name already. */
  createBranch(branch: string, sha: string): Promise<void>;
  /** What a build said of a commit; `null` where this token may not read it. */
  statuses(sha: string): Promise<readonly CommitStatus[] | null>;
  checkRuns(sha: string): Promise<readonly CheckRun[] | null>;
  deployments(sha: string): Promise<readonly Deployment[] | null>;
}
