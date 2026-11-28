import { expect, type Locator } from '@playwright/test';
import { fillSignUp, newEmail, PASSWORD, recordViolations, test } from './helpers.ts';

/** A person's commit identity: the default, their own, and back. */

async function fill(field: Locator, value: string) {
  await expect(async () => {
    await field.fill(value);
    await expect(field).toHaveValue(value, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

test('a person sees the identity their commits carry, and sets their own', async ({ page }) => {
  const violations = await recordViolations(page);
  const email = newEmail('asha');
  await page.goto('/sign-up');
  await fillSignUp(page, { name: 'Asha', email, password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('link', { name: 'Account' }).click();

  const identity = page.locator('.identity');
  await expect(identity).toHaveText(/^Asha <[0-9a-f-]{36}@users\.noreply\.localhost>$/);
  await expect(identity).not.toContainText(email);

  await fill(page.getByLabel('Email address'), 'not an address');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Give an email address')).toBeVisible();

  await fill(page.getByLabel('Name'), 'A. Perera');
  await page.getByRole('button', { name: 'Use my sign-in address' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(identity).toHaveText(`A. Perera <${email}>`);

  await page.reload();
  await expect(page.getByLabel('Name')).toHaveValue('A. Perera');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
  expect(await violations()).toEqual([]);
});
