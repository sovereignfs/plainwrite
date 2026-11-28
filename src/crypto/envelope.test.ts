import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CryptoError, fingerprintOfSealed, open, rewrap, seal } from './envelope';
import { ringOf } from './keys';

const ring = (current = randomBytes(32), previous?: Buffer) => {
  const made = ringOf(current, previous);
  if (!made) throw new Error('no ring');
  return made;
};
const binding = { id: 'row-1', purpose: 'github_token' };
const SECRET = 'a-secret-of-some-length';

const failure = (work: () => unknown) => {
  try {
    work();
  } catch (error) {
    if (error instanceof CryptoError) return error;
    throw error;
  }
  throw new Error('it opened');
};

describe('a sealed secret', () => {
  const keys = ring();
  const sealed = seal(SECRET, binding, keys.current);

  it('opens with its key, for its row and purpose, and holds nothing of itself in sight', () => {
    expect(open(sealed, binding, keys)).toBe(SECRET);
    for (const form of ['utf8', 'base64', 'base64url', 'hex'] as const) {
      expect(sealed).not.toContain(Buffer.from(SECRET).toString(form));
    }
    expect(seal(SECRET, binding, keys.current)).not.toBe(sealed);
    expect(fingerprintOfSealed(sealed)).toBe(keys.current.fingerprint);
  });

  it('does not open for another row, another purpose or another key', () => {
    expect(failure(() => open(sealed, { ...binding, id: 'row-2' }, keys)).failure).toBe(
      'cannot_open',
    );
    expect(failure(() => open(sealed, { ...binding, purpose: 'other' }, keys)).failure).toBe(
      'cannot_open',
    );
    const unknown = failure(() => open(sealed, binding, ring()));
    expect(unknown.failure).toBe('unknown_key');
    expect(unknown.message).not.toContain(SECRET);
  });

  it('does not open once any part of it is changed', () => {
    const parts = sealed.split('.');
    for (const at of [2, 3]) {
      const changed = [...parts];
      const bytes = Buffer.from(changed[at] ?? '', 'base64url');
      bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 1;
      changed[at] = bytes.toString('base64url');
      expect(failure(() => open(changed.join('.'), binding, keys)).failure).toBe('cannot_open');
    }
    expect(failure(() => open('not sealed', binding, keys)).failure).toBe('malformed');
  });

  it('moves to a new key, and opens with that alone', () => {
    const next = randomBytes(32);
    const both = ring(next, keys.current.key);
    expect(open(sealed, binding, both)).toBe(SECRET);
    const moved = rewrap(sealed, binding, keys.current, both.current);
    expect(open(moved, binding, ring(next))).toBe(SECRET);
    expect(failure(() => open(moved, binding, keys)).failure).toBe('unknown_key');
  });
});
