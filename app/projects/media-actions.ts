'use server';

import { refresh } from 'next/cache';
import type { ActionResult } from '@sovereignfs/ui';
import { actingPerson } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { getDatabase } from '@/src/db/boot';
import { allow } from '@/src/limits/acts';
import { RateLimiter } from '@/src/limits/rate';
import { uploadMedia } from '@/src/media/service';
import { NOT_FOUND } from '@/src/projects/projects';
import { tokenDeps } from '@/src/tokens/server';

const MEGABYTE = 1024 * 1024;

/**
 * Puts a file in the project's library: one commit of one file on the media branch (DESIGN.md §9). The file's type is judged by its bytes in
 * `src/media/`; what the browser said it was is not looked at. `collection` and `entry` say which entry it is for, and so its folder.
 */
export async function uploadMediaAction(
  projectId: string,
  _previous: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  const person = await actingPerson();
  if (!person) return { ok: false, error: 'Sign in again to do that.' };
  if (typeof projectId !== 'string') return { ok: false, error: NOT_FOUND };
  const turn = await allow(new RateLimiter(await getDatabase()), 'upload', person.id);
  // The limit is of what costs the project's token: a person who may not upload is not counted, and is told what everyone else is.
  if (!turn.ok) return { ok: false, error: turn.error };
  const file = form.get('file');
  if (!(file instanceof File)) return { ok: false, error: 'Choose a file to add.' };
  const { limits, url } = getConfig();
  const largest = limits.mediaFileMegabytes * MEGABYTE;
  // Looked at before the file is read into memory.
  if (file.size > largest) {
    return {
      ok: false,
      error: `The file is larger than ${limits.mediaFileMegabytes} MB, the most this instance takes.`,
    };
  }
  const collection = form.get('collection');
  const entry = form.get('entry');
  const uploaded = await uploadMedia(await tokenDeps(), person, projectId, url, largest, {
    name: file.name,
    bytes: new Uint8Array(await file.arrayBuffer()),
    placement:
      typeof collection === 'string' && collection !== ''
        ? { collection, entry: typeof entry === 'string' && entry !== '' ? entry : undefined }
        : undefined,
  });
  if (!uploaded.ok) return { ok: false, error: uploaded.error };
  refresh();
  return { ok: true, message: `Added ${uploaded.path}.` };
}
