'use server';

import { redirect } from 'next/navigation';
import { actingPerson } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { NOT_FOUND } from '@/src/projects/projects';
import type { Problem } from '@/src/site/load';
import { commitSite } from '@/src/site/service';
import { tokenDeps } from '@/src/tokens/server';

export type SiteState = {
  readonly ok: false;
  readonly error: string;
  readonly problems?: readonly Problem[] | undefined;
} | null;

/** Commits `plainwrite.json` as the owner wrote it, against the file the page showed (`base`), and goes back to the project. */
export async function commitSiteAction(
  projectId: string,
  base: string | null,
  _previous: SiteState,
  form: FormData,
): Promise<SiteState> {
  const person = await actingPerson();
  if (!person) return { ok: false, error: 'Sign in again to do that.' };
  if (typeof projectId !== 'string' || !(base === null || typeof base === 'string')) {
    return { ok: false, error: NOT_FOUND };
  }
  const text = form.get('text');
  const committed = await commitSite(await tokenDeps(), person, projectId, getConfig().url, {
    text: typeof text === 'string' ? text : '',
    base,
  });
  if (!committed.ok) {
    return { ok: false, error: committed.error, problems: committed.problems };
  }
  redirect(`/projects/${encodeURIComponent(projectId)}`);
}
