'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Alert, Button } from '@sovereignfs/ui';
import { startEditDraftAction, startNewDraftAction } from '../draft-actions';

/**
 * Begins a draft of an entry, or of a new one, and opens it. Where the entry has a draft already, that is opened. The draft is the unit of
 * editing (DESIGN.md §8), so a click on an entry is a click on its draft.
 */
export function StartDraft({
  projectId,
  collection,
  path,
  label,
  variant = 'primary',
}: {
  projectId: string;
  collection: string;
  /** The entry's file; none for a new entry. */
  path?: string;
  label: string;
  variant?: 'primary' | 'secondary';
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | undefined>();
  const begin = () =>
    start(async () => {
      const answer =
        path === undefined
          ? await startNewDraftAction(projectId, collection)
          : await startEditDraftAction(projectId, collection, path);
      if (!answer.ok) return setProblem(answer.error);
      router.push(
        `/projects/${encodeURIComponent(projectId)}/drafts/${encodeURIComponent(answer.draft.id)}`,
      );
    });
  return (
    <>
      <Button type="button" variant={variant} onClick={begin} disabled={pending}>
        {pending ? 'Opening…' : label}
      </Button>
      {problem ? <Alert variant="error">{problem}</Alert> : null}
    </>
  );
}
