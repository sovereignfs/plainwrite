import { signIn, waysIn } from '@/src/auth/server';
import { requirePerson } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { HomeFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { may } from '@/src/access/membership';
import { getDatabase } from '@/src/db/boot';
import { commitIdentity, noReplyAddress } from '@/src/people/identity';
import { listProjects } from '@/src/projects/projects';
import { ownToken } from '@/src/tokens/store';
import { ButtonLink, PageHeader } from '../ui';
import { DeleteAccount } from './delete';
import { IdentityForm } from './identity';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Account' };

/** A person's account settings (DESIGN.md §14): so far, the identity their commits carry (§11.5). */
export default async function AccountPage() {
  const { session, person } = await requirePerson('/account');
  const { auth } = await signIn();
  const accounts = await (await auth.$context).internalAdapter.findAccounts(session.user.id);
  // A password is deleted with here; an account that has only core's way in is deleted at core.
  const hasPassword =
    waysIn().local && accounts.some((account) => account.providerId === 'credential');
  const { url } = getConfig();
  const identity = commitIdentity(person, url);
  // The tokens of a person's own, for each project they may publish to (§11.2): which they have, never what they are.
  const database = await getDatabase();
  const projects = (await listProjects(database, person.id)).filter((project) =>
    may(project.role, 'publish'),
  );
  const tokens = await Promise.all(
    projects.map(async (project) => ({
      project,
      token: await ownToken(database, person.id, project.id),
    })),
  );
  return (
    <HomeFrame from="/account">
      <Page>
        <PageHeader
          title="Account"
          action={
            <ButtonLink href="/" variant="secondary">
              Back
            </ButtonLink>
          }
        />
        <h2>Commit identity</h2>
        <p>What you publish is committed to the site’s repository under this name and address.</p>
        <p className="identity">
          {identity.name} &lt;{identity.email}&gt;
        </p>
        <IdentityForm
          name={person.commitName ?? ''}
          email={person.commitEmail ?? ''}
          accountName={person.name}
          accountEmail={person.email}
          noReply={noReplyAddress(person.id, url)}
        />
        <h2>Your GitHub tokens</h2>
        {tokens.length === 0 ? (
          <p>You publish to no project yet.</p>
        ) : (
          <ul className="projects">
            {tokens.map(({ project, token }) => (
              <li key={project.id}>
                <a href={`/projects/${encodeURIComponent(project.id)}/token`}>{project.name}</a>:{' '}
                {token
                  ? `${token.login}, ending ${token.last4}${token.state === 'refused' ? ', not working' : ''}`
                  : 'none of your own'}
              </li>
            ))}
          </ul>
        )}
        <h2>Sessions and password</h2>
        <p>
          <ButtonLink href="/security" variant="secondary">
            Security
          </ButtonLink>
        </p>
        <h2>Your data</h2>
        <p>
          Your account, your memberships, your commit identity and the drafts you last wrote are
          exported through your Sovereign instance, never a token. What you published is in the
          repositories already.
        </p>
        <h2>Delete your account</h2>
        <p>
          Projects you own pass to the member who has been an editor longest; those with no other
          member are deleted. Your tokens are forgotten, and your name stays on what you published.
          Repositories on GitHub are not touched.
        </p>
        {hasPassword ? (
          <DeleteAccount address={session.user.email} />
        ) : (
          <p>Delete your account at your Sovereign instance.</p>
        )}
      </Page>
    </HomeFrame>
  );
}
