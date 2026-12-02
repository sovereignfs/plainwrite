import { type GlobOptions, globSync } from 'tinyglobby';

/**
 * **Which files under a collection's folder are its entries** (DESIGN.md §7.1). The pattern is matched by tinyglobby, which Astro's
 * `glob()` loader matches with, run over the paths of the tree's listing and never the disk, so that its rules are Astro's by being the
 * same: `!` leaves out a file, and everything under a folder it names, and a name that begins with a dot is matched only where the pattern
 * says the dot. Of what matches, only `.md` and `.mdx` files are entries: Astro reads no other as Markdown, and Plainwrite edits no other.
 * Pure.
 */
const READ = /\.mdx?$/;
/** Where the listing stands for tinyglobby: a name for its root, which is nothing on any disk it could read. */
const ROOT = '/tree';

/** The files of a listing as the folders tinyglobby walks. Nothing else of a file system is there. */
function listingOf(paths: readonly string[]): NonNullable<GlobOptions['fs']> {
  /** Each folder's names, and whether each is a folder. */
  const folders = new Map<string, Map<string, boolean>>([[ROOT, new Map()]]);
  for (const path of paths) {
    const parts = path.split('/');
    let folder = ROOT;
    parts.forEach((name, at) => {
      let names = folders.get(folder);
      if (!names) folders.set(folder, (names = new Map()));
      names.set(name, at < parts.length - 1);
      folder = `${folder}/${name}`;
    });
  }
  const readdirSync = (path: string) =>
    [...(folders.get(path.replace(/\/+$/, '')) ?? [])].map(([name, isFolder]) => ({
      name,
      isFile: () => !isFolder,
      isDirectory: () => isFolder,
      isSymbolicLink: () => false,
    }));
  // Each is given, since tinyglobby takes the disk's own for any that is not.
  const never = () => {
    throw new Error('only a listing is walked');
  };
  return {
    readdirSync,
    readdir: never,
    realpath: never,
    realpathSync: never,
    stat: never,
    statSync: never,
  } as unknown as NonNullable<GlobOptions['fs']>;
}

/** The paths, each from the collection's folder, that the pattern makes entries of. */
export function entryFiles(
  paths: readonly string[],
  pattern: string | readonly string[],
): string[] {
  return globSync(pattern, {
    cwd: ROOT,
    fs: listingOf(paths),
    // As Astro calls it.
    expandDirectories: false,
    // Whatever the environment says: its log would hold files' paths.
    debug: false,
  }).filter((path) => READ.test(path));
}
