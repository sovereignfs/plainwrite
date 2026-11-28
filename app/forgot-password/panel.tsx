'use client';

import { useState } from 'react';
import { ForgotPasswordForm } from '@sovereignfs/ui';
import { requestPasswordReset } from '@sovereignfs/auth/client';
import { authClient } from '@/src/auth/client';

/** Asks for the link. The answer is the same whether or not the address has an account, so the page cannot be used to find out. */
export function ForgotPanel() {
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string | undefined>();

  async function onSubmit(email: string) {
    setError(undefined);
    setPending(true);
    const result = await requestPasswordReset(authClient, {
      email,
      redirectTo: '/reset-password',
    });
    setPending(false);
    if (result.sent) setSentTo(email);
    else setError(result.message);
  }

  return (
    <ForgotPasswordForm
      sentTo={sentTo}
      error={error}
      pending={pending}
      onSubmit={(email) => void onSubmit(email)}
      signInHref="/sign-in"
    />
  );
}
