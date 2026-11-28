import { notFound } from 'next/navigation';
import { may, ROLE_NAMES } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { listMembers } from '@/src/projects/members';
import { getProject } from '@/src/projects/projects';
import { ButtonLink, Item, PageHeader } from '../../../ui';
import { RenameForm } from './rename';
import { RoleForm } from './role';

export const dynamic = 'force-dynamic';

export default async function ProjectSettingsPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const { person } = await requirePerson(`/projects/${encodeURIComponent(projectId)}/settings`);
  const database = await getDatabase();
  const project = await getProject(database, person.id, projectId);
  if (!project || !may(project.role, 'manage')) notFound();
  const members = await listMembers(database, person.id, project.id);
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
      <h2>Members</h2>
      <ul className="members">
        {members.map((member) => (
          <li key={member.personId}>
            <Item
              title={member.name}
              description={member.email}
              trailing={
                member.role === 'owner' ? (
                  ROLE_NAMES.owner
                ) : (
                  <RoleForm
                    projectId={project.id}
                    personId={member.personId}
                    name={member.name}
                    role={member.role}
                  />
                )
              }
            />
          </li>
        ))}
      </ul>
    </main>
  );
}
