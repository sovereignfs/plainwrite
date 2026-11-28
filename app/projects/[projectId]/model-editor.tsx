'use client';

import { useActionState, useState } from 'react';
import { Alert, Button, Checkbox, CodeTextarea, FormField, Input } from '@sovereignfs/ui';
import { commitSiteAction } from '../site-actions';

/**
 * The site's model as a form and as the file it is (DESIGN.md §6.3). The text is what is committed; the form reads it and writes it, so
 * the two cannot disagree. What the form has no control for is written in the file.
 */
interface FieldValue {
  name: string;
  type: string;
  label?: string;
  required?: boolean;
}
interface CollectionValue {
  name: string;
  label?: string;
  folder?: string;
  fields: FieldValue[];
  summary?: string[];
  sort?: { field: string; order: string };
}
interface ModelValue {
  collections: CollectionValue[];
}

function read(text: string): ModelValue | undefined {
  try {
    const value = JSON.parse(text) as ModelValue;
    return Array.isArray(value?.collections) &&
      value.collections.every((each) => Array.isArray(each?.fields))
      ? value
      : undefined;
  } catch {
    return undefined;
  }
}

/** What a box or a switch holds, which may be nothing: the key goes when it is. */
function set<T extends object, K extends keyof T>(
  target: T | undefined,
  key: K,
  value: T[K] | '',
): void {
  if (!target) return;
  if (value === '' || value === false) Reflect.deleteProperty(target, key);
  else target[key] = value as T[K];
}

/** A field gone from the model is gone from what lists and sorts by it. */
function dropField(collection: CollectionValue | undefined, index: number): void {
  if (!collection) return;
  const [gone] = collection.fields.splice(index, 1);
  const summary = collection.summary?.filter((name) => name !== gone?.name);
  if (summary?.length) collection.summary = summary;
  else delete collection.summary;
  if (collection.sort?.field === gone?.name) delete collection.sort;
}

function moveUp(collection: CollectionValue | undefined, index: number): void {
  collection?.fields.splice(index - 1, 0, ...collection.fields.splice(index, 1));
}

export function ModelEditor({
  projectId,
  base,
  initial,
  commitLabel,
}: {
  projectId: string;
  /** The file's blob as the page read it, or nothing where there is none yet. */
  base: string | null;
  initial: string;
  commitLabel: string;
}) {
  const [text, setText] = useState(initial);
  const [result, action, pending] = useActionState(
    commitSiteAction.bind(null, projectId, base),
    null,
  );
  const model = read(text);
  const change = (edit: (model: ModelValue) => void) => {
    const next = read(text);
    if (!next) return;
    edit(next);
    setText(`${JSON.stringify(next, null, 2)}\n`);
  };

  return (
    <form action={action} className="stack">
      {model ? (
        model.collections.map((collection, c) => (
          <fieldset key={`${c}-${collection.name}`} className="collection">
            <legend>{collection.name}</legend>
            <FormField label={`Label of ${collection.name}`}>
              {(field) => (
                <Input
                  {...field}
                  value={collection.label ?? ''}
                  onChange={(event) =>
                    change((m) => set(m.collections[c], 'label', event.target.value))
                  }
                />
              )}
            </FormField>
            <FormField label={`Folder of ${collection.name}`}>
              {(field) => (
                <Input
                  {...field}
                  spellCheck={false}
                  value={collection.folder ?? ''}
                  onChange={(event) =>
                    // Kept when emptied, so that what the format says of it is said.
                    change((m) => {
                      const found = m.collections[c];
                      if (found) found.folder = event.target.value;
                    })
                  }
                />
              )}
            </FormField>
            <ul className="fields">
              {collection.fields.map((value, f) => (
                <li key={`${f}-${value.name}`}>
                  <span className="field-name">
                    {value.name} <small>{value.type}</small>
                  </span>
                  <Input
                    aria-label={`Label of ${collection.name}.${value.name}`}
                    placeholder="Label"
                    value={value.label ?? ''}
                    onChange={(event) =>
                      change((m) => set(m.collections[c]?.fields[f], 'label', event.target.value))
                    }
                  />
                  <Checkbox
                    label="Required"
                    aria-label={`${collection.name}.${value.name} is required`}
                    checked={value.required === true}
                    onChange={(checked) =>
                      change((m) => set(m.collections[c]?.fields[f], 'required', checked))
                    }
                  />
                  <span className="member-acts">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={f === 0}
                      aria-label={`Move ${collection.name}.${value.name} up`}
                      onClick={() => change((m) => moveUp(m.collections[c], f))}
                    >
                      Up
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove ${collection.name}.${value.name}`}
                      onClick={() => change((m) => dropField(m.collections[c], f))}
                    >
                      Remove
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                change((m) => {
                  m.collections.splice(c, 1);
                })
              }
            >
              Leave out {collection.name}
            </Button>
          </fieldset>
        ))
      ) : (
        <Alert variant="warning">The file below is not whole yet: mend it to use the form.</Alert>
      )}
      <FormField
        label="plainwrite.json"
        hint="What is committed. Everything the format holds can be written here."
      >
        {(field) => (
          <CodeTextarea
            {...field}
            name="text"
            rows={18}
            spellCheck={false}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        )}
      </FormField>
      {result ? (
        <Alert variant="error">
          {result.error}
          {result.problems?.length ? (
            <ul>
              {result.problems.map((problem) => (
                <li key={`${problem.path} ${problem.message}`}>
                  {problem.path ? `${problem.path}: ` : ''}
                  {problem.message}
                </li>
              ))}
            </ul>
          ) : null}
        </Alert>
      ) : null}
      <Button type="submit" loading={pending}>
        {commitLabel}
      </Button>
    </form>
  );
}
