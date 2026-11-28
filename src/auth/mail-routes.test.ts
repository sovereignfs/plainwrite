import { describe, expect, it } from 'vitest';
import { needsMail } from './mail-routes';

describe('the routes that exist only with mail', () => {
  it.each([
    '/api/auth/request-password-reset',
    '/api/auth/reset-password',
    '/api/auth/reset-password/some-token',
    '/api/auth/reset-password/',
    '/api/auth/send-verification-email',
    '/api/auth/verify-email',
  ])('%s', (path) => {
    expect(needsMail(path)).toBe(true);
  });

  it.each([
    '/api/auth/sign-in/email',
    '/api/auth/sign-up/email',
    '/api/auth/change-password',
    '/api/auth/reset-password-else',
    '/api/auth/get-session',
  ])('not %s', (path) => {
    expect(needsMail(path)).toBe(false);
  });
});
