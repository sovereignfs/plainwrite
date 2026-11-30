import { posix } from 'node:path';
import { githubSlug } from './github-slug';

/**
 * **An entry's id, as Astro's `glob()` loader makes it** (DESIGN.md §6.4, §7.1, research 0001 §2): the frontmatter's `slug` where it has
 * one, as written; otherwise the file's path under the collection's folder without its extension, each folder and the name slugged, and
 * without a trailing `/index`. It is what a `reference` names, so it must be Astro's to the character. Pure.
 */
export function pathId(file: string): string {
  const extension = posix.extname(file);
  return file
    .slice(0, file.length - extension.length)
    .split('/')
    .map(githubSlug)
    .join('/')
    .replace(/\/index$/, '');
}

/**
 * The id a `slug` gives, or nothing where it gives none: as Astro has it, any value that JavaScript counts as true, as text. So an empty
 * text, `0` and `false` give none.
 */
export function slugId(slug: unknown): string | undefined {
  if (!slug) return undefined;
  try {
    return String(slug);
  } catch {
    // A mapping that has a key `toString` of its own cannot be made text; Astro's build stops there.
    return undefined;
  }
}
