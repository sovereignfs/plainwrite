'use server';

import { refresh } from 'next/cache';
import type { ActionResult } from '@sovereignfs/ui';
import { actingPerson } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { getDatabase } from '@/src/db/boot';
import { NOT_FOUND } from '@/src/projects/projects';
import { providerFor } from '@/src/tokens/provider';
import { connect, saveOwnToken, type TokenDeps } from '@/src/tokens/service';
import { setSharing } from '@/src/tokens/sharing';
import { removeToken } from '@/src/tokens/store';

// A token arrives in these, is checked and sealed (src/tokens/), and is never part of an answer.

const SIGN_IN = { ok: false, error: 'Sign in again to do that.' } as const;

const text = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};

const deps = async (): Promise<TokenDeps> => ({
  database: await getDatabase(),
  ring: getConfig().keys,
  provider: providerFor,
});

export async function connectRepositoryAction(
  projectId: string,
  _previous: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (typeof projectId !== 'string') return { ok: false, error: NOT_FOUND };
  const connected = await connect(await deps(), person.id, projectId, {
    repository: text(form, 'repository'),
    branch: text(form, 'branch'),
    token: text(form, 'token'),
  });
  if (!connected.ok) return { ok: false, error: connected.error };
  refresh();
  const { repository, replacedRepository, warnings } = connected.value;
  return {
    ok: true,
    message: [
      `Connected to ${repository}.`,
      ...(replacedRepository
        ? ['The repository changed, so every member’s token for this project was removed.']
        : []),
      ...warnings,
    ].join(' '),
  };
}

export async function saveTokenAction(
  projectId: string,
  _previous: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (typeof projectId !== 'string') return { ok: false, error: NOT_FOUND };
  const saved = await saveOwnToken(await deps(), person.id, projectId, {
    token: text(form, 'token'),
  });
  if (!saved.ok) return { ok: false, error: saved.error };
  refresh();
  return { ok: true, message: ['Your token is saved.', ...saved.value.warnings].join(' ') };
}

export async function removeTokenAction(
  projectId: string,
  _previous: ActionResult | null,
  _form: FormData,
): Promise<ActionResult> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (typeof projectId !== 'string') return { ok: false, error: NOT_FOUND };
  const removed = await removeToken(await getDatabase(), person.id, projectId);
  if (!removed.ok) return { ok: false, error: removed.error };
  refresh();
  return { ok: true, message: 'Your token was removed.' };
}

export async function setSharingAction(
  projectId: string,
  _previous: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (typeof projectId !== 'string') return { ok: false, error: NOT_FOUND };
  const shared = text(form, 'shared') === 'on';
  const saved = await setSharing(await getDatabase(), person.id, projectId, shared);
  if (!saved.ok) return { ok: false, error: saved.error };
  refresh();
  return {
    ok: true,
    message: shared
      ? 'Your token is shared: editors can publish with it.'
      : 'Your token is not shared: each editor publishes with their own.',
  };
}
