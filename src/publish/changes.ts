import type { Draft } from '../drafts/store';
import { EntryError } from '../entries/error';
import { readEntry, writeEntry } from '../entries/file';
import { checkPath, newEntryPath, titleOf } from '../entries/filename';
import { type FieldProblem, validateFields } from '../entries/validate';
import { same } from '../entries/values';
import { inLibrary } from '../media/library';
import { pathReferredTo, referenceTo, styleOf } from '../media/reference';
import { folderPath } from '../provider/names';
import type { TreeFile } from '../provider/types';
import type { Collection, Site } from '../site/schema';
import type { Change } from './commit';
import { findReferences, imagesIn, rewriteImages, rewriteReferences } from './references';

/**
 * **What a publish writes** (DESIGN.md §7.5, §9, §10.1): the drafts made into one change set of files, or the reasons they cannot be. For
 * each draft, by what it is for:
 *
 * - **edit**: the file with the fields that changed and the body, if it was edited, written into its own bytes (`writeEntry`);
 * - **move**: the old path removed and the new one added in the same commit, with a relative reference written again from the new place;
 * - **delete**: the path removed, and the media the person chose to remove with it;
 * - **create**: a new file at the path `create.filename` makes, which a path already taken is a conflict.
 *
 * Added to them, the library's files that the entries refer to and the site does not have yet, at the same path, **named by the blob the
 * media branch already holds** and never sent again. A draft is checked against the head here (its base blob), and a file that changed since
 * the draft began is a **conflict**, never written over. Nothing is written for a draft with a problem or a conflict, and the plan says so
 * for all of them at once. Pure but for reading a file's bytes, which the caller gives.
 */
export type DraftConflict =
  /** The file's blob is not the one the draft began from. */
  | { readonly kind: 'changed'; readonly draftId: string; readonly path: string }
  /** The file is not on the branch any more. */
  | { readonly kind: 'deleted'; readonly draftId: string; readonly path: string }
  /** The path the draft would write is taken, by a file or by another draft of this publish. */
  | { readonly kind: 'path-taken'; readonly draftId: string; readonly path: string }
  /** The library's file has another file at its path on the site. */
  | { readonly kind: 'media-differs'; readonly path: string };

/** Why a draft cannot be written, in words that hold nothing of its content. */
export interface DraftProblem {
  readonly draftId: string;
  readonly title: string;
  readonly messages: readonly string[];
  readonly fields: readonly FieldProblem[];
}

export interface PlannedFile {
  readonly path: string;
  readonly action: 'added' | 'changed' | 'removed' | 'media';
  readonly draftId?: string;
}

export interface Plan {
  readonly changes: readonly Change[];
  readonly files: readonly PlannedFile[];
  readonly problems: readonly DraftProblem[];
  readonly conflicts: readonly DraftConflict[];
  /** Each draft's title, in the drafts' order, for the commit's message. */
  readonly titles: readonly string[];
}

export interface PlanInput {
  readonly drafts: readonly Draft[];
  readonly site: Site;
  /** The branch's files at its head; every file when `complete`, else those of the folders that were listed. */
  readonly files: ReadonlyMap<string, TreeFile>;
  readonly complete: boolean;
  /** The media branch's files. */
  readonly media: ReadonlyMap<string, TreeFile>;
  readonly read: (sha: string) => Promise<Uint8Array>;
  readonly today: Date;
  /** The ids of the entries each `reference` field names, by collection. */
  readonly ids: Readonly<Record<string, readonly string[]>>;
  /** What the person chose for a library file whose path holds another file on the site. */
  readonly mediaChoices?: Readonly<Record<string, 'keep-site' | 'replace'>>;
  /** Library files on the site to remove with a deletion, as the person chose. */
  readonly removeMedia?: readonly string[];
}

const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

/**
 * The path a draft's references are written from, which is not always its entry's final path (DESIGN.md §9): its file's, for an edit or a
 * move; for a new entry, which has none yet, a place in its collection's folder. Publishing writes each reference again from where the entry
 * ends up, and the form writes them from here.
 */
export function basisPathOf(draft: Pick<Draft, 'path' | 'format'>, collection: Collection): string {
  if (draft.path !== null) return draft.path;
  const folder = folderPath(collection.folder) ?? '';
  return `${folder === '' ? '' : `${folder}/`}untitled.${draft.format ?? 'md'}`;
}

/** The fields to give `writeEntry` so that it makes the original into the draft's: each that differs, and `undefined` for one removed. */
export function editsBetween(
  original: Readonly<Record<string, unknown>>,
  draft: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const edits: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(draft)) {
    if (value !== undefined && !same(original[name], value)) edits[name] = value;
  }
  for (const name of Object.keys(original)) if (!(name in draft)) edits[name] = undefined;
  return edits;
}

/** Where an entry ends up: its own path, the path it moves to, or the path a new entry's name makes (or the one it was given). */
function targetOf(
  draft: Draft,
  collection: Collection,
  today: Date,
): { readonly ok: true; readonly path: string } | { readonly ok: false; readonly error: string } {
  if (draft.kind === 'create') {
    return draft.newPath === null
      ? newEntryPath(collection, draft.fields, today)
      : checkPath(collection, draft.newPath);
  }
  const path = draft.kind === 'move' ? draft.newPath : draft.path;
  return path === null
    ? { ok: false, error: 'The draft names no path.' }
    : checkPath(collection, path);
}

export async function buildPlan(input: PlanInput): Promise<Plan> {
  const { site, files, media } = input;
  const mediaFolder = site.media?.folder;
  const style = site.media ? styleOf(site.media) : 'relative';
  const changes: Change[] = [];
  const planned: PlannedFile[] = [];
  const problems: DraftProblem[] = [];
  const conflicts: DraftConflict[] = [];
  const titles: string[] = [];
  /** Every path a change is made at, so that none is written twice. */
  const touched = new Set<string>();
  /** The library files the entries refer to. */
  const wanted = new Set<string>();
  const touch = (path: string): boolean => !touched.has(path) && !!touched.add(path);

  for (const draft of input.drafts) {
    const collection = site.collections.find((each) => each.name === draft.collection);
    const title = collection ? titleOf(collection, draft.fields) : '';
    titles.push(title);
    const refuse = (messages: string[], fields: FieldProblem[] = []) =>
      problems.push({ draftId: draft.id, title, messages, fields });
    if (!collection) {
      refuse(['Its collection is not in the site’s model any more.']);
      continue;
    }
    const at = draft.path;
    const here = at === null ? undefined : files.get(at);

    // Against the file the draft began from: that file must still be there, as it was.
    if (draft.kind !== 'create') {
      if (at === null || !here) {
        conflicts.push({ kind: 'deleted', draftId: draft.id, path: at ?? '' });
        continue;
      }
      if (here.sha !== draft.baseSha) {
        conflicts.push({ kind: 'changed', draftId: draft.id, path: at });
        continue;
      }
    }

    if (draft.kind === 'delete') {
      if (touch(at as string)) {
        changes.push({ path: at as string, remove: true });
        planned.push({ path: at as string, action: 'removed', draftId: draft.id });
      } else conflicts.push({ kind: 'path-taken', draftId: draft.id, path: at as string });
      continue;
    }

    const target = targetOf(draft, collection, input.today);
    if (!target.ok) {
      refuse([target.error]);
      continue;
    }
    const finalPath = target.path;
    // A path already a file's, or already written by another draft of this publish, is not written over.
    if ((finalPath !== at && files.has(finalPath)) || !touch(finalPath)) {
      conflicts.push({ kind: 'path-taken', draftId: draft.id, path: finalPath });
      continue;
    }
    if (draft.kind === 'move' && !touch(at as string)) {
      conflicts.push({ kind: 'path-taken', draftId: draft.id, path: at as string });
      continue;
    }

    const found = validateFields(collection.fields, draft.fields, { ids: input.ids });
    if (found.length > 0) {
      refuse([], found);
      continue;
    }

    // References: those to the library are found from where they were written, brought to the site, and written again from the final
    // path where that is another folder.
    const basis = basisPathOf(draft, collection);
    const library = (reference: string): string | undefined => {
      const path = pathReferredTo(reference, basis);
      return path !== undefined && mediaFolder !== undefined && inLibrary(mediaFolder, path)
        ? path
        : undefined;
    };
    const images = imagesIn(collection.fields, draft.fields).map(({ reference }) => reference);
    const bodied =
      draft.body === null ? [] : findReferences(draft.body).map(({ reference }) => reference);
    let lost = false;
    const needs = new Set<string>();
    for (const reference of [...images, ...bodied]) {
      const path = library(reference);
      if (path === undefined) {
        // An `image` field's file is looked for wherever it is, where the tree was listed whole.
        const other = images.includes(reference) ? pathReferredTo(reference, basis) : undefined;
        if (other !== undefined && input.complete && !files.has(other) && !media.has(other)) {
          lost = true;
        }
      } else if (!files.has(path) && !media.has(path)) lost = true;
      else needs.add(path);
    }
    if (lost) {
      refuse(['An image or file the entry refers to is not in the repository or the library.']);
      continue;
    }
    for (const path of needs) wanted.add(path);

    const moved = dirOf(basis) !== dirOf(finalPath);
    const rewrite = (reference: string): string | undefined => {
      const path = library(reference);
      return path === undefined || style !== 'relative'
        ? undefined
        : referenceTo('relative', path, finalPath);
    };
    const fields = moved ? rewriteImages(collection.fields, draft.fields, rewrite) : draft.fields;
    const body =
      draft.body === null || !moved ? draft.body : rewriteReferences(draft.body, rewrite);

    try {
      const bytes = here ? await input.read(here.sha) : new Uint8Array();
      const original = here ? readEntry(bytes) : { fields: {}, body: '' };
      if (original.fields === undefined) {
        refuse(['The fields at the top of the file cannot be read here.']);
        continue;
      }
      const edits = draft.kind === 'create' ? { ...fields } : editsBetween(original.fields, fields);
      const bodyEdit = body !== null && body !== original.body ? body : undefined;
      const out = writeEntry(
        bytes,
        { fields: edits, ...(bodyEdit === undefined ? {} : { body: bodyEdit }) },
        collection.fields,
      );
      if (draft.kind === 'create') {
        changes.push({ path: finalPath, content: out });
        planned.push({ path: finalPath, action: 'added', draftId: draft.id });
      } else if (draft.kind === 'move') {
        changes.push({ path: at as string, remove: true }, { path: finalPath, content: out });
        planned.push(
          { path: at as string, action: 'removed', draftId: draft.id },
          { path: finalPath, action: 'added', draftId: draft.id },
        );
      } else if (!Buffer.from(out).equals(Buffer.from(bytes))) {
        changes.push({ path: finalPath, content: out });
        planned.push({ path: finalPath, action: 'changed', draftId: draft.id });
      }
    } catch (error) {
      if (!(error instanceof EntryError)) throw error;
      refuse(['The file cannot be written without changing more than was edited.']);
    }
  }

  // The library's files the entries refer to, brought to the site by the blob the media branch holds.
  for (const path of [...wanted].sort()) {
    const uploaded = media.get(path);
    const onSite = files.get(path);
    if (!uploaded || onSite?.sha === uploaded.sha) continue;
    if (onSite) {
      const choice = input.mediaChoices?.[path];
      if (choice === undefined) {
        conflicts.push({ kind: 'media-differs', path });
        continue;
      }
      if (choice === 'keep-site') continue;
    }
    if (!touch(path)) continue;
    changes.push({ path, blob: uploaded.sha });
    planned.push({ path, action: 'media' });
  }

  // A deletion's media the person chose to remove with it: only files of the library that the site has.
  for (const path of input.removeMedia ?? []) {
    if (mediaFolder === undefined || !inLibrary(mediaFolder, path) || !files.has(path)) continue;
    if (!touch(path)) continue;
    changes.push({ path, remove: true });
    planned.push({ path, action: 'removed' });
  }

  return { changes, files: planned, problems, conflicts, titles };
}
