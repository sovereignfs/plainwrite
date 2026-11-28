'use server';

import { refresh } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ActionResult } from '@sovereignfs/ui';
import { confirmPassword } from '@sovereignfs/auth/server';
import { actingPerson, getSession } from '@/src/auth/session';
import { signIn } from '@/src/auth/server';
import { getDatabase } from '@/src/db/boot';
import { checkIdentity } from '@/src/people/identity';
import { setCommitIdentity } from '@/src/people/people';
import { deleteAccount } from '@/src/sovereign/delete-account';

export type IdentityState =
  | { readonly ok: true }
  | { readonly ok: false; readonly field: 'name' | 'email' | undefined; readonly error: string };

/** Saves the commit identity of the person signed in. */
export async function saveCommitIdentityAction(
  _previous: IdentityState | null,
  form: FormData,
): Promise<IdentityState> {
  const person = await actingPerson();
  if (!person) return { ok: false, field: undefined, error: 'Sign in again to do that.' };
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === 'string' ? value : '';
  };
  const checked = checkIdentity({ name: text('name'), email: text('email') });
  if (!checked.ok) return checked;
  await setCommitIdentity(await getDatabase(), person.id, checked.value);
  refresh();
  return { ok: true };
}

/**
 * Deletes the account of the person signed in, after their password: what is sent is the sign-in value the page makes from it (auth.md
 * §4). An account with none, signed in through core, is deleted there.
 */
export async function deleteAccountAction(signInValue: string): Promise<ActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: 'Sign in again to do that.' };
  const { auth, database } = await signIn();
  const checked = await confirmPassword(database, auth, session.user.id, signInValue);
  if (checked === 'limited') {
    return { ok: false, error: 'Too many wrong passwords. Wait a while, then try again.' };
  }
  if (checked !== 'ok') return { ok: false, error: 'That is not your password.' };
  // Signed out first, so that the browser's cookie goes with the answer.
  await auth.api.signOut({ headers: await headers() });
  await deleteAccount({ app: await getDatabase(), auth: database }, session.user.id);
  redirect('/sign-in?deleted=done');
}
