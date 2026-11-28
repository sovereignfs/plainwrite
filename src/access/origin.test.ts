import { describe, expect, it } from 'vitest';
import { sameOrigin } from './origin';

const from = (origin?: string) => ({ headers: new Headers(origin ? { origin } : {}) });
const APP = 'https://plainwrite.example.com';

describe('sameOrigin', () => {
  it('accepts a request from this app', () => {
    expect(sameOrigin(from(APP), APP)).toBe(true);
  });

  it.each([
    ['another site', 'https://elsewhere.example.com'],
    ['the same host over http', 'http://plainwrite.example.com'],
    ['another port', 'https://plainwrite.example.com:8443'],
    ['an opaque origin', 'null'],
    ['no origin at all', undefined],
  ])('refuses %s', (_what, origin) => {
    expect(sameOrigin(from(origin), APP)).toBe(false);
  });
});
