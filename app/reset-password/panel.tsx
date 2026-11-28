'use client';

import { useState } from 'react';
import { ResetPasswordForm } from '@sovereignfs/ui';
import { resetPassword } from '@sovereignfs/auth/client';
import type { PasswordPolicy } from '@sovereignfs/auth';
import { authClient, signInValue } from '@/src/auth/client';

/**
 * The new password: checked here, made into the sign-in value with the account's address, and sent with the link's token (auth.md §4). Using
 * the link ends every session of the account, so the person signs in again.
 */
export function ResetPanel({
  link,
  policy,
  hint,
}: {
  /** The link's token and the address it was sent to, while the link is good. */
  link: { token: string; address: string } | undefined;
  policy: PasswordPolicy;
  hint: string;
}) {
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);
  const [expired, setExpired] = useState(false);

  async function onSubmit(values: { password: string; confirm: string }) {
    if (!link) return;
    setError(undefined);
    setPending(true);
    const result = await resetPassword(authClient, signInValue, { ...values, ...link, policy });
    if (result.outcome === 'done') {
      window.location.assign('/sign-in?reset=done');
      return;
    }
    setPending(false);
    if (result.outcome === 'expired') setExpired(true);
    else setError(result.message);
  }

  return (
    <ResetPasswordForm
      passwordHint={hint}
      error={error}
      expired={expired || !link}
      pending={pending}
      onSubmit={(values) => void onSubmit(values)}
      signInHref="/sign-in"
      newLinkHref="/forgot-password"
    />
  );
}
