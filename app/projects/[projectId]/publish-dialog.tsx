'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Alert, Button, Dialog, FormField, Input } from '@sovereignfs/ui';
import type { Preview, Published } from '@/src/publish/service';
import { previewPublishAction, publishAction } from '../publish-actions';
import { BuildBadge } from './build-badge';

/**
 * **Publish** (DESIGN.md §10.1, §14): what will be committed (files added, changed, removed, and media), the commit's message, then the
 * progress, then the host's build. A draft with a problem or in conflict stops it before anything is written, and each is said with a way to
 * mend it. One commit, or nothing: what is shown here is what the preview found, and publishing finds it again.
 */
type Answer = Preview | Published;

const ACTIONS = { added: 'Added', changed: 'Changed', removed: 'Removed', media: 'Image' } as const;

function Files({ files }: { files: readonly { path: string; action: keyof typeof ACTIONS }[] }) {
  return (
    <ul className="plan">
      {files.map((file) => (
        <li key={`${file.action}:${file.path}`}>
          <strong>{ACTIONS[file.action]}</strong> <code>{file.path}</code>
        </li>
      ))}
    </ul>
  );
}

export function PublishDialog({
  projectId,
  draftIds,
  label = 'Publish',
  disabled = false,
  beforeOpen,
  after = 'refresh',
}: {
  projectId: string;
  draftIds: readonly string[];
  label?: string;
  disabled?: boolean;
  /** Done before what is to be published is looked at: a page saves what is typed, so that the preview is of it. */
  beforeOpen?: () => Promise<void>;
  /**
   * Where to go once the dialog is closed after a publish: `refresh` reads the page again, and a path leaves it, for a page of a draft that
   * the publish has deleted, which would not be there to read again.
   */
  after?: 'refresh' | string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState<Answer | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [message, setMessage] = useState('');
  const [choices, setChoices] = useState<Record<string, 'keep-site' | 'replace'>>({});
  const [pending, start] = useTransition();
  const [published, setPublished] = useState(false);
  const close = () => {
    setOpen(false);
    if (!published) return;
    setPublished(false);
    if (after === 'refresh') router.refresh();
    else router.push(after);
  };

  const request = () => ({
    draftIds: [...draftIds],
    ...(message.trim() ? { message: message.trim() } : {}),
    mediaChoices: choices,
  });
  const preview = (next = choices) =>
    start(async () => {
      setError(undefined);
      const found = await previewPublishAction(projectId, {
        draftIds: [...draftIds],
        ...(message.trim() ? { message: message.trim() } : {}),
        mediaChoices: next,
      });
      if (found.ok) setAnswer(found.result);
      else setError(found.error);
    });
  const publish = () =>
    start(async () => {
      setError(undefined);
      const done = await publishAction(projectId, request());
      if (done.ok) {
        setAnswer(done.result);
        if (done.result.status === 'published') setPublished(true);
      } else setError(done.error);
    });
  const choose = (path: string, choice: 'keep-site' | 'replace') => {
    const next = { ...choices, [path]: choice };
    setChoices(next);
    preview(next);
  };

  return (
    <>
      <Button
        type="button"
        disabled={disabled || draftIds.length === 0}
        onClick={() => {
          setOpen(true);
          setAnswer(undefined);
          start(async () => {
            await beforeOpen?.();
            const found = await previewPublishAction(projectId, {
              draftIds: [...draftIds],
              mediaChoices: choices,
            });
            if (found.ok) setAnswer(found.result);
            else setError(found.error);
          });
        }}
      >
        {label}
      </Button>
      <Dialog open={open} onClose={close} title="Publish">
        <div className="publish">
          {error ? <Alert variant="error">{error}</Alert> : null}
          {pending && !answer ? <p role="status">Checking what will be committed…</p> : null}
          {answer?.status === 'ready' ? (
            <>
              <p>
                {answer.files.length} {answer.files.length === 1 ? 'file' : 'files'} will be
                committed to the project’s branch as one commit.
              </p>
              <Files files={answer.files} />
              <FormField
                label="Commit message"
                hint="Its first line. Left empty, it is made from the titles."
              >
                {(field) => (
                  <Input
                    {...field}
                    value={message}
                    placeholder={answer.message.split('\n')[0] ?? ''}
                    onChange={(event) => setMessage(event.target.value)}
                    maxLength={200}
                  />
                )}
              </FormField>
              <Button type="button" onClick={publish} disabled={pending}>
                {pending ? 'Publishing…' : 'Publish now'}
              </Button>
            </>
          ) : null}
          {answer?.status === 'published' ? (
            <>
              <Alert variant="success">
                Published as one commit.{' '}
                {answer.recorded ? '' : 'Its history entry could not be kept.'}
              </Alert>
              <Files files={answer.files} />
              <p>
                <BuildBadge projectId={projectId} commit={answer.commit} watch />
              </p>
              <Button type="button" variant="secondary" onClick={close}>
                Close
              </Button>
            </>
          ) : null}
          {answer?.status === 'problems' ? (
            <>
              <Alert variant="error" heading="Some drafts cannot be published yet">
                <ul>
                  {answer.problems.map((problem) => (
                    <li key={problem.draftId}>
                      <Link
                        href={`/projects/${encodeURIComponent(projectId)}/drafts/${encodeURIComponent(problem.draftId)}`}
                      >
                        {problem.title || 'A draft'}
                      </Link>
                      :{' '}
                      {[...problem.messages, ...problem.fields.map((field) => field.message)].join(
                        ' ',
                      )}
                    </li>
                  ))}
                </ul>
              </Alert>
              <p>Nothing was written.</p>
            </>
          ) : null}
          {answer?.status === 'conflicts' ? (
            <>
              <Alert variant="warning" heading="A file changed since a draft began">
                <ul>
                  {answer.conflicts.map((conflict) =>
                    conflict.kind === 'media-differs' ? (
                      <li key={`m:${conflict.path}`}>
                        The site already has another file at <code>{conflict.path}</code>.{' '}
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => choose(conflict.path, 'keep-site')}
                        >
                          Keep the site’s
                        </Button>{' '}
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => choose(conflict.path, 'replace')}
                        >
                          Replace it
                        </Button>
                      </li>
                    ) : (
                      <li key={`${conflict.draftId}:${conflict.path}`}>
                        <code>{conflict.path}</code>{' '}
                        {conflict.kind === 'changed'
                          ? 'changed'
                          : conflict.kind === 'deleted'
                            ? 'was deleted'
                            : 'is taken'}{' '}
                        elsewhere.{' '}
                        <Link
                          href={`/projects/${encodeURIComponent(projectId)}/drafts/${encodeURIComponent(conflict.draftId)}/conflict`}
                        >
                          Settle it
                        </Link>
                      </li>
                    ),
                  )}
                </ul>
              </Alert>
              <p>Nothing was written, and nothing is written until each is settled.</p>
            </>
          ) : null}
          {answer?.status === 'nothing' ? (
            <p>These drafts change nothing in the files, so there is nothing to publish.</p>
          ) : null}
          {answer?.status === 'needs-token' ? (
            <Alert variant="warning">
              {answer.whose === 'own'
                ? 'This project’s token is not shared with you. Add a GitHub token of your own to publish.'
                : 'The project’s owner has to give a GitHub token first.'}{' '}
              <Link href={`/projects/${encodeURIComponent(projectId)}/token`}>
                Your GitHub token
              </Link>
            </Alert>
          ) : null}
          {answer?.status === 'refused' ? <Alert variant="error">{answer.message}</Alert> : null}
          {answer?.status === 'unreachable' ? (
            <Alert variant="error">{answer.message}</Alert>
          ) : null}
          {answer?.status === 'too-many' ? (
            <Alert variant="error">
              That is {answer.files} files, and this instance publishes at most {answer.most} at
              once. Publish fewer drafts.
            </Alert>
          ) : null}
          {answer?.status === 'no-model' ? (
            <Alert variant="error">The site has no usable plainwrite.json yet.</Alert>
          ) : null}
          {answer?.status === 'no-repository' ? (
            <Alert variant="error">The project has no repository yet.</Alert>
          ) : null}
          {answer?.status === 'not-found' ? (
            <Alert variant="error">Those drafts are not there any more.</Alert>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
