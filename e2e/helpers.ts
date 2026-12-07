import { type BrowserContext, expect, type Page, test as base } from '@playwright/test';
import { GITHUB_TOKENS } from './github-tokens.ts';

/** What the browser tests share. */

/**
 * An address of a browser's own, as the proxy in front of an instance would report it: the sign-in's rate limits count by address, and every
 * test here signs up.
 */
export function addressHeaders(): Record<string, string> {
  const part = () => Math.floor(Math.random() * 250);
  return { 'x-forwarded-for': `10.${part()}.${part()}.${1 + part()}` };
}

/** `test`, with each test's browser at an address of its own. A context a test makes itself is given one by `addressHeaders`. */
export const test = base.extend<{ ownAddress: null }>({
  ownAddress: [
    async ({ context }, use) => {
      await context.setExtraHTTPHeaders(addressHeaders());
      await use(null);
    },
    { auto: true },
  ],
});
export const PASSWORD = 'correct horse battery';

let counter = 0;
/** An address no other test has used: the instance is shared, and an account is made once. */
export const newEmail = (label = 'person'): string =>
  `${label}-${process.pid}-${Date.now()}-${++counter}@example.com`;

/** Collects what the browser refuses under the page's policy, from the first page the context opens. */
export async function recordViolations(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __violations: string[] }).__violations = seen;
    document.addEventListener('securitypolicyviolation', (event) => {
      seen.push(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  });
  return () =>
    page.evaluate(() => (window as unknown as { __violations?: string[] }).__violations ?? []);
}

/**
 * Fills the sign-up form on the open page. The page is rendered by the server and then hydrated, and React sets a controlled field back to
 * its state when it hydrates, so the fields are filled until they hold what was typed.
 */
export async function fillSignUp(
  page: Page,
  { name, email, password }: { name: string; email: string; password: string },
): Promise<void> {
  const fields = [
    [page.getByLabel('Name'), name],
    [page.getByLabel('Email'), email],
    [page.getByLabel('Password', { exact: true }), password],
    [page.getByLabel('Confirm password'), password],
  ] as const;
  await expect(async () => {
    for (const [field, value] of fields) await field.fill(value);
    for (const [field, value] of fields) await expect(field).toHaveValue(value, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

/**
 * That the page is the home of the person named: the _Projects_ heading, and their name at the top of the avatar's menu, which is where the
 * frame says who is signed in. The menu is closed again before it returns.
 */
export async function atHomeAs(page: Page, name: string): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeHidden();
}

/**
 * Makes a project from the home: its name, a repository on the fake GitHub and a token for it, in the new project's dialog, or on its page
 * where the click came before the home had its script (the same form), and waits on the project's page. Its token is shared, as the
 * dialog's box is ticked, unless `shared` is false.
 */
export async function makeProject(
  page: Page,
  {
    name,
    repository = 'asha/field-notes',
    token = GITHUB_TOKENS.owner,
    shared = true,
  }: { name: string; repository?: string; token?: string; shared?: boolean },
): Promise<void> {
  await page.getByRole('main').getByRole('link', { name: 'New project' }).click();
  const fields = [
    [page.getByLabel('Name', { exact: true }), name],
    [page.getByLabel('Repository'), repository],
    [page.getByLabel('GitHub token'), token],
  ] as const;
  const sharing = page.getByLabel('Let editors publish with this token');
  // React sets a box back to its state when the page hydrates, so each is filled until it holds what was typed.
  await expect(async () => {
    for (const [field, value] of fields) await field.fill(value);
    await sharing.setChecked(shared);
    for (const [field, value] of fields) await expect(field).toHaveValue(value, { timeout: 1_000 });
    await expect(sharing).toBeChecked({ checked: shared, timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Make project' }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

/** Chooses an entry of the avatar's menu, at the right of the frame's header: Account, Security or Sign out. */
export async function fromMenu(
  page: Page,
  item: 'Account' | 'Security' | 'Sign out',
): Promise<void> {
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

/** The address of the project the page is in: `/projects/<id>`, whichever of its pages it is on. */
export function projectAddress(page: Page): string {
  const address = /^\/projects\/[^/]+/.exec(new URL(page.url()).pathname)?.[0];
  if (address === undefined) throw new Error(`Not on a project's page: ${page.url()}`);
  return address;
}

/**
 * Goes to one of the project's places by its address, as its sidebar would, which a phone keeps in a drawer. A page fetches the pages its
 * links lead to as it loads, and leaving it before they are answered cuts them off: an answer cut off is one a test that reads every answer
 * (`e2e/tokens.spec.ts`) would wait on for ever, so the page is left once it has settled.
 */
export async function toProjectPlace(page: Page, place: 'settings' | 'token'): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.goto(`${projectAddress(page)}/${place}`);
}

/**
 * That the person on a project's page has the role named, by what they may reach of it, the project's page saying no role: the settings for
 * its owner, a token of their own for an editor or the owner, neither for a contributor. The page stays where it is.
 */
export async function expectRole(
  page: Page,
  role: 'Owner' | 'Editor' | 'Contributor',
): Promise<void> {
  const project = projectAddress(page);
  const reach = async (place: string) => (await page.request.get(`${project}/${place}`)).status();
  const expected = { Owner: [200, 200], Editor: [404, 200], Contributor: [404, 404] }[role];
  expect([await reach('settings'), await reach('token')]).toEqual(expected);
}

/** How long an answer's body is waited for. A request the browser gave up on, such as a prefetch cut off by a redirect, may never give one. */
const BODY_WAIT_MS = 10_000;

/** Everything the app sent this browser: each answer's headers and body, the answers to actions among them. */
export function answersTo(context: BrowserContext): () => Promise<string> {
  const answers: Promise<string>[] = [];
  context.on('response', (response) => {
    const unread = new Promise<Buffer>((resolve) => {
      setTimeout(() => resolve(Buffer.from('')), BODY_WAIT_MS).unref();
    });
    answers.push(
      (async () => {
        const headers = JSON.stringify(await response.allHeaders().catch(() => ({})));
        const body = await Promise.race([response.body().catch(() => Buffer.from('')), unread]);
        return `${response.url()}\n${headers}\n${body.toString('utf8')}`;
      })(),
    );
  });
  return async () => (await Promise.all(answers)).join('\n');
}

/** A token as it might be found written: as it is, and in the encodings a careless answer or log would use. */
export const formsOf = (token: string): string[] =>
  (['utf8', 'base64', 'base64url', 'hex'] as const).map((form) =>
    Buffer.from(token).toString(form),
  );
