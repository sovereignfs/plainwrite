'use server';

import { refresh } from 'next/cache';
import { actingPerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { checkIdentity } from '@/src/people/identity';
import { setCommitIdentity } from '@/src/people/people';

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
