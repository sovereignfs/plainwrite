import { requireSignedIn, userOfSession } from '@/lib/session';
import { signOut } from './actions';
import { Button, ButtonLink, PageHeader } from './ui';

// The page is for the person signed in, so it is made for each request.
export const dynamic = 'force-dynamic';

export default async function Home() {
  // Sends a person to sign in, and back here.
  const session = await requireSignedIn('/');
  const user = await userOfSession(session);
  const name = user.name ?? user.email;

  return (
    <main>
      <PageHeader title="Plainwrite" description={`Signed in as ${name}`} />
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
