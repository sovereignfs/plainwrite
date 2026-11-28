'use client';

import { useActionState, useState } from 'react';
import { Alert, Button, Select } from '@sovereignfs/ui';
import { changeRoleAction } from '../../actions';

/** A member's role, changed by the project's owner. */
export function RoleForm({
  projectId,
  personId,
  name,
  role: current,
}: {
  projectId: string;
  personId: string;
  name: string;
  role: 'editor' | 'contributor';
}) {
  const [result, action, pending] = useActionState(
    changeRoleAction.bind(null, projectId, personId),
    null,
  );
  const [role, setRole] = useState<string>(current);
  return (
    <form action={action}>
      <Select
        name="role"
        aria-label={`Role of ${name}`}
        value={role}
        onChange={(event) => setRole(event.target.value)}
      >
        <option value="editor">Editor</option>
        <option value="contributor">Contributor</option>
      </Select>
      <Button type="submit" variant="secondary" loading={pending}>
        Save
      </Button>
      {result ? (
        <Alert variant={result.ok ? 'success' : 'error'}>
          {result.ok ? result.message : result.error}
        </Alert>
      ) : null}
    </form>
  );
}
