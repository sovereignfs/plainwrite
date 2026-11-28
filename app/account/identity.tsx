'use client';

import { useActionState, useState } from 'react';
import { Alert, Button, FormField, Input } from '@sovereignfs/ui';
import { saveCommitIdentityAction } from './actions';

export function IdentityForm({
  name: savedName,
  email: savedEmail,
  accountName,
  accountEmail,
  noReply,
}: {
  name: string;
  email: string;
  accountName: string;
  accountEmail: string;
  /** The address used when none is set. */
  noReply: string;
}) {
  const [result, action, pending] = useActionState(saveCommitIdentityAction, null);
  const [name, setName] = useState(savedName);
  const [email, setEmail] = useState(savedEmail);
  const problem = (field: 'name' | 'email') =>
    result && !result.ok && result.field === field ? result.error : undefined;
  return (
    <form action={action} className="stack">
      <FormField
        label="Name"
        hint={`Leave empty to use your name here, ${accountName}.`}
        error={problem('name')}
      >
        {(field) => (
          <Input
            {...field}
            name="name"
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </FormField>
      <FormField
        label="Email address"
        hint={`Leave empty to use ${noReply}, which reaches nobody. To have GitHub show your commits as yours, give an address of your GitHub account.`}
        error={problem('email')}
      >
        {(field) => (
          <Input
            {...field}
            name="email"
            // Not `email`: the browser's own check refuses addresses git carries, and the server says what is wrong in words.
            inputMode="email"
            autoComplete="off"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        )}
      </FormField>
      <Button type="button" variant="secondary" onClick={() => setEmail(accountEmail)}>
        Use my sign-in address
      </Button>
      {result?.ok ? <Alert variant="success">Saved.</Alert> : null}
      {result && !result.ok && result.field === undefined ? (
        <Alert variant="error">{result.error}</Alert>
      ) : null}
      <Button type="submit" loading={pending}>
        Save
      </Button>
    </form>
  );
}
