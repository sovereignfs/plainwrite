'use client';

import { useState } from 'react';
import { AuthButton, SignUpForm, type SignUpValues } from '@sovereignfs/ui';
import { signUp, signUpProblem } from '@sovereignfs/auth/client';
import type { PasswordPolicy } from '@sovereignfs/auth';
import { authClient, deriveForSignIn } from '@/src/auth/client';
import { app } from '@/src/brand';
import { INVITATION_FIELD } from '@/src/auth/invitation-field';

/** Making an account of the app's own: the design system's form and the sign-in package's flow (auth.md §7). */
export function SignUpPanel({
  returnTo,
  invitation,
  policy,
  hint,
}: {
  returnTo: string;
  /** The token of the invitation the person is on their way to, which may be what lets them make an account. */
  invitation: string | undefined;
  policy: PasswordPolicy;
  hint: string;
}) {
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);
  // With mail the account is not signed in until the link in the message is used: the form gives way to waiting for it.
  const [sentTo, setSentTo] = useState<string | undefined>();
  const [resent, setResent] = useState(false);

  async function onSubmit(values: SignUpValues) {
    setError(undefined);
    // Said at once, before anything is derived or sent.
    const problem = signUpProblem({ ...values, policy });
    if (problem) {
      setError(problem);
      return;
    }
    setPending(true);
    const result = await signUp(
      authClient,
      deriveForSignIn,
      { ...values, callbackURL: returnTo },
      invitation ? { [INVITATION_FIELD]: invitation } : undefined,
    );
    if (result.outcome === 'signed-in') {
      window.location.assign(returnTo);
      return;
    }
    setPending(false);
    if (result.outcome === 'waiting') setSentTo(values.email);
    else if (result.outcome === 'refused') setError(result.message);
    else setError('This page could not get ready. Reload it and try again.');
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

  return (
    <SignUpForm
      appName={app.name}
      passwordHint={hint}
      error={error}
      pending={pending}
      waitingFor={sentTo}
      renderWaiting={(email) => (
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
      signInHref={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`}
    />
  );
}
