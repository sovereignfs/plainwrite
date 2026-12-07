import { ProjectFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { notFound } from 'next/navigation';
import { may } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { memberNames } from '@/src/drafts/names';
import { listDrafts } from '@/src/drafts/store';
import { titleOf } from '@/src/entries/filename';
import { getProject } from '@/src/projects/projects';
import { viewSite } from '@/src/site/service';
import { tokenDeps } from '@/src/tokens/server';
import { PageHeader } from '../../../ui';
import { DraftsList, type DraftRow } from './drafts-list';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Drafts' };

/** A moment, said the same way to everyone whatever the server's own place. */
const moment = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

/** The project's drafts (DESIGN.md §14): those ready first, and for editors and owners a way to publish several at once. */
export default async function DraftsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { person } = await requirePerson(`/projects/${encodeURIComponent(projectId)}/drafts`);
  const database = await getDatabase();
  const project = await getProject(database, person.id, projectId);
  if (!project) notFound();
  const drafts = await listDrafts(database, person.id, project.id);
  const names = await memberNames(database, person.id, project.id);
  const site = project.repository
    ? await viewSite(await tokenDeps(), person.id, project.id)
    : undefined;
  const collections = site?.status === 'ready' ? site.site.collections : [];
  const rows: DraftRow[] = drafts.map((draft) => {
    const collection = collections.find((each) => each.name === draft.collection);
    const title = collection ? titleOf(collection, draft.fields) : '';
    return {
      id: draft.id,
      title: title || draft.path?.split('/').pop() || 'Untitled',
      collection: collection?.label ?? draft.collection,
      kind: draft.kind,
      path: draft.path,
      by: names.get(draft.updatedBy) ?? 'A former member',
      when: moment.format(draft.updatedAt),
      ready: draft.ready,
    };
  });
  return (
    <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
      <Page>
        <PageHeader title="Drafts" />
        <DraftsList projectId={project.id} rows={rows} canPublish={may(project.role, 'publish')} />
      </Page>
    </ProjectFrame>
  );
}
