'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Checkbox } from '@sovereignfs/ui';
import { PublishDialog } from '../publish-dialog';

/** One draft as the Drafts page lists it. */
export interface DraftRow {
  readonly id: string;
  readonly title: string;
  readonly collection: string;
  readonly kind: 'create' | 'edit' | 'move' | 'delete';
  readonly path: string | null;
  readonly by: string;
  readonly when: string;
  readonly ready: boolean;
}

const KINDS = { create: 'New', edit: 'Edit', move: 'Rename', delete: 'Deletion' } as const;

/**
 * **The project's drafts** (DESIGN.md §8, §10.1, §14): those marked ready first, each with who changed it last and when. An editor or owner may
 * choose several and publish them together, as one commit.
 */
export function DraftsList({
  projectId,
  rows,
  canPublish,
}: {
  projectId: string;
  rows: readonly DraftRow[];
  canPublish: boolean;
}) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string, on: boolean) =>
    setChosen((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  if (rows.length === 0) return <p>There are no drafts. Start one from a collection.</p>;
  return (
    <>
      {canPublish ? (
        <p>
          <PublishDialog
            projectId={projectId}
            draftIds={[...chosen]}
            label={chosen.size > 1 ? `Publish ${chosen.size} drafts` : 'Publish chosen'}
            disabled={chosen.size === 0}
          />
        </p>
      ) : null}
      <ul className="drafts">
        {rows.map((row) => (
          <li key={row.id}>
            {canPublish ? (
              <Checkbox
                label={`Choose ${row.title}`}
                checked={chosen.has(row.id)}
                onChange={(on) => toggle(row.id, on)}
              />
            ) : null}
            <span className="draft-title">
              <Link
                href={`/projects/${encodeURIComponent(projectId)}/drafts/${encodeURIComponent(row.id)}`}
              >
                {row.title}
              </Link>{' '}
              {row.ready ? (
                <Badge variant="status" status="active" uppercase={false}>
                  Ready
                </Badge>
              ) : null}
            </span>
            <span className="draft-facts">
              {KINDS[row.kind]} · {row.collection}
              {row.path ? ` · ${row.path}` : ''} · {row.by}, {row.when}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
