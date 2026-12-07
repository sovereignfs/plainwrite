import { ProjectFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { notFound } from 'next/navigation';
import { requirePerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { listDrafts } from '@/src/drafts/store';
import { viewEntries } from '@/src/entries/service';
import { filterEntries, type ListedEntry } from '@/src/entries/list';
import { getProject } from '@/src/projects/projects';
import { tokenDeps } from '@/src/tokens/server';
import { Alert, ButtonLink, PageHeader } from '../../../../ui';
import { StartDraft } from '../../start-draft';

export const dynamic = 'force-dynamic';

const shown = (value: unknown): string =>
  Array.isArray(value)
    ? value.map(shown).join(', ')
    : value === null || value === undefined
      ? ''
      : String(value);

/** What the list shows of an entry: the collection's `summary` fields, then its file. */
function summaryOf(entry: ListedEntry, summary: readonly string[] | undefined): string {
  const parts = (summary ?? [])
    .map((name) => shown(entry.fields[name]))
    .filter((part) => part !== '');
  return parts.length > 0 ? parts.join(' · ') : entry.id;
}

/** A collection's entries (DESIGN.md §14): as its model says to list them, with a mark on those that have a draft, a filter and _New_. */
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
  const base = `/projects/${encodeURIComponent(project.id)}`;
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
  const drafts = new Map(
    (await listDrafts(database, person.id, project.id))
      .filter((draft) => draft.collection === view.collection.name && draft.path !== null)
      .map((draft) => [draft.path as string, draft]),
  );
  const entries = query ? filterEntries(view.entries, query) : view.entries;
  return (
    <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
      <Page>
        <PageHeader title={view.collection.label ?? view.collection.name} />
        <p>
          <StartDraft projectId={project.id} collection={view.collection.name} label="New" />
        </p>
        <form method="get" role="search" className="filter">
          <label htmlFor="q">Filter</label>
          <input id="q" name="q" type="search" defaultValue={query} />
          <button type="submit">Filter</button>
        </form>
        {entries.length === 0 ? (
          <p>{query ? 'No entry matches.' : 'This collection has no entries yet.'}</p>
        ) : (
          <ul className="entries">
            {entries.map((entry) => {
              const draft = drafts.get(entry.path);
              return (
                <li key={entry.path}>
                  <span className="entry-title">{summaryOf(entry, view.collection.summary)}</span>
                  <code className="entry-path">{entry.file}</code>
                  {entry.problem ? (
                    <span className="entry-note">Its fields cannot be read here.</span>
                  ) : null}
                  {draft ? (
                    <span className="entry-mark">Draft{draft.ready ? ' · ready' : ''}</span>
                  ) : null}
                  {draft ? (
                    <ButtonLink
                      href={`${base}/drafts/${encodeURIComponent(draft.id)}`}
                      variant="secondary"
                    >
                      Continue
                    </ButtonLink>
                  ) : entry.problem ? null : (
                    <StartDraft
                      projectId={project.id}
                      collection={view.collection.name}
                      path={entry.path}
                      label="Edit"
                      variant="secondary"
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Page>
    </ProjectFrame>
  );
}
