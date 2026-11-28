import { signIn, waysIn } from '@/src/auth/server';
import { requirePerson } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { commitIdentity, noReplyAddress } from '@/src/people/identity';
import { ButtonLink, PageHeader } from '../ui';
import { DeleteAccount } from './delete';
import { IdentityForm } from './identity';

export const dynamic = 'force-dynamic';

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
  return (
    <main className="page">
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
    </main>
  );
}
