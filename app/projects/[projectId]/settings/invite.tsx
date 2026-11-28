'use client';

import { useActionState, useState } from 'react';
import { Alert, Button, CopyButton, FormField, Input, Select } from '@sovereignfs/ui';
import { inviteAction } from '../../actions';

/** Inviting someone to the project. The link is shown once: only its hash is kept. */
export function InviteForm({ projectId, mail }: { projectId: string; mail: boolean }) {
  const [result, action, pending] = useActionState(inviteAction.bind(null, projectId), null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('contributor');
  return (
    <form action={action} className="stack">
      <FormField
        label="Email address"
        hint={
          mail
            ? 'The link is sent to this address.'
            : 'This Plainwrite sends no mail: you will be given a link to send them yourself.'
        }
        error={result && !result.ok ? result.error : undefined}
      >
        {(field) => (
          <Input
            {...field}
            type="email"
            name="email"
            autoComplete="off"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        )}
      </FormField>
      <FormField label="Role" hint="A contributor writes drafts. An editor publishes them too.">
        {(field) => (
          <Select
            {...field}
            name="role"
            value={role}
            onChange={(event) => setRole(event.target.value)}
          >
            <option value="contributor">Contributor</option>
            <option value="editor">Editor</option>
          </Select>
        )}
      </FormField>
      <Button type="submit" loading={pending}>
        Invite
      </Button>
      {result?.ok ? (
        <div className="invitation">
          <Alert variant={mail && !result.sent ? 'warning' : 'success'}>
            {result.sent
              ? `The link was sent to ${result.email}.`
              : mail
                ? `The message to ${result.email} was not sent. Send them the link yourself.`
                : `Send ${result.email} this link.`}{' '}
            It is shown only now.
          </Alert>
          <Input readOnly aria-label="Invitation link" value={result.link} />
          <CopyButton text={result.link} label="Copy link" variant="secondary" />
        </div>
      ) : null}
    </form>
  );
}
