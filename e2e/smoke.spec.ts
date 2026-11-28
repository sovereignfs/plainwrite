import { expect } from '@playwright/test';
import { fillSignUp, newEmail, PASSWORD, recordViolations, test } from './helpers.ts';
import { PORTS } from './ports.ts';

/** The first browser tests: a person signs up and finds their empty home, and the browser holds the page to its policy. */

test('the app is up on its database, and says which', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject({
    status: 'ok',
    database: expect.stringMatching(/^(sqlite|postgres)$/),
  });
});

test('a person signs up and sees their empty home, then signs out', async ({ page }) => {
  const violations = await recordViolations(page);
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  const requested: string[] = [];
  page.on('request', (request) => requested.push(request.url()));

  await page.goto('/sign-up');
  await fillSignUp(page, { name: 'Asha', email: newEmail(), password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: 'Plainwrite' })).toBeVisible();
  await expect(page.getByText('Signed in as Asha.')).toBeVisible();
  await expect(page.getByText('Your projects will be listed here.')).toBeVisible();
  // Nothing sideways to scroll, at any width.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  expect(await violations()).toEqual([]);
  expect(errors).toEqual([]);
  // Nothing from another site, and the password never leaves the browser as typed.
  const origin = `http://localhost:${PORTS.app}/`;
  expect(requested.filter((url) => !url.startsWith(origin) && !url.startsWith('data:'))).toEqual(
    [],
  );
});

test('the password as typed is never sent', async ({ page }) => {
  const bodies: string[] = [];
  page.on('request', (request) => {
    const body = request.postData();
    if (body) bodies.push(body);
  });
  await page.goto('/sign-up');
  await fillSignUp(page, { name: 'Ben', email: newEmail('ben'), password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');
  expect(bodies.length).toBeGreaterThan(0);
  expect(bodies.join('\n')).not.toContain(PASSWORD);
});

test('without a mail server there is no way to reset a password', async ({ page, request }) => {
  await page.goto('/sign-in');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Forgot password?' })).toHaveCount(0);
  for (const path of ['/forgot-password', '/reset-password?token=abcdefgh']) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
  const asked = await request.post('/api/auth/request-password-reset', {
    headers: { origin: `http://localhost:${PORTS.app}` },
    data: { email: 'someone@example.com', redirectTo: '/reset-password' },
  });
  expect(asked.status()).toBe(404);
});

test('every kind of answer carries the security headers', async ({ request }) => {
  for (const [path, status, page] of [
    ['/sign-in', 200, true],
    ['/api/health', 200, false],
    ['/no-such-page', 404, true],
  ] as const) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(status);
    const headers = response.headers();
    expect(headers['x-content-type-options'], path).toBe('nosniff');
    expect(headers['referrer-policy'], path).toBe('same-origin');
    expect(headers['x-frame-options'], path).toBe('DENY');
    if (page) expect(headers['content-security-policy'], path).toMatch(/script-src 'self' 'nonce-/);
  }
});

test('the browser refuses an inline event handler', async ({ page }) => {
  const violations = await recordViolations(page);
  await page.goto('/sign-in');
  await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<img src="data:," onerror="window.__ran = true">',
    );
  });
  await expect
    .poll(async () => (await violations()).some((v) => v.startsWith('script-src-attr')))
    .toBe(true);
  expect(
    await page.evaluate(() => (window as unknown as { __ran?: boolean }).__ran),
  ).toBeUndefined();
});
