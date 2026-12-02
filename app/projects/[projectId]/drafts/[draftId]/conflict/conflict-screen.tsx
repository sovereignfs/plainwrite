'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { Alert, Button, FormField, Input, MergeView, RadioGroup } from '@sovereignfs/ui';
import type { Choices, FieldChoice } from '@/src/publish/compare';
import type { ConflictView } from '@/src/publish/conflicts';
import { resolveConflictAction } from '../../../../publish-actions';

type Settling = Extract<
  ConflictView,
  { status: 'changed' | 'deleted' | 'path-taken' | 'unreadable' }
>;

const show = (value: unknown): string =>
  value === undefined ? '(not there)' : typeof value === 'string' ? value : JSON.stringify(value);

/**
 * **Settling a conflict** (DESIGN.md §10.2): each field that differs with the draft's value, the file's new value and the value when the draft
 * began, and the person picks one or types; the body as a three-way merge, clean hunks applied and the rest shown side by side to choose or edit.
 * Nothing is written to the repository: resolving moves the draft onto the file as it is now, and publishing can go on. A deleted file is kept
 * (written again) or the draft discarded; a taken path is given another.
 */
export function ConflictScreen({
  projectId,
  view,
  back,
}: {
  projectId: string;
  view: Settling;
  back: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | undefined>();

  const send = (resolving: Parameters<typeof resolveConflictAction>[2], then: string) =>
    start(async () => {
      setError(undefined);
      const done = await resolveConflictAction(projectId, view.draft.id, resolving);
      if (!done.ok) return setError(done.error);
      if (!done.result.ok) return setError(done.result.error);
      router.push(then);
    });

  if (view.status === 'unreadable') {
    return (
      <Alert variant="error">
        The file’s fields cannot be read here, so the two versions cannot be compared. Edit it on
        GitHub.
      </Alert>
    );
  }
  if (view.status === 'deleted') {
    return (
      <div className="conflict">
        <p>
          <code>{view.path}</code> is not on the branch any more. Keep this draft, which writes the
          file again, or discard it.
        </p>
        {error ? <Alert variant="error">{error}</Alert> : null}
        <Button
          type="button"
          disabled={pending}
          onClick={() => send({ version: view.draft.version, deleted: 'keep' }, back)}
        >
          Keep the draft
        </Button>{' '}
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={() =>
            send(
              { version: view.draft.version, deleted: 'discard' },
              `/projects/${encodeURIComponent(projectId)}/drafts`,
            )
          }
        >
          Discard the draft
        </Button>
      </div>
    );
  }
  if (view.status === 'path-taken')
    return <PathTaken view={view} send={send} pending={pending} error={error} back={back} />;
  return (
    <Changed
      projectId={projectId}
      view={view}
      send={send}
      pending={pending}
      error={error}
      back={back}
    />
  );
}

function PathTaken({
  view,
  send,
  pending,
  error,
  back,
}: {
  view: Extract<Settling, { status: 'path-taken' }>;
  send: (resolving: { version: number; path: string }, then: string) => void;
  pending: boolean;
  error: string | undefined;
  back: string;
}) {
  const [path, setPath] = useState(view.path.replace(/(\.mdx?)$/, '-2$1'));
  return (
    <div className="conflict">
      <p>
        <code>{view.path}</code> is taken by another file. Give this entry another path.
      </p>
      {error ? <Alert variant="error">{error}</Alert> : null}
      <FormField label="Another path">
        {(field) => (
          <Input
            {...field}
            value={path}
            onChange={(event) => setPath(event.target.value)}
            spellCheck={false}
          />
        )}
      </FormField>
      <Button
        type="button"
        disabled={pending}
        onClick={() => send({ version: view.draft.version, path }, back)}
      >
        Use this path
      </Button>
    </div>
  );
}

function Changed({
  view,
  send,
  pending,
  error,
  back,
}: {
  projectId: string;
  view: Extract<Settling, { status: 'changed' }>;
  send: (resolving: { version: number; choices: Choices }, then: string) => void;
  pending: boolean;
  error: string | undefined;
  back: string;
}) {
  const { comparison } = view;
  const [fields, setFields] = useState<Record<string, FieldChoice | 'typed'>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});
  const body = comparison.body;
  const merges = body.state === 'merged' || body.state === 'conflict';
  const [mergedText, setMergedText] = useState<string | null>(null);
  const [open, setOpen] = useState(body.state === 'conflict' ? 1 : 0);

  const choice = (name: string): FieldChoice | 'typed' | undefined => fields[name];
  const unsettled = comparison.fields.filter(
    (row) => row.state === 'conflict' && choice(row.name) === undefined,
  );
  const ready = unsettled.length === 0 && (body.state !== 'conflict' || mergedText !== null);

  const choices = useMemo<Choices>(() => {
    const given: Record<string, FieldChoice> = {};
    for (const [name, picked] of Object.entries(fields)) {
      given[name] = picked === 'typed' ? { value: typed[name] ?? '' } : picked;
    }
    return {
      fields: given,
      ...(merges && mergedText !== null ? { body: { text: mergedText } } : {}),
    };
  }, [fields, typed, merges, mergedText]);

  return (
    <div className="conflict">
      <p>
        The file <code>{view.path}</code> was changed on the branch after this draft began. Choose
        what to keep. Nothing is written to the repository until you publish.
      </p>
      {error ? <Alert variant="error">{error}</Alert> : null}
      {comparison.fields.length > 0 ? (
        <section aria-label="Fields that differ">
          <h2>Fields</h2>
          <ul className="conflict-fields">
            {comparison.fields.map((row) => (
              <li key={row.name}>
                <h3>{row.name}</h3>
                <dl className="facts">
                  <dt>Yours</dt>
                  <dd>{show(row.draft)}</dd>
                  <dt>The file now</dt>
                  <dd>{show(row.theirs)}</dd>
                  <dt>When the draft began</dt>
                  <dd>{show(row.base)}</dd>
                </dl>
                <RadioGroup
                  name={`field-${row.name}`}
                  aria-label={`Value of ${row.name}`}
                  value={
                    choice(row.name) === undefined
                      ? row.state === 'conflict'
                        ? ''
                        : row.state
                      : typeof choice(row.name) === 'string'
                        ? (choice(row.name) as string)
                        : 'typed'
                  }
                  onChange={(value) =>
                    setFields((was) => ({
                      ...was,
                      [row.name]: value as 'draft' | 'theirs' | 'typed',
                    }))
                  }
                  items={[
                    { value: 'draft', label: 'Keep yours' },
                    { value: 'theirs', label: 'Take the file’s' },
                    { value: 'typed', label: 'Type another' },
                  ]}
                />
                {choice(row.name) === 'typed' ? (
                  <FormField label={`New value of ${row.name}`}>
                    {(field) => (
                      <Input
                        {...field}
                        value={typed[row.name] ?? ''}
                        onChange={(event) =>
                          setTyped((was) => ({ ...was, [row.name]: event.target.value }))
                        }
                      />
                    )}
                  </FormField>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {merges ? (
        <section aria-label="Body">
          <h2>Body</h2>
          <p>
            {body.state === 'merged'
              ? 'The changes to the body do not overlap, and are put together below.'
              : `${open} ${open === 1 ? 'stretch' : 'stretches'} of the body ${open === 1 ? 'was' : 'were'} changed on both sides. Choose for each.`}
          </p>
          <MergeView
            base={body.base}
            ours={body.draft}
            theirs={body.theirs}
            labels={{ ours: 'your draft', theirs: 'the branch', base: 'when the draft began' }}
            onResult={(result) => {
              setMergedText(result.text);
              setOpen(result.open);
            }}
          />
        </section>
      ) : body.state === 'theirs' || body.state === 'draft' ? (
        <p>
          The body changed only {body.state === 'theirs' ? 'on the branch' : 'in your draft'}, and
          that is kept.
        </p>
      ) : null}
      <p>
        <Button
          type="button"
          disabled={pending || !ready}
          onClick={() => send({ version: view.draft.version, choices }, back)}
        >
          {pending ? 'Settling…' : 'Settle and go back to the draft'}
        </Button>{' '}
        {!ready ? <span>Choose for every difference first.</span> : null}
      </p>
    </div>
  );
}
