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
}

/** The rows of every collection's entries and of the drafts of new ones: each collection's in its list's order, its new drafts after them. */
export function projectEntries(
  collections: readonly {
    readonly collection: Collection;
    readonly entries: readonly ListedEntry[];
  }[],
  drafts: readonly Draft[],
): EntryRow[] {
  return collections.flatMap(({ collection, entries }) => {
    const label = { name: collection.name, label: collection.label ?? collection.name };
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
        };
      });
    return [...listed, ...fresh];
  });
}
