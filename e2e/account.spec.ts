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

test('a person deletes their account, after their password', async ({ page }) => {
  const violations = await recordViolations(page);
  const sent: string[] = [];
  page.on('request', (request) => sent.push(request.postData() ?? ''));
  const email = newEmail('leaving');
  await page.goto('/sign-up');
  await fillSignUp(page, { name: 'Lee', email, password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('link', { name: 'Account' }).click();

  const password = page.getByLabel('Your password');
  const remove = page.getByRole('button', { name: 'Delete my account' });
  await fill(password, 'not my password');
  await remove.click();
  await expect(page.getByText('That is not your password.')).toBeVisible();
  await fill(password, PASSWORD);
  await remove.click();
  await expect(page.getByText('Your account was deleted.')).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in/);

  await expect(async () => {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await expect(page.getByLabel('Email')).toHaveValue(email, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: /./ })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in/);
  // The password never left the browser as typed.
  expect(sent.join('\n')).not.toContain(PASSWORD);
  expect(await violations()).toEqual([]);
});
