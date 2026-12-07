'use client';

import Link from 'next/link';
import { Badge, ButtonLink, DataTable, type DataTableColumn } from '@sovereignfs/ui';
import type { EntryRow, EntryState } from '@/src/entries/overview';
import { StartDraft } from './start-draft';

/** A row as the table draws it: an entry's, with its date already in words, said on the server the same way to everyone. */
export interface EntryTableRow extends EntryRow {
  readonly whenText: string;
  /** Its file, in its collection's folder, for a collection's page to show under its title. */
  readonly file?: string;
}

/** What a collection's page asks of the table: a column for each `summary` field the title and date do not say, and whether to date at all. */
export interface CollectionColumns {
  readonly summary: readonly { readonly name: string; readonly label: string }[];
  readonly dated: boolean;
}

const STATES: Readonly<Record<EntryState, string>> = {
  published: 'Published',
  draft: 'Draft',
  new: 'New, not published',
  deletion: 'Deleted in a draft',
  unreadable: 'Cannot be read here',
};

/**
 * **Entries in a table** (DESIGN.md §14): on the project's page every entry of the site, with its title, its collection, its date and where it
 * stands, newest first; on a collection's page (`collection`) its own, in the order its model lists them, with its file under its title and a
 * column for each of its `summary` fields. Any column puts them in another order. An entry in a draft opens the draft; one that is only
 * published starts a draft of it.
 */
export function EntriesTable({
  projectId,
  rows,
  collection,
}: {
  projectId: string;
  rows: readonly EntryTableRow[];
  collection?: CollectionColumns;
}) {
  const base = `/projects/${encodeURIComponent(projectId)}`;
  const draftOf = (id: string) => `${base}/drafts/${encodeURIComponent(id)}`;
  const title = (row: EntryTableRow) =>
    row.draftId === undefined ? row.title : <Link href={draftOf(row.draftId)}>{row.title}</Link>;
  const columns: DataTableColumn<EntryTableRow>[] = [
    {
      key: 'title',
      header: 'Title',
      sortable: true,
      sortValue: (row) => row.title.toLowerCase(),
      render: (row) =>
        collection ? (
          <span className="entry-cell">
            {title(row)}
            <span className="entry-path">{row.file ?? 'Not published yet'}</span>
          </span>
        ) : (
          title(row)
        ),
    },
    ...(collection
      ? collection.summary.map(({ name, label }): DataTableColumn<EntryTableRow> => ({
          key: `summary:${name}`,
          header: label,
          sortable: true,
          sortValue: (row) => row.summary?.[name]?.toLowerCase() ?? '',
          render: (row) => row.summary?.[name] ?? '',
        }))
      : [
          {
            key: 'collection',
            header: 'Collection',
            sortable: true,
            sortValue: (row: EntryTableRow) => row.collection.label.toLowerCase(),
            render: (row: EntryTableRow) => (
              <Link href={`${base}/collections/${encodeURIComponent(row.collection.name)}`}>
                {row.collection.label}
              </Link>
            ),
          },
        ]),
    ...(collection?.dated === false
      ? []
      : [
          {
            key: 'when',
            header: 'Date',
            sortable: true,
            // Undated entries last, newest first.
            sortValue: (row: EntryTableRow) => row.when ?? Number.MIN_SAFE_INTEGER,
            render: (row: EntryTableRow) => row.whenText,
          },
        ]),
    {
      key: 'state',
      header: 'Status',
      sortable: true,
      sortValue: (row) => STATES[row.state],
      render: (row) => (
        <>
          {STATES[row.state]}
          {row.ready ? (
            <>
              {' '}
              <Badge variant="status" status="active" uppercase={false}>
                Ready
              </Badge>
            </>
          ) : null}
        </>
      ),
    },
    {
      key: 'open',
      header: 'Actions',
      render: (row) =>
        row.draftId !== undefined ? (
          <ButtonLink href={draftOf(row.draftId)} variant="secondary">
            Continue
          </ButtonLink>
        ) : row.state === 'published' && row.path !== null ? (
          <StartDraft
            projectId={projectId}
            collection={row.collection.name}
            path={row.path}
            label="Edit"
            variant="secondary"
          />
        ) : null,
    },
  ];
  return (
    <DataTable
      columns={columns}
      data={[...rows]}
      getRowKey={(row) => row.key}
      // A collection is in the order its model gives it (`sort`), which the table keeps until a column is chosen.
      {...(collection ? {} : { defaultSortKey: 'when', defaultSortDirection: 'desc' as const })}
    />
  );
}
