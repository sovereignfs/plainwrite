import { folderPath } from '../provider/names';
import { isWritablePath } from '../publish/paths';
import { type Collection, DEFAULT_PATTERN } from '../site/schema';
import { entryFiles } from './match';

/**
 * **Where a new or renamed entry's file goes** (DESIGN.md §6.1, §7.5): the collection's `create.filename`, whose placeholders are `{slug}`,
 * `{yyyy}`, `{mm}`, `{dd}` and the names of its fields, under its folder, with the extension of the format. Pure: what the entry holds and
 * the day, nothing else.
 *
 * `{slug}` is the entry's title made into a name: the field called `title`, else the first of the list's fields, else the first text field.
 * The date is the first date field's, else the day it is made. A field's text is made into a name as the slug is.
 */
const LONGEST_SLUG = 80;

/** Text as a part of a file name: lower case, letters and digits, hyphens between. */
export function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, LONGEST_SLUG)
    .replace(/-+$/u, '');
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;

/** The field a title is read from. */
export function titleOf(collection: Collection, fields: Readonly<Record<string, unknown>>): string {
  const candidates = [
    'title',
    ...(collection.summary ?? []),
    ...collection.fields.filter((field) => field.type === 'text').map((field) => field.name),
  ];
  for (const name of candidates) {
    const value = text(fields[name]);
    if (value !== undefined && slugify(value) !== '') return value;
  }
  return '';
}

/**
 * The field an entry's title is written in, which the editor draws as the entry's title above its body: the first of `titleOf`'s candidates
 * that is a shown text field of one line. None where the collection has no such field, and every field stays in the form.
 */
export function titleFieldOf(collection: Collection): string | undefined {
  const candidates = [
    'title',
    ...(collection.summary ?? []),
    ...collection.fields.filter((field) => field.type === 'text').map((field) => field.name),
  ];
  return candidates.find((name) => {
    const field = collection.fields.find((each) => each.name === name);
    return field?.type === 'text' && field.multiline !== true && field.hidden !== true;
  });
}

/** The year, month and day of the first date field that holds one, as that field's text says them, else of `today` in UTC. */
function dayOf(
  collection: Collection,
  fields: Readonly<Record<string, unknown>>,
  today: Date,
): readonly [string, string, string] {
  for (const field of collection.fields) {
    if (field.type !== 'date') continue;
    const value = fields[field.name];
    const given = value instanceof Date ? value.toISOString() : text(value);
    const match = given === undefined ? null : /^(\d{4})-(\d{2})-(\d{2})/u.exec(given);
    if (match) return [match[1] as string, match[2] as string, match[3] as string];
  }
  const iso = today.toISOString();
  return [iso.slice(0, 4), iso.slice(5, 7), iso.slice(8, 10)];
}

export type NewPath =
  { readonly ok: true; readonly path: string } | { readonly ok: false; readonly error: string };

export function newEntryPath(
  collection: Collection,
  fields: Readonly<Record<string, unknown>>,
  today: Date,
): NewPath {
  const format = collection.create?.format ?? 'md';
  const template = collection.create?.filename ?? '{slug}';
  const folder = folderPath(collection.folder);
  if (folder === undefined)
    return { ok: false, error: 'The collection’s folder is not a path in the repository.' };
  const slug = slugify(titleOf(collection, fields));
  if (slug === '') {
    return { ok: false, error: 'Give the entry a title, so that its file can be named.' };
  }
  const [yyyy, mm, dd] = dayOf(collection, fields, today);
  const name = template.replace(/\{([^{}]*)\}/gu, (_whole, key: string) => {
    if (key === 'slug') return slug;
    if (key === 'yyyy') return yyyy;
    if (key === 'mm') return mm;
    if (key === 'dd') return dd;
    return slugify(text(fields[key]) ?? '');
  });
  // A field that is empty leaves a hole: a name with an empty part or an empty end is not one.
  if (name.split('/').some((part) => part === '' || part.startsWith('-') || part.endsWith('-'))) {
    return { ok: false, error: 'A field the file name is made from is empty.' };
  }
  const path = `${folder === '' ? '' : `${folder}/`}${name}.${format}`;
  return checkPath(collection, path);
}

/** Whether `path` is a file this collection edits: under its folder, one of its entries by its pattern, and one that may be written. */
export function checkPath(collection: Collection, path: string): NewPath {
  const folder = folderPath(collection.folder);
  if (folder === undefined || !isWritablePath(path)) {
    return { ok: false, error: 'That is not a path Plainwrite writes to.' };
  }
  const prefix = folder === '' ? '' : `${folder}/`;
  if (!path.startsWith(prefix) || !/\.mdx?$/u.test(path)) {
    return {
      ok: false,
      error: `An entry of ${collection.label ?? collection.name} is a .md or .mdx file in ${folder === '' ? 'the repository' : folder}.`,
    };
  }
  const inside = path.slice(prefix.length);
  if (entryFiles([inside], collection.pattern ?? DEFAULT_PATTERN).length === 0) {
    return {
      ok: false,
      error: 'That file name is not one of this collection’s entries by its pattern.',
    };
  }
  return { ok: true, path };
}
