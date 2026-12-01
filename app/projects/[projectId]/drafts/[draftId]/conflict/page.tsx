import { ProjectFrame } from '@/src/frame/frames';
import { notFound } from 'next/navigation';
import { may } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { getProject } from '@/src/projects/projects';
import { viewConflict } from '@/src/publish/conflicts';
import { tokenDeps } from '@/src/tokens/server';
import { Alert, ButtonLink, PageHeader } from '../../../../../ui';
import { ConflictScreen } from './conflict-screen';

export const dynamic = 'force-dynamic';

/**
 * The conflict screen (DESIGN.md §10.2): a draft whose file changed on the branch since it began, with the two versions field by field and the
 * body side by side, for an editor or owner to settle. Nothing is written to the repository here.
 */
export default async function ConflictPage({
  params,
}: {
  params: Promise<{ projectId: string; draftId: string }>;
}) {
  const { projectId, draftId } = await params;
  const from = `/projects/${encodeURIComponent(projectId)}/drafts/${encodeURIComponent(draftId)}/conflict`;
  const { person } = await requirePerson(from);
  const project = await getProject(await getDatabase(), person.id, projectId);
  // Settling is for those who publish: to anyone else the page is not there.
  if (!project || !may(project.role, 'publish')) notFound();
  const view = await viewConflict(await tokenDeps(), person.id, project.id, draftId);
  if (view.status === 'not-found') notFound();
  const back = `/projects/${encodeURIComponent(project.id)}/drafts/${encodeURIComponent(draftId)}`;
  if (view.status === 'none') {
    return (
      <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
        <main className="page">
          <PageHeader title="Nothing to settle" />
          <p>This draft’s file is as it was when the draft began.</p>
          <ButtonLink href={back}>Back to the draft</ButtonLink>
        </main>
      </ProjectFrame>
    );
  }
  if (
    view.status !== 'changed' &&
    view.status !== 'deleted' &&
    view.status !== 'path-taken' &&
    view.status !== 'unreadable'
  ) {
    return (
      <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
        <main className="page">
          <PageHeader title="Conflict" />
          <Alert variant="warning">
            {view.status === 'unreachable'
              ? view.message
              : view.status === 'needs-token'
                ? 'A GitHub token is needed to read the file.'
                : 'The site cannot be read now.'}
          </Alert>
        </main>
      </ProjectFrame>
    );
  }
  return (
    <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
      <main className="page page-wide">
        <PageHeader title="This file changed elsewhere" />
        <ConflictScreen projectId={project.id} view={view} back={back} />
      </main>
    </ProjectFrame>
  );
}
