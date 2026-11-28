import { ProviderError } from '../errors';
import { folderPath, isBranch, isOwner, isRepositoryName, isSha } from '../names';
import type {
  CheckRun,
  CommitStatus,
  Deployment,
  Provider,
  RepositoryRef,
  Signature,
  TreeFile,
  TreeListing,
} from '../types';
import { type ClientOptions, GitHubClient } from './client';

/**
 * GitHub as the provider (DESIGN.md §11.1). What GitHub answers is read field by field, so that nothing else of an answer goes further.
 */
export interface GitHubOptions extends ClientOptions {
  readonly repository: RepositoryRef;
}

/** So many deployments of a commit are read with their statuses, newest first: a site has one or a few. */
const MOST_DEPLOYMENTS = 10;

const REGULAR = '100644';
const EXECUTABLE = '100755';

interface Entry {
  path: string;
  mode: string;
  type: string;
  sha: string;
  size?: number;
}
interface Tree {
  tree: Entry[];
  truncated: boolean;
}

/** The files among a tree's entries: not folders, not links (`120000`) and not submodules. */
function filesOf(entries: readonly Entry[], prefix: string): TreeFile[] {
  return entries
    .filter((e) => e.type === 'blob' && (e.mode === REGULAR || e.mode === EXECUTABLE))
    .map((e) => ({
      path: `${prefix}${e.path}`,
      sha: e.sha,
      size: e.size ?? 0,
      executable: e.mode === EXECUTABLE,
    }));
}

/** A branch's name in an address: each part on its own, so that a slash in it stays a slash. */
const refPath = (branch: string) => branch.split('/').map(encodeURIComponent).join('/');

const optional = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const signature = (who: Signature): Signature => ({
  name: who.name,
  email: who.email,
  date: who.date,
});

function checked(ok: boolean): void {
  // What cannot name anything on GitHub names nothing there.
  if (!ok) throw new ProviderError('not-found');
}

/** A list a token may not be allowed to read: `null` then, so that the rest can still be shown. */
async function readable<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (
      error instanceof ProviderError &&
      error.kind === 'no-access' &&
      error.details.status === 403
    )
      return null;
    throw error;
  }
}

export function githubProvider({ repository, ...options }: GitHubOptions): Provider {
  const { owner, name } = repository;
  checked(isOwner(owner) && isRepositoryName(name));
  const client = new GitHubClient(options);
  const base = `/repos/${owner}/${name}`;
  const get = async <T>(path: string, changes = true) =>
    (await client.get(`${base}${path}`, { changes })) as T;
  /** Writes an object to the repository and answers its SHA. */
  const made = async (path: string, body: unknown) => {
    const { sha } = (await client.send(`${base}${path}`, body)) as { sha: string };
    checked(isSha(sha));
    return sha;
  };
  /** What is named by its SHA, and so is the same whenever it is read. */
  const fixed = <T>(path: string) => get<T>(path, false);

  const treeAt = (sha: string, recursive: boolean) => {
    checked(isSha(sha));
    return fixed<Tree>(`/git/trees/${sha}${recursive ? '?recursive=1' : ''}`);
  };

  /** Everything under a tree, folder by folder when even that is too large to list at once. */
  async function under(sha: string, prefix: string): Promise<TreeFile[]> {
    const whole = await treeAt(sha, true);
    if (!whole.truncated) return filesOf(whole.tree, prefix);
    const here = await treeAt(sha, false);
    // One folder of its own this large cannot be listed by this API at all.
    if (here.truncated)
      throw new ProviderError('unavailable', { said: 'The folder is too large.' });
    const files = filesOf(here.tree, prefix);
    for (const entry of here.tree) {
      if (entry.type === 'tree') files.push(...(await under(entry.sha, `${prefix}${entry.path}/`)));
    }
    return files;
  }

  /** The files of folders of a tree too large to list at once, with those of the root and of each folder on the way. */
  async function inFolders(commitSha: string, folders: readonly string[]): Promise<TreeListing> {
    const wanted = [...new Set(folders)].sort();
    if (wanted.includes('')) return { files: await under(commitSha, ''), folders: null };
    const files = new Map<string, TreeFile>();
    const read = new Map<string, Tree>();
    const listing = async (sha: string, prefix: string) => {
      let tree = read.get(sha);
      if (!tree) {
        tree = await treeAt(sha, false);
        read.set(sha, tree);
      }
      for (const file of filesOf(tree.tree, prefix)) files.set(file.path, file);
      return tree;
    };
    // The root's files are listed whatever is asked: a caller reads `plainwrite.json` there, and a file not listed reads as not there.
    await listing(commitSha, '');
    for (const folder of wanted) {
      let sha: string | undefined = commitSha;
      let prefix = '';
      for (const part of folder.split('/')) {
        const tree: Tree = await listing(sha, prefix);
        sha = tree.tree.find((e) => e.type === 'tree' && e.path === part)?.sha;
        if (sha === undefined) break;
        prefix = `${prefix}${part}/`;
      }
      if (sha === undefined) continue;
      for (const file of await under(sha, `${folder}/`)) files.set(file.path, file);
    }
    return {
      files: [...files.values()].sort((a, b) => (a.path < b.path ? -1 : 1)),
      folders: wanted,
    };
  }

  return {
    expiresAt: () => client.expiresAt,

    async token() {
      const { account, kind, expiresAt } = await client.identify();
      const { login, id } = account as { login: string; id: number };
      return { login, id, kind, expiresAt };
    },

    createBlob: (bytes) =>
      made('/git/blobs', { content: Buffer.from(bytes).toString('base64'), encoding: 'base64' }),

    async createTree(base, changes) {
      checked(base === undefined || isSha(base));
      const tree = changes.map((change) => {
        checked(change.sha === null || isSha(change.sha));
        const mode = change.sha !== null && change.executable ? EXECUTABLE : REGULAR;
        return { path: change.path, mode, type: 'blob', sha: change.sha };
      });
      return made('/git/trees', { ...(base ? { base_tree: base } : {}), tree });
    },

    async createCommit({ tree, parents, author, committer, message }) {
      checked(isSha(tree) && parents.every(isSha));
      const person = ({ name, email }: { name: string; email: string }) => ({ name, email });
      return made('/git/commits', {
        tree,
        parents,
        message,
        // Both set, always: with no committer GitHub takes the author, and with neither the token's account (DESIGN.md §11.5).
        author: person(author),
        committer: person(committer),
      });
    },

    async moveBranch(branch, sha) {
      checked(isBranch(branch) && isSha(sha));
      await client.send(
        `${base}/git/refs/heads/${refPath(branch)}`,
        { sha, force: false },
        'PATCH',
      );
    },

    async createBranch(branch, sha) {
      checked(isBranch(branch) && isSha(sha));
      await client.send(`${base}/git/refs`, { ref: `refs/heads/${branch}`, sha });
    },

    async repository() {
      const found = await get<{
        id: number;
        name: string;
        owner: { login: string };
        private: boolean;
        default_branch: string;
      }>('');
      return {
        id: found.id,
        owner: found.owner.login,
        name: found.name,
        private: found.private,
        defaultBranch: found.default_branch,
      };
    },

    async head(branch) {
      checked(isBranch(branch));
      const ref = await get<{ object: { type: string; sha: string } }>(
        `/git/ref/heads/${refPath(branch)}`,
      );
      checked(ref.object?.type === 'commit' && isSha(ref.object.sha));
      return ref.object.sha;
    },

    async commit(sha) {
      checked(isSha(sha));
      const found = await fixed<{
        sha: string;
        tree: { sha: string };
        parents: { sha: string }[];
        author: Signature;
        committer: Signature;
        message: string;
      }>(`/git/commits/${sha}`);
      return {
        sha: found.sha,
        tree: found.tree.sha,
        parents: found.parents.map((parent) => parent.sha),
        author: signature(found.author),
        committer: signature(found.committer),
        message: found.message,
      };
    },

    async tree(commitSha, folders) {
      const paths = folders.map((folder) => {
        const path = folderPath(folder);
        checked(path !== undefined);
        return path as string;
      });
      const whole = await treeAt(commitSha, true);
      if (!whole.truncated) return { files: filesOf(whole.tree, ''), folders: null };
      return inFolders(commitSha, paths);
    },

    async blob(sha) {
      checked(isSha(sha));
      const found = await fixed<{ content: string; encoding: string }>(`/git/blobs/${sha}`);
      if (found.encoding !== 'base64') throw new ProviderError('unavailable');
      return new Uint8Array(Buffer.from(found.content, 'base64'));
    },

    async statuses(sha) {
      checked(isSha(sha));
      return readable(async () => {
        const found = await get<{
          statuses: {
            context: string;
            state: CommitStatus['state'];
            target_url?: string | null;
            description?: string | null;
          }[];
        }>(`/commits/${sha}/status?per_page=100`);
        return found.statuses.map((status) => ({
          context: status.context,
          state: status.state,
          url: optional(status.target_url),
          description: optional(status.description),
        }));
      });
    },

    async checkRuns(sha) {
      checked(isSha(sha));
      return readable(async (): Promise<CheckRun[]> => {
        const found = await get<{
          check_runs: {
            name: string;
            status: string;
            conclusion?: string | null;
            html_url?: string | null;
          }[];
        }>(`/commits/${sha}/check-runs?per_page=100`);
        return found.check_runs.map((run) => ({
          name: run.name,
          status: run.status,
          conclusion: optional(run.conclusion),
          url: optional(run.html_url),
        }));
      });
    },

    async deployments(sha) {
      checked(isSha(sha));
      return readable(async () => {
        const found = await get<{ id: number; environment: string }[]>(
          `/deployments?sha=${sha}&per_page=${MOST_DEPLOYMENTS}`,
        );
        const out: Deployment[] = [];
        for (const deployment of found) {
          checked(Number.isSafeInteger(deployment.id));
          const [newest] = await get<
            { state: string; environment_url?: string | null; log_url?: string | null }[]
          >(`/deployments/${deployment.id}/statuses?per_page=1`);
          out.push({
            environment: deployment.environment,
            state: newest?.state,
            url: optional(newest?.environment_url),
            logUrl: optional(newest?.log_url),
          });
        }
        return out;
      });
    },
  };
}
