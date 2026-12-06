import { expect, type Page, test as base } from '@playwright/test';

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

/** Chooses an entry of the avatar's menu, at the right of the frame's header: Account, Security or Sign out. */
export async function fromMenu(
  page: Page,
  item: 'Account' | 'Security' | 'Sign out',
): Promise<void> {
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('menuitem', { name: item }).click();
}
