'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionResult } from '@sovereignfs/ui';
import { actingPerson } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { getDatabase } from '@/src/db/boot';
import { changeRole } from '@/src/projects/members';
import { createProject, NOT_FOUND, renameProject } from '@/src/projects/projects';

// A server action is a public endpoint, whatever the page around it checks: each finds the person from the session, and the operation it
// calls holds its statement to what that person may do (src/access/membership.ts). Next checks that the request is this app's own.

const SIGN_IN: ActionResult = { ok: false, error: 'Sign in again to do that.' };

/** A field of the form as text; a file sent in its place is nothing. */
function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

export async function createProjectAction(
  _previous: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  const made = await createProject(
    await getDatabase(),
    person.id,
    text(form, 'name'),
    getConfig().limits,
  );
  if (!made.ok) return { ok: false, error: made.error };
  redirect(`/projects/${made.value.id}`);
}

export async function renameProjectAction(
  projectId: string,
  _previous: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  // What arrives is whatever was sent, so its type is checked as its value is.
  if (typeof projectId !== 'string') return { ok: false, error: NOT_FOUND };
  const renamed = await renameProject(
    await getDatabase(),
    person.id,
    projectId,
    text(form, 'name'),
  );
  if (!renamed.ok) return { ok: false, error: renamed.error };
  refresh();
  return { ok: true, message: 'Renamed.' };
}

export async function changeRoleAction(
  projectId: string,
  personId: string,
  _previous: ActionResult | null,
  form: FormData,
): Promise<ActionResult> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (typeof projectId !== 'string' || typeof personId !== 'string') {
    return { ok: false, error: NOT_FOUND };
  }
  const changed = await changeRole(
    await getDatabase(),
    person.id,
    projectId,
    personId,
    text(form, 'role'),
  );
  if (!changed.ok) return { ok: false, error: changed.error };
  refresh();
  return { ok: true, message: 'Saved.' };
}
