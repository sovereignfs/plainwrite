'use client';

import { type FormEvent, useState } from 'react';
import { Alert, Button, FormField, Input } from '@sovereignfs/ui';
import { deriveForSignIn } from '@/src/auth/client';
import { deleteAccountAction } from './actions';

/** Deleting the account, after the password, which never leaves the browser: its sign-in value is made here and sent. */
export function DeleteAccount({ address }: { address: string }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    setPending(true);
    let value: string;
    try {
      value = (await deriveForSignIn(password, address)).signIn;
    } catch {
      setPending(false);
      setError('This page could not get ready. Reload it and try again.');
      return;
    }
    // On success the action goes on to the sign-in page, and answers nothing.
    const result = await deleteAccountAction(value);
    if (result && !result.ok) {
      setPending(false);
      setError(result.error);
    }
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)} className="stack">
      <FormField label="Your password">
        {(field) => (
          <Input
            {...field}
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        )}
      </FormField>
      {error ? <Alert variant="error">{error}</Alert> : null}
      <Button type="submit" variant="destructive" loading={pending}>
        Delete my account
      </Button>
    </form>
  );
}
