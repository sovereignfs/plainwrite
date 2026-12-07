import { noReplyAddress } from '../people/identity';
import type { Person, Provider, TreeChange } from '../provider/types';
import { isWritablePath } from './paths';

/**
 * **A set of changes written as one commit, or not at all** (DESIGN.md §10.1): the files' bytes, then a tree on the head's with them and
 * the removals, a commit that follows the head, and the branch moved to it **without force**. Nothing on the branch changes until that
 * last step, so a failure anywhere leaves it as it was.
 */
export type Change =
  /** A file's new bytes. */
  | { readonly path: string; readonly content: Uint8Array; readonly executable?: boolean }
  /** A file the repository already holds, by its blob: a library's file brought to the site. */
  | { readonly path: string; readonly blob: string; readonly executable?: boolean }
  | { readonly path: string; readonly remove: true };

export interface CommitRequest {
  readonly branch: string;
  /**
   * The commit the changes were made against, which the new one follows. `null` begins the branch, with a history of its own (§9, the
   * media branch).
   */
  readonly head: string | null;
  readonly changes: readonly Change[];
  readonly author: Person;
  readonly committer: Person;
  readonly message: string;
}

/** What is asked is not a commit that may be made: a mistake of the caller's, never of a person's. */
export class ChangeSetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChangeSetError';
  }
}

function check({ head, changes }: CommitRequest): void {
  if (changes.length === 0) throw new ChangeSetError('a commit with no change');
  const paths = new Set<string>();
  for (const change of changes) {
    if (!isWritablePath(change.path)) throw new ChangeSetError('a path that is not written to');
    if (paths.has(change.path)) throw new ChangeSetError('one path changed twice');
    paths.add(change.path);
    if (head === null && 'remove' in change) {
      throw new ChangeSetError('nothing to remove from a branch not yet begun');
    }
  }
}

/** The new commit's SHA, once the branch is at it. Throws `ProviderError`: `moved` and `protected` leave the branch as it was. */
export async function writeCommit(provider: Provider, request: CommitRequest): Promise<string> {
  check(request);
  const { branch, head, changes, author, committer, message } = request;
  const base = head === null ? undefined : (await provider.commit(head)).tree;
  const entries: TreeChange[] = [];
  // One at a time: GitHub counts requests that make content, by the minute.
  for (const change of changes) {
    if ('remove' in change) entries.push({ path: change.path, sha: null });
    else {
      const sha = 'blob' in change ? change.blob : await provider.createBlob(change.content);
      entries.push({ path: change.path, sha, executable: change.executable ?? false });
    }
  }
  const tree = await provider.createTree(base, entries);
  const sha = await provider.createCommit({
    tree,
    parents: head === null ? [] : [head],
    author,
    committer,
    message,
  });
  if (head === null) await provider.createBranch(branch, sha);
  else await provider.moveBranch(branch, sha);
  return sha;
}

/** The name every commit Plainwrite makes is committed under (§11.5). */
export const COMMITTER_NAME = 'plainwrite_bot';

/**
 * Who a commit says committed it: **Plainwrite itself, as `plainwrite_bot`,** whoever's token writes it (§11.5), under an address of this
 * instance's that reaches nobody and that no GitHub account holds, so GitHub shows the name as it is. The publish row keeps whose token it was.
 */
export function committerOf(appUrl: string): Person {
  return { name: COMMITTER_NAME, email: noReplyAddress(COMMITTER_NAME, appUrl) };
}
