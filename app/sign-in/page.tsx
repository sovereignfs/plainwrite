import { redirect } from 'next/navigation';
import { safeReturnTo } from '@sovereignfs/auth';
import { sendOnIfSignedIn } from '@/src/auth/session';
import { mailAvailable, signUpOffered, waysIn } from '@/src/auth/server';
import { app } from '@/src/brand';
import { AuthCard, BrandBadge } from '../ui';
import { SignInPanel } from './panel';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign in' };

/** What a sign-in through core that did not work comes back with (auth.md §8), in words a person can act on. */
const PROBLEMS: Record<string, string> = {
  sovereign: 'Signing in through Sovereign did not work. Try again.',
  sovereign_email: 'Sovereign did not share your email address, which this app needs.',
  sovereign_refused: 'This account cannot sign in here.',
  account_not_linked:
    'An account of this app already has that email address. Sign in with its password instead.',
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const returnTo = safeReturnTo(query.returnTo);
  await sendOnIfSignedIn(returnTo);
  const ways = waysIn();
  const error = typeof query.error === 'string' ? PROBLEMS[query.error] : undefined;
  // With core the only way in, there is nothing to choose: the person goes on to core, and comes back here only with a problem to show.
  if (!ways.local && ways.core && error === undefined && query.error === undefined) {
    redirect(`/api/auth/sign-in/sovereign?returnTo=${encodeURIComponent(returnTo)}`);
  }
  // Open to anyone, or only to the first account (and, under `invite`, to whoever follows an invitation).
  const signUp = await signUpOffered(returnTo);
  return (
    <>
      <AuthCard
        brand={<BrandBadge name={app.name} />}
        title={`Sign in to ${app.name}`}
        legal={false}
      >
        <SignInPanel
          returnTo={returnTo}
          local={ways.local}
          core={ways.core !== undefined}
          signUp={signUp}
          reset={mailAvailable()}
          notice={
            query.reset === 'done'
              ? 'Your password has been changed. Sign in with it.'
              : query.deleted === 'done'
                ? 'Your account was deleted.'
                : undefined
          }
          problem={error}
        />
      </AuthCard>
    </>
  );
}
