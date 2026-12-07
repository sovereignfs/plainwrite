import {
  expect,
  type APIRequestContext,
  type Browser,
  type Locator,
  type Page,
} from '@playwright/test';
import {
  addressHeaders,
  expectRole,
  toProjectPlace,
  atHomeAs,
  fillSignUp,
  makeProject,
  newEmail,
  PASSWORD,
  recordViolations,
  test,
} from './helpers.ts';
import { PORTS } from './ports.ts';

/** Inviting someone to a project, and joining by the link: by hand on an instance without mail, and by the message on one with it. */

/** Fills a box until it holds what was typed: React sets it back to its state when the page hydrates. */
async function fill(field: Locator, value: string) {
  await expect(async () => {
    await field.fill(value);
    await expect(field).toHaveValue(value, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

async function createAccount(page: Page, name: string, email: string) {
  await fillSignUp(page, { name, email, password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
}

/** The latest link mailed to an address, once the `count`th message has arrived. */
async function mailedLink(request: APIRequestContext, address: string, count: number) {
  let link = '';
  await expect(async () => {
    const response = await request.get(
      `http://127.0.0.1:${PORTS.inbox}/messages?to=${encodeURIComponent(address)}`,
    );
    const messages = (await response.json()) as { text: string }[];
    expect(messages).toHaveLength(count);
    link = /https?:\/\/\S+/.exec(messages[count - 1]?.text ?? '')?.[0] ?? '';
    expect(link).not.toBe('');
  }).toPass({ timeout: 15_000 });
  return link;
}

async function newProject(page: Page, name: string) {
  await makeProject(page, { name });
  await toProjectPlace(page, 'settings');
}

async function someoneElse(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({ extraHTTPHeaders: addressHeaders(), baseURL });
  return { context, page: await context.newPage() };
}

test('an owner invites someone, who makes an account and joins by the link', async ({
  page,
  browser,
  baseURL,
}) => {
  const violations = await recordViolations(page);
  await page.goto('/sign-up');
  await createAccount(page, 'Asha', newEmail('asha'));
  await atHomeAs(page, 'Asha');
  await newProject(page, 'Secret site');

  const email = newEmail('ben');
  await fill(page.getByLabel('Email address'), email);
  await page.getByRole('button', { name: 'Invite' }).click();
  await expect(page.getByText(`Send ${email} this link.`)).toBeVisible();
  const link = await page.getByLabel('Invitation link').inputValue();
  expect(link).toMatch(new RegExp(`^${baseURL}/invite/[A-Za-z0-9_-]{43}$`));
  await expect(
    page.getByRole('button', { name: `Revoke the invitation to ${email}` }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);

  const ben = await someoneElse(browser, baseURL);
  await ben.page.goto(link);
  await expect(ben.page.getByRole('heading', { name: 'Asha invited you' })).toBeVisible();
  // Who invited, and nothing of the project.
  await expect(ben.page.getByText('Secret site')).toHaveCount(0);
  await ben.page.getByRole('link', { name: 'Create an account' }).click();
  await createAccount(ben.page, 'Ben', email);
  // The link survived the round trip.
  await ben.page.getByRole('button', { name: 'Accept the invitation' }).click();
  await expect(ben.page.getByRole('heading', { name: 'Secret site' })).toBeVisible();
  await expectRole(ben.page, 'Contributor');
  await expect(ben.page.getByRole('link', { name: 'Settings' })).toHaveCount(0);

  // Used: the one page there is for a link that does not work.
  await ben.page.goto(link);
  await expect(ben.page.getByRole('heading', { name: 'This link does not work' })).toBeVisible();

  // The owner finds the member, and makes them an editor.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Waiting invitations' })).toHaveCount(0);
  const role = page.getByRole('combobox', { name: 'Role of Ben' });
  await expect(async () => {
    await role.selectOption('editor');
    await expect(role).toHaveValue('editor', { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  // Ben's own _Save_: the project is connected, so its repository's form has one too.
  await page
    .getByRole('listitem')
    .filter({ hasText: 'Ben' })
    .getByRole('button', { name: 'Save' })
    .click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await ben.page.goto('/');
  // Beneath the tile's divider is what the site is built with, as core's launcher says what kind of app: this one's branch has no
  // plainwrite.json, so nothing yet. The role is the project's page's to say.
  const tile = ben.page.getByRole('main').getByRole('link', { name: /Secret site/ });
  await expect(tile).toContainText('not set up');
  await tile.click();
  await expect(ben.page.getByRole('heading', { name: 'Secret site', level: 1 })).toBeVisible();
  await expectRole(ben.page, 'Editor');
  await ben.context.close();

  // A link taken back does not work.
  await fill(page.getByLabel('Email address'), newEmail('chen'));
  await page.getByRole('button', { name: 'Invite' }).click();
  await expect(page.getByRole('heading', { name: 'Waiting invitations' })).toBeVisible();
  const second = await page.getByLabel('Invitation link').inputValue();
  await page.getByRole('button', { name: /^Revoke the invitation to chen/ }).click();
  await expect(page.getByRole('heading', { name: 'Waiting invitations' })).toHaveCount(0);
  const chen = await someoneElse(browser, baseURL);
  await chen.page.goto(second);
  await expect(chen.page.getByRole('heading', { name: 'This link does not work' })).toBeVisible();
  await chen.context.close();
  expect(await violations()).toEqual([]);
});

test('a project has its owner, an editor and a contributor, and nobody else reaches it', async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto('/sign-up');
  await createAccount(page, 'Asha', newEmail('asha'));
  await atHomeAs(page, 'Asha');
  await newProject(page, 'Field notes');
  const project = new URL(page.url()).pathname.replace(/\/settings$/, '');

  for (const [name, role] of [
    ['Ben', 'Editor'],
    ['Chen', 'Contributor'],
  ] as const) {
    const email = newEmail(name.toLowerCase());
    await fill(page.getByLabel('Email address'), email);
    const select = page.getByRole('combobox', { name: 'Role', exact: true });
    await expect(async () => {
      await select.selectOption({ label: role });
      await expect(select).toHaveValue(role.toLowerCase(), { timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Invite' }).click();
    await expect(page.getByText(`Send ${email} this link.`)).toBeVisible();
    const link = await page.getByLabel('Invitation link').inputValue();

    const member = await someoneElse(browser, baseURL);
    await member.page.goto(link);
    await member.page.getByRole('link', { name: 'Create an account' }).click();
    await createAccount(member.page, name, email);
    await member.page.getByRole('button', { name: 'Accept the invitation' }).click();
    await expect(member.page.getByRole('heading', { name: 'Field notes', level: 1 })).toBeVisible();
    await expectRole(member.page, role);
    // A member is not the owner: the settings are not there for them.
    expect((await member.page.goto(`${project}/settings`))?.status()).toBe(404);
    await member.context.close();
  }

  await page.reload();
  const members = page.getByRole('main').getByRole('listitem');
  await expect(members).toHaveCount(3);
  await expect(page.getByRole('combobox', { name: 'Role of Ben' })).toHaveValue('editor');
  await expect(page.getByRole('combobox', { name: 'Role of Chen' })).toHaveValue('contributor');

  const stranger = await someoneElse(browser, baseURL);
  await stranger.page.goto('/sign-up');
  await createAccount(stranger.page, 'Dana', newEmail('dana'));
  await expect(stranger.page.getByText('No projects yet')).toBeVisible();
  for (const path of [project, `${project}/settings`]) {
    expect((await stranger.page.goto(path))?.status(), path).toBe(404);
    await expect(stranger.page.getByText('Field notes')).toHaveCount(0);
  }
  await stranger.context.close();
});

test.describe('with mail', () => {
  const baseURL = `http://localhost:${PORTS.mailApp}`;
  test.use({ baseURL });

  test('an invitation is mailed, and survives confirming the new address', async ({
    page,
    browser,
    request,
  }) => {
    const owner = newEmail('owner');
    await page.goto('/sign-up');
    await createAccount(page, 'Asha', owner);
    await expect(page.getByText(`We have sent a link to ${owner}`)).toBeVisible();
    await page.goto(await mailedLink(request, owner, 1));
    await atHomeAs(page, 'Asha');
    await newProject(page, 'Field notes');

    const email = newEmail('invited');
    await fill(page.getByLabel('Email address'), email);
    await page.getByRole('button', { name: 'Invite' }).click();
    await expect(page.getByText(`The link was sent to ${email}.`)).toBeVisible();
    const invitation = await mailedLink(request, email, 1);

    const ben = await someoneElse(browser, baseURL);
    await ben.page.goto(invitation);
    await ben.page.getByRole('link', { name: 'Create an account' }).click();
    await createAccount(ben.page, 'Ben', email);
    await expect(ben.page.getByText(`We have sent a link to ${email}`)).toBeVisible();
    await ben.page.goto(await mailedLink(request, email, 2));
    await ben.page.getByRole('button', { name: 'Accept the invitation' }).click();
    await expect(ben.page.getByRole('heading', { name: 'Field notes' })).toBeVisible();
    await ben.context.close();
  });
});
