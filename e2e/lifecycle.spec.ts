import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import {
  addressHeaders,
  fillSignUp,
  newEmail,
  PASSWORD,
  recordViolations,
  test,
} from './helpers.ts';

/** Leaving a project, handing it over, removing a member and deleting it, as people do. */

async function fill(field: Locator, value: string) {
  await expect(async () => {
    await field.fill(value);
    await expect(field).toHaveValue(value, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

/** Presses a button that asks first, until it has asked: a press before the page is ready does nothing. */
async function confirmed(page: Page, button: string, confirm: string) {
  const dialog = page.getByRole('dialog');
  await expect(async () => {
    await page.getByRole('button', { name: button }).click();
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await dialog.getByRole('button', { name: confirm, exact: true }).click();
}

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

/** Invites someone as a role from the open settings page, and has them join in a browser of their own. */
async function join(
  owner: Page,
  browser: Browser,
  baseURL: string | undefined,
  name: string,
  role: 'editor' | 'contributor',
) {
  const email = newEmail(name.toLowerCase());
  await fill(owner.getByLabel('Email address'), email);
  const select = owner.getByRole('combobox', { name: 'Role', exact: true });
  await expect(async () => {
    await select.selectOption(role);
    await expect(select).toHaveValue(role, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await owner.getByRole('button', { name: 'Invite' }).click();
  await expect(owner.getByText(`Send ${email} this link.`)).toBeVisible();
  const link = await owner.getByLabel('Invitation link').inputValue();
  const context = await browser.newContext({ extraHTTPHeaders: addressHeaders(), baseURL });
  const page = await context.newPage();
  await page.goto(link);
  await page.getByRole('link', { name: 'Create an account' }).click();
  await fillSignUp(page, { name, email, password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('button', { name: 'Accept the invitation' }).click();
  await expect(page.getByRole('heading', { name: 'Field notes' })).toBeVisible();
  return { context, page };
}

test('a member leaves, the owner hands the project over, and the new owner removes and deletes', async ({
  page,
  browser,
  baseURL,
}) => {
  const violations = await recordViolations(page);
  await page.goto('/sign-up');
  await fillSignUp(page, { name: 'Asha', email: newEmail('asha'), password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('main').getByRole('link', { name: 'New project' }).click();
  await fill(page.getByLabel('Name'), 'Field notes');
  await page.getByRole('button', { name: 'Make project' }).click();
  await page.getByRole('main').getByRole('link', { name: 'Settings' }).click();

  const ben = await join(page, browser, baseURL, 'Ben', 'editor');
  const chen = await join(page, browser, baseURL, 'Chen', 'contributor');

  await confirmed(chen.page, 'Leave project', 'Leave');
  await expect(chen.page.getByText('No projects yet')).toBeVisible();
  await chen.context.close();

  await page.reload();
  expect(await noSidewaysScroll(page)).toBe(true);
  await confirmed(page, 'Make Ben the owner', 'Hand over');
  await expect(page.getByText('Your role: Editor.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(0);

  await ben.page.reload();
  await ben.page.getByRole('main').getByRole('link', { name: 'Settings' }).click();
  await confirmed(ben.page, 'Remove Asha', 'Remove');
  await expect(ben.page.getByRole('button', { name: 'Remove Asha' })).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByText('No projects yet')).toBeVisible();

  const remove = ben.page.getByRole('button', { name: 'Delete project' });
  await expect(remove).toBeDisabled();
  await fill(ben.page.getByLabel('Type “Field notes” to delete it'), 'Field notes');
  await remove.click();
  await expect(ben.page.getByText('No projects yet')).toBeVisible();
  await ben.context.close();
  expect(await violations()).toEqual([]);
});
