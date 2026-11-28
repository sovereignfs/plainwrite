'use client';

import { useActionState } from 'react';
import { Alert, Button } from '@sovereignfs/ui';
import { revokeInvitationAction } from '../../actions';

export function RevokeForm({
  projectId,
  invitationId,
  email,
}: {
  projectId: string;
  invitationId: string;
  email: string;
}) {
  const [result, action, pending] = useActionState(
    revokeInvitationAction.bind(null, projectId, invitationId),
    null,
  );
  return (
    <form action={action}>
      <Button
        type="submit"
        variant="secondary"
        loading={pending}
        aria-label={`Revoke the invitation to ${email}`}
      >
        Revoke
      </Button>
      {result && !result.ok ? <Alert variant="error">{result.error}</Alert> : null}
    </form>
  );
}
