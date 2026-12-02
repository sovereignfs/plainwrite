import { describe, expect, it } from 'vitest';
import { ACT_RULES, allow } from './acts';
import type { Limiter, Rule } from './rate';

/** A limiter that counts as the database one does, in memory. */
function counting(): Limiter & { seen: Map<string, number> } {
  const seen = new Map<string, number>();
  return {
    seen,
    take(key: string, rule: Rule) {
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      return Promise.resolve(n <= rule.limit ? { ok: true } : { ok: false, retryAfterMs: 90_000 });
    },
  };
}

describe('how often a person may upload and publish', () => {
  it('lets a person write at a human pace, and stops a loop, saying when to try again', async () => {
    const limiter = counting();
    for (let n = 0; n < ACT_RULES.upload.limit; n++)
      expect((await allow(limiter, 'upload', 'p1')).ok).toBe(true);
    const refused = await allow(limiter, 'upload', 'p1');
    expect(refused).toEqual({
      ok: false,
      error: 'That is more than 60 uploads in 10 minutes. Try again in 2 minutes.',
    });
  });

  it('counts a preview of a publish, which reads the repository as one does', async () => {
    const limiter = counting();
    for (let n = 0; n <= ACT_RULES.preview.limit; n++) await allow(limiter, 'preview', 'p1');
    expect(await allow(limiter, 'preview', 'p1')).toEqual({
      ok: false,
      error: 'That is more than 60 previews in 10 minutes. Try again in 2 minutes.',
    });
    // A preview spent does not spend the person’s publishes.
    expect((await allow(limiter, 'publish', 'p1')).ok).toBe(true);
  });

  it('counts each person and each kind of act on its own', async () => {
    const limiter = counting();
    for (let n = 0; n <= ACT_RULES.publish.limit; n++) await allow(limiter, 'publish', 'p1');
    expect((await allow(limiter, 'publish', 'p1')).ok).toBe(false);
    expect((await allow(limiter, 'publish', 'p2')).ok).toBe(true);
    expect((await allow(limiter, 'upload', 'p1')).ok).toBe(true);
  });
});
