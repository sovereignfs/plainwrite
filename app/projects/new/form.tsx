'use client';

import { useActionState, useState } from 'react';
import { Button, FormField, Input } from '@sovereignfs/ui';
import { createProjectAction } from '../actions';

export function NewProjectForm() {
  const [result, action, pending] = useActionState(createProjectAction, null);
  // Held here, so that a refused name stays in the box.
  const [name, setName] = useState('');
  return (
    <form action={action} className="stack">
      <FormField label="Name" error={result && !result.ok ? result.error : undefined} required>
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
      <Button type="submit" loading={pending}>
        Make project
      </Button>
    </form>
  );
}
