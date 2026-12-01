import { EXTENSIONS, type ImageKind } from './kinds';

/** The branch a project's uploads are committed to, never the site's (DESIGN.md §9). */
export const MEDIA_BRANCH = 'plainwrite/media';

const LONGEST_STEM = 80;

/**
 * A file's name made safe (DESIGN.md §9): lower case, no spaces, no path parts, and only letters, digits and hyphens, with the extension its
 * bytes say it has. What a person typed decides nothing but the stem. Pure.
 */
export function safeName(given: string, kind: ImageKind): string {
  // A path some browsers and clients send whole: only its last part is the file's name.
  const last = given.split(/[\\/]/u).pop() ?? '';
  const stem = last.replace(/(?<=.)\.[^.]*$/u, '');
  const plain = stem
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, LONGEST_STEM)
    .replace(/-+$/u, '');
  return `${plain === '' ? 'image' : plain}.${EXTENSIONS[kind]}`;
}

/** The same name, numbered while the one it has is taken: `photo.png`, `photo-2.png`, `photo-3.png`. */
export function numbered(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  const dot = name.lastIndexOf('.');
  const stem = name.slice(0, dot);
  const extension = name.slice(dot);
  for (let n = 2; ; n++) {
    const candidate = `${stem}-${n}${extension}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** A folder's name, from an entry's or a collection's: the same rules as a file's stem, and never empty. */
export function safeFolder(given: string): string {
  const plain = given
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, LONGEST_STEM)
    .replace(/-+$/u, '');
  return plain === '' ? 'entry' : plain;
}

/** What an upload is for, which decides where its file goes. */
export interface Placement {
  readonly collection: string;
  /** The entry's file name without its extension; none for an entry that has no file yet. */
  readonly entry?: string | undefined;
}

/**
 * Where a file goes on both branches (DESIGN.md §9): `<folder>/<collection>/<entry>/<name>` from an entry that has a file name,
 * `<folder>/<name>` otherwise. The folder is the site's `media.folder`, already checked to stay in the repository.
 */
export function mediaPathOf(folder: string, name: string, placement?: Placement): string {
  const root = folder.replace(/^(\.\/)+/u, '').replace(/\/+$/u, '');
  const parts = [root];
  if (placement?.entry) parts.push(safeFolder(placement.collection), safeFolder(placement.entry));
  parts.push(name);
  return parts.filter((part) => part !== '').join('/');
}
