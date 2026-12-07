import { may, type Role } from '@/src/access/membership';
import type { SiteView } from '@/src/site/service';
import { Alert, ButtonLink, EmptyState } from '../../ui';
import { EntriesTable, type EntryTableRow } from './entries-table';
import { Problems } from './problems';
import { StartDraft } from './start-draft';

/** What the project's page says of its site: once it is ready, every entry it holds (`rows`), or that it holds none yet. */
export function SiteSection({
  view,
  role,
  projectId,
  rows,
}: {
  view: SiteView;
  role: Role;
  projectId: string;
  rows: readonly EntryTableRow[];
}) {
  const owner = may(role, 'manage');
  const to = (page: string) => `/projects/${projectId}/${page}`;
  switch (view.status) {
    case 'needs-token':
      return (
        <Alert variant="warning">
          {owner
            ? 'Save your GitHub token in the settings, so that the site can be read.'
            : 'The site cannot be read until its owner saves a GitHub token.'}
        </Alert>
      );
    case 'unreachable':
      return <Alert variant="error">{view.message}</Alert>;
    case 'unset':
      return owner ? (
        <>
          <p>The site has no plainwrite.json yet: set it up to start editing.</p>
          <p>
            <ButtonLink href={to('setup')}>Set up the site</ButtonLink>
          </p>
        </>
      ) : (
        <p>The owner has not set up the site yet.</p>
      );
    case 'invalid':
      return (
        <>
          <Problems problems={view.problems} />
          {owner ? (
            <p>
              <ButtonLink href={to('model')}>Mend it</ButtonLink>
            </p>
          ) : null}
        </>
      );
    case 'ready':
      return (
        <>
          {view.drift?.length ? (
            <Alert variant="warning" heading="Astro and Plainwrite differ">
              <ul>
                {view.drift.map((drift) => (
                  <li key={drift.id}>
                    {drift.message}{' '}
                    <a
                      href={`${to('model')}?fix=${encodeURIComponent(drift.id)}`}
                      aria-label={`Fix in plainwrite.json: ${drift.message}`}
                    >
                      Fix in plainwrite.json
                    </a>
                  </li>
                ))}
              </ul>
            </Alert>
          ) : null}
          <h2>Entries</h2>
          {rows.length > 0 ? (
            <EntriesTable projectId={projectId} rows={rows} />
          ) : (
            <EmptyState
              icon="file-text"
              heading="No entries yet"
              description={
                view.site.collections.length === 0
                  ? 'The site’s model has no collections yet.'
                  : view.site.collections.length === 1
                    ? 'What the site holds is listed here, with drafts of new entries.'
                    : 'What the site holds is listed here, with drafts of new entries. Start one in any of its collections.'
              }
              action={
                view.site.collections.length === 1 && view.site.collections[0] ? (
                  <StartDraft
                    projectId={projectId}
                    collection={view.site.collections[0].name}
                    label="New entry"
                  />
                ) : undefined
              }
            />
          )}
          {owner ? (
            <p>
              <ButtonLink href={to('model')} variant="secondary">
                Site model
              </ButtonLink>
            </p>
          ) : null}
        </>
      );
    default:
      return null;
  }
}
