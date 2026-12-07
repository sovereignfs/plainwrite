import { ProjectFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { notFound, redirect } from 'next/navigation';
import { may } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { getProject } from '@/src/projects/projects';
import { viewSite } from '@/src/site/service';
import { tokenDeps } from '@/src/tokens/server';
import { Alert, ButtonLink, PageHeader } from '../../../ui';
import { ModelEditor } from '../model-editor';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Set up the site' };

/** Setting up a site that has no `plainwrite.json` (DESIGN.md §6.3): a draft of one, changed as the owner likes, and committed. */
export default async function SetupPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { person } = await requirePerson(`/projects/${encodeURIComponent(projectId)}/setup`);
  const deps = await tokenDeps();
  const project = await getProject(deps.database, person.id, projectId);
  if (!project || !may(project.role, 'manage')) notFound();
  const home = `/projects/${project.id}`;
  const view = await viewSite(deps, person.id, project.id, {
    drafting: `${getConfig().url}/schema/v1.json`,
  });
  if (view.status === 'ready' || view.status === 'invalid') redirect(`${home}/model`);
  return (
    <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
      <Page>
        <PageHeader
          title="Set up the site"
          action={
            <ButtonLink href={home} variant="secondary">
              Back
            </ButtonLink>
          }
        />
        {view.status === 'unset' && view.draft ? (
          <>
            <p>
              This is a first <code>plainwrite.json</code> for the site. Change what you like, then
              commit it to the branch. Until then nothing is edited.
            </p>
            {view.draft.notes.length > 0 ? (
              <Alert variant="info" heading="What to look at">
                <ul>
                  {view.draft.notes.map((note) => (
                    <li key={`${note.line} ${note.message}`}>
                      {note.line > 0 ? `Line ${note.line}: ` : ''}
                      {note.message}
                    </li>
                  ))}
                </ul>
              </Alert>
            ) : null}
            <ModelEditor
              projectId={project.id}
              base={null}
              initial={`${JSON.stringify(view.draft.site, null, 2)}\n`}
              commitLabel="Commit plainwrite.json"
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
