import { requirePerson, userOfSession } from '@/src/auth/session';
import { signOut } from './actions';
import { Button, ButtonLink, PageHeader } from './ui';

// The page is for the person signed in, so it is made for each request.
export const dynamic = 'force-dynamic';

export default async function Home() {
  // Sends a person to sign in, and back here.
  const { session } = await requirePerson('/');
  const user = await userOfSession(session);
  const name = user.name ?? user.email;

  return (
    <main className="page">
      <PageHeader title="Plainwrite" />
      {/* In the page and not the header's description, which a phone's width leaves out. */}
      <p>Signed in as {name}.</p>
      <p>Your projects will be listed here.</p>
      <form action={signOut}>
        <ButtonLink href="/security" variant="secondary">
          Security
        </ButtonLink>{' '}
        <Button type="submit" variant="secondary">
          Sign out
        </Button>
      </form>
    </main>
  );
}
