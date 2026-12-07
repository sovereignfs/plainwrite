import { ProjectFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { notFound } from 'next/navigation';
import { may, ROLE_NAMES } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { listDrafts } from '@/src/drafts/store';
import { getProject } from '@/src/projects/projects';
import { viewSite } from '@/src/site/service';
import { tokenDeps } from '@/src/tokens/server';
import { ButtonLink, PageHeader } from '../../ui';
import { leaveProjectAction } from '../lifecycle-actions';
import { BuildBadge } from './build-badge';
import { ConfirmedAction } from './confirm';
import { SiteSection } from './site';

export const dynamic = 'force-dynamic';

/** A project's page (DESIGN.md §14): the head commit's build and the site's link, its collections, and what is waiting to be published. */
export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { person } = await requirePerson(`/projects/${encodeURIComponent(projectId)}`);
  const database = await getDatabase();
  const project = await getProject(database, person.id, projectId);
  // Not a member, or no such project: the same answer.
  if (!project) notFound();
  const site = project.repository
    ? await viewSite(await tokenDeps(), person.id, project.id)
    : undefined;
  const drafts = await listDrafts(database, person.id, project.id);
  const base = `/projects/${encodeURIComponent(project.id)}`;
  return (
    <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
      <Page>
        <PageHeader title={project.name} />
        <p>Your role: {ROLE_NAMES[project.role]}.</p>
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
          <p>Not connected to a repository yet.</p>
        )}
        {site ? <SiteSection view={site} role={project.role} projectId={project.id} /> : null}
        <p>
          <ButtonLink href={`${base}/drafts`} variant="secondary">
            {drafts.length === 0
              ? 'Drafts'
              : `Drafts (${drafts.length}${drafts.some((draft) => draft.ready) ? `, ${drafts.filter((draft) => draft.ready).length} ready` : ''})`}
          </ButtonLink>{' '}
          <ButtonLink href={`${base}/media`} variant="secondary">
            Media
          </ButtonLink>{' '}
          <ButtonLink href={`${base}/history`} variant="secondary">
            History
          </ButtonLink>
        </p>
        {may(project.role, 'manage') ? (
          <p>
            <ButtonLink href={`${base}/settings`} variant="secondary">
              Settings
            </ButtonLink>
          </p>
        ) : may(project.role, 'publish') ? (
          <p>
            <ButtonLink href={`${base}/token`} variant="secondary">
              Your GitHub token
            </ButtonLink>
          </p>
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
