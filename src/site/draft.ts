import type { AstroDraft, Note } from '../astro/parse';
import type { Collection, Field, Site } from './schema';

/**
 * A first `plainwrite.json` for a site that has none (DESIGN.md §6.3), made from what was read: its content config, or its folders. The
 * owner changes what they like before it is committed. Pure.
 */
export interface Draft {
  readonly site: Site;
  /** What could not be seen, for the owner to fill. */
  readonly notes: readonly Note[];
}

/** `blog-posts` and `blogPosts` as a person writes them. */
export function labelFor(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The collection as the file holds it, with what its fields suggest for new entries and its list. */
export function collectionOf(
  name: string,
  folder: string,
  pattern: Collection['pattern'],
  fields: Field[],
  format: 'md' | 'mdx' = 'md',
): Collection {
  const title = fields.find((field) => field.name === 'title' && field.type === 'text');
  const date = fields.find((field) => field.type === 'date');
  const summary = [title?.name, date?.name].filter((each): each is string => each !== undefined);
  return {
    name,
    label: labelFor(name),
    folder,
    ...(pattern === undefined ? {} : { pattern }),
    create: { format, filename: '{slug}' },
    fields,
    ...(summary.length > 0 ? { summary } : {}),
    ...(date ? { sort: { field: date.name, order: 'desc' as const } } : {}),
  };
}

/** Where uploads go: the folder Astro's templates keep images in, or the public one for a site without it. */
function mediaFor(paths: readonly string[]): Site['media'] {
  return paths.some((path) => path.startsWith('src/'))
    ? { folder: 'src/assets', reference: 'relative' }
    : { folder: 'public/media', reference: 'public' };
}

export function siteOf(
  branch: string,
  paths: readonly string[],
  collections: Collection[],
  schemaUrl: string,
): Site {
  return {
    $schema: schemaUrl,
    version: 1,
    engine: 'astro',
    branch,
    media: mediaFor(paths),
    collections,
  };
}

export function draftFromAstro(
  astro: AstroDraft,
  branch: string,
  paths: readonly string[],
  schemaUrl: string,
): Draft {
  const notes = [...astro.notes];
  const collections = astro.collections.flatMap((read) => {
    if (read.folder === undefined) {
      notes.push({
        line: 0,
        collection: read.name,
        message: `"${read.name}" is left out until its folder is said in plainwrite.json.`,
      });
      return [];
    }
    return [collectionOf(read.name, read.folder, read.pattern, read.fields)];
  });
  // A reference to a collection left out is left out with it.
  const names = new Set(collections.map((collection) => collection.name));
  const keep = (fields: Field[]): Field[] =>
    fields.flatMap((field): Field[] => {
      if (field.type === 'object') return [{ ...field, fields: keep(field.fields) }];
      return field.type === 'reference' && !names.has(field.collection) ? [] : [field];
    });
  const kept = collections.map((collection) => {
    const fields = keep(collection.fields);
    return collectionOf(collection.name, collection.folder, collection.pattern, fields);
  });
  return { site: siteOf(branch, paths, kept, schemaUrl), notes };
}
