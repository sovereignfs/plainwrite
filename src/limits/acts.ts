import type { Limiter, Rule } from './rate';

/**
 * **How often one person may do what costs the project's token** (DESIGN.md §17): an upload, a publish and the preview of a publish each reach GitHub
 * with the project's token, which may be the owner's and shared, so an editor who is not careful, or is not well meant, could use up its rate limit for
 * everyone. A preview reads the whole branch and the collections a publish would list, so it is counted too, if more generously than a write. The rules
 * are generous to a person writing and no use to a loop. Counted in the database (`rate.ts`), so they hold across processes.
 */
export const ACT_RULES = {
  upload: { limit: 60, windowMs: 10 * 60_000 },
  publish: { limit: 30, windowMs: 10 * 60_000 },
  preview: { limit: 60, windowMs: 10 * 60_000 },
} as const satisfies Record<string, Rule>;

export type Act = keyof typeof ACT_RULES;

const NOUNS: Record<Act, { readonly one: string; readonly many: string }> = {
  upload: { one: 'upload', many: 'uploads' },
  publish: { one: 'publish', many: 'publishes' },
  preview: { one: 'preview', many: 'previews' },
};

/** The window of a rule, said as a person counts it. */
const saidWindow = (rule: Rule): string => {
  const minutes = Math.round(rule.windowMs / 60_000);
  return minutes === 1 ? 'a minute' : `${minutes} minutes`;
};

export type Allowed = { readonly ok: true } | { readonly ok: false; readonly error: string };

/** Counts one of the person's `act`, and says whether it may be. */
export async function allow(limiter: Limiter, act: Act, personId: string): Promise<Allowed> {
  const rule = ACT_RULES[act];
  const taken = await limiter.take(`${act}:${personId}`, rule);
  if (taken.ok) return { ok: true };
  const minutes = Math.max(1, Math.ceil(taken.retryAfterMs / 60_000));
  const noun = NOUNS[act];
  return {
    ok: false,
    error: `That is more than ${rule.limit} ${noun.many} in ${saidWindow(rule)}. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
  };
}

/**
 * How many drafts one publish may name. Above the number a person would choose at once, and below what would make the plan (a read of every collection
 * its fields refer to) a cheap way to spend the project's token (`previewPublishAction` and `publishAction` count the asks; this bounds each).
 */
export const MAX_DRAFTS_IN_A_PUBLISH = 100;
