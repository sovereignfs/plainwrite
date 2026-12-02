'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Alert, Badge, Button, ConfirmDialog, FormField, Input } from '@sovereignfs/ui';
import { BodyEditor } from '@/src/editor/body-editor';
import { imageMarkdown, imageSource } from '@/src/editor/body';
import { LibraryPicker, libraryImagePicker } from '@/src/editor/library-picker';
import { useAutosave } from '@/src/drafts/use-autosave';
import { currentValues, type Controls } from '@/src/entries/form';
import type { LibraryItem } from '@/src/media/library';
import { referenceTo, type ReferenceStyle } from '@/src/media/reference';
import type { Field } from '@/src/site/schema';
import { FieldForm, useFieldForm, type References } from '../../../field-form';
import {
  deleteDraftAction,
  discardDraftAction,
  markReadyAction,
  renameDraftAction,
  saveDraftAction,
} from '../../../draft-actions';
import { PublishDialog } from '../../publish-dialog';

/** What the page knows of the draft: what the editor saves and shows. */
export interface DraftView {
  readonly id: string;
  readonly version: number;
  readonly kind: 'create' | 'edit' | 'move' | 'delete';
  readonly path: string | null;
  readonly newPath: string | null;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly body: string | null;
  readonly format: 'md' | 'mdx';
  readonly ready: boolean;
}

export interface EntryEditorProps {
  readonly projectId: string;
  /** The acting person's id: unsaved text kept in this browser is offered back to them alone. */
  readonly keptBy: string;
  readonly draft: DraftView;
  readonly collection: {
    readonly name: string;
    readonly label: string;
    readonly fields: readonly Field[];
  };
  /** The path the draft's references are written from (`basisPathOf`). */
  readonly basisPath: string;
  readonly library: readonly LibraryItem[];
  readonly style: ReferenceStyle;
  readonly references: References;
  readonly ids: Readonly<Record<string, readonly string[]>>;
  readonly canPublish: boolean;
  readonly canUpload: boolean;
  /** An editor or owner, or the one who began the draft. */
  readonly canDiscard: boolean;
  /** The draft's file has changed on the branch since it began: where to settle it, for those who publish. */
  readonly conflict: 'changed' | 'deleted' | 'path-taken' | undefined;
  /** The file's blob the draft began from, for saying so. */
  readonly basedOn: string | null;
}

const STATUS_WORDS = {
  saved: 'Saved',
  dirty: 'Unsaved changes',
  saving: 'Saving…',
  stale: 'Someone else saved',
  error: 'Not saved',
} as const;

const stem = (path: string | null): string | undefined => {
  const name = path?.split('/').pop();
  return name ? name.replace(/\.[^.]+$/u, '') : undefined;
};

/**
 * **An entry** (DESIGN.md §14): the field form and the body editor, side by side on a desktop and one over the other on a phone, saved as the
 * person types (`use-autosave.ts`). Over it: the file's path and where it came from, whether it is saved, _Publish_ (editors and owners) or
 * _Mark ready_, _Discard draft_, a rename and a deletion. A newer draft by someone else is shown beside the person's own text, which is kept
 * until they choose. Where the draft is taken from the database again (their choice of the other's, or a plan), the editor starts afresh on it.
 */
export function EntryEditor(props: EntryEditorProps) {
  const [draft, setDraft] = useState(props.draft);
  const [generation, setGeneration] = useState(0);
  const reset = (next: DraftView) => {
    setDraft(next);
    setGeneration((was) => was + 1);
  };
  return <Editor key={generation} {...props} draft={draft} reset={reset} />;
}

function Editor({
  projectId,
  keptBy,
  draft,
  collection,
  basisPath,
  library,
  style,
  references,
  ids,
  canPublish,
  canUpload,
  canDiscard,
  conflict,
  basedOn,
  reset,
}: EntryEditorProps & { reset: (draft: DraftView) => void }) {
  const router = useRouter();
  const fields = collection.fields;
  const form = useFieldForm(fields, draft.fields, ids);
  const [body, setBody] = useState(draft.body ?? '');
  const [ready, setReady] = useState(draft.ready);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | undefined>();
  const [confirming, setConfirming] = useState<'discard' | 'delete' | undefined>();
  const [renaming, setRenaming] = useState(draft.newPath ?? draft.path ?? '');
  const [pending, start] = useTransition();

  const autosave = useAutosave(
    { id: draft.id, version: draft.version, fields: draft.fields, body: draft.body },
    async (version, content) =>
      saveDraftAction(projectId, draft.id, version, { ...content.fields }, content.body),
    keptBy,
  );

  const change = (controls: Controls, text: string) => {
    form.setControls(controls);
    setReady(false);
    autosave.edit({ fields: currentValues(fields, draft.fields, controls), body: text });
  };
  const onBody = (text: string) => {
    setBody(text);
    change(form.controls, text);
  };

  const status = autosave.state.status;
  const placement = { collection: collection.name, entry: stem(draft.path ?? draft.newPath) };
  const referenceFor = (item: LibraryItem) => referenceTo(style, item.path, basisPath);
  const imagePicker = libraryImagePicker(
    { projectId, items: library, canUpload, placement },
    referenceFor,
  );
  const base = `/projects/${encodeURIComponent(projectId)}`;
  const home = `${base}/collections/${encodeURIComponent(collection.name)}`;

  /** Saves what is typed first, so that what an act works on is the draft as the person sees it. */
  const settled = async () => {
    await autosave.saveNow();
  };
  const stale = status === 'stale';

  return (
    <div className="entry">
      <div className="entry-head">
        <p className="entry-path">
          {draft.kind === 'create' ? 'A new entry' : draft.path}{' '}
          {draft.kind === 'move' && draft.newPath ? <>→ {draft.newPath}</> : null}
          {basedOn ? <span className="entry-based"> · from {basedOn.slice(0, 7)}</span> : null}
        </p>
        <p role="status" className={`entry-status entry-status-${status}`}>
          {STATUS_WORDS[status]}
          {ready ? (
            <>
              {' '}
              <Badge variant="status" status="active" uppercase={false}>
                Ready for review
              </Badge>
            </>
          ) : null}
        </p>
      </div>

      {draft.kind === 'delete' ? (
        <Alert variant="warning" heading="This draft deletes the entry">
          Publishing it removes the file from the site.{' '}
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                await settled();
                const done = await deleteDraftAction(
                  projectId,
                  draft.id,
                  autosave.state.version,
                  false,
                );
                if (done.ok) reset({ ...draft, ...viewOf(done.draft) });
                else setNotice({ ok: false, text: done.error });
              })
            }
          >
            Keep the entry
          </Button>
        </Alert>
      ) : null}
      {conflict ? (
        <Alert variant="warning" heading="This file changed elsewhere">
          {canPublish ? (
            <>
              Its file was{' '}
              {conflict === 'deleted'
                ? 'deleted'
                : conflict === 'changed'
                  ? 'changed'
                  : 'given a path that is taken'}{' '}
              since this draft began.{' '}
              <a href={`${base}/drafts/${encodeURIComponent(draft.id)}/conflict`}>
                Settle it before publishing.
              </a>
            </>
          ) : (
            <>Its file changed since this draft began. An editor settles it when they publish.</>
          )}
        </Alert>
      ) : null}
      {stale && autosave.state.newer ? (
        <Alert variant="warning" heading="Someone else saved this draft meanwhile">
          Their version is the one saved; what you typed is kept here.
          <p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                const newer = autosave.state.newer;
                if (!newer) return;
                autosave.useTheirs();
                reset({ ...draft, version: newer.version, fields: newer.fields, body: newer.body });
              }}
            >
              Use their version
            </Button>{' '}
            <Button type="button" variant="secondary" onClick={() => void autosave.keepMine()}>
              Keep my text
            </Button>
          </p>
        </Alert>
      ) : null}
      {status === 'error' && autosave.state.error ? (
        <Alert variant="error">{autosave.state.error}</Alert>
      ) : null}
      {autosave.recovered ? (
        <Alert variant="info" heading="Text from before is kept in this browser">
          You typed something here that was not saved.{' '}
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              const kept = autosave.recovered;
              autosave.takeRecovered();
              if (kept) {
                setBody(kept.body ?? '');
                reset({ ...draft, fields: kept.fields, body: kept.body });
              }
            }}
          >
            Take it back
          </Button>
        </Alert>
      ) : null}
      {notice ? <Alert variant={notice.ok ? 'success' : 'error'}>{notice.text}</Alert> : null}

      <div className="entry-columns">
        <section className="entry-body" aria-label="Body">
          <h2>Body</h2>
          <BodyEditor
            value={body}
            onChange={onBody}
            format={draft.format}
            label={`Body of ${collection.label}`}
            readOnly={draft.kind === 'delete'}
            imageSrc={imageSource(projectId, library, basisPath)}
          />
          <details className="entry-library">
            <summary>Add an image from the library</summary>
            <LibraryPicker
              projectId={projectId}
              items={library}
              canUpload={canUpload}
              placement={placement}
              pickLabel="Add"
              onPick={(item) => {
                const reference = referenceFor(item);
                if (reference === undefined) {
                  setNotice({
                    ok: false,
                    text: `${item.name} cannot be referred to from this entry with the site’s reference style.`,
                  });
                  return;
                }
                onBody(imageMarkdown(body, reference, item.name));
              }}
            />
          </details>
        </section>
        <section className="entry-fields" aria-label="Fields">
          <h2>Fields</h2>
          <form noValidate onSubmit={(event) => event.preventDefault()}>
            <FieldForm
              fields={fields}
              start={form.start}
              controls={form.controls}
              onChange={(controls) => change(controls, body)}
              problems={form.problems}
              revealAll={status !== 'saved'}
              references={references}
              imagePicker={imagePicker}
              disabled={draft.kind === 'delete'}
            />
          </form>
        </section>
      </div>

      <div className="entry-acts">
        {canPublish ? (
          <PublishDialog
            projectId={projectId}
            draftIds={[draft.id]}
            beforeOpen={settled}
            disabled={stale}
          />
        ) : (
          <Button
            type="button"
            disabled={pending || stale}
            onClick={() =>
              start(async () => {
                await settled();
                const done = await markReadyAction(projectId, draft.id, !ready);
                if (done.ok) {
                  setReady(!ready);
                  setNotice({
                    ok: true,
                    text: ready
                      ? 'No longer marked ready.'
                      : 'Marked ready: the project’s editors are told.',
                  });
                } else setNotice({ ok: false, text: done.error });
              })
            }
          >
            {ready ? 'Not ready after all' : 'Mark ready'}
          </Button>
        )}
        {canPublish && ready ? <span>Marked ready by its writer.</span> : null}
        {canDiscard ? (
          <Button type="button" variant="secondary" onClick={() => setConfirming('discard')}>
            Discard draft
          </Button>
        ) : null}
        {draft.kind === 'create' || draft.kind === 'delete' ? null : (
          <Button type="button" variant="secondary" onClick={() => setConfirming('delete')}>
            Delete entry
          </Button>
        )}
      </div>

      {draft.kind === 'create' || draft.kind === 'delete' ? null : (
        <form
          className="entry-rename"
          onSubmit={(event) => {
            event.preventDefault();
            start(async () => {
              await settled();
              const done = await renameDraftAction(
                projectId,
                draft.id,
                autosave.state.version,
                renaming,
              );
              if (done.ok) reset({ ...draft, ...viewOf(done.draft) });
              else setNotice({ ok: false, text: done.error });
            });
          }}
        >
          <FormField
            label="File path"
            hint="Changing it renames the file when this is published: the old path is removed and the new one added in the same commit."
          >
            {(field) => (
              <Input
                {...field}
                value={renaming}
                onChange={(event) => setRenaming(event.target.value)}
                spellCheck={false}
              />
            )}
          </FormField>
          <Button type="submit" variant="secondary" disabled={pending}>
            Rename
          </Button>
        </form>
      )}

      <ConfirmDialog
        open={confirming === 'discard'}
        onClose={() => setConfirming(undefined)}
        title="Discard this draft?"
        message="Its changes are lost. Images uploaded for it stay in the library, and the entry’s file is not touched."
        confirmLabel="Discard"
        destructive
        pending={pending}
        onConfirm={() =>
          start(async () => {
            const done = await discardDraftAction(projectId, draft.id);
            if (done.ok) router.push(home);
            else {
              setConfirming(undefined);
              setNotice({ ok: false, text: done.error });
            }
          })
        }
      />
      <ConfirmDialog
        open={confirming === 'delete'}
        onClose={() => setConfirming(undefined)}
        title="Delete this entry?"
        message="This makes a draft that removes the file when it is published. Nothing is removed until then."
        confirmLabel="Plan the deletion"
        destructive
        pending={pending}
        onConfirm={() =>
          start(async () => {
            await settled();
            const done = await deleteDraftAction(projectId, draft.id, autosave.state.version, true);
            setConfirming(undefined);
            if (done.ok) reset({ ...draft, ...viewOf(done.draft) });
            else setNotice({ ok: false, text: done.error });
          })
        }
      />
    </div>
  );
}

/** The parts of a draft the editor shows, from what an action answers. */
function viewOf(draft: {
  id: string;
  version: number;
  kind: DraftView['kind'];
  path: string | null;
  newPath: string | null;
  fields: Readonly<Record<string, unknown>>;
  body: string | null;
  ready: boolean;
}): DraftView {
  return {
    id: draft.id,
    version: draft.version,
    kind: draft.kind,
    path: draft.path,
    newPath: draft.newPath,
    fields: draft.fields,
    body: draft.body,
    format: draft.path?.endsWith('.mdx') || draft.newPath?.endsWith('.mdx') ? 'mdx' : 'md',
    ready: draft.ready,
  };
}
