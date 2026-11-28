import { notFound } from 'next/navigation';
import { may, ROLE_NAMES } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { getProject } from '@/src/projects/projects';
import { viewSite } from '@/src/site/service';
import { tokenDeps } from '@/src/tokens/server';
import { ButtonLink, PageHeader } from '../../ui';
import { leaveProjectAction } from '../lifecycle-actions';
import { ConfirmedAction } from './confirm';
import { SiteSection } from './site';

export const dynamic = 'force-dynamic';

export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { person } = await requirePerson(`/projects/${encodeURIComponent(projectId)}`);
  const project = await getProject(await getDatabase(), person.id, projectId);
  // Not a member, or no such project: the same answer.
  if (!project) notFound();
  const site = project.repository
    ? await viewSite(await tokenDeps(), person.id, project.id)
    : undefined;
  return (
    <main className="page">
      <PageHeader
        title={project.name}
        action={
          <ButtonLink href="/" variant="secondary">
            All projects
          </ButtonLink>
        }
      />
      <p>Your role: {ROLE_NAMES[project.role]}.</p>
      {project.repository ? (
        <p className="identity">
          Connected to {project.repository.owner}/{project.repository.name}, branch{' '}
          {project.repository.branch}.
        </p>
      ) : (
        <p>Not connected to a repository yet.</p>
      )}
      {site ? <SiteSection view={site} role={project.role} projectId={project.id} /> : null}
      {may(project.role, 'manage') ? (
        <p>
          <ButtonLink href={`/projects/${project.id}/settings`} variant="secondary">
            Settings
          </ButtonLink>
        </p>
      ) : may(project.role, 'publish') ? (
        <p>
          <ButtonLink href={`/projects/${project.id}/token`} variant="secondary">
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
    </main>
  );
}
