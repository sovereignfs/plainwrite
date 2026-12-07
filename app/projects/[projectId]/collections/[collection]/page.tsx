import { ProjectFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { notFound } from 'next/navigation';
import { requirePerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { listDrafts } from '@/src/drafts/store';
import { viewEntries } from '@/src/entries/service';
import { filterEntries, matchesText } from '@/src/entries/list';
import { dayText, projectEntries, summaryFields } from '@/src/entries/overview';
import { getProject } from '@/src/projects/projects';
import { tokenDeps } from '@/src/tokens/server';
import { Alert, Button, ButtonLink, EmptyState, Input, PageHeader } from '../../../../ui';
import { EntriesTable } from '../../entries-table';
import { StartDraft } from '../../start-draft';

export const dynamic = 'force-dynamic';

/** The entry's file in its collection's folder, as the collection's page shows it under its title. */
const fileIn = (folder: string, path: string) =>
  path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : path;

const counted = (n: number) => `${n} ${n === 1 ? 'entry' : 'entries'}`;

/**
 * A collection's entries (DESIGN.md §14), in a table as the project's page has every entry of the site: in the order its model lists them, a
 * column for each of its `summary` fields, where each stands, drafts of new ones among them, a filter by text and _New_.
 */
export default async function CollectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string; collection: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectId, collection: name } = await params;
  const from = `/projects/${encodeURIComponent(projectId)}/collections/${encodeURIComponent(name)}`;
  const { person } = await requirePerson(from);
  const database = await getDatabase();
  const project = await getProject(database, person.id, projectId);
  if (!project) notFound();
  const view = await viewEntries(await tokenDeps(), person.id, project.id, name);
  if (view.status === 'not-found') notFound();
  const found = (await searchParams).q;
  const query = typeof found === 'string' ? found.slice(0, 200) : '';
  if (view.status !== 'listed') {
    return (
      <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
        <Page>
          <PageHeader title={name} />
          <Alert variant={view.status === 'unreachable' ? 'error' : 'warning'}>
            {view.status === 'unreachable'
              ? view.message
              : view.status === 'needs-token'
                ? 'The project’s owner has to give a GitHub token first.'
                : view.status === 'no-repository'
                  ? 'The project has no repository yet.'
                  : 'The site has no usable plainwrite.json yet.'}
          </Alert>
        </Page>
      </ProjectFrame>
    );
  }
  const label = view.collection.label ?? view.collection.name;
  const drafts = await listDrafts(database, person.id, project.id);
  const all = projectEntries([{ collection: view.collection, entries: view.entries }], drafts, {
    summary: true,
  }).map((row) => ({
    ...row,
    whenText: dayText(row.when),
    ...(row.path === null ? {} : { file: fileIn(view.collection.folder, row.path) }),
  }));
  const matched = query
    ? new Set(filterEntries(view.entries, query).map(({ path }) => path))
    : null;
  // A new entry's draft has no file to look through yet: its title is what it is found by.
  const rows = matched
    ? all.filter((row) =>
        row.path === null ? matchesText([row.title], query) : matched.has(row.path),
      )
    : all;
  const newEntry = (variant: 'primary' | 'secondary') => (
    <StartDraft
      projectId={project.id}
      collection={view.collection.name}
      label="New entry"
      variant={variant}
    />
  );
  return (
    <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
      <Page>
        <PageHeader
          title={label}
          description={
            query ? `${rows.length} of ${counted(all.length)} match.` : counted(all.length)
          }
          action={newEntry('primary')}
        />
        {all.length === 0 ? (
          <EmptyState
            icon="file-text"
            heading="No entries yet"
            description={`What ${label} holds is listed here, with drafts of new entries.`}
            action={newEntry('secondary')}
          />
        ) : (
          <>
            <form method="get" role="search" aria-label={`Filter ${label}`} className="filter">
              <Input
                name="q"
                type="search"
                className="filter-box"
                defaultValue={query}
                aria-label="Filter entries"
                placeholder="Title, file or field"
              />
              <Button type="submit" variant="secondary">
                Filter
              </Button>
              {query ? (
                <ButtonLink href={from} variant="ghost">
                  Clear
                </ButtonLink>
              ) : null}
            </form>
            {rows.length === 0 ? (
              <p className="filter-none">No entry matches “{query}”.</p>
            ) : (
              <EntriesTable
                projectId={project.id}
                rows={rows}
                collection={{
                  summary: summaryFields(view.collection),
                  dated: view.collection.fields.some((field) => field.type === 'date'),
                }}
              />
            )}
          </>
        )}
      </Page>
    </ProjectFrame>
  );
}
