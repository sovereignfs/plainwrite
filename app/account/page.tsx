import { requirePerson } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { commitIdentity, noReplyAddress } from '@/src/people/identity';
import { ButtonLink, PageHeader } from '../ui';
import { IdentityForm } from './identity';

export const dynamic = 'force-dynamic';

/** A person's account settings (DESIGN.md §14): so far, the identity their commits carry (§11.5). */
export default async function AccountPage() {
  const { person } = await requirePerson('/account');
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
    </main>
  );
}
