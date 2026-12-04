import { expect } from '@playwright/test';
import { fillSignUp, newEmail, PASSWORD, test } from './helpers.ts';

/**
 * The header's launcher (DESIGN.md §13.2, §14): the apps a person may open, which only an instance has. These tests are run against a Plainwrite
 * that runs alone, so there is nothing to list — what is shown is that the app says so instead of guessing, that the address asks who is calling
 * before it answers, and that a Plainwrite with no instance draws no launcher at all. Suite mode, with a core that lists apps, is covered by
 * `src/frame/launcher-apps.test.ts` for what may be drawn and by Shopper's suite-mode tests for the call itself.
 */

test('the apps of an account are asked for by someone, and nobody else', async ({ request }) => {
  const reply = await request.get('/api/account/apps');
  expect(reply.status()).toBe(401);
});

test('a Plainwrite that runs alone has nothing to launch, and draws no launcher', async ({
  page,
}) => {
  await page.goto('/sign-up');
  await fillSignUp(page, { name: 'Asha', email: newEmail('launcher'), password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');

  // Alone there is no instance to ask, so the address is not found rather than answered with an empty list.
  const reply = await page.request.get('/api/account/apps');
  expect(reply.status()).toBe(404);

  // The header has the bell and the person's menu, which every Plainwrite has, and no launcher, which only an instance draws.
  await expect(page.getByRole('button', { name: 'Apps' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Notifications/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Account' })).toBeVisible();
});
