'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { coreSignOutUrl } from '@sovereignfs/auth/core';
import { getSession } from '@/src/auth/session';
import { signIn, waysIn } from '@/src/auth/server';
import { sovereign } from '@/src/auth/sovereign';

/**
 * Signs out. A session that came from core goes on through core's sign-out, which decides whether it ends core's session too
 * (core-app §3.6.5); the address is read before the session ends, since it goes with it.
 */
export async function signOut(): Promise<void> {
  const session = await getSession();
  const { auth, database } = await signIn();
  const throughCore =
    session && waysIn().core
      ? await coreSignOutUrl(database, sovereign(), session.session.id)
      : undefined;
  await auth.api.signOut({ headers: await headers() });
  redirect(throughCore ?? '/sign-in');
}
