'use client';

import { startTransition, useActionState, useState } from 'react';
import { Alert, Button, ConfirmDialog, FormField, Input } from '@sovereignfs/ui';
import { connectRepositoryAction, removeTokenAction, saveTokenAction } from '../../token-actions';

type Result = Awaited<ReturnType<typeof saveTokenAction>> | null;

function Answer({ result }: { result: Result }) {
  if (!result) return null;
  return (
    <Alert variant={result.ok ? 'success' : 'error'}>
      {result.ok ? result.message : result.error}
    </Alert>
  );
}

/** The box a token is pasted into: not shown, not remembered by the browser, and empty again once it is saved. */
function TokenField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <FormField label="GitHub token" hint="It is stored encrypted, and never shown again.">
      {(field) => (
        <Input
          {...field}
          type="password"
          name="token"
          autoComplete="off"
          spellCheck={false}
          required
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </FormField>
  );
}

/** The owner's: the repository, the branch and their token. */
export function ConnectForm({
  projectId,
  repository: current,
}: {
  projectId: string;
  repository: { owner: string; name: string; branch: string } | null;
}) {
  const [token, setToken] = useState('');
  const [result, action, pending] = useActionState(async (previous: Result, form: FormData) => {
    const answer = await connectRepositoryAction(projectId, previous, form);
    if (answer.ok) setToken('');
    return answer;
  }, null);
  const [repository, setRepository] = useState(current ? `${current.owner}/${current.name}` : '');
  const [branch, setBranch] = useState(current?.branch ?? '');
  return (
    <form action={action} className="stack">
      <FormField
        label="Repository"
        hint={
          current
            ? 'Naming another repository removes every member’s token for this project.'
            : 'As owner/name, or its address on GitHub.'
        }
      >
        {(field) => (
          <Input
            {...field}
            name="repository"
            autoComplete="off"
            spellCheck={false}
            required
            value={repository}
            onChange={(event) => setRepository(event.target.value)}
          />
        )}
      </FormField>
      <FormField label="Branch" hint="Leave empty for the repository’s default branch.">
        {(field) => (
          <Input
            {...field}
            name="branch"
            autoComplete="off"
            spellCheck={false}
            value={branch}
            onChange={(event) => setBranch(event.target.value)}
          />
        )}
      </FormField>
      <TokenField value={token} onChange={setToken} />
      <Answer result={result} />
      <Button type="submit" loading={pending}>
        {current ? 'Save' : 'Connect'}
      </Button>
    </form>
  );
}

/** A member's own token for the connected repository. */
export function SaveTokenForm({ projectId }: { projectId: string }) {
  const [token, setToken] = useState('');
  const [result, action, pending] = useActionState(async (previous: Result, form: FormData) => {
    const answer = await saveTokenAction(projectId, previous, form);
    if (answer.ok) setToken('');
    return answer;
  }, null);
  return (
    <form action={action} className="stack">
      <TokenField value={token} onChange={setToken} />
      <Answer result={result} />
      <Button type="submit" loading={pending}>
        Save token
      </Button>
    </form>
  );
}

export function RemoveToken({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const [result, action, pending] = useActionState(removeTokenAction.bind(null, projectId), null);
  return (
    <div>
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        Remove token
      </Button>
      <ConfirmDialog
        open={open && !result?.ok}
        onClose={() => setOpen(false)}
        title="Remove your token?"
        message="Plainwrite forgets it. It stays valid on GitHub until you delete it there."
        confirmLabel={pending ? 'Removing…' : 'Remove'}
        destructive
        pending={pending}
        error={result && !result.ok ? result.error : undefined}
        onConfirm={() => startTransition(() => action(new FormData()))}
      />
    </div>
  );
}
