import { ProjectFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { notFound, redirect } from 'next/navigation';
import { may } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getProject } from '@/src/projects/projects';
import { applyFix } from '@/src/site/drift';
import { viewSite } from '@/src/site/service';
import { tokenDeps } from '@/src/tokens/server';
import { Alert, ButtonLink, PageHeader } from '../../../ui';
import { ModelEditor } from '../model-editor';
import { Problems } from '../problems';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Site model' };

/** The site's model, changed by its owner, each change a commit of `plainwrite.json` (DESIGN.md §6.3). */
export default async function ModelPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectId } = await params;
  const { fix } = await searchParams;
  const { person } = await requirePerson(`/projects/${encodeURIComponent(projectId)}/model`);
  const deps = await tokenDeps();
  const project = await getProject(deps.database, person.id, projectId);
  if (!project || !may(project.role, 'manage')) notFound();
  const home = `/projects/${project.id}`;
  const view = await viewSite(deps, person.id, project.id);
  if (view.status === 'unset') redirect(`${home}/setup`);
  // A difference to be ended: the file with that change drafted in it, to be looked at and committed.
  const wanted =
    view.status === 'ready' ? view.drift?.find((drift) => drift.id === fix) : undefined;
  const fixed = wanted && view.status === 'ready' ? applyFix(view.text, wanted) : undefined;
  return (
    <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
      <Page>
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
            {wanted && fixed ? (
              <Alert variant="info">
                {wanted.message} The change below ends that, once committed.
              </Alert>
            ) : fix !== undefined ? (
              <Alert variant="info">That difference is not there any more.</Alert>
            ) : null}
            <ModelEditor
              // A new file on GitHub, or another change asked for, is a new thing to edit.
              key={`${view.sha} ${wanted?.id ?? ''}`}
              projectId={project.id}
              base={view.sha}
              initial={fixed ?? view.text}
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
      </Page>
    </ProjectFrame>
  );
}
