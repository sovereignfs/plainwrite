import type { Limiter, Rule } from './rate';

/**
 * **How often one person may do what costs the project's token** (DESIGN.md §17): an upload and a publish are each a write to GitHub with the
 * project's token, which may be the owner's and shared, so an editor who is not careful, or is not well meant, could use up its rate limit for everyone.
 * The rules are generous to a person writing and no use to a loop. Counted in the database (`rate.ts`), so they hold across processes.
 */
export const ACT_RULES = {
  upload: { limit: 60, windowMs: 10 * 60_000 },
  publish: { limit: 30, windowMs: 10 * 60_000 },
} as const satisfies Record<string, Rule>;

export type Act = keyof typeof ACT_RULES;

export type Allowed = { readonly ok: true } | { readonly ok: false; readonly error: string };

/** Counts one of the person's `act`, and says whether it may be. */
export async function allow(limiter: Limiter, act: Act, personId: string): Promise<Allowed> {
  const taken = await limiter.take(`${act}:${personId}`, ACT_RULES[act]);
  if (taken.ok) return { ok: true };
  const minutes = Math.max(1, Math.ceil(taken.retryAfterMs / 60_000));
  return {
    ok: false,
    error: `That is more than ${ACT_RULES[act].limit} ${act === 'upload' ? 'uploads' : 'publishes'} in ten minutes. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
  };
}
