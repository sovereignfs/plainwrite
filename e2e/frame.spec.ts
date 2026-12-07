import { expect } from '@playwright/test';
import { fillSignUp, newEmail, PASSWORD, test } from './helpers.ts';

/**
 * The frame a page stands in (DESIGN.md §14). Two of them: `AppFrame` for everything signed in, and `PlainFrame` for a page that is for no one in
 * particular. Both are the shell root (`#sv-app-shell`) that the design system's overlays portal into, and both publish the header's height, which
 * is what a dialog, a drawer or a toast stops below — so a page drawn outside a frame is a page those overlays land on top of. `e2e/brand.spec.ts`
 * has the wordmark and the titles; this is the shell itself.
 */

test('a page with nothing at it is drawn in the frame, not outside it', async ({ page }) => {
  await page.goto('/nothing-at-all');
  await expect(page).toHaveTitle('Not found · Plainwrite');

  // The header, with the wordmark home, and the page: nothing of anyone's sidebar or menu, since no one is signed in.
  const wordmark = page.getByRole('link', { name: 'Plainwrite' });
  await expect(wordmark).toBeVisible();
  await expect(wordmark).toHaveText('plainwrite.');
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Account' })).toHaveCount(0);
});

test('every page stands in the shell root, and publishes the header it stops below', async ({
  page,
}) => {
  /** The shell root, and what it publishes for the design system's overlays. */
  const shell = async () =>
    page.evaluate(() => {
      const root = document.querySelector('#sv-app-shell');
      const words = root ? getComputedStyle(root) : undefined;
      return {
        roots: document.querySelectorAll('#sv-app-shell').length,
        display: words?.display,
        header: words?.getPropertyValue('--sv-shell-header-height').trim(),
        inset: words?.getPropertyValue('--sv-dialog-inset-top').trim(),
      };
    });

  // A page for no one in particular.
  await page.goto('/nothing-at-all');
  const plain = await shell();
  expect(plain.roots).toBe(1);
  expect(plain.display).toBe('flex');
  expect(plain.header).toBe('48px');
  expect(plain.inset).toBe('48px');

  // And the same for everything signed in, which is the frame of the app's own.
  await page.goto('/sign-up');
  await fillSignUp(page, { name: 'Asha', email: newEmail('frame'), password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');
  const signedIn = await shell();
  expect(signedIn.roots).toBe(1);
  expect(signedIn.display).toBe('flex');
  expect(signedIn.header).toBeTruthy();
});
