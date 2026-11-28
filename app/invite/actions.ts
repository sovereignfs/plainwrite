'use server';

import { redirect } from 'next/navigation';
import type { ActionResult } from '@sovereignfs/ui';
import { actingPerson } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { getDatabase } from '@/src/db/boot';
import { RateLimiter } from '@/src/limits/rate';
import { acceptInvitation } from '@/src/projects/invitations';

/** A person accepts a link or two; this is far above that and far below guessing. */
const ACCEPTING = { limit: 20, windowMs: 10 * 60_000 };

const GONE: ActionResult = {
  ok: false,
  error: 'This link does not work any more. It may have expired, been used or been taken back.',
};

/** Accepts an invitation as the person signed in, and takes them to its project. */
export async function acceptInvitationAction(
  token: string,
  _previous: ActionResult | null,
  _form: FormData,
): Promise<ActionResult> {
  const person = await actingPerson();
  if (!person) return { ok: false, error: 'Sign in again to do that.' };
  if (typeof token !== 'string') return GONE;
  const database = await getDatabase();
  const allowed = await new RateLimiter(database).take(`invite-accept:${person.id}`, ACCEPTING);
  if (!allowed.ok) return { ok: false, error: 'Too many tries. Wait a few minutes.' };
  const accepted = await acceptInvitation(database, person.id, token, getConfig().limits);
  if (accepted.status === 'invalid') return GONE;
  if (accepted.status === 'refused') return { ok: false, error: accepted.message };
  redirect(`/projects/${accepted.projectId}`);
}
