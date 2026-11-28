'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionResult } from '@sovereignfs/ui';
import { actingPerson } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { getDatabase } from '@/src/db/boot';
import { RateLimiter } from '@/src/limits/rate';
import { getMailer } from '@/src/mail/current';
import { invitationMessage } from '@/src/mail/templates';
import { createInvitation, revokeInvitation } from '@/src/projects/invitations';
import { invitePath } from '@/src/projects/invite-path';
import { changeRole } from '@/src/projects/members';
import { createProject, NOT_FOUND, renameProject } from '@/src/projects/projects';

// A server action is a public endpoint, whatever the page around it checks: each finds the person from the session, and the operation it
// calls holds its statement to what that person may do (src/access/membership.ts). Next checks that the request is this app's own.

const SIGN_IN = { ok: false, error: 'Sign in again to do that.' } as const;

/** Invitations one person may make in an hour: far above inviting a team, and far below sending mail to strangers. */
const INVITING = { limit: 30, windowMs: 60 * 60_000 };

/** What inviting someone answers: the link, once, and whether it was also sent to them. */
export type InviteState =
  | {
      readonly ok: true;
      readonly link: string;
      readonly email: string;
      readonly sent: boolean;
    }
  | { readonly ok: false; readonly error: string };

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

export async function inviteAction(
  projectId: string,
  _previous: InviteState | null,
  form: FormData,
): Promise<InviteState> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (typeof projectId !== 'string') return { ok: false, error: NOT_FOUND };
  const database = await getDatabase();
  const allowed = await new RateLimiter(database).take(`invite-make:${person.id}`, INVITING);
  if (!allowed.ok) {
    return {
      ok: false,
      error: 'You have made many invitations in the last hour. Wait a while, then try again.',
    };
  }
  const made = await createInvitation(database, person.id, projectId, {
    email: text(form, 'email'),
    role: text(form, 'role'),
  });
  if (!made.ok) return { ok: false, error: made.error };
  const link = `${getConfig().url}${invitePath(made.value.token)}`;
  let sent = false;
  const mailer = getMailer();
  if (mailer) {
    try {
      await mailer.send(invitationMessage(made.value.email, person.name, link));
      sent = true;
    } catch {
      // The invitation stands, and its link is shown to give by hand. Neither the address nor the link is logged.
      console.error(`[plainwrite] an invitation's message was not sent (project ${projectId})`);
    }
  }
  refresh();
  return { ok: true, link, email: made.value.email, sent };
}

export async function revokeInvitationAction(
  projectId: string,
  invitationId: string,
  _previous: ActionResult | null,
  _form: FormData,
): Promise<ActionResult> {
  const person = await actingPerson();
  if (!person) return SIGN_IN;
  if (typeof projectId !== 'string' || typeof invitationId !== 'string') {
    return { ok: false, error: NOT_FOUND };
  }
  const revoked = await revokeInvitation(await getDatabase(), person.id, projectId, invitationId);
  if (!revoked.ok) return { ok: false, error: revoked.error };
  refresh();
  return { ok: true };
}
