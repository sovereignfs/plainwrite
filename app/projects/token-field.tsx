'use client';

import { FormField, Input } from '@sovereignfs/ui';

// What every form that takes a GitHub token shows: the box it is pasted into and how to make one. A token is held by the browser's own box
// alone, and no answer from the server carries it (DESIGN.md §11.2).

/** The box a token is pasted into: not shown, not remembered by the browser, and empty again once it is saved. */
export function TokenField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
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

/** How to make a token that is enough and no more. */
export function TokenHelp() {
  return (
    <p>
      Make a{' '}
      <a href="https://github.com/settings/personal-access-tokens/new" rel="noreferrer">
        fine-grained token
      </a>{' '}
      for this repository alone, with <strong>Contents</strong>: read and write,{' '}
      <strong>Metadata</strong>: read, and for build status <strong>Commit statuses</strong>: read
      and <strong>Deployments</strong>: read. A classic token with the <code>repo</code> scope works
      too, and reaches every repository of your account. To check that a token may write, Plainwrite
      adds one object to the repository that no branch names: nothing of your site changes.
    </p>
  );
}
