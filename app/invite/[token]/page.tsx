import { getSession } from '@/src/auth/session';
import { signUpOffered, waysIn } from '@/src/auth/server';
import { getDatabase } from '@/src/db/boot';
import { previewInvitation } from '@/src/projects/invitations';
import { invitePath } from '@/src/projects/invite-path';
import { app } from '@/src/brand';
import { AuthCard, AuthFooter, AuthLink, AuthNotice, BrandBadge, ButtonLink } from '../../ui';
import { AcceptForm } from './accept';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Invitation', robots: { index: false, follow: false } };

const brand = <BrandBadge name={app.name} />;

/**
 * **An invitation** (DESIGN.md §12), at `/invite/<token>`, for anyone. It says who invited and nothing else, and it is one page for every
 * link that does not work. Someone signed in accepts it; anyone else signs in or makes an account, and comes back here.
 */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const preview = await previewInvitation(await getDatabase(), token);
  if (!preview) {
    return (
      <AuthCard brand={brand} title="This link does not work" legal={false}>
        <AuthNotice tone="warning">
          It may have expired, been used already or been taken back. Ask whoever sent it for a new
          one.
        </AuthNotice>
        <AuthFooter>
          <AuthLink href="/">{`Go to ${app.name}`}</AuthLink>
        </AuthFooter>
      </AuthCard>
    );
  }
  const title = preview.invitedBy ? `${preview.invitedBy} invited you` : 'You are invited';
  if (await getSession()) {
    return (
      <AuthCard brand={brand} title={title} legal={false}>
        <AuthNotice>Accept to work on their site with them.</AuthNotice>
        <AcceptForm token={token} />
      </AuthCard>
    );
  }
  const returnTo = invitePath(token);
  const query = `?returnTo=${encodeURIComponent(returnTo)}`;
  const canSignUp = await signUpOffered(returnTo);
  // Signing in through core makes an account whatever the sign-up setting says.
  const closed = !canSignUp && waysIn().core === undefined;
  return (
    <AuthCard brand={brand} title={title} legal={false}>
      <AuthNotice>
        {closed
          ? 'You need an account to accept, and this Plainwrite is not making new ones. Sign in if you have one.'
          : 'Sign in to accept, and to work on their site with them.'}
      </AuthNotice>
      <ButtonLink href={`/sign-in${query}`}>Sign in</ButtonLink>
      {canSignUp ? (
        <ButtonLink href={`/sign-up${query}`} variant="secondary">
          Create an account
        </ButtonLink>
      ) : null}
    </AuthCard>
  );
}
