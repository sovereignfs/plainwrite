import type { AstroDraft } from '../astro/parse';
import { collectionOf } from './draft';
import type { Collection, Field, Site } from './schema';

/**
 * Where a site's content config and its `plainwrite.json` have come to differ (DESIGN.md §6.5): a collection or a required field that one
 * has and the other has not, and a field of another kind. Each comes with the change to the file that would end it, **which is only ever
 * drafted: the file wins, and nothing changes until the owner commits it.** What the reader could not see is never called missing. Pure.
 */
export type Fix =
  | { readonly kind: 'add-collection'; readonly collection: Collection }
  | { readonly kind: 'remove-collection' }
  | { readonly kind: 'add-field'; readonly field: Field }
  | { readonly kind: 'remove-field' }
  | { readonly kind: 'require' }
  /** The field as Astro has it, in place of what the file says of it. */
  | { readonly kind: 'retype'; readonly field: Field };

export interface Drift {
  /** The same for the same difference, so that it can be named in an address. */
  readonly id: string;
  readonly collection: string;
  /** The field's place in the collection, such as `author` or `meta.title`; nothing for the collection itself. */
  readonly path: readonly string[];
  readonly message: string;
  readonly fix: Fix;
}

const kindOf = (field: Field) => (field.type === 'list' ? `list of ${field.of}` : field.type);

export function compare(site: Site, astro: AstroDraft): Drift[] {
  const out: Drift[] = [];
  const add = (collection: string, path: string[], what: string, message: string, fix: Fix) =>
    out.push({ id: [what, collection, ...path].join(':'), collection, path, message, fix });

  const ours = new Map(site.collections.map((collection) => [collection.name, collection]));
  // A note about no collection in particular means some of them may be out of sight.
  const allSeen = astro.notes.every((note) => note.collection !== undefined);
  const theirs = new Set(astro.collections.map((collection) => collection.name));

  for (const read of astro.collections) {
    const mine = ours.get(read.name);
    if (!mine) {
      if (read.folder === undefined) continue;
      add(
        read.name,
        [],
        'collection-missing',
        `“${read.name}” is a collection in Astro and not in Plainwrite.`,
        {
          kind: 'add-collection',
          collection: collectionOf(read.name, read.folder, read.pattern, read.fields),
        },
      );
      continue;
    }
    const whole = astro.notes.every((note) => note.collection !== read.name);
    fields(read.name, [], mine.fields, read.fields, whole);
  }
  if (allSeen) {
    for (const name of ours.keys()) {
      // One the reader saw and could not read is in Astro all the same.
      if (theirs.has(name) || astro.notes.some((note) => note.collection === name)) continue;
      add(
        name,
        [],
        'collection-extra',
        `“${name}” is a collection in Plainwrite and not in Astro.`,
        {
          kind: 'remove-collection',
        },
      );
    }
  }
  return out;

  function fields(
    collection: string,
    above: string[],
    mine: readonly Field[],
    read: readonly Field[],
    whole: boolean,
  ): void {
    const have = new Map(mine.map((field) => [field.name, field]));
    for (const field of read) {
      const path = [...above, field.name];
      const name = `${collection}.${path.join('.')}`;
      const found = have.get(field.name);
      if (!found) {
        if (field.required) {
          add(
            collection,
            path,
            'field-missing',
            `“${name}” is required in Astro and not in Plainwrite.`,
            {
              kind: 'add-field',
              field,
            },
          );
        }
        continue;
      }
      if (kindOf(found) !== kindOf(field)) {
        add(
          collection,
          path,
          'field-type',
          `“${name}” is a ${kindOf(field)} in Astro and a ${kindOf(found)} in Plainwrite.`,
          {
            kind: 'retype',
            field,
          },
        );
        continue;
      }
      if (field.required && !found.required) {
        add(
          collection,
          path,
          'field-optional',
          `“${name}” is required in Astro and not in Plainwrite.`,
          {
            kind: 'require',
          },
        );
      }
      if (found.type === 'object' && field.type === 'object') {
        fields(collection, path, found.fields, field.fields, whole);
      }
    }
    // Only where everything of the collection was read can something be said not to be there.
    if (!whole) return;
    const known = new Set(read.map((field) => field.name));
    for (const field of mine) {
      if (!field.required || known.has(field.name)) continue;
      const path = [...above, field.name];
      add(
        collection,
        path,
        'field-extra',
        `“${collection}.${path.join('.')}” is required in Plainwrite and is not in Astro.`,
        {
          kind: 'remove-field',
        },
      );
    }
  }
}

type Json = Record<string, unknown>;

/**
 * The file's text with one difference ended, everything else as it was, in the file's own indentation. Nothing, where the text no longer
 * has what the change is about.
 */
export function applyFix(text: string, drift: Drift): string | undefined {
  let site: { collections?: Json[] } & Json;
  try {
    site = JSON.parse(text.replace(/^\uFEFF/, '')) as typeof site;
  } catch {
    return undefined;
  }
  const collections = site.collections;
  if (!Array.isArray(collections)) return undefined;
  const { fix, path } = drift;
  const at = collections.findIndex((each) => each.name === drift.collection);
  if (fix.kind === 'add-collection') {
    if (at !== -1) return undefined;
    collections.push(fix.collection as unknown as Json);
  } else {
    if (at === -1) return undefined;
    if (fix.kind === 'remove-collection') collections.splice(at, 1);
    else if (!changeField(collections[at] as Json, path, fix)) return undefined;
  }
  const indent = /\n([ \t]+)"/.exec(text)?.[1] ?? '  ';
  return `${JSON.stringify(site, null, indent)}\n`;
}

function changeField(collection: Json, path: readonly string[], fix: Fix): boolean {
  let owner: Json = collection;
  for (const name of path.slice(0, -1)) {
    const next = (owner.fields as Json[] | undefined)?.find((field) => field.name === name);
    if (!next) return false;
    owner = next;
  }
  const fields = owner.fields as Json[] | undefined;
  const name = path.at(-1);
  if (!fields || name === undefined) return false;
  const at = fields.findIndex((field) => field.name === name);
  if (fix.kind === 'add-field') {
    if (at !== -1) return false;
    fields.push(fix.field as unknown as Json);
    return true;
  }
  const found = fields[at];
  if (!found) return false;
  if (fix.kind === 'require') found.required = true;
  else if (fix.kind === 'retype') {
    // What the owner wrote of the field for people stays.
    const { label, help, hidden } = found;
    fields[at] = JSON.parse(JSON.stringify({ ...fix.field, label, help, hidden })) as Json;
  } else if (fix.kind === 'remove-field') {
    fields.splice(at, 1);
    if (owner === collection) forget(collection, name);
  }
  return true;
}

/** A field gone from a collection is gone from what lists and sorts by it. */
function forget(collection: Json, name: string): void {
  const summary = (collection.summary as string[] | undefined)?.filter((each) => each !== name);
  if (summary?.length) collection.summary = summary;
  else delete collection.summary;
  if ((collection.sort as { field?: string } | undefined)?.field === name) delete collection.sort;
}
