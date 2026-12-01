import { may, type Role } from '@/src/access/membership';
import type { SiteView } from '@/src/site/service';
import { Alert, ButtonLink, Item } from '../../ui';
import { Problems } from './problems';

/** What the project's page says of its site. */
export function SiteSection({
  view,
  role,
  projectId,
}: {
  view: SiteView;
  role: Role;
  projectId: string;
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
          <h2>Collections</h2>
          <ul className="members">
            {view.site.collections.map((collection) => (
              <li key={collection.name}>
                <Item
                  title={
                    <a href={to(`collections/${encodeURIComponent(collection.name)}`)}>
                      {collection.label ?? collection.name}
                    </a>
                  }
                  description={`${collection.folder}, ${collection.fields.length} ${collection.fields.length === 1 ? 'field' : 'fields'}`}
                />
              </li>
            ))}
          </ul>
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
