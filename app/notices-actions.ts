'use server';

import { refresh } from 'next/cache';
import { actingPerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { dismiss, markAllRead } from '@/src/notices/store';

/** The bell's two acts, each on the acting person's own notices and no one else's: the session says whose, never the request. */
export async function markNoticesReadAction(): Promise<{ readonly ok: boolean }> {
  const person = await actingPerson();
  if (!person) return { ok: false };
  await markAllRead(await getDatabase(), person.id);
  refresh();
  return { ok: true };
}

export async function dismissNoticeAction(id: string): Promise<{ readonly ok: boolean }> {
  const person = await actingPerson();
  if (!person || typeof id !== 'string') return { ok: false };
  const gone = await dismiss(await getDatabase(), person.id, id);
  if (gone) refresh();
  return { ok: gone };
}
