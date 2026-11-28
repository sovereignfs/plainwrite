'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionResult } from '@sovereignfs/ui';
import { actingPerson } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { getDatabase } from '@/src/db/boot';
import { deleteProject, handOver, leaveProject, removeMember } from '@/src/projects/lifecycle';
import { NOT_FOUND } from '@/src/projects/projects';

const SIGN_IN = { ok: false, error: 'Sign in again to do that.' } as const;
const GONE = { ok: false, error: NOT_FOUND } as const;

export async function removeMemberAction(
  projectId: string,
  personId: string,
  _previous: ActionResult | null,
  _form: FormData,
): Promise<ActionResult> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (typeof projectId !== 'string' || typeof personId !== 'string') return GONE;
  const removed = await removeMember(await getDatabase(), person.id, projectId, personId);
  if (!removed.ok) return { ok: false, error: removed.error };
  refresh();
  return { ok: true };
}

export async function handOverAction(
  projectId: string,
  personId: string,
  _previous: ActionResult | null,
  _form: FormData,
): Promise<ActionResult> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (typeof projectId !== 'string' || typeof personId !== 'string') return GONE;
  const handed = await handOver(
    await getDatabase(),
    person.id,
    projectId,
    personId,
    getConfig().limits,
  );
  if (!handed.ok) return { ok: false, error: handed.error };
  // The settings are the new owner's now.
  redirect(`/projects/${encodeURIComponent(projectId)}`);
}

export async function leaveProjectAction(
  projectId: string,
  _previous: ActionResult | null,
  _form: FormData,
): Promise<ActionResult> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (typeof projectId !== 'string') return GONE;
  const left = await leaveProject(await getDatabase(), person.id, projectId);
  if (!left.ok) return { ok: false, error: left.error };
  redirect('/');
}

export async function deleteProjectAction(
  projectId: string,
  _previous: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (typeof projectId !== 'string') return GONE;
  const name = form.get('name');
  const deleted = await deleteProject(
    await getDatabase(),
    person.id,
    projectId,
    typeof name === 'string' ? name : '',
  );
  if (!deleted.ok) return { ok: false, error: deleted.error };
  redirect('/');
}
