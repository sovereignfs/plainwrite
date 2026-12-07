'use client';

import Link from 'next/link';
import { Badge, ButtonLink, DataTable, type DataTableColumn } from '@sovereignfs/ui';
import type { EntryRow, EntryState } from '@/src/entries/overview';
import { StartDraft } from './start-draft';

/** A row as the table draws it: an entry's, with its date already in words, said on the server the same way to everyone. */
export interface EntryTableRow extends EntryRow {
  readonly whenText: string;
}

const STATES: Readonly<Record<EntryState, string>> = {
  published: 'Published',
  draft: 'Draft',
  new: 'New, not published',
  deletion: 'Deleted in a draft',
  unreadable: 'Cannot be read here',
};

/**
 * **Every entry of the project, in a table** (DESIGN.md §14): its title, its collection, its date and where it stands, newest first and put in
 * another order by any column. An entry in a draft opens the draft; one that is only published starts a draft of it, as a collection's list
 * does.
 */
export function EntriesTable({
  projectId,
  rows,
}: {
  projectId: string;
  rows: readonly EntryTableRow[];
}) {
  const base = `/projects/${encodeURIComponent(projectId)}`;
  const draftOf = (id: string) => `${base}/drafts/${encodeURIComponent(id)}`;
  const columns: DataTableColumn<EntryTableRow>[] = [
    {
      key: 'title',
      header: 'Title',
      sortable: true,
      sortValue: (row) => row.title.toLowerCase(),
      render: (row) =>
        row.draftId === undefined ? (
          row.title
        ) : (
          <Link href={draftOf(row.draftId)}>{row.title}</Link>
        ),
    },
    {
      key: 'collection',
      header: 'Collection',
      sortable: true,
      sortValue: (row) => row.collection.label.toLowerCase(),
      render: (row) => (
        <Link href={`${base}/collections/${encodeURIComponent(row.collection.name)}`}>
          {row.collection.label}
        </Link>
      ),
    },
    {
      key: 'when',
      header: 'Date',
      sortable: true,
      // Undated entries last, newest first.
      sortValue: (row) => row.when ?? Number.MIN_SAFE_INTEGER,
      render: (row) => row.whenText,
    },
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
      defaultSortKey="when"
      defaultSortDirection="desc"
    />
  );
}
