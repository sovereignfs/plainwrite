import { expect } from '@playwright/test';
import { fillSignUp, newEmail, PASSWORD, test } from './helpers.ts';

/**
 * The app's name, as a browser sees it (DESIGN.md §14): the header draws the wordmark `plainwrite.` and is named by the proper name, and a
 * page's title is the page's own name and the app's. Shopper's `e2e/titles.spec.ts` is the pattern; a page whose name is only known once its
 * data is read — a project, a collection, an entry — is not here yet, and says the app's name alone.
 */

test('the header draws the wordmark, and names it the proper name', async ({ page }) => {
  await page.goto('/sign-up');
  await fillSignUp(page, { name: 'Asha', email: newEmail('brand'), password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');

  // A reader is given the name, and sees the mark: what is said and what is shown are each said once.
  const wordmark = page.getByRole('link', { name: 'Plainwrite' });
  await expect(wordmark).toBeVisible();
  await expect(wordmark).toHaveText('plainwrite.');
  await expect(wordmark).toHaveAttribute('href', '/');
});

test('a page’s title is its own name and the app’s', async ({ page }) => {
  await page.goto('/sign-up');
  await fillSignUp(page, { name: 'Ben', email: newEmail('ben'), password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();

  // The home says the app's name alone: it is in the root segment, where a page cannot take the layout's template. The heading is _Projects_.
  await expect(page).toHaveTitle('Plainwrite');
  await page.goto('/account');
  await expect(page).toHaveTitle('Account · Plainwrite');
  await page.goto('/security');
  await expect(page).toHaveTitle('Security · Plainwrite');
  await page.goto('/projects/new');
  await expect(page).toHaveTitle('New project · Plainwrite');

  // A page with nothing at it says so, and still says which app it is.
  await page.goto('/nothing-at-all');
  await expect(page).toHaveTitle('Not found · Plainwrite');
});

test('a signed-out page’s title says the app, and its card says what it is for', async ({
  page,
}) => {
  await page.goto('/sign-in');
  await expect(page).toHaveTitle('Sign in · Plainwrite');
  await expect(
    page.getByRole('heading', { name: 'Sign in to Plainwrite', level: 1 }),
  ).toBeVisible();

  await page.goto('/sign-up');
  await expect(page).toHaveTitle('Create your account · Plainwrite');
});
