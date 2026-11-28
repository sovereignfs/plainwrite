import { notFound, redirect } from 'next/navigation';
import { may } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getProject } from '@/src/projects/projects';
import { viewSite } from '@/src/site/service';
import { tokenDeps } from '@/src/tokens/server';
import { Alert, ButtonLink, PageHeader } from '../../../ui';
import { ModelEditor } from '../model-editor';
import { Problems } from '../problems';

export const dynamic = 'force-dynamic';

/** The site's model, changed by its owner, each change a commit of `plainwrite.json` (DESIGN.md §6.3). */
export default async function ModelPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { person } = await requirePerson(`/projects/${encodeURIComponent(projectId)}/model`);
  const deps = await tokenDeps();
  const project = await getProject(deps.database, person.id, projectId);
  if (!project || !may(project.role, 'manage')) notFound();
  const home = `/projects/${project.id}`;
  const view = await viewSite(deps, person.id, project.id);
  if (view.status === 'unset') redirect(`${home}/setup`);
  return (
    <main className="page">
      <PageHeader
        title="Site model"
        action={
          <ButtonLink href={home} variant="secondary">
            Back
          </ButtonLink>
        }
      />
      {view.status === 'ready' || view.status === 'invalid' ? (
        <>
          {view.status === 'invalid' ? <Problems problems={view.problems} /> : null}
          <ModelEditor
            // A new file on GitHub is a new thing to edit.
            key={view.sha}
            projectId={project.id}
            base={view.sha}
            initial={view.text}
            commitLabel="Commit the change"
          />
        </>
      ) : (
        <Alert variant="error">
          {view.status === 'unreachable'
            ? view.message
            : 'Connect the repository and save your token in the settings first.'}
        </Alert>
      )}
    </main>
  );
}
