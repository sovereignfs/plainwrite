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
            updated_at = ${now}, version = version + 1, ready = 0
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

/** The project's drafts, for a member who may view them: those marked ready first, then the newest change. */
export async function listDrafts(
  database: Database,
  personId: string,
  projectId: string,
): Promise<Draft[]> {
  const rows = await dbAll<DraftRow>(
    database,
    sql`SELECT ${DRAFT_COLUMNS}
        FROM ${appTable(database, 'draft')}
        WHERE project_id = ${projectId} AND ${memberMay(database, sql`project_id`, personId, 'view')}
        ORDER BY ready DESC, updated_at DESC, id`,
  );
  return rows.map(draftOf);
}

/** The drafts of a project that have the ids given, for a member who may view them; the others are not returned. */
export async function draftsByIds(
  database: Database,
  personId: string,
  projectId: string,
  ids: readonly string[],
): Promise<Draft[]> {
  if (ids.length === 0) return [];
  const wanted = sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
  const rows = await dbAll<DraftRow>(
    database,
    sql`SELECT ${DRAFT_COLUMNS}
        FROM ${appTable(database, 'draft')}
        WHERE project_id = ${projectId} AND id IN (${wanted})
          AND ${memberMay(database, sql`project_id`, personId, 'view')}
        ORDER BY created_at, id`,
  );
  return rows.map(draftOf);
}

/** How many drafts a project holds, for its limit; nothing of a person's, so no membership to hold it to. */
export async function countDrafts(database: Database, projectId: string): Promise<number> {
  const row = await dbGet<{ n: number | string }>(
    database,
    sql`SELECT COUNT(*) AS n FROM ${appTable(database, 'draft')} WHERE project_id = ${projectId}`,
  );
  return Number(row?.n ?? 0);
}

/** What a draft is for now: an edit, a move to another path, or a deletion. A new entry's draft stays a new entry's. */
export interface DraftPlan {
  readonly version: number;
  readonly kind: Exclude<DraftKind, 'create'>;
  readonly newPath: string | null;
}

/**
 * Changes what an existing entry's draft is for, on the version it was made on, for a member who may draft (a deletion or a rename is
 * published by an editor like any other draft, §7.5). A draft of a new entry has no such plan: it is discarded instead.
 */
export async function planDraft(
  database: Database,
  personId: string,
  projectId: string,
  draftId: string,
  plan: DraftPlan,
  now: number = Date.now(),
): Promise<SaveResult> {
  const updated = await dbAll(
    database,
    sql`UPDATE ${appTable(database, 'draft')}
        SET kind = ${plan.kind}, new_path = ${plan.kind === 'move' ? plan.newPath : null},
            updated_by = ${personId}, updated_at = ${now}, version = version + 1, ready = 0
        WHERE id = ${draftId} AND project_id = ${projectId} AND version = ${plan.version}
          AND kind <> 'create'
          AND ${memberMay(database, sql`project_id`, personId, 'draft')}
        RETURNING id`,
  );
  const draft = await getDraft(database, personId, projectId, draftId);
  if (!draft) return { status: 'not-found' };
  return updated.length > 0 ? { status: 'saved', draft } : { status: 'stale', draft };
}

/**
 * Marks a draft ready for review, or not, for a member who may draft (DESIGN.md §8): a flag, set by whoever wrote it and cleared by any
 * edit. It changes no version, so it never makes a save stale. Whether a row was changed.
 */
export async function setReady(
  database: Database,
  personId: string,
  projectId: string,
  draftId: string,
  ready: boolean,
): Promise<boolean> {
  const changed = await dbAll(
    database,
    sql`UPDATE ${appTable(database, 'draft')} SET ready = ${ready ? 1 : 0}
        WHERE id = ${draftId} AND project_id = ${projectId} AND ready <> ${ready ? 1 : 0}
          AND ${memberMay(database, sql`project_id`, personId, 'draft')}
        RETURNING id`,
  );
  return changed.length > 0;
}

/** What resolving a conflict gives a draft: the file it is now against, and the values the person chose. */
export interface DraftRebase {
  readonly version: number;
  readonly baseSha: string | null;
  readonly kind: DraftKind;
  /** Where the file goes: for a move, or for a new entry given a path of its own; none otherwise. */
  readonly newPath: string | null;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly body: string | null;
}

/**
 * Moves a draft's base to the file as it now is, with the values chosen on the conflict screen (DESIGN.md §10.2), on the version the screen
 * showed, for a member who may publish. The mark of ready is cleared: it is an edit.
 */
export async function rebaseDraft(
  database: Database,
  personId: string,
  projectId: string,
  draftId: string,
  rebase: DraftRebase,
  now: number = Date.now(),
): Promise<SaveResult> {
  const updated = await dbAll(
    database,
    sql`UPDATE ${appTable(database, 'draft')}
        SET base_sha = ${rebase.baseSha}, kind = ${rebase.kind}, new_path = ${rebase.newPath}, fields = ${JSON.stringify(rebase.fields)},
            body = ${rebase.body}, updated_by = ${personId}, updated_at = ${now}, version = version + 1, ready = 0
        WHERE id = ${draftId} AND project_id = ${projectId} AND version = ${rebase.version}
          AND ${memberMay(database, sql`project_id`, personId, 'publish')}
        RETURNING id`,
  );
  const draft = await getDraft(database, personId, projectId, draftId);
  if (!draft) return { status: 'not-found' };
  return updated.length > 0 ? { status: 'saved', draft } : { status: 'stale', draft };
}

/** Deletes drafts that a publish has put on the branch, by id, in the project: those that were published and no others. */
export async function deletePublished(
  database: Database,
  projectId: string,
  ids: readonly string[],
): Promise<number> {
  if (ids.length === 0) return 0;
  const wanted = sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
  const gone = await dbAll(
    database,
    sql`DELETE FROM ${appTable(database, 'draft')}
        WHERE project_id = ${projectId} AND id IN (${wanted}) RETURNING id`,
  );
  return gone.length;
}

/** The draft of an entry of a collection, by its file's path, for a member who may view it; nothing where it has none. */
export async function draftOfEntry(
  database: Database,
  personId: string,
  projectId: string,
  collection: string,
  path: string,
): Promise<Draft | undefined> {
  const row = await dbGet<DraftRow>(
    database,
    sql`SELECT ${DRAFT_COLUMNS}
        FROM ${appTable(database, 'draft')}
        WHERE project_id = ${projectId} AND collection = ${collection} AND path = ${path}
          AND ${memberMay(database, sql`project_id`, personId, 'view')}`,
  );
  return row && draftOf(row);
}
