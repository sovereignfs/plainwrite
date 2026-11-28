import { expect, type APIRequestContext } from '@playwright/test';
import { fillSignUp, newEmail, PASSWORD, recordViolations, test } from './helpers.ts';
import { PORTS } from './ports.ts';

/**
 * The instance with a mail server: an address is confirmed before the first sign-in, and a forgotten password is reset by the link that is
 * mailed. The instance without one is the other tests' (`smoke.spec.ts`).
 */
test.use({ baseURL: `http://localhost:${PORTS.mailApp}` });

/** The link in the `count`th message to an address, once it has arrived. */
async function linkMailedTo(
  request: APIRequestContext,
  address: string,
  count: number,
): Promise<string> {
  let link = '';
  await expect(async () => {
    const response = await request.get(
      `http://127.0.0.1:${PORTS.inbox}/messages?to=${encodeURIComponent(address)}`,
    );
    const messages = (await response.json()) as { text: string }[];
    expect(messages).toHaveLength(count);
    link = /https?:\/\/\S+/.exec(messages[count - 1]?.text ?? '')?.[0] ?? '';
    expect(link).toContain(`localhost:${PORTS.mailApp}`);
  }).toPass({ timeout: 15_000 });
  return link;
}

test('a person confirms their address, and resets a forgotten password by the link', async ({
  page,
  request,
}) => {
  const violations = await recordViolations(page);
  const email = newEmail('mail');
  const next = 'a new long password here';

  await page.goto('/sign-up');
  await fillSignUp(page, { name: 'Mo', email, password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(`We have sent a link to ${email}`)).toBeVisible();
  await page.goto(await linkMailedTo(request, email, 1));
  await expect(page.getByText('Signed in as Mo.')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page).toHaveURL(/\/forgot-password/);
  await expect(async () => {
    await page.getByLabel('Email address').fill(email);
    await expect(page.getByLabel('Email address')).toHaveValue(email, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Send reset link' }).click();
  const link = await linkMailedTo(request, email, 2);

  await page.goto(link);
  await expect(page).toHaveURL(/\/reset-password\?token=/);
  const fields = [
    page.getByLabel('New password', { exact: true }),
    page.getByLabel('Confirm new password'),
  ];
  await expect(async () => {
    for (const field of fields) await field.fill(next);
    for (const field of fields) await expect(field).toHaveValue(next, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Set new password' }).click();

  await expect(page.getByText('Your password has been changed.')).toBeVisible();
  await expect(async () => {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(next);
    await expect(page.getByLabel('Email')).toHaveValue(email, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Signed in as Mo.')).toBeVisible();

  // The link is good once.
  await page.goto(link);
  await expect(page.getByText('This link has expired or was already used.')).toBeVisible();
  expect(await violations()).toEqual([]);
});
