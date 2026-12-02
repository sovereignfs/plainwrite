'use client';

import { useActionState, useState, type ReactNode } from 'react';
import { Alert, Badge, Button, FormField, Input } from '@sovereignfs/ui';
import { uploadMediaAction } from '@/app/projects/media-actions';
import type { ImagePicker } from '@/app/projects/field-form';
import type { LibraryItem, LibraryState } from '../media/library';

/**
 * **Choosing from the project's library, and adding to it** (DESIGN.md §9, §14): the files as a grid, every member choosing and editors
 * and owners adding. A file is drawn from the project's media route, never from GitHub, so a private repository's images show. A file that
 * is not on the site yet says so: a publish that uses it brings it.
 */
export interface LibraryPickerProps {
  projectId: string;
  items: readonly LibraryItem[];
  /** Editors and owners may add a file; others only choose. */
  canUpload: boolean;
  /** The entry an upload is for, which decides its folder; none for the library page's own. */
  placement?: { collection: string; entry?: string | undefined } | undefined;
  onPick?: ((item: LibraryItem) => void) | undefined;
  pickLabel?: string;
}

const STATE_WORDS: Readonly<Record<LibraryState, string>> = {
  'on-site': 'On the site',
  'not-on-site': 'Not on the site yet',
  differs: 'The site has another file here',
};

const src = (projectId: string, sha: string) =>
  `/projects/${encodeURIComponent(projectId)}/media/${encodeURIComponent(sha)}`;

export function LibraryPicker({
  projectId,
  items,
  canUpload,
  placement,
  onPick,
  pickLabel = 'Use',
}: LibraryPickerProps) {
  const [result, upload, pending] = useActionState(uploadMediaAction.bind(null, projectId), null);
  return (
    <div className="library">
      {canUpload ? (
        <form action={upload} className="library-upload">
          {placement ? (
            <input type="hidden" name="collection" value={placement.collection} />
          ) : null}
          {placement?.entry ? <input type="hidden" name="entry" value={placement.entry} /> : null}
          <FormField label="Add an image">
            {(field) => (
              <Input
                {...field}
                type="file"
                name="file"
                accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
                required
              />
            )}
          </FormField>
          <Button type="submit" disabled={pending}>
            {pending ? 'Adding…' : 'Add to the library'}
          </Button>
        </form>
      ) : null}
      {result ? (
        <Alert variant={result.ok ? 'success' : 'error'}>
          {result.ok ? result.message : result.error}
        </Alert>
      ) : null}
      {items.length === 0 ? (
        <p>The library has no images yet.{canUpload ? '' : ' An editor can add some.'}</p>
      ) : (
        <ul className="library-grid">
          {items.map((item) => (
            <li key={item.path}>
              {/* Served by the project's own route: never optimised, never fetched from elsewhere. */}
              <img src={src(projectId, item.sha)} alt={item.name} loading="lazy" width={160} />
              <span className="library-name">{item.name}</span>
              <Badge
                variant="status"
                status={item.state === 'on-site' ? 'active' : 'pending'}
                uppercase={false}
              >
                {STATE_WORDS[item.state]}
              </Badge>
              {onPick ? (
                <Button type="button" variant="secondary" onClick={() => onPick(item)}>
                  {pickLabel} <span className="sr-only">{item.name}</span>
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface ImageFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  picker: Omit<LibraryPickerProps, 'onPick' | 'pickLabel'>;
  /** The reference to write for a library file from this entry, or nothing where the site's style cannot say one. */
  referenceFor: (item: LibraryItem) => string | undefined;
}

/** An `image` field: its path as text, and a way to choose it from the library. */
function ImageField({ id, value, onChange, disabled, picker, referenceFor }: ImageFieldProps) {
  const [problem, setProblem] = useState<string | undefined>();
  return (
    <div className="image-field">
      <Input
        id={id}
        spellCheck={false}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <details>
        <summary>Choose from the library</summary>
        {problem ? <Alert variant="error">{problem}</Alert> : null}
        <LibraryPicker
          {...picker}
          pickLabel="Choose"
          onPick={(item) => {
            const reference = referenceFor(item);
            if (reference === undefined) {
              setProblem(
                `${item.name} cannot be referred to from here with this site's reference style.`,
              );
              return;
            }
            setProblem(undefined);
            onChange(reference);
          }}
        />
      </details>
    </div>
  );
}

/** The field form's `imagePicker` for a project: its library, and what each file is called from this entry. */
export function libraryImagePicker(
  picker: Omit<LibraryPickerProps, 'onPick' | 'pickLabel'>,
  referenceFor: (item: LibraryItem) => string | undefined,
): ImagePicker {
  return ({ id, value, onChange, disabled }): ReactNode => (
    <ImageField
      id={id}
      value={value}
      onChange={onChange}
      disabled={disabled}
      picker={picker}
      referenceFor={referenceFor}
    />
  );
}
