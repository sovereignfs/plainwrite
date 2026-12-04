import { describePasswordPolicy, safeReturnTo } from '@sovereignfs/auth';
import { sendOnIfSignedIn } from '@/src/auth/session';
import { signInSettings, signUpOffered, waysIn } from '@/src/auth/server';
import { invitationIn } from '@/src/projects/invite-path';
import { app } from '@/src/brand';
import { AuthCard, AuthFooter, AuthLink, AuthNotice, BrandBadge } from '../ui';
import { SignUpPanel } from './panel';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Create your account' };

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const returnTo = safeReturnTo((await searchParams).returnTo);
  await sendOnIfSignedIn(returnTo);
  const open = await signUpOffered(returnTo);
  const policy = signInSettings().passwordPolicy;
  return (
    <>
      <AuthCard brand={<BrandBadge name={app.name} />} title="Create your account" legal={false}>
        {open ? (
          <>
            {waysIn().signUp === 'invite' && invitationIn(returnTo) !== undefined ? (
              <AuthNotice>Use the email address your invitation was sent to.</AuthNotice>
            ) : null}
            <SignUpPanel
              returnTo={returnTo}
              invitation={invitationIn(returnTo)}
              policy={policy}
              hint={describePasswordPolicy(policy)}
            />
          </>
        ) : (
          <>
            <AuthNotice tone="warning">Making an account here is closed.</AuthNotice>
            <AuthFooter>
              <AuthLink href={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`}>
                Back to sign in
              </AuthLink>
            </AuthFooter>
          </>
        )}
      </AuthCard>
    </>
  );
}
