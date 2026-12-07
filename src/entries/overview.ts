import type { Draft } from '../drafts/store';
import type { Collection } from '../site/schema';
import { titleOf } from './filename';
import { dateOf, type ListedEntry } from './list';

/**
 * **Every entry of a project, in one list** (DESIGN.md §14): the project's page shows the entries of all its collections together, each with
 * where it stands — published as it is, in a draft, a new one not yet published, or one a draft deletes. Pure: the entries are read at the
 * branch's head (`viewSite` with `entries`) and the drafts from Plainwrite's own records.
 */
export type EntryState = 'published' | 'draft' | 'new' | 'deletion' | 'unreadable';

export interface EntryRow {
  /** What names the row: the entry's path in the repository, or the draft's id for a new one. */
  readonly key: string;
  readonly title: string;
  readonly collection: { readonly name: string; readonly label: string };
  /** The entry's path in the repository; none for a new entry, which has none until it is published. */
  readonly path: string | null;
  /** When it is dated, in milliseconds (`dateOf`). */
  readonly when?: number;
  readonly state: EntryState;
  /** Its draft is marked ready for an editor to publish. */
  readonly ready: boolean;
  readonly draftId?: string;
  /**
   * What the collection's `summary` fields that have a column of their own say (`summaryFields`), as the draft has them where there is one:
   * only where asked for, by a collection's page.
   */
  readonly summary?: Readonly<Record<string, string>>;
}

const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });

/** An entry's date as a table says it (`2 Mar 2026`), the same way to everyone, whatever the server's own place; nothing for an undated one. */
export const dayText = (when: number | undefined): string =>
  when === undefined ? '' : day.format(when);

/** A field's value as a table's cell says it, in a line: a list's items joined, a yes or a no, and nothing for what has no words. */
export function cellText(value: unknown): string {
  if (Array.isArray(value))
    return value
      .map(cellText)
      .filter((each) => each !== '')
      .join(', ');
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return '';
}

/**
 * The collection's `summary` fields that a table of its entries gives a column each, by their label: all but the one its title is read from
 * (`title`, else the summary's first text) and the date it is dated by (`dateOf`), which have the Title and Date columns.
 */
export function summaryFields(
  collection: Collection,
): readonly { readonly name: string; readonly label: string }[] {
  const summary = collection.summary ?? [];
  const typeOf = (name: string) => collection.fields.find((field) => field.name === name)?.type;
  const titled =
    summary.includes('title') || typeOf('title') !== undefined
      ? 'title'
      : summary.find((name) => typeOf(name) === 'text' || typeOf(name) === 'number');
  const sorted = collection.sort?.field;
  const dated =
    sorted !== undefined && typeOf(sorted) === 'date'
      ? sorted
      : collection.fields.find((field) => field.type === 'date')?.name;
  return summary
    .filter((name) => name !== titled && name !== dated)
    .map((name) => ({
      name,
      label: collection.fields.find((field) => field.name === name)?.label ?? name,
    }));
}

/** The rows of every collection's entries and of the drafts of new ones: each collection's in its list's order, its new drafts after them. */
export function projectEntries(
  collections: readonly {
    readonly collection: Collection;
    readonly entries: readonly ListedEntry[];
  }[],
  drafts: readonly Draft[],
  { summary = false }: { readonly summary?: boolean } = {},
): EntryRow[] {
  return collections.flatMap(({ collection, entries }) => {
    const label = { name: collection.name, label: collection.label ?? collection.name };
    const columns = summary ? summaryFields(collection) : [];
    const cells = (fields: Readonly<Record<string, unknown>>) =>
      summary
        ? { summary: Object.fromEntries(columns.map(({ name }) => [name, cellText(fields[name])])) }
        : {};
    const mine = drafts.filter((draft) => draft.collection === collection.name);
    const byPath = new Map(
      mine.flatMap((draft) => (draft.path === null ? [] : [[draft.path, draft] as const])),
    );
    const listed = entries.map((entry): EntryRow => {
      const draft = byPath.get(entry.path);
      const when = draft ? (dateOf(collection, draft.fields) ?? entry.when) : entry.when;
      return {
        key: entry.path,
        // What the draft calls it, where there is one: it is what the entry will say once published.
        title: (draft && titleOf(collection, draft.fields)) || entry.title,
        collection: label,
        path: entry.path,
        ...(when === undefined ? {} : { when }),
        state: draft
          ? draft.kind === 'delete'
            ? 'deletion'
            : 'draft'
          : entry.problem
            ? 'unreadable'
            : 'published',
        ready: draft?.ready ?? false,
        ...(draft ? { draftId: draft.id } : {}),
        // A deletion's draft holds no fields: the entry says what it says until it is gone.
        ...cells(draft && draft.kind !== 'delete' ? draft.fields : entry.fields),
      };
    });
    const fresh = mine
      .filter((draft) => draft.path === null)
      .map((draft): EntryRow => {
        const when = dateOf(collection, draft.fields);
        return {
          key: draft.id,
          title: titleOf(collection, draft.fields) || 'Untitled',
          collection: label,
          path: null,
          ...(when === undefined ? {} : { when }),
          state: 'new',
          ready: draft.ready,
          draftId: draft.id,
          ...cells(draft.fields),
        };
      });
    return [...listed, ...fresh];
  });
}
