'use server';

import { refresh } from 'next/cache';
import { actingPerson } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { getDatabase } from '@/src/db/boot';
import {
  beginEdit,
  beginNew,
  type DraftLimits,
  type Drafted,
  planDeletion,
  planRename,
  saveEdits,
} from '@/src/drafts/service';
import { markReady } from '@/src/drafts/ready';
import { discardDraft, getDraft } from '@/src/drafts/store';
import { NOT_FOUND } from '@/src/projects/projects';
import { tokenDeps } from '@/src/tokens/server';

/**
 * Drafts, for the people who write in a project (DESIGN.md §8). Every action asks who is acting before it reads or changes anything, and a
 * draft is reached only through the project's membership, in the store's statement. What comes back is the draft as the person may see it,
 * or why not; a save on an old version comes back with the newer draft, so the editor can show it beside the person's own text.
 */
export type DraftAnswer = Drafted;

const SIGN_IN = { ok: false, error: 'Sign in again to do that.' } as const;

const limits = (): DraftLimits => {
  const { limits: each } = getConfig();
  return { bodyBytes: each.draftBodyKilobytes * 1024, projectDrafts: each.projectDrafts };
};

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isVersion = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0;

/** Starts a draft of an existing entry's file, or gives back the one it has. */
export async function startEditDraftAction(
  projectId: string,
  collection: string,
  path: string,
): Promise<DraftAnswer> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (!isText(projectId) || !isText(collection) || !isText(path))
    return { ok: false, error: NOT_FOUND };
  const begun = await beginEdit(await tokenDeps(), limits(), person.id, projectId, {
    collection,
    path,
  });
  if (begun.ok) refresh();
  return begun;
}

/** Starts a draft of a new entry of a collection. */
export async function startNewDraftAction(
  projectId: string,
  collection: string,
): Promise<DraftAnswer> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (!isText(projectId) || !isText(collection)) return { ok: false, error: NOT_FOUND };
  const begun = await beginNew(await tokenDeps(), limits(), person.id, projectId, { collection });
  if (begun.ok) refresh();
  return begun;
}

/** Saves what a person typed into a draft, on the version they began from. */
export async function saveDraftAction(
  projectId: string,
  draftId: string,
  version: number,
  fields: Record<string, unknown>,
  body: string | null,
): Promise<DraftAnswer> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (!isText(projectId) || !isText(draftId) || !isVersion(version))
    return { ok: false, error: NOT_FOUND };
  if (!isPlain(fields) || !(body === null || typeof body === 'string')) {
    return { ok: false, error: 'That is not something a draft holds.' };
  }
  return saveEdits({ database: await getDatabase() }, limits(), person.id, projectId, draftId, {
    version,
    fields,
    body,
  });
}

/** Discards a draft: the one a person began, or any for an editor. What was uploaded for it stays in the library. */
export async function discardDraftAction(
  projectId: string,
  draftId: string,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (!isText(projectId) || !isText(draftId)) return { ok: false, error: NOT_FOUND };
  const gone = await discardDraft(await getDatabase(), person.id, projectId, draftId);
  if (!gone) return { ok: false, error: NOT_FOUND };
  // Not refreshed: the page of a draft that is gone would be read again and not be there; the one who discarded it is sent on.
  return { ok: true };
}

/** Plans a rename of the entry's file: published as removing the old path and adding the new, in one commit. */
export async function renameDraftAction(
  projectId: string,
  draftId: string,
  version: number,
  path: string,
): Promise<DraftAnswer> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (!isText(projectId) || !isText(draftId) || !isVersion(version) || typeof path !== 'string') {
    return { ok: false, error: NOT_FOUND };
  }
  const database = await getDatabase();
  const draft = await getDraft(database, person.id, projectId, draftId);
  if (!draft) return { ok: false, error: NOT_FOUND };
  return planRename(await tokenDeps(), person.id, projectId, draft, { version, path });
}

/** Plans the deletion of the entry's file, or takes the plan back. */
export async function deleteDraftAction(
  projectId: string,
  draftId: string,
  version: number,
  remove: boolean,
): Promise<DraftAnswer> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (
    !isText(projectId) ||
    !isText(draftId) ||
    !isVersion(version) ||
    typeof remove !== 'boolean'
  ) {
    return { ok: false, error: NOT_FOUND };
  }
  return planDeletion({ database: await getDatabase() }, person.id, projectId, draftId, {
    version,
    remove,
  });
}

/** Marks a draft ready for an editor to look at, or not. Any edit clears the mark. */
export async function markReadyAction(
  projectId: string,
  draftId: string,
  ready: boolean,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly error: string }> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (!isText(projectId) || !isText(draftId) || typeof ready !== 'boolean') {
    return { ok: false, error: NOT_FOUND };
  }
  const database = await getDatabase();
  const changed = await markReady(database, person.id, projectId, draftId, ready);
  if (!changed) {
    // Already as asked is no failure; a draft that is not the person's to see reads as not found.
    const draft = await getDraft(database, person.id, projectId, draftId);
    return draft?.ready === ready ? { ok: true } : { ok: false, error: NOT_FOUND };
  }
  refresh();
  return { ok: true };
}
