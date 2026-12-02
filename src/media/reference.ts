import type { Site } from '../site/schema';

/**
 * **The reference written into an entry for a library file** (DESIGN.md §9), by the site's `media.reference`: `relative`, a path from the
 * entry's own file, which Astro's `image()` needs to optimise the image, or `public`, an absolute path under `public/`, for a site that
 * serves its images as they are. Pure.
 */
export type ReferenceStyle = 'relative' | 'public';

/** The site's choice, defaulting to `relative` where the media folder is under `src/` and to `public` otherwise. */
export function styleOf(media: NonNullable<Site['media']>): ReferenceStyle {
  if (media.reference !== undefined) return media.reference;
  return /^(\.\/)*src(\/|$)/u.test(media.folder) ? 'relative' : 'public';
}

/**
 * A reference to `mediaPath` from the entry at `entryPath`, or nothing where the style cannot say one: a `public` reference to a file that
 * is not under `public/`. `entryPath` is the entry's final path; an entry with none yet has no relative reference to be written (it is
 * written again at publish, from where the entry ends up).
 */
export function referenceTo(
  style: ReferenceStyle,
  mediaPath: string,
  entryPath: string | null,
): string | undefined {
  if (style === 'public') {
    return mediaPath.startsWith('public/') ? `/${mediaPath.slice('public/'.length)}` : undefined;
  }
  if (entryPath === null) return undefined;
  const from = entryPath.split('/').slice(0, -1);
  const to = mediaPath.split('/');
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared++;
  const up = from.slice(shared).map(() => '..');
  const down = to.slice(shared);
  const path = [...up, ...down].join('/');
  return up.length === 0 ? `./${path}` : path;
}

/**
 * The library path a reference written in an entry points at, the other way round, for finding the files an entry uses at publish: a
 * `public` reference is under `public/`, a relative one is taken from the entry's folder. Nothing where it points out of the repository or
 * is not a reference to a file (an address with a scheme, or one that begins with `//`).
 */
export function pathReferredTo(reference: string, entryPath: string): string | undefined {
  const clean = reference.split(/[?#]/u)[0] ?? '';
  if (clean === '' || /^[a-z][a-z0-9+.-]*:/iu.test(clean) || clean.startsWith('//'))
    return undefined;
  const parts: string[] = clean.startsWith('/') ? ['public'] : entryPath.split('/').slice(0, -1);
  for (const part of clean.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (parts.length === 0) return undefined;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join('/');
}
