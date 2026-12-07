'use client';

import { useActionState, useState } from 'react';
import { Alert, Button, FormField, Input } from '@sovereignfs/ui';
import { MAX_PROJECT_DESCRIPTION } from '@/src/projects/name';
import { editProjectAction } from '../../actions';

/** The owner's: the project's name and what it is in a line, which its tile on the home shows beneath the name. */
export function RenameForm({
  projectId,
  name: currentName,
  description: currentDescription,
}: {
  projectId: string;
  name: string;
  description: string | null;
}) {
  const [result, action, pending] = useActionState(editProjectAction.bind(null, projectId), null);
  const [name, setName] = useState(currentName);
  const [description, setDescription] = useState(currentDescription ?? '');
  return (
    <form action={action} className="stack">
      <FormField label="Project name">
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
      <FormField label="Description" hint="What the site is, in a line. It may be left empty.">
        {(field) => (
          <Input
            {...field}
            name="description"
            autoComplete="off"
            maxLength={MAX_PROJECT_DESCRIPTION}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        )}
      </FormField>
      {result ? (
        <Alert variant={result.ok ? 'success' : 'error'}>
          {result.ok ? result.message : result.error}
        </Alert>
      ) : null}
      <Button type="submit" loading={pending}>
        Save name and description
      </Button>
    </form>
  );
}
