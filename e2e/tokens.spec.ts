import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { GITHUB_TOKENS } from './github-tokens.ts';
import {
  addressHeaders,
  atHomeAs,
  fillSignUp,
  newEmail,
  PASSWORD,
  recordViolations,
  test,
} from './helpers.ts';

/**
 * Connecting a repository and keeping tokens, in a browser against the fake GitHub, and **where a token goes**: it is sent to the app, and
 * comes back in nothing the app answers or writes to its log.
 */
async function fill(field: Locator, value: string) {
  await expect(async () => {
    await field.fill(value);
    await expect(field).toHaveValue(value, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

/** Everything the app sent this browser: each answer's headers and body, the answers to actions among them. */
function answersTo(context: BrowserContext): () => Promise<string> {
  const answers: Promise<string>[] = [];
  context.on('response', (response) => {
    answers.push(
      (async () => {
        const headers = JSON.stringify(await response.allHeaders());
        const body = await response.body().catch(() => Buffer.from(''));
        return `${response.url()}\n${headers}\n${body.toString('utf8')}`;
      })(),
    );
  });
  return async () => (await Promise.all(answers)).join('\n');
}

const formsOf = (token: string) =>
  (['utf8', 'base64', 'base64url', 'hex'] as const).map((form) =>
    Buffer.from(token).toString(form),
  );

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

test('an owner connects a repository as they make the project, an editor adds a token, and neither token comes back', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const toOwner = answersTo(context);
  const violations = await recordViolations(page);
  await page.goto('/sign-up');
  await fillSignUp(page, { name: 'Asha', email: newEmail('asha'), password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
  await atHomeAs(page, 'Asha');
  await page.getByRole('main').getByRole('link', { name: 'New project' }).click();

  // GitHub refuses the token before anything is kept: the dialog says so, and keeps what was typed.
  const dialog = page.getByRole('dialog', { name: 'New project' });
  const repository = dialog.getByLabel('Repository');
  const token = dialog.getByLabel('GitHub token');
  await fill(dialog.getByLabel('Name', { exact: true }), 'Field notes');
  await fill(repository, 'asha/field-notes');
  await fill(token, 'ghp_e2e_wrong_token');
  await dialog.getByRole('button', { name: 'Make project' }).click();
  await expect(dialog.getByText('GitHub does not accept this token.')).toBeVisible();
  await expect(repository).toHaveValue('asha/field-notes');

  await fill(token, GITHUB_TOKENS.owner);
  await dialog.getByRole('button', { name: 'Make project' }).click();
  await expect(page.getByRole('heading', { name: 'Field notes', level: 1 })).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByText('asha/field-notes, branch main')).toBeVisible();
  await expect(page.getByText(`ends in ${GITHUB_TOKENS.owner.slice(-4)}`)).toBeVisible();
  // The box that would replace it is empty: the token is not sent back.
  await expect(page.getByLabel('GitHub token')).toHaveValue('');
  expect(await noSidewaysScroll(page)).toBe(true);

  const email = newEmail('ben');
  await fill(page.getByLabel('Email address'), email);
  const role = page.getByRole('combobox', { name: 'Role', exact: true });
  await expect(async () => {
    await role.selectOption('editor');
    await expect(role).toHaveValue('editor', { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Invite' }).click();
  const link = await page.getByLabel('Invitation link').inputValue();

  const other = await browser.newContext({ extraHTTPHeaders: addressHeaders(), baseURL });
  const toEditor = answersTo(other);
  const ben = await other.newPage();
  await ben.goto(link);
  await ben.getByRole('link', { name: 'Create an account' }).click();
  await fillSignUp(ben, { name: 'Ben', email, password: PASSWORD });
  await ben.getByRole('button', { name: 'Create account' }).click();
  await ben.getByRole('button', { name: 'Accept the invitation' }).click();
  await expect(ben.getByText('Connected to asha/field-notes, branch main.')).toBeVisible();
  await ben.getByRole('main').getByRole('link', { name: 'Your GitHub token' }).click();
  await expect(ben.getByText('The owner’s token is not shared')).toBeVisible();

  // The owner lends theirs.
  await expect(async () => {
    await page.getByLabel('Share my token').check();
    await expect(page.getByLabel('Share my token')).toBeChecked({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Save sharing' }).click();
  await expect(page.getByText('Your token is shared')).toBeVisible();
  await ben.reload();
  await expect(ben.getByText('The owner shares their token')).toBeVisible();
  await fill(ben.getByLabel('GitHub token'), GITHUB_TOKENS.editor);
  await ben.getByRole('button', { name: 'Save token' }).click();
  await expect(ben.getByText('Your token is saved.')).toBeVisible();
  await expect(ben.getByText(`ends in ${GITHUB_TOKENS.editor.slice(-4)}`)).toBeVisible();
  expect(await noSidewaysScroll(ben)).toBe(true);

  await ben.getByRole('button', { name: 'Remove token' }).click();
  await ben.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(ben.getByText('Add one')).toBeVisible();

  // The page as it is fetched anew, and the server's own log.
  await page.reload();
  await ben.reload();
  const log = readFileSync(join(process.env.PLAINWRITE_E2E_DIR ?? '', 'app.log'), 'utf8');
  expect(log).toContain('[plainwrite]');
  const everything = [await toOwner(), await toEditor(), log].join('\n');
  expect(everything).toContain('asha/field-notes');
  for (const secret of [...Object.values(GITHUB_TOKENS), 'ghp_e2e_wrong_token']) {
    for (const form of formsOf(secret)) {
      // A failure names the form found, and does not print all that was searched.
      expect(everything.includes(form), form).toBe(false);
    }
  }
  expect(await violations()).toEqual([]);
  await other.close();
});
