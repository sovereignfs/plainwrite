import { expect, type Locator, type Page } from '@playwright/test';
import { GITHUB_TOKENS } from './github-tokens.ts';
import {
  addressHeaders,
  expectRole,
  toProjectPlace,
  atHomeAs,
  fillSignUp,
  newEmail,
  PASSWORD,
  recordViolations,
  test,
} from './helpers.ts';

/** Projects as a person sees them, and as someone who is not in one does. */

async function signUp(page: Page, name: string) {
  await page.goto('/sign-up');
  await fillSignUp(page, { name, email: newEmail(name.toLowerCase()), password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
  await atHomeAs(page, name);
}

/** Fills a box until it holds what was typed: React sets it back to its state when the page hydrates. */
async function fill(field: Locator, value: string) {
  await expect(async () => {
    await field.fill(value);
    await expect(field).toHaveValue(value, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('a person makes a project in its dialog, renames it and finds it listed', async ({
  page,
  browser,
}) => {
  const violations = await recordViolations(page);
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await signUp(page, 'Asha');

  await page.getByRole('main').getByRole('link', { name: 'New project' }).click();
  // The home has its script (`signUp` opened the avatar's menu), so the link opens the dialog over it rather than going to its page.
  const dialog = page.getByRole('dialog', { name: 'New project' });
  await expect(dialog).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/');
  // A name of spaces passes the browser's own check, and the server says what is wrong, keeping all that was typed, the token with it.
  const repository = dialog.getByLabel('Repository');
  const token = dialog.getByLabel('GitHub token');
  await fill(dialog.getByLabel('Name', { exact: true }), '   ');
  await fill(dialog.getByLabel('Description'), 'Notes from the field');
  await fill(repository, 'asha/field-notes');
  await fill(token, GITHUB_TOKENS.owner);
  await dialog.getByRole('button', { name: 'Make project' }).click();
  await expect(dialog.getByText('Give the project a name.')).toBeVisible();
  await expect(repository).toHaveValue('asha/field-notes');
  await expect(token).toHaveValue(GITHUB_TOKENS.owner);
  await fill(dialog.getByLabel('Name', { exact: true }), 'Field notes');
  await dialog.getByRole('button', { name: 'Make project' }).click();

  // Made and connected, it opens on its own page, and the dialog is gone.
  await expect(page.getByRole('heading', { name: 'Field notes', level: 1 })).toBeVisible();
  await expect(dialog).toBeHidden();
  await expectRole(page, 'Owner');
  const address = new URL(page.url()).pathname;
  expect(address).toMatch(/^\/projects\/[0-9a-f-]{36}$/);

  await toProjectPlace(page, 'settings');
  await expect(page.getByLabel('Description')).toHaveValue('Notes from the field');
  await fill(
    page.getByLabel('Project name'),
    'Field notes, a long name that has to wrap on a phone',
  );
  await page.getByRole('button', { name: 'Save name and description' }).click();
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
  // Its maker is its owner, and so far its only member.
  await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Asha' })).toContainText('Owner');
  expect(await noSidewaysScroll(page)).toBe(true);

  await page.goto('/');
  // Its tile says what it is, in the line it was given, and beneath its divider what the site is built with: its branch has no
  // plainwrite.json yet, so nothing Plainwrite knows of.
  const tile = page.getByRole('main').getByRole('link', { name: /Field notes, a long name/ });
  await expect(tile).toContainText('Notes from the field');
  await expect(tile).toContainText('not set up');
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await violations()).toEqual([]);
  expect(errors).toEqual([]);

  // Someone else, with the address, finds nothing there.
  const other = await browser.newContext({ extraHTTPHeaders: addressHeaders() });
  const stranger = await other.newPage();
  await signUp(stranger, 'Ben');
  for (const path of [address, `${address}/settings`]) {
    const response = await stranger.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(stranger.getByText('There is nothing at this address')).toBeVisible();
    await expect(stranger.getByText('Field notes')).toHaveCount(0);
  }
  await other.close();
});
