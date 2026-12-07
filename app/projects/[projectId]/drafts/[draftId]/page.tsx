import { ProjectFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { notFound } from 'next/navigation';
import { may } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { getDraft } from '@/src/drafts/store';
import { titleFieldOf } from '@/src/entries/filename';
import { viewEntries } from '@/src/entries/service';
import { viewLibrary } from '@/src/media/service';
import { styleOf } from '@/src/media/reference';
import { getProject } from '@/src/projects/projects';
import { basisPathOf } from '@/src/publish/changes';
import { viewConflict } from '@/src/publish/conflicts';
import type { Field } from '@/src/site/schema';
import { viewSite } from '@/src/site/service';
import { tokenDeps } from '@/src/tokens/server';
import { Alert, PageHeader } from '../../../../ui';
import { EntryEditor } from './entry-editor';

export const dynamic = 'force-dynamic';

/** The collections the fields name in a `reference`, in a group too. */
function referencedBy(fields: readonly Field[]): string[] {
  return fields.flatMap((field) =>
    field.type === 'reference'
      ? [field.collection]
      : field.type === 'object'
        ? referencedBy(field.fields)
        : [],
  );
}

/** An entry (DESIGN.md §14): the person's draft of it, in the form and the editor, which draws the page's heading as its title is typed. */
export default async function DraftPage({
  params,
}: {
  params: Promise<{ projectId: string; draftId: string }>;
}) {
  const { projectId, draftId } = await params;
  const from = `/projects/${encodeURIComponent(projectId)}/drafts/${encodeURIComponent(draftId)}`;
  const { person } = await requirePerson(from);
  const database = await getDatabase();
  const project = await getProject(database, person.id, projectId);
  if (!project) notFound();
  const draft = await getDraft(database, person.id, project.id, draftId);
  if (!draft) notFound();
  const deps = await tokenDeps();
  const site = await viewSite(deps, person.id, project.id);
  if (site.status !== 'ready') {
    return (
      <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
        <Page>
          <PageHeader title="Draft" />
          <Alert variant="warning">
            The site’s model cannot be read now, so this draft cannot be shown. It is kept.
          </Alert>
        </Page>
      </ProjectFrame>
    );
  }
  const collection = site.site.collections.find((each) => each.name === draft.collection);
  if (!collection) {
    return (
      <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
        <Page>
          <PageHeader title="Draft" />
          <Alert variant="warning">
            This draft’s collection is not in the site’s model any more. The draft is kept.
          </Alert>
        </Page>
      </ProjectFrame>
    );
  }
  const library = await viewLibrary(deps, person.id, project.id);
  // What each `reference` field may name: the ids of the other collection's entries.
  const ids: Record<string, string[]> = {};
  for (const name of new Set(referencedBy(collection.fields))) {
    const listed = await viewEntries(deps, person.id, project.id, name);
    if (listed.status === 'listed') ids[name] = listed.entries.map((entry) => entry.id);
  }
  const references = Object.fromEntries(
    Object.entries(ids).map(([name, list]) => [name, list.map((id) => ({ value: id, label: id }))]),
  );
  const canPublish = may(project.role, 'publish');
  let conflict: 'changed' | 'deleted' | 'path-taken' | undefined;
  if (canPublish) {
    const view = await viewConflict(deps, person.id, project.id, draft.id);
    if (view.status === 'changed' || view.status === 'deleted' || view.status === 'path-taken') {
      conflict = view.status;
    }
  }
  return (
    <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
      <Page>
        <EntryEditor
          projectId={project.id}
          projectName={project.name}
          keptBy={person.id}
          draft={{
            id: draft.id,
            version: draft.version,
            kind: draft.kind,
            path: draft.path,
            newPath: draft.newPath,
            fields: draft.fields,
            body: draft.body,
            format: draft.format === 'mdx' ? 'mdx' : 'md',
            ready: draft.ready,
          }}
          collection={{
            name: collection.name,
            label: collection.label ?? collection.name,
            fields: collection.fields,
          }}
          titleField={titleFieldOf(collection)}
          basisPath={basisPathOf(draft, collection)}
          library={library.status === 'listed' ? library.items : []}
          style={site.site.media ? styleOf(site.site.media) : 'relative'}
          references={references}
          ids={ids}
          canPublish={canPublish}
          canUpload={may(project.role, 'upload')}
          canDiscard={may(project.role, 'discardOthers') || draft.createdBy === person.id}
          conflict={conflict}
          basedOn={draft.baseSha}
        />
      </Page>
    </ProjectFrame>
  );
}
