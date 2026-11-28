import { notFound } from 'next/navigation';
import { may } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { getProject } from '@/src/projects/projects';
import { ButtonLink, PageHeader } from '../../../ui';
import { RenameForm } from './rename';

export const dynamic = 'force-dynamic';

export default async function ProjectSettingsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const { person } = await requirePerson(`/projects/${encodeURIComponent(projectId)}/settings`);
  const project = await getProject(await getDatabase(), person.id, projectId);
  if (!project || !may(project.role, 'manage')) notFound();
  return (
    <main className="page">
      <PageHeader
        title="Settings"
        action={
          <ButtonLink href={`/projects/${project.id}`} variant="secondary">
            Back
          </ButtonLink>
        }
      />
      <h2>Name</h2>
      <RenameForm projectId={project.id} name={project.name} />
    </main>
  );
}
