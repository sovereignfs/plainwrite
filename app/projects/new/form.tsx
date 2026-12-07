'use client';

import { useActionState, useState } from 'react';
import { Alert, Button, ButtonLink, FormField, Input } from '@sovereignfs/ui';
import { MAX_PROJECT_DESCRIPTION } from '@/src/projects/name';
import { createProjectAction } from '../actions';
import { TokenField, TokenHelp } from '../token-field';

/**
 * **A new project, connected as it is made** (DESIGN.md §14): its name, what it is in a line, its repository and the maker's GitHub token,
 * which GitHub checks before anything is kept. The same form in the dialog and on `/projects/new`. What was typed is held here, so a refusal
 * keeps it in the boxes; the token too, which the server never sends back. A project made goes to its page, unless GitHub's answer warns of
 * something, which is said first.
 */
export function NewProjectForm() {
  const [result, action, pending] = useActionState(createProjectAction, null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [repository, setRepository] = useState('');
  const [token, setToken] = useState('');
  if (result?.ok) {
    return (
      <>
        <Alert variant="warning">
          <strong>{name.trim()}</strong> is made and connected. {result.warnings.join(' ')}
        </Alert>
        <p>
          <ButtonLink href={`/projects/${encodeURIComponent(result.id)}`}>Open project</ButtonLink>
        </p>
      </>
    );
  }
  return (
    <form action={action} className="stack">
      <FormField label="Name">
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
      <FormField
        label="Repository"
        hint="Its address on GitHub, or owner/name. The project publishes to its default branch."
      >
        {(field) => (
          <Input
            {...field}
            name="repository"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://github.com/owner/name"
            required
            value={repository}
            onChange={(event) => setRepository(event.target.value)}
          />
        )}
      </FormField>
      <TokenField value={token} onChange={setToken} />
      <TokenHelp />
      {result && !result.ok ? <Alert variant="error">{result.error}</Alert> : null}
      <Button type="submit" loading={pending}>
        Make project
      </Button>
    </form>
  );
}
