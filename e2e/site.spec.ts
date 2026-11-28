import { expect, type Locator, type Page } from '@playwright/test';
import { GITHUB_TOKENS } from './github-tokens.ts';
import { fillSignUp, newEmail, PASSWORD, recordViolations, test } from './helpers.ts';

/**
 * Journey 1 (DESIGN.md §3): a project connected to an Astro site gets a model drafted from its content config, changed and committed. The
 * built server parses the config, so this also shows the parser is in it. The fake GitHub is one for the whole run, so the repository is
 * set up by whichever browser comes first and is read by the others.
 */
async function fill(field: Locator, value: string) {
  await expect(async () => {
    await field.fill(value);
    await expect(field).toHaveValue(value, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

/** A new owner with a project connected to a repository, on its page. */
async function connected(page: Page, repository: string) {
  await page.goto('/sign-up');
  await fillSignUp(page, { name: 'Asha', email: newEmail('asha'), password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('link', { name: 'New project' }).click();
  await fill(page.getByLabel('Name'), 'Field notes');
  await page.getByRole('button', { name: 'Make project' }).click();
  await page.getByRole('link', { name: 'Settings' }).click();
  await fill(page.getByLabel('Repository'), repository);
  await fill(page.getByLabel('GitHub token'), GITHUB_TOKENS.owner);
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByText(`Connected to ${repository}.`)).toBeVisible();
  await page.getByRole('link', { name: 'Back' }).click();
}

test('an owner sets up a site from its content config, and members see its collections', async ({
  page,
}, info) => {
  const violations = await recordViolations(page);
  // A repository of this browser's own, so that each finds it without a model.
  await connected(page, `asha/site-${info.project.name}`);
  await expect(page.getByText('The site has no plainwrite.json yet')).toBeVisible();
  await page.getByRole('link', { name: 'Set up the site' }).click();
  const file = page.getByLabel('plainwrite.json');
  await expect(file).toHaveValue(/"folder": "content\/posts"/);
  await fill(page.getByLabel('Label of posts', { exact: true }), 'Journal');
  await expect(file).toHaveValue(/"label": "Journal"/);
  await page.getByRole('button', { name: 'Remove posts.description' }).click();
  await expect(file).not.toHaveValue(/"description"/);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await page.getByRole('button', { name: 'Commit plainwrite.json' }).click();

  await expect(page.getByRole('heading', { name: 'Collections' })).toBeVisible();
  await expect(page.getByText('Journal')).toBeVisible();
  await expect(page.getByText('content/posts, 4 fields')).toBeVisible();

  await page.getByRole('link', { name: 'Site model' }).click();
  await fill(file, '{ "version": 1 }');
  await page.getByRole('button', { name: 'Commit the change' }).click();
  await expect(page.getByText('The file is not right yet.')).toBeVisible();
  await expect(page.getByText('engine:')).toBeVisible();
  expect(await violations()).toEqual([]);
});

test('an owner is warned where Astro requires what the model leaves out, and commits the fix', async ({
  page,
}, info) => {
  const violations = await recordViolations(page);
  await connected(page, `asha/drifted-${info.project.name}`);
  const warning = '“posts.date” is required in Astro and not in Plainwrite.';
  await expect(page.getByText(warning)).toBeVisible();
  await page.getByRole('link', { name: `Fix in plainwrite.json: ${warning}` }).click();
  await expect(page.getByLabel('plainwrite.json')).toHaveValue(/"name": "date"/);
  // Nothing is committed until the owner does it.
  await expect(page.getByText('The change below ends that, once committed.')).toBeVisible();
  await expect(async () => {
    await page.getByRole('button', { name: 'Commit the change' }).click();
    await expect(page.getByRole('heading', { name: 'Collections' })).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 20_000 });
  await expect(page.getByText('content/posts, 2 fields')).toBeVisible();
  await expect(page.getByText(warning)).toHaveCount(0);
  expect(await violations()).toEqual([]);
});
