import { ProjectFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { notFound } from 'next/navigation';
import { may } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { listDrafts } from '@/src/drafts/store';
import { projectEntries } from '@/src/entries/overview';
import { getProject } from '@/src/projects/projects';
import { viewSite } from '@/src/site/service';
import { tokenDeps } from '@/src/tokens/server';
import { ButtonLink, EmptyState, PageHeader } from '../../ui';
import { leaveProjectAction } from '../lifecycle-actions';
import { BuildBadge } from './build-badge';
import { ConfirmedAction } from './confirm';
import { SiteSection } from './site';

export const dynamic = 'force-dynamic';

/** An entry's date, said the same way to everyone, whatever the server's own place. */
const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });

/**
 * A project's page (DESIGN.md §14): the head commit's build and the site's link, and every entry of the site in a table, or that it has none.
 * Its places — drafts, media, history, settings or one's own token — are the sidebar's, and are not offered again here.
 */
export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { person } = await requirePerson(`/projects/${encodeURIComponent(projectId)}`);
  const database = await getDatabase();
  const project = await getProject(database, person.id, projectId);
  // Not a member, or no such project: the same answer.
  if (!project) notFound();
  const site = project.repository
    ? await viewSite(await tokenDeps(), person.id, project.id, { entries: true })
    : undefined;
  const drafts = await listDrafts(database, person.id, project.id);
  const rows =
    site?.status === 'ready' && site.entries
      ? projectEntries(site.entries, drafts).map((row) => ({
          ...row,
          whenText: row.when === undefined ? '' : day.format(row.when),
        }))
      : [];
  const base = `/projects/${encodeURIComponent(project.id)}`;
  return (
    <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
      <Page>
        <PageHeader
          title={project.name}
          {...(project.description ? { description: project.description } : {})}
        />
        {project.repository ? (
          <>
            <p className="identity">
              Connected to {project.repository.owner}/{project.repository.name}, branch{' '}
              {project.repository.branch}.
            </p>
            <p>
              <BuildBadge projectId={project.id} commit="head" />
            </p>
          </>
        ) : (
          <EmptyState
            icon="plug"
            heading="Not connected to a repository yet"
            description={
              may(project.role, 'manage')
                ? 'Connect the site’s repository in the settings, and its entries are listed here.'
                : 'Its entries are listed here once its owner connects the site’s repository.'
            }
            action={
              may(project.role, 'manage') ? (
                <ButtonLink href={`${base}/settings`}>Connect a repository</ButtonLink>
              ) : undefined
            }
          />
        )}
        {site ? (
          <SiteSection view={site} role={project.role} projectId={project.id} rows={rows} />
        ) : null}
        {project.role === 'owner' ? null : (
          <p>
            <ConfirmedAction
              action={leaveProjectAction.bind(null, project.id)}
              label="Leave project"
              title="Leave this project?"
              message="Your drafts stay with it. Your token for it is forgotten. To come back you need a new invitation."
              confirmLabel="Leave"
            />
          </p>
        )}
      </Page>
    </ProjectFrame>
  );
}
