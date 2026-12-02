import { expect, type Locator, type Page } from '@playwright/test';
import {
  addressHeaders,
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
  await expect(page.getByText(`Signed in as ${name}.`)).toBeVisible();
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

test('a person makes a project, renames it and finds it listed', async ({ page, browser }) => {
  const violations = await recordViolations(page);
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await signUp(page, 'Asha');

  await page.getByRole('main').getByRole('link', { name: 'New project' }).click();
  // A name of spaces passes the browser's own check, and the server says what is wrong, keeping what was typed.
  await fill(page.getByLabel('Name'), '   ');
  await page.getByRole('button', { name: 'Make project' }).click();
  await expect(page.getByText('Give the project a name.')).toBeVisible();
  await fill(page.getByLabel('Name'), 'Field notes');
  await page.getByRole('button', { name: 'Make project' }).click();

  await expect(page.getByRole('heading', { name: 'Field notes' })).toBeVisible();
  await expect(page.getByText('Your role: Owner.')).toBeVisible();
  const address = new URL(page.url()).pathname;
  expect(address).toMatch(/^\/projects\/[0-9a-f-]{36}$/);

  await page.getByRole('main').getByRole('link', { name: 'Settings' }).click();
  await fill(
    page.getByLabel('Project name'),
    'Field notes, a long name that has to wrap on a phone',
  );
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(page.getByText('Renamed.')).toBeVisible();
  // Its maker is its owner, and so far its only member.
  await expect(page.getByRole('heading', { name: 'Members' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Asha' })).toContainText('Owner');
  expect(await noSidewaysScroll(page)).toBe(true);

  await page.goto('/');
  await expect(
    page.getByRole('main').getByRole('link', { name: /Field notes, a long name/ }),
  ).toBeVisible();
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
