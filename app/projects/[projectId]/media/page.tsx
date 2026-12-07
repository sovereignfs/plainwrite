import { ProjectFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { notFound } from 'next/navigation';
import { may } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { LibraryPicker } from '@/src/editor/library-picker';
import { viewLibrary } from '@/src/media/service';
import { getProject } from '@/src/projects/projects';
import { tokenDeps } from '@/src/tokens/server';
import { Alert, PageHeader } from '../../../ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Media' };

/** The project's library (DESIGN.md §9, §14): every member browses it, editors and owners add to it, and each file says whether it is on the site yet. */
export default async function MediaPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { person } = await requirePerson(`/projects/${encodeURIComponent(projectId)}/media`);
  const project = await getProject(await getDatabase(), person.id, projectId);
  if (!project) notFound();
  const view = await viewLibrary(await tokenDeps(), person.id, project.id);
  if (view.status === 'not-found') notFound();
  return (
    <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
      <Page>
        <PageHeader title="Media" />
        {view.status === 'listed' ? (
          <>
            <p>
              Images are kept in <code>{view.folder}</code>. An upload is committed at once to the
              branch <code>plainwrite/media</code>, and reaches the site when a publish uses it.
            </p>
            <Alert variant="info" heading="Hosts that build every branch">
              Vercel builds every push and has no way to skip one by its message: turn off builds
              for the <code>plainwrite/media</code> branch there, or each upload builds the site.
            </Alert>
            <LibraryPicker
              projectId={project.id}
              items={view.items}
              canUpload={may(project.role, 'upload')}
            />
          </>
        ) : (
          <Alert variant={view.status === 'unreachable' ? 'error' : 'warning'}>
            {view.status === 'unreachable'
              ? view.message
              : view.status === 'needs-token'
                ? 'The project’s owner has to give a GitHub token first.'
                : view.status === 'no-repository'
                  ? 'The project has no repository yet.'
                  : view.reason === 'no-folder'
                    ? 'The site’s plainwrite.json names no media folder.'
                    : 'The site has no usable plainwrite.json yet.'}
          </Alert>
        )}
      </Page>
    </ProjectFrame>
  );
}
