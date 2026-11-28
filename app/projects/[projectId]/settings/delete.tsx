'use client';

import { useActionState, useState } from 'react';
import { Button, FormField, Input } from '@sovereignfs/ui';
import { deleteProjectAction } from '../../lifecycle-actions';

/** Deleting the project: its name is typed first. */
export function DeleteProjectForm({ projectId, name }: { projectId: string; name: string }) {
  const [result, action, pending] = useActionState(deleteProjectAction.bind(null, projectId), null);
  const [typed, setTyped] = useState('');
  return (
    <form action={action} className="stack">
      <p>
        Deleting removes its drafts, tokens, members and history from Plainwrite, for good. The
        repository on GitHub is not touched.
      </p>
      <FormField
        label={`Type “${name}” to delete it`}
        error={result && !result.ok ? result.error : undefined}
      >
        {(field) => (
          <Input
            {...field}
            name="name"
            autoComplete="off"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        )}
      </FormField>
      <Button
        type="submit"
        variant="destructive"
        loading={pending}
        disabled={typed.trim() !== name}
      >
        Delete project
      </Button>
    </form>
  );
}
