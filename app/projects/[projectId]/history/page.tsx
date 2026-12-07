import { ProjectFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { notFound } from 'next/navigation';
import { requirePerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { getProject } from '@/src/projects/projects';
import { listPublishes } from '@/src/publish/status';
import { PageHeader } from '../../../ui';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'History' };

const moment = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

const BUILD: Readonly<Record<string, string>> = {
  published: 'Published',
  building: 'Building',
  live: 'Live',
  failed: 'Build failed',
  unreported: 'No build reported',
};

/** The project's publishes from Plainwrite (DESIGN.md §14), newest first: who, what, the commit and what its build said. */
export default async function HistoryPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { person } = await requirePerson(`/projects/${encodeURIComponent(projectId)}/history`);
  const database = await getDatabase();
  const project = await getProject(database, person.id, projectId);
  if (!project) notFound();
  const publishes = await listPublishes(database, person.id, project.id);
  const repo = project.repository;
  return (
    <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
      <Page>
        <PageHeader title="History" />
        {publishes.length === 0 ? (
          <p>Nothing has been published from Plainwrite yet.</p>
        ) : (
          <ol className="history">
            {publishes.map((publish) => (
              <li key={publish.id}>
                <p className="history-message">{publish.message.split('\n')[0]}</p>
                <p className="history-facts">
                  {publish.publisherName}, {moment.format(publish.at)} ·{' '}
                  {BUILD[publish.state] ?? publish.state}
                  {publish.error ? ` (${publish.error})` : ''}
                </p>
                <p className="history-facts">
                  {publish.paths.length} {publish.paths.length === 1 ? 'file' : 'files'} ·{' '}
                  {repo ? (
                    <a
                      href={`https://github.com/${repo.owner}/${repo.name}/commit/${publish.commit}`}
                      rel="noreferrer noopener"
                      target="_blank"
                    >
                      {publish.commit.slice(0, 7)}
                    </a>
                  ) : (
                    publish.commit.slice(0, 7)
                  )}
                </p>
              </li>
            ))}
          </ol>
        )}
      </Page>
    </ProjectFrame>
  );
}
