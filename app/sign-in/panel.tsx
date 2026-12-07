'use client';

import { useState } from 'react';
import { AuthButton, AuthError, AuthNotice, ButtonLink, SignInForm } from '@sovereignfs/ui';
import { signInWithPassword } from '@sovereignfs/auth/client';
import { authClient, deriveForSignIn } from '@/src/auth/client';
import { app } from '@/src/brand';

/**
 * The sign-in: the design system's form and the sign-in package's flow (auth.md §7), with "Continue with Sovereign" when the app signs
 * in through core. The password never leaves the browser: what is sent is the sign-in value made from it.
 */
export function SignInPanel({
  returnTo,
  local,
  core,
  signUp,
  reset,
  notice,
  problem,
}: {
  returnTo: string;
  local: boolean;
  core: boolean;
  signUp: boolean;
  /** Whether a forgotten password can be reset, by a link in a message. */
  reset: boolean;
  notice: string | undefined;
  problem: string | undefined;
}) {
  const [error, setError] = useState(problem);
  const [pending, setPending] = useState(false);
  // Signed in with an address not yet confirmed: the form offers to send the link again.
  const [unverified, setUnverified] = useState(false);
  const [resent, setResent] = useState(false);
  const throughCore = core ? (
    <ButtonLink
      href={`/api/auth/sign-in/sovereign?returnTo=${encodeURIComponent(returnTo)}`}
      variant="secondary"
    >
      Continue with Sovereign
    </ButtonLink>
  ) : null;

  async function onSubmit(values: { email: string; password: string }) {
    setPending(true);
    setError(undefined);
    setUnverified(false);
    setResent(false);
    const result = await signInWithPassword(authClient, deriveForSignIn, values);
    if (result.outcome === 'signed-in') {
      // A full navigation, so the next page is rendered with the new session cookie.
      window.location.assign(returnTo);
      return;
    }
    setPending(false);
    // Said by the form itself, beside the way to send the link again.
    if (result.outcome === 'unverified') setUnverified(true);
    else if (result.outcome === 'refused') setError(result.message);
    else if (result.outcome === 'not-ready')
      setError('This page could not get ready. Reload it and try again.');
    // This app offers no second step, so none is asked of an account of its own.
    else setError('Signing in did not work. Try again.');
  }

  async function onResend(email: string) {
    setPending(true);
    setError(undefined);
    const { error: failure } = await authClient.sendVerificationEmail({
      email,
      callbackURL: returnTo,
    });
    setPending(false);
    if (failure) setError('The link could not be sent. Try again in a while.');
    else setResent(true);
  }

  if (!local) {
    return (
      <>
        {error ? <AuthError>{error}</AuthError> : null}
        {throughCore ?? <AuthNotice tone="warning">This app has no way to sign in.</AuthNotice>}
      </>
    );
  }
  return (
    <SignInForm
      appName={app.name}
      notice={notice ? <AuthNotice>{notice}</AuthNotice> : undefined}
      error={error}
      pending={pending}
      unverified={unverified}
      renderUnverified={(email) => (
        <AuthButton
          type="button"
          variant="secondary"
          disabled={pending || resent}
          onClick={() => void onResend(email)}
        >
          {resent ? 'A new link is on its way' : 'Send the link again'}
        </AuthButton>
      )}
      onSubmit={(values) => void onSubmit(values)}
      forgotPasswordHref={reset ? '/forgot-password' : undefined}
      otherWays={throughCore}
      signUpHref={signUp ? `/sign-up?returnTo=${encodeURIComponent(returnTo)}` : undefined}
    />
  );
}
