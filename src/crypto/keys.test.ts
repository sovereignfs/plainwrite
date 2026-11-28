import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { resolveKeys } from './config';
import { fingerprintOf, parseKey, ringOf } from './keys';

describe('a key', () => {
  const key = randomBytes(32);

  it.each([
    // What an instance makes for a manifest's `generate` entry of 32 bytes (app-manifest.md §2.5): URL-safe base64 with no padding.
    ['URL-safe base64', key.toString('base64url')],
    ['base64', key.toString('base64')],
    ['hex', key.toString('hex')],
    ['with spaces around it', ` ${key.toString('base64')}\n`],
  ])('is read from %s', (_form, text) => {
    expect(parseKey(text)).toEqual(key);
  });

  it.each([
    '',
    'short',
    randomBytes(16).toString('base64'),
    randomBytes(48).toString('base64url'),
    `${key.toString('base64url')}!`,
  ])('is not read from %j', (text) => {
    expect(parseKey(text)).toBeUndefined();
  });

  it('is known by a fingerprint that is not its value', () => {
    expect(fingerprintOf(key)).toMatch(/^[0-9a-f]{16}$/);
    expect(key.toString('hex')).not.toContain(fingerprintOf(key));
    expect(ringOf(key)?.current.fingerprint).toBe(fingerprintOf(key));
    expect(ringOf(undefined)).toBeUndefined();
  });
});

describe('the settings of the keys', () => {
  const resolve = (values: Record<string, string>) => {
    const problems: string[] = [];
    const ring = resolveKeys((name) => values[name], problems);
    return { ring, problems };
  };
  const one = randomBytes(32).toString('base64url');
  const two = randomBytes(32).toString('base64');

  it('make a ring of the current key, with the previous one while it is given', () => {
    expect(resolve({ PLAINWRITE_ENCRYPTION_KEY: one }).ring?.previous).toBeUndefined();
    const both = resolve({
      PLAINWRITE_ENCRYPTION_KEY: one,
      PLAINWRITE_ENCRYPTION_KEY_PREVIOUS: two,
    });
    expect(both.problems).toEqual([]);
    expect(both.ring?.previous).toBeDefined();
  });

  it.each([
    [{}, 'is required'],
    [{ PLAINWRITE_ENCRYPTION_KEY: 'secret-looking' }, 'is not a key'],
    [
      { PLAINWRITE_ENCRYPTION_KEY: one, PLAINWRITE_ENCRYPTION_KEY_PREVIOUS: 'secret-looking' },
      'PREVIOUS is not a key',
    ],
    [{ PLAINWRITE_ENCRYPTION_KEY: one, PLAINWRITE_ENCRYPTION_KEY_PREVIOUS: one }, 'the same key'],
  ])('refuse %o, naming the setting and no value', (values, words) => {
    const { problems } = resolve(values as Record<string, string>);
    expect(problems.join(' ')).toContain(words);
    expect(problems.join(' ')).not.toContain('secret-looking');
    expect(problems.join(' ')).not.toContain(one);
  });
});
