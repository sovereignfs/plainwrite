import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { memberMay } from '../access/membership';
import type { Database } from '../db/client';
import { dbAll, dbGet } from '../db/exec';
import { appTable } from '../db/tables';

/**
 * Drafts (DESIGN.md §8): an entry's unpublished change, kept here until it is published. One draft per entry per project, which every
 * member who may edit sees and continues. **Every statement is held to the acting person's membership** (`src/access/membership.ts`),
 * and a save carries the version it was made on: a save on an older version is refused and given the newer draft back, so two members
 * typing in one draft never overwrite each other.
 */

/** What a draft is for: a new entry, a change, a rename or move, a deletion. */
export type DraftKind = 'create' | 'edit' | 'move' | 'delete';

/** A draft of one entry: its fields and body as the person last saved them, and what publishing will do with them. */
export interface Draft {
  readonly id: string;
  readonly projectId: string;
  readonly collection: string;
  readonly path: string | null;
  readonly newPath: string | null;
  readonly kind: DraftKind;
  readonly baseSha: string | null;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly body: string | null;
  readonly format: string | null;
  readonly ready: boolean;
  readonly version: number;
  readonly createdBy: string;
  readonly updatedBy: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** What starting a draft records: the entry it is of, the act it leads to, and the first words on it. */
export interface DraftStart {
  readonly collection: string;
  readonly path: string | null;
  readonly kind: DraftKind;
  readonly baseSha: string | null;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly body: string | null;
  readonly format: string | null;
}

/** A save: the version it was made on, so a save beside a newer one can be refused, and what it writes. */
export interface DraftSave {
  readonly version: number;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly body: string | null;
}

/** What a save did: `stale` carries the newer draft back, so the person's text can be shown beside it. */
export type SaveResult =
  | { readonly status: 'saved'; readonly draft: Draft }
  | { readonly status: 'stale'; readonly draft: Draft }
  | { readonly status: 'not-found' };

/** A row of a statement that selects `DRAFT_COLUMNS`; numbers and flags come back as `number | string` (`projects/projects.ts`). */
interface DraftRow {
  id: string;
  projectId: string;
  collection: string;
  path: string | null;
  newPath: string | null;
  kind: DraftKind;
  baseSha: string | null;
  fields: string;
  body: string | null;
  format: string | null;
  ready: number | string;
  version: number | string;
  createdBy: string;
  updatedBy: string;
  createdAt: number | string;
  updatedAt: number | string;
}

const DRAFT_COLUMNS = sql`id, project_id AS "projectId", collection, path, new_path AS "newPath", kind, base_sha AS "baseSha", fields, body, format, ready, version, created_by AS "createdBy", updated_by AS "updatedBy", created_at AS "createdAt", updated_at AS "updatedAt"`;

/** The one place a row becomes a `Draft`. */
const draftOf = (row: DraftRow): Draft => ({
  id: row.id,
  projectId: row.projectId,
  collection: row.collection,
  path: row.path,
  newPath: row.newPath,
  kind: row.kind,
  baseSha: row.baseSha,
  fields: JSON.parse(row.fields) as Readonly<Record<string, unknown>>,
  body: row.body,
  format: row.format,
  ready: Number(row.ready) === 1,
  version: Number(row.version),
  createdBy: row.createdBy,
  updatedBy: row.updatedBy,
  createdAt: Number(row.createdAt),
  updatedAt: Number(row.updatedAt),
});

/**
 * Begins a draft of an entry, for a member who may draft. Where a draft of the same entry already exists nothing is inserted and that
 * draft is returned unchanged; nothing happens, and nothing, for a person who may not draft.
 */
export async function startDraft(
  database: Database,
  personId: string,
  projectId: string,
  start: DraftStart,
  now: number = Date.now(),
): Promise<Draft | undefined> {
  const id = randomUUID();
  const inserted = await dbAll<{ id: string }>(
    database,
    sql`INSERT INTO ${appTable(database, 'draft')} (id, project_id, collection, path, new_path, kind, base_sha, fields, body, format, ready, version, created_by, updated_by, created_at, updated_at)
        SELECT ${id}, ${projectId}, ${start.collection}, ${start.path}, NULL, ${start.kind}, ${start.baseSha}, ${JSON.stringify(start.fields)}, ${start.body}, ${start.format}, 0, 1, ${personId}, ${personId}, ${now}, ${now}
        WHERE ${memberMay(database, sql`${projectId}`, personId, 'draft')}
        ON CONFLICT DO NOTHING
        RETURNING id`,
  );
  if (inserted.length > 0) return getDraft(database, personId, projectId, id);
  // Either the entry's draft was already there, or this person may not draft; the read below holds to `view` either way. A new entry has
  // no path, its draft cannot conflict, so this is reached only for a pathed entry or a refusal.
  const existing = await dbGet<DraftRow>(
    database,
    sql`SELECT ${DRAFT_COLUMNS}
        FROM ${appTable(database, 'draft')}
        WHERE project_id = ${projectId} AND collection = ${start.collection}
          AND path IS NOT DISTINCT FROM ${start.path}
          AND ${memberMay(database, sql`${projectId}`, personId, 'view')}`,
  );
  return existing && draftOf(existing);
}

/** One draft, by id in its project, for a member who may view it; nothing otherwise. */
export async function getDraft(
  database: Database,
  personId: string,
  projectId: string,
  draftId: string,
): Promise<Draft | undefined> {
  const row = await dbGet<DraftRow>(
    database,
    sql`SELECT ${DRAFT_COLUMNS}
        FROM ${appTable(database, 'draft')}
        WHERE id = ${draftId} AND project_id = ${projectId}
          AND ${memberMay(database, sql`project_id`, personId, 'view')}`,
  );
  return row && draftOf(row);
}

/**
 * Saves a draft that is still on the version the save was made on, for a member who may draft: one statement writes only where that
 * version still stands, so two members typing in one draft never overwrite each other. A save on an older version is refused and the
 * newer draft comes back beside the `stale` status.
 */
export async function saveDraft(
  database: Database,
  personId: string,
  projectId: string,
  draftId: string,
  save: DraftSave,
  now: number = Date.now(),
): Promise<SaveResult> {
  const updated = await dbAll(
    database,
    sql`UPDATE ${appTable(database, 'draft')}
        SET fields = ${JSON.stringify(save.fields)}, body = ${save.body}, updated_by = ${personId},
            updated_at = ${now}, version = version + 1
        WHERE id = ${draftId} AND project_id = ${projectId} AND version = ${save.version}
          AND ${memberMay(database, sql`project_id`, personId, 'draft')}
        RETURNING id`,
  );
  const draft = await getDraft(database, personId, projectId, draftId);
  if (!draft) return { status: 'not-found' };
  return updated.length > 0 ? { status: 'saved', draft } : { status: 'stale', draft };
}

/**
 * Discards a draft, for a member who may discard another's, or who began it and may draft. Whether a row was deleted; nothing happens
 * for anyone else, and the draft reads as not found.
 */
export async function discardDraft(
  database: Database,
  personId: string,
  projectId: string,
  draftId: string,
): Promise<boolean> {
  const deleted = await dbAll(
    database,
    sql`DELETE FROM ${appTable(database, 'draft')}
        WHERE id = ${draftId} AND project_id = ${projectId}
          AND (
            ${memberMay(database, sql`project_id`, personId, 'discardOthers')}
            OR (created_by = ${personId} AND ${memberMay(database, sql`project_id`, personId, 'draft')})
          )
        RETURNING id`,
  );
  return deleted.length > 0;
}
