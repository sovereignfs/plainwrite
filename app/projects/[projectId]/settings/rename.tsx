'use client';

import { useActionState, useState } from 'react';
import { Alert, Button, FormField, Input } from '@sovereignfs/ui';
import { renameProjectAction } from '../../actions';

export function RenameForm({ projectId, name: current }: { projectId: string; name: string }) {
  const [result, action, pending] = useActionState(renameProjectAction.bind(null, projectId), null);
  const [name, setName] = useState(current);
  return (
    <form action={action} className="stack">
      <FormField label="Project name" error={result && !result.ok ? result.error : undefined}>
        {(field) => (
          <Input
            {...field}
            name="name"
            autoComplete="off"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </FormField>
      {result?.ok ? <Alert variant="success">{result.message}</Alert> : null}
      <Button type="submit" loading={pending}>
        Rename
      </Button>
    </form>
  );
}
