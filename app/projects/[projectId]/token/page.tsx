import { ProjectFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { notFound } from 'next/navigation';
import { may } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { getProject } from '@/src/projects/projects';
import { ownToken } from '@/src/tokens/store';
import { ButtonLink, PageHeader } from '../../../ui';
import { RemoveToken, SaveTokenForm } from './forms';
import { TokenSummaryView } from './summary';
import { TokenHelp } from '../../token-field';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Your GitHub token' };

/** A member's own GitHub token for a project, for whoever may publish. The owner's connects the repository, in the settings. */
export default async function TokenPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { person } = await requirePerson(`/projects/${encodeURIComponent(projectId)}/token`);
  const database = await getDatabase();
  const project = await getProject(database, person.id, projectId);
  if (!project || !may(project.role, 'publish')) notFound();
  const token = await ownToken(database, person.id, project.id);
  return (
    <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
      <Page>
        <PageHeader
          title="Your GitHub token"
          action={
            <ButtonLink href={`/projects/${project.id}`} variant="secondary">
              Back
            </ButtonLink>
          }
        />
        {project.repository ? (
          <>
            <p>
              For {project.repository.owner}/{project.repository.name}, which {project.name} is
              connected to. What you publish is pushed with it; each commit names you as its author
              and plainwrite_bot as its committer.
            </p>
            {project.role === 'owner' ? null : (
              <p>
                {project.tokenShared
                  ? 'The owner shares their token: you can publish without one of your own.'
                  : 'The owner’s token is not shared: you need one of your own to publish.'}
              </p>
            )}
            {token ? <TokenSummaryView token={token} now={Date.now()} /> : null}
            <h2>{token ? 'Replace it' : 'Add one'}</h2>
            <TokenHelp />
            <SaveTokenForm projectId={project.id} />
            {token ? <RemoveToken projectId={project.id} /> : null}
          </>
        ) : (
          <p>The project has no repository yet. Its owner connects one first.</p>
        )}
      </Page>
    </ProjectFrame>
  );
}
