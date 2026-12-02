'use server';

import { refresh } from 'next/cache';
import { actingPerson } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { getDatabase } from '@/src/db/boot';
import { allow, MAX_DRAFTS_IN_A_PUBLISH } from '@/src/limits/acts';
import { RateLimiter } from '@/src/limits/rate';
import { NOT_FOUND } from '@/src/projects/projects';
import { resolveConflict, type Resolved, type Resolving } from '@/src/publish/conflicts';
import {
  previewPublish,
  type Preview,
  publish,
  type PublishRequest,
  type Published,
} from '@/src/publish/service';
import { tokenDeps } from '@/src/tokens/server';

/**
 * Publishing and settling conflicts, for editors and owners (DESIGN.md §10). Each asks who is acting first and reaches the repository only
 * through `src/access/` and `src/tokens/`, so a contributor, or someone who is no member, is told the project is not found and nothing is
 * read or written. `ok` says the request was answered: what a publish came to, a conflict or a problem among it, is in `result`.
 */
type Answer<T> =
  { readonly ok: true; readonly result: T } | { readonly ok: false; readonly error: string };

const SIGN_IN = { ok: false, error: 'Sign in again to do that.' } as const;

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** A request as a client may send it: only what a request holds, and nothing taken on trust. */
function requestOf(projectId: unknown, request: unknown): PublishRequest | undefined {
  if (!isText(projectId) || typeof request !== 'object' || request === null) return undefined;
  const { draftIds, message, mediaChoices, removeMedia } = request as Record<string, unknown>;
  if (!Array.isArray(draftIds) || !draftIds.every(isText)) return undefined;
  if (message !== undefined && typeof message !== 'string') return undefined;
  if (removeMedia !== undefined && !(Array.isArray(removeMedia) && removeMedia.every(isText))) {
    return undefined;
  }
  let choices: Record<string, 'keep-site' | 'replace'> | undefined;
  if (mediaChoices !== undefined) {
    if (typeof mediaChoices !== 'object' || mediaChoices === null || Array.isArray(mediaChoices)) {
      return undefined;
    }
    choices = {};
    for (const [path, choice] of Object.entries(mediaChoices)) {
      if (choice !== 'keep-site' && choice !== 'replace') return undefined;
      choices[path] = choice;
    }
  }
  return {
    draftIds: draftIds.slice(0, 1000),
    message,
    mediaChoices: choices,
    removeMedia: removeMedia as readonly string[] | undefined,
  };
}

const limits = () => ({ publishFiles: getConfig().limits.publishFiles });

const TOO_MANY = {
  ok: false,
  error: `Publish ${MAX_DRAFTS_IN_A_PUBLISH} drafts at most. Ask for fewer at a time.`,
} as const;

/** What publishing these drafts would write, for the dialog; nothing is written. */
export async function previewPublishAction(
  projectId: string,
  request: PublishRequest,
): Promise<Answer<Preview>> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  const asked = requestOf(projectId, request);
  if (!asked) return { ok: false, error: NOT_FOUND };
  // A preview reads what a publish would read, with the project's token, so it is counted as one is, and no more asked for than a publish may write.
  const turn = await allow(new RateLimiter(await getDatabase()), 'preview', person.id);
  if (!turn.ok) return { ok: false, error: turn.error };
  if (asked.draftIds.length > MAX_DRAFTS_IN_A_PUBLISH) return TOO_MANY;
  const result = await previewPublish(await tokenDeps(), limits(), person, projectId, asked);
  return result.status === 'not-found' ? { ok: false, error: NOT_FOUND } : { ok: true, result };
}

/** Publishes the drafts as one commit, or says why not. */
export async function publishAction(
  projectId: string,
  request: PublishRequest,
): Promise<Answer<Published>> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  const asked = requestOf(projectId, request);
  if (!asked) return { ok: false, error: NOT_FOUND };
  const turn = await allow(new RateLimiter(await getDatabase()), 'publish', person.id);
  if (!turn.ok) return { ok: false, error: turn.error };
  if (asked.draftIds.length > MAX_DRAFTS_IN_A_PUBLISH) return TOO_MANY;
  const result = await publish(
    await tokenDeps(),
    limits(),
    person,
    projectId,
    getConfig().url,
    asked,
  );
  if (result.status === 'not-found') return { ok: false, error: NOT_FOUND };
  return { ok: true, result };
}

/** Settles a draft's conflict as the person chose; the draft is moved onto the file as it now is, and nothing is published. */
export async function resolveConflictAction(
  projectId: string,
  draftId: string,
  resolving: Resolving,
): Promise<Answer<Resolved>> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (
    !isText(projectId) ||
    !isText(draftId) ||
    typeof resolving !== 'object' ||
    resolving === null
  ) {
    return { ok: false, error: NOT_FOUND };
  }
  const { version, choices, deleted, path } = resolving;
  if (!Number.isSafeInteger(version)) return { ok: false, error: NOT_FOUND };
  if (deleted !== undefined && deleted !== 'keep' && deleted !== 'discard') {
    return { ok: false, error: NOT_FOUND };
  }
  const result = await resolveConflict(
    await tokenDeps(),
    person.id,
    projectId,
    draftId,
    { version, choices, deleted, path: typeof path === 'string' ? path : undefined },
    { bodyBytes: getConfig().limits.draftBodyKilobytes * 1024 },
  );
  if (!result.ok && result.error === NOT_FOUND) return { ok: false, error: NOT_FOUND };
  if (result.ok) refresh();
  return { ok: true, result };
}
