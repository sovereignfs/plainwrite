import { createHash } from 'node:crypto';

/**
 * A repository's objects as Git holds them, for the fake GitHub: blobs, trees and commits, each named by Git's own SHA-1 of its content, so
 * that a SHA the app works out for itself is the one the fake gives back.
 */
export interface Identity {
  readonly name: string;
  readonly email: string;
  /** ISO 8601. */
  readonly date: string;
}

export interface TreeEntry {
  /** `100644`, `100755`, `120000`, `160000`, or `040000` for a folder. */
  readonly mode: string;
  readonly name: string;
  readonly sha: string;
}

export type GitObject =
  | { readonly type: 'blob'; readonly content: Buffer }
  | { readonly type: 'tree'; readonly entries: readonly TreeEntry[] }
  | {
      readonly type: 'commit';
      readonly tree: string;
      readonly parents: readonly string[];
      readonly author: Identity;
      readonly committer: Identity;
      readonly message: string;
    };

export const FOLDER = '040000';

const hash = (type: string, body: Buffer) =>
  createHash('sha1')
    .update(Buffer.concat([Buffer.from(`${type} ${body.length}\0`), body]))
    .digest('hex');

/** Git orders a tree's entries by name, a folder's as though it ended in `/`. */
const sortKey = (entry: TreeEntry) =>
  Buffer.from(entry.mode === FOLDER ? `${entry.name}/` : entry.name);

const signature = (who: Identity) =>
  `${who.name} <${who.email}> ${Math.floor(Date.parse(who.date) / 1000)} +0000`;

function serialise(object: GitObject): Buffer {
  if (object.type === 'blob') return object.content;
  if (object.type === 'tree') {
    return Buffer.concat(
      [...object.entries]
        .sort((a, b) => Buffer.compare(sortKey(a), sortKey(b)))
        .map((entry) =>
          Buffer.concat([
            Buffer.from(`${entry.mode.replace(/^0/, '')} ${entry.name}\0`),
            Buffer.from(entry.sha, 'hex'),
          ]),
        ),
    );
  }
  const lines = [
    `tree ${object.tree}`,
    ...object.parents.map((parent) => `parent ${parent}`),
    `author ${signature(object.author)}`,
    `committer ${signature(object.committer)}`,
    '',
    object.message,
  ];
  return Buffer.from(lines.join('\n'));
}

/** One file of a tree flattened: its mode and blob. */
export interface FileEntry {
  readonly mode: string;
  readonly sha: string;
}

export class ObjectStore {
  private readonly objects = new Map<string, GitObject>();

  put(object: GitObject): string {
    const sha = hash(object.type, serialise(object));
    this.objects.set(sha, object);
    return sha;
  }

  get(sha: string): GitObject | undefined {
    return this.objects.get(sha);
  }

  blob(content: Buffer): string {
    return this.put({ type: 'blob', content });
  }

  /** Every file under a tree, by its path. */
  files(tree: string, prefix = ''): Map<string, FileEntry> {
    const object = this.get(tree);
    if (object?.type !== 'tree') throw new Error(`no tree ${tree}`);
    const out = new Map<string, FileEntry>();
    for (const entry of object.entries) {
      const path = `${prefix}${entry.name}`;
      if (entry.mode !== FOLDER) out.set(path, { mode: entry.mode, sha: entry.sha });
      else for (const [key, value] of this.files(entry.sha, `${path}/`)) out.set(key, value);
    }
    return out;
  }

  /** The tree, with its folders, that holds exactly these files. */
  tree(files: ReadonlyMap<string, FileEntry>): string {
    const here: TreeEntry[] = [];
    const folders = new Map<string, Map<string, FileEntry>>();
    for (const [path, file] of files) {
      const slash = path.indexOf('/');
      if (slash === -1) {
        here.push({ mode: file.mode, name: path, sha: file.sha });
        continue;
      }
      const name = path.slice(0, slash);
      const folder = folders.get(name) ?? new Map<string, FileEntry>();
      folder.set(path.slice(slash + 1), file);
      folders.set(name, folder);
    }
    for (const [name, inside] of folders) {
      here.push({ mode: FOLDER, name, sha: this.tree(inside) });
    }
    return this.put({ type: 'tree', entries: here });
  }

  /** Whether `ancestor` is `commit` or one of the commits before it. */
  isAncestor(ancestor: string, commit: string): boolean {
    const seen = new Set<string>();
    const queue = [commit];
    while (queue.length > 0) {
      const sha = queue.pop() as string;
      if (sha === ancestor) return true;
      if (seen.has(sha)) continue;
      seen.add(sha);
      const object = this.get(sha);
      if (object?.type === 'commit') queue.push(...object.parents);
    }
    return false;
  }
}
