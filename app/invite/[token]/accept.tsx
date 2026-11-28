'use client';

import { useActionState } from 'react';
import { AuthButton, AuthError, AuthForm } from '@sovereignfs/ui';
import { acceptInvitationAction } from '../actions';

export function AcceptForm({ token }: { token: string }) {
  const [result, action, pending] = useActionState(acceptInvitationAction.bind(null, token), null);
  return (
    <AuthForm action={action}>
      {result && !result.ok ? <AuthError>{result.error}</AuthError> : null}
      <AuthButton type="submit" loading={pending}>
        Accept the invitation
      </AuthButton>
    </AuthForm>
  );
}
