import type { Collection, Field } from '../site/schema';
import { instantOf } from './dates';
import { EntryError } from './error';
import { titleOf } from './filename';
import { type FrontmatterProblem, readEntry } from './file';
import { pathId, slugId } from './id';
import { isRecord } from './values';

/**
 * **A collection's list** (DESIGN.md §7.1, §14): what is read of each entry's file, and from that the entries with the fields the list
 * shows, in its order, and those a text is found in. Pure.
 */

/** A frontmatter's value as a list holds it: what JSON holds, so that what is kept of it reads back as it was. */
export type Value =
  string | number | boolean | null | readonly Value[] | { readonly [key: string]: Value };

/** Why a listed file's fields were not read: what its frontmatter is, or a file that is not UTF-8. `too_large` also says so of a file. */
export type ListedProblem = FrontmatterProblem | 'encoding';

/** What is read of a file for the lists it may be in: it is the same for a file's bytes wherever they are, so it is kept under their SHA. */
export type EntryRecord =
  | { readonly fields: Readonly<Record<string, Value>>; readonly slug?: string }
  | { readonly problem: ListedProblem };

export interface FoundFile {
  /** The file's path in the repository. */
  readonly path: string;
  /** Its path under the collection's folder. */
  readonly file: string;
  /** Its blob's SHA. */
  readonly sha: string;
  readonly record: EntryRecord;
}

export interface ListedEntry {
  /** What names the entry here, since two files may have one id: its file's path in the repository. */
  readonly path: string;
  readonly file: string;
  readonly sha: string;
  /** The id Astro gives it, which a `reference` names. */
  readonly id: string;
  /** Another file of the collection has the same id, and Astro keeps only one of them. */
  readonly duplicate: boolean;
  /** The values of the collection's `summary` and `sort` fields that the file has. */
  readonly fields: Readonly<Record<string, Value>>;
  /** What it is called, for a list of every collection's entries: the text its title is read from (`titleOf`), else its id. */
  readonly title: string;
  /** When it is dated, in milliseconds: by its `sort` field where that is a date, else by its first date field that holds one. */
  readonly when?: number;
  /** Why the file's fields were not read: then it has none here, and its id is its path's, whatever `slug` it may say. */
  readonly problem?: ListedProblem;
}

function plain(value: unknown): Value {
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  // JSON has no infinity, and no minus zero.
  if (typeof value === 'number') return Number.isFinite(value) ? value + 0 : String(value);
  if (typeof value === 'bigint') return String(value);
  if (Array.isArray(value)) return value.map(plain);
  if (isRecord(value)) return plainRecord(value);
  // What only a YAML tag makes of a value (`!!binary`, `!!set`) is nothing a list shows.
  return null;
}

const plainRecord = (value: Record<string, unknown>): Record<string, Value> =>
  Object.fromEntries(Object.entries(value).map(([key, each]) => [key, plain(each)]));

export function readRecord(bytes: Uint8Array): EntryRecord {
  let entry;
  try {
    entry = readEntry(bytes);
  } catch (error) {
    if (error instanceof EntryError) return { problem: 'encoding' };
    throw error;
  }
  if (!entry.fields) return { problem: entry.problem ?? 'yaml' };
  const slug = slugId(entry.fields.slug);
  return { ...(slug === undefined ? {} : { slug }), fields: plainRecord(entry.fields) };
}

type Key = number | string | undefined;

/** What a value is put in order by, as its field's type has it; nothing where it is not of that type. */
function keyOf(value: Value | undefined, type: Field['type'] | undefined): Key {
  if (value === undefined || value === null) return undefined;
  if (type === 'date') return typeof value === 'string' ? instantOf(value) : undefined;
  if (type === 'number') {
    // A site may write a number as text, where its schema turns it into one.
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    return typeof number === 'number' && Number.isFinite(number) ? number : undefined;
  }
  if (Array.isArray(value)) return value.join(', ');
  return typeof value === 'object' ? undefined : String(value);
}

const words = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Paths in one order wherever the server is. */
const byPath = (one: ListedEntry, two: ListedEntry) =>
  one.path < two.path ? -1 : one.path > two.path ? 1 : 0;

/** As the collection's `sort` says, those without that value last either way, and by path where it says nothing or two are alike. */
function inOrder(collection: Collection, entries: ListedEntry[]): ListedEntry[] {
  const { sort } = collection;
  if (!sort) return entries.sort(byPath);
  const type = collection.fields.find((field) => field.name === sort.field)?.type;
  const way = sort.order === 'desc' ? -1 : 1;
  const keys = new Map(
    entries.map((entry) => [
      entry,
      Object.hasOwn(entry.fields, sort.field) ? keyOf(entry.fields[sort.field], type) : undefined,
    ]),
  );
  return entries.sort((one, two) => {
    const [a, b] = [keys.get(one), keys.get(two)];
    if (a === undefined || b === undefined) {
      return a === b ? byPath(one, two) : a === undefined ? 1 : -1;
    }
    const by =
      typeof a === 'number' && typeof b === 'number' ? a - b : words.compare(String(a), String(b));
    return by === 0 ? byPath(one, two) : by * way;
  });
}

/** When the entry is dated: the `sort` field first where it is a date, then the collection's other date fields in their order. */
export function dateOf(
  collection: Collection,
  fields: Readonly<Record<string, unknown>>,
): number | undefined {
  const dates = collection.fields.filter((field) => field.type === 'date').map(({ name }) => name);
  const sorted = collection.sort?.field;
  const first = sorted !== undefined && dates.includes(sorted) ? [sorted] : [];
  for (const name of [...first, ...dates.filter((each) => each !== sorted)]) {
    const value = fields[name];
    const at = typeof value === 'string' ? instantOf(value) : undefined;
    if (at !== undefined) return at;
  }
  return undefined;
}

/** A collection's entries from what was found and read of them. */
export function entryList(collection: Collection, found: readonly FoundFile[]): ListedEntry[] {
  const shown = [
    ...new Set([
      ...(collection.summary ?? []),
      ...(collection.sort ? [collection.sort.field] : []),
    ]),
  ];
  const entries = found.map(({ path, file, sha, record }) => {
    const read = 'fields' in record ? record : undefined;
    const fields = read?.fields ?? {};
    const id = read?.slug ?? pathId(file);
    const when = dateOf(collection, fields);
    return {
      path,
      file,
      sha,
      id,
      title: titleOf(collection, fields) || id,
      ...(when === undefined ? {} : { when }),
      fields: Object.fromEntries(
        shown.flatMap((name) =>
          Object.hasOwn(fields, name) ? [[name, fields[name] as Value]] : [],
        ),
      ),
      ...('problem' in record ? { problem: record.problem } : {}),
    };
  });
  const times = new Map<string, number>();
  for (const { id } of entries) times.set(id, (times.get(id) ?? 0) + 1);
  return inOrder(
    collection,
    entries.map((entry) => ({ ...entry, duplicate: (times.get(entry.id) ?? 0) > 1 })),
  );
}

/** The texts and numbers a value holds. */
function textsOf(value: Value): string[] {
  if (typeof value === 'string' || typeof value === 'number') return [String(value)];
  if (typeof value !== 'object' || value === null) return [];
  return Object.values(value as Record<string, Value>).flatMap(textsOf);
}

const folded = (text: string) => text.normalize('NFC').toLowerCase();

/**
 * The entries in whose id, file name or listed fields every word of `text` is found, in either case and in their order. Only what has been
 * read is looked through: nothing is read for it.
 */
export function filterEntries(entries: readonly ListedEntry[], text: string): ListedEntry[] {
  return entries.filter((entry) =>
    matchesText([entry.id, entry.file, ...Object.values(entry.fields).flatMap(textsOf)], text),
  );
}

/** Whether every word of `text` is found in what is given, in either case: the filter's test, for a draft's title as for an entry. */
export function matchesText(texts: readonly string[], text: string): boolean {
  const wanted = folded(text).split(/\s+/).filter(Boolean);
  const there = folded(texts.join('\n'));
  return wanted.every((word) => there.includes(word));
}
