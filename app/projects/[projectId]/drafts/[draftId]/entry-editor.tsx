'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import {
  Alert,
  Badge,
  Breadcrumb,
  Button,
  ConfirmDialog,
  Dialog,
  FormField,
  Icon,
  Input,
  Menu,
  PageHeader,
  type MenuEntry,
} from '@sovereignfs/ui';
import { BodyEditor } from '@/src/editor/body-editor';
import { imageMarkdown, imageSource } from '@/src/editor/body';
import { LibraryPicker, libraryImagePicker } from '@/src/editor/library-picker';
import { useAutosave } from '@/src/drafts/use-autosave';
import { currentValues, type Control, type Controls } from '@/src/entries/form';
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
  /** The project's name, the first step of the way back above the entry's title. */
  readonly projectName: string;
  /** The acting person's id: unsaved text kept in this browser is offered back to them alone. */
  readonly keptBy: string;
  readonly draft: DraftView;
  readonly collection: {
    readonly name: string;
    readonly label: string;
    readonly fields: readonly Field[];
  };
  /** The field the entry's title is written in (`titleFieldOf`): drawn large above the body, and the page's heading as it is typed. */
  readonly titleField: string | undefined;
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

const asText = (control: Control | undefined): string =>
  typeof control === 'string' ? control : '';

const stem = (path: string | null): string | undefined => {
  const name = path?.split('/').pop();
  return name ? name.replace(/\.[^.]+$/u, '') : undefined;
};

/**
 * **An entry** (DESIGN.md §14), saved as the person types (`use-autosave.ts`). Its heading is the entry's title as it is typed, beneath the way
 * back to its project and collection, and beside it, held at the top as the page scrolls, whether it is saved, _Publish_ (editors and owners)
 * or _Mark ready_, and _More_: a rename, _Discard draft_ and a deletion. Beneath: the title large, the body, and beside them on a desktop (one
 * over the other on a phone) the other fields and the file's path and where it came from. A newer draft by someone else is shown beside the
 * person's own text, which is kept until they choose. Where the draft is taken from the database again (their choice of the other's, or a
 * plan), the editor starts afresh on it.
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
  projectName,
  keptBy,
  draft,
  collection,
  titleField,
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
  const [confirming, setConfirming] = useState<'discard' | 'delete' | 'rename' | undefined>();
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(draft.newPath ?? draft.path ?? '');
  const [renameProblem, setRenameProblem] = useState<string | undefined>();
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

  const typed = titleField === undefined ? '' : asText(form.controls[titleField]).trim();
  const heading =
    typed ||
    (draft.kind === 'create' ? 'New entry' : (stem(draft.newPath ?? draft.path) ?? 'Entry'));
  const renamable = draft.kind !== 'create' && draft.kind !== 'delete';
  const more: MenuEntry[] = [
    ...(renamable
      ? [
          {
            label: 'Rename file…',
            onSelect: () => {
              setRenaming(draft.newPath ?? draft.path ?? '');
              setRenameProblem(undefined);
              setConfirming('rename');
            },
          },
        ]
      : []),
    ...(canDiscard
      ? [{ label: 'Discard draft', destructive: true, onSelect: () => setConfirming('discard') }]
      : []),
    ...(renamable
      ? [{ label: 'Delete entry', destructive: true, onSelect: () => setConfirming('delete') }]
      : []),
  ];
  const fieldForm = (shown: readonly Field[], prominent: boolean) => (
    <form className="entry-form" noValidate onSubmit={(event) => event.preventDefault()}>
      <FieldForm
        fields={shown}
        start={form.start}
        controls={form.controls}
        onChange={(controls) => change(controls, body)}
        problems={form.problems}
        revealAll={status !== 'saved'}
        references={references}
        imagePicker={imagePicker}
        disabled={draft.kind === 'delete'}
        prominent={prominent}
      />
    </form>
  );
  const titled = fields.filter((field) => field.name === titleField);
  const others = fields.filter((field) => field.name !== titleField);

  return (
    <div className="entry">
      <div className="entry-top">
        <div className="entry-trail">
          <Breadcrumb
            aria-label="Where this entry is"
            items={[
              { label: projectName, href: base },
              { label: collection.label, href: home },
            ]}
          />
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
        <PageHeader
          title={heading}
          action={
            <div className="entry-bar">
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
              {more.length > 0 ? (
                <Menu
                  aria-label="More for this entry"
                  open={menuOpen}
                  onClose={() => setMenuOpen(false)}
                  align="right"
                  items={more}
                  trigger={
                    <Button
                      type="button"
                      variant="secondary"
                      aria-label="More"
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      onClick={() => setMenuOpen((open) => !open)}
                    >
                      <Icon name="ellipsis-vertical" size="sm" aria-hidden />
                    </Button>
                  }
                />
              ) : null}
            </div>
          }
        />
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
        <div className="entry-main">
          {titled.length > 0 ? fieldForm(titled, true) : null}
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
        </div>
        <div className="entry-side">
          {others.length > 0 ? (
            <section className="entry-fields" aria-label="Fields">
              <h2>Fields</h2>
              {fieldForm(others, false)}
            </section>
          ) : null}
          <section className="entry-file" aria-label="File">
            <h2>File</h2>
            {draft.kind === 'create' ? (
              <p className="entry-path">Made when the entry is first published.</p>
            ) : (
              <p className="entry-path">
                <code>{draft.path}</code>
                {draft.kind === 'move' && draft.newPath ? (
                  <>
                    {' '}
                    → <code>{draft.newPath}</code>
                  </>
                ) : null}
              </p>
            )}
            {basedOn ? (
              <p className="entry-path">
                Draft begun from <code>{basedOn.slice(0, 7)}</code>
              </p>
            ) : null}
          </section>
        </div>
      </div>

      <Dialog
        open={confirming === 'rename'}
        onClose={() => setConfirming(undefined)}
        size="sm"
        title="Rename the file"
        header="Rename the file"
      >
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
              else setRenameProblem(done.error);
            });
          }}
        >
          {renameProblem ? <Alert variant="error">{renameProblem}</Alert> : null}
          <FormField
            label="File path"
            hint="The old path is removed and the new one added in the commit that publishes this draft."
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
          <div className="entry-rename-acts">
            <Button type="submit" disabled={pending}>
              Rename
            </Button>
            <Button type="button" variant="secondary" onClick={() => setConfirming(undefined)}>
              Cancel
            </Button>
          </div>
        </form>
      </Dialog>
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
