import { ProjectFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { notFound } from 'next/navigation';
import { may, ROLE_NAMES } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { getDatabase } from '@/src/db/boot';
import { waitingInvitations } from '@/src/projects/invitations';
import { listMembers } from '@/src/projects/members';
import { getProject } from '@/src/projects/projects';
import { ownToken } from '@/src/tokens/store';
import { ButtonLink, Item, PageHeader } from '../../../ui';
import { InviteForm } from './invite';
import { handOverAction, removeMemberAction } from '../../lifecycle-actions';
import { ConfirmedAction } from '../confirm';
import { ConnectForm, RemoveToken, SharingForm } from '../token/forms';
import { TokenSummaryView } from '../token/summary';
import { TokenHelp } from '../../token-field';
import { DeleteProjectForm } from './delete';
import { RenameForm } from './rename';
import { RevokeForm } from './revoke';
import { RoleForm } from './role';

/** A day, said the same way to everyone, whatever the server's own place. */
const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Settings' };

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
  const waiting = await waitingInvitations(database, person.id, project.id);
  const token = await ownToken(database, person.id, project.id);
  return (
    <ProjectFrame from={`/projects/${encodeURIComponent(projectId)}`} project={project}>
      <Page>
        <PageHeader
          title="Settings"
          action={
            <ButtonLink href={`/projects/${project.id}`} variant="secondary">
              Back
            </ButtonLink>
          }
        />
        <h2>Name and description</h2>
        <RenameForm projectId={project.id} name={project.name} description={project.description} />
        <h2>Repository</h2>
        {project.repository ? (
          <p className="identity">
            {project.repository.owner}/{project.repository.name}, branch {project.repository.branch}
          </p>
        ) : (
          <p>Connect the site’s repository on GitHub with a token of yours.</p>
        )}
        {token ? <TokenSummaryView token={token} now={Date.now()} /> : null}
        <TokenHelp />
        <ConnectForm projectId={project.id} repository={project.repository} />
        {token ? <RemoveToken projectId={project.id} /> : null}
        {project.repository ? (
          <>
            <h2>Sharing</h2>
            <SharingForm projectId={project.id} shared={project.tokenShared} />
          </>
        ) : null}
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
              {member.role === 'owner' ? null : (
                <div className="member-acts">
                  <ConfirmedAction
                    action={handOverAction.bind(null, project.id, member.personId)}
                    label="Make owner"
                    accessibleLabel={`Make ${member.name} the owner`}
                    title={`Hand the project to ${member.name}?`}
                    message={`${member.name} becomes the owner and you become an editor. The project is read with the owner’s token, so ${member.name} may have to add theirs.`}
                    confirmLabel="Hand over"
                  />
                  <ConfirmedAction
                    action={removeMemberAction.bind(null, project.id, member.personId)}
                    label="Remove"
                    accessibleLabel={`Remove ${member.name}`}
                    title={`Remove ${member.name}?`}
                    message="Their drafts stay with the project. Their token for it is forgotten."
                    confirmLabel="Remove"
                  />
                </div>
              )}
            </li>
          ))}
        </ul>
        <h2>Invite someone</h2>
        {project.repository ? (
          <p>
            {project.tokenShared
              ? 'Your token is shared: an editor you invite publishes with it, and needs no token of their own.'
              : 'Your token is not shared: an editor you invite needs a GitHub token of their own to publish.'}
          </p>
        ) : null}
        <InviteForm projectId={project.id} mail={getConfig().mail !== undefined} />
        {waiting.length > 0 ? (
          <>
            <h2>Waiting invitations</h2>
            <ul className="members">
              {waiting.map((invitation) => (
                <li key={invitation.id}>
                  <Item
                    title={invitation.email}
                    description={`${ROLE_NAMES[invitation.role]}, until ${day.format(invitation.expiresAt)}`}
                    trailing={
                      <RevokeForm
                        projectId={project.id}
                        invitationId={invitation.id}
                        email={invitation.email}
                      />
                    }
                  />
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <h2>Delete</h2>
        <DeleteProjectForm projectId={project.id} name={project.name} />
      </Page>
    </ProjectFrame>
  );
}
