import {
  expect as strict,
  type APIRequestContext,
  type Browser,
  type Locator,
  type Page,
} from '@playwright/test';
import { GITHUB_TOKENS } from './github-tokens.ts';
import {
  addressHeaders,
  answersTo,
  fillSignUp,
  formsOf,
  makeProject,
  newEmail,
  PASSWORD,
  recordViolations,
  test,
} from './helpers.ts';
import { PORTS } from './ports.ts';

/**
 * Journeys 2 to 5 of DESIGN.md §3, written in a browser against the fake GitHub: a person writes a post with a photo and publishes it as one
 * commit; a contributor writes and an editor publishes it, the commit naming the one as its author and `plainwrite_bot` as its committer; a
 * change made elsewhere is settled; and a project that is not shared asks an editor for a token of their own. Besides them, an editor
 * invited to a shared project publishes with the owner's token, replaced since the project was made, and is never shown it.
 */
// A publish is several requests to the fake, and a slower engine takes more of a few seconds over it than the default allows.
const expect = strict.configure({ timeout: 20_000 });

const GITHUB = `http://127.0.0.1:${PORTS.github}`;

/** A one-pixel PNG. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function fill(field: Locator, value: string) {
  await expect(async () => {
    await field.fill(value);
    await expect(field).toHaveValue(value, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

/** A repository of this attempt's own on the fake GitHub, made from the template of a site with a committed model. */
async function writerSite(request: APIRequestContext) {
  const name = `writer-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const made = await request.post(`${GITHUB}/__fake/repositories`, {
    data: { template: 'writer', name },
  });
  expect(made.status()).toBe(201);
  return `asha/${name}`;
}

/** What the branch holds now, read from the fake as GitHub's own API gives it: its head commit, who made it, and its files. */
async function head(request: APIRequestContext, repository: string) {
  const headers = { authorization: `Bearer ${GITHUB_TOKENS.owner}` };
  const ref = (await (
    await request.get(`${GITHUB}/repos/${repository}/git/ref/heads/main`, { headers })
  ).json()) as {
    object: { sha: string };
  };
  const commit = (await (
    await request.get(`${GITHUB}/repos/${repository}/git/commits/${ref.object.sha}`, { headers })
  ).json()) as {
    message: string;
    author: { name: string };
    committer: { name: string };
    parents: { sha: string }[];
    tree: { sha: string };
  };
  const tree = (await (
    await request.get(`${GITHUB}/repos/${repository}/git/trees/${commit.tree.sha}?recursive=1`, {
      headers,
    })
  ).json()) as { tree: { path: string; sha: string; type: string }[] };
  const files = new Map(
    tree.tree.filter((entry) => entry.type === 'blob').map((entry) => [entry.path, entry.sha]),
  );
  const text = async (path: string) => {
    const sha = files.get(path);
    if (!sha) return undefined;
    const blob = (await (
      await request.get(`${GITHUB}/repos/${repository}/git/blobs/${sha}`, { headers })
    ).json()) as {
      content: string;
    };
    return Buffer.from(blob.content, 'base64').toString('utf8');
  };
  return { sha: ref.object.sha, ...commit, files, text };
}

/** A new owner with a project connected to the repository, its token shared unless `shared` is false, on its page. */
async function ownerWithProject(page: Page, repository: string, shared = true) {
  await page.goto('/sign-up');
  await fillSignUp(page, { name: 'Asha', email: newEmail('asha'), password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
  await makeProject(page, { name: 'Field notes', repository, shared });
  const project = new URL(page.url()).pathname;
  await expect(page.getByRole('main').getByRole('heading', { name: 'Entries' })).toBeVisible();
  return project;
}

/** Someone else's browser, at an address of its own. */
async function someoneElse(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({ extraHTTPHeaders: addressHeaders(), baseURL });
  return { context, page: await context.newPage() };
}

/** Invites by email in the owner's settings and returns the link, with the role chosen. */
async function invite(page: Page, project: string, email: string, role: 'editor' | 'contributor') {
  await page.goto(`${project}/settings`);
  await fill(page.getByLabel('Email address'), email);
  const choice = page.getByRole('combobox', { name: 'Role', exact: true });
  await expect(async () => {
    await choice.selectOption(role);
    await expect(choice).toHaveValue(role, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Invite' }).click();
  return page.getByLabel('Invitation link').inputValue();
}

/** The invited person makes an account by the link and accepts. */
async function join(page: Page, link: string, name: string, email: string) {
  await page.goto(link);
  await page.getByRole('link', { name: 'Create an account' }).click();
  await fillSignUp(page, { name, email, password: PASSWORD });
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('button', { name: 'Accept the invitation' }).click();
  await expect(page.getByRole('heading', { name: 'Field notes' })).toBeVisible();
}

/** Opens a collection's entry as a draft, from the collection's page. */
async function editEntry(page: Page, project: string, title: string) {
  await page.goto(`${project}/collections/posts`);
  const row = page.getByRole('row').filter({ hasText: title });
  await row.getByRole('button', { name: 'Edit' }).click();
  await expect(page).toHaveURL(/\/drafts\/[^/]+$/);
  await expect(page.locator('.entry-status')).toContainText('Saved');
}

/** Types into the body, in its Markdown view. */
async function typeBody(page: Page, text: string) {
  await page.getByRole('radio', { name: 'Markdown' }).click({ timeout: 30_000 });
  await fill(page.getByRole('textbox', { name: /^Body of Posts/ }), text);
}

const saved = (page: Page) =>
  expect(page.locator('.entry-status')).toContainText('Saved', { timeout: 20_000 });

test('journey 2: a person writes a post with a photo and publishes it as one commit', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const violations = await recordViolations(page);
  const repository = await writerSite(request);
  const project = await ownerWithProject(page, repository);
  const before = await head(request, repository);

  // Each of the table's rows links to its collection.
  await page.getByRole('main').getByRole('link', { name: 'Posts', exact: true }).first().click();
  await page.getByRole('main').getByRole('button', { name: 'New entry' }).click();
  await expect(page).toHaveURL(/\/drafts\/[^/]+$/);
  // A new entry is called so until it has a title, and then the page's heading is its title, as it is typed.
  await expect(page.getByRole('heading', { name: 'New entry', level: 1 })).toBeVisible();
  await fill(page.getByLabel('Title'), 'Two Photos');
  await expect(page.getByRole('heading', { name: 'Two Photos', level: 1 })).toBeVisible();
  // What is done less often is under More: a new entry has no file yet to rename or delete.
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('menuitem', { name: 'Discard draft' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Rename file…' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem', { name: 'Discard draft' })).toBeHidden();
  await typeBody(page, 'Here is a photo.\n');

  // A photo goes into the project's library, and from there into the post.
  await page.locator('.entry-library summary').click();
  await page
    .locator('.entry-library')
    .getByLabel('Add an image')
    .setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PIXEL });
  await page.locator('.entry-library').getByRole('button', { name: 'Add to the library' }).click();
  await expect(page.getByText('Added src/assets/photo.png.')).toBeVisible();
  await page
    .locator('.entry-library')
    .getByRole('button', { name: /^Add photo\.png/ })
    .click();
  await expect(page.getByRole('textbox', { name: /^Body of Posts/ })).toHaveValue(
    /!\[photo\]\(\.\.\/\.\.\/src\/assets\/photo\.png\)/,
  );
  // The rich view loads and draws the photo from the project's own route, and the browser refuses nothing under the page's policy.
  await page.getByRole('radio', { name: 'Rich' }).click();
  await expect(page.locator('[contenteditable="true"]').first()).toBeVisible();
  await expect(page.locator('img[src*="/media/"]').first()).toBeVisible();
  await saved(page);
  // Nothing sideways to scroll, at any width.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);

  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(
    page.getByText('2 files will be committed to the project’s branch as one commit.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Publish now' }).click();
  await expect(page.getByText('Published as one commit.')).toBeVisible();

  const after = await head(request, repository);
  expect(after.parents.map((parent) => parent.sha)).toEqual([before.sha]);
  expect(after.message).toBe('Publish: Two Photos');
  expect(after.author.name).toBe('Asha');
  expect(after.committer.name).toBe('plainwrite_bot');
  const added = [...after.files.keys()].filter((path) => !before.files.has(path)).sort();
  expect(added).toEqual(['content/posts/two-photos.md', 'src/assets/photo.png']);
  expect(await after.text('content/posts/two-photos.md')).toBe(
    '---\ntitle: Two Photos\n---\nHere is a photo.\n\n![photo](../../src/assets/photo.png)\n',
  );

  await page.goto(`${project}/history`);
  await expect(page.getByText('Publish: Two Photos')).toBeVisible();
  await page.goto(`${project}/drafts`);
  await expect(page.getByText('There are no drafts.')).toBeVisible();
  expect(await violations()).toEqual([]);
});

test('journey 3: a contributor writes, an editor publishes it, and the commit says who wrote it', async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  test.setTimeout(150_000);
  const repository = await writerSite(request);
  // The owner shared their token as they made the project, so that nobody else needs one.
  const project = await ownerWithProject(page, repository);

  const email = newEmail('ben');
  const link = await invite(page, project, email, 'contributor');
  const ben = await someoneElse(browser, baseURL);
  await join(ben.page, link, 'Ben', email);

  // Ben edits a post: he can save a draft and mark it ready, and has no Publish.
  await editEntry(ben.page, project, 'First post');
  await fill(ben.page.getByLabel('Title'), 'First post, revised');
  await saved(ben.page);
  await expect(ben.page.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0);
  await ben.page.getByRole('button', { name: 'Mark ready' }).click();
  await expect(ben.page.getByText('Marked ready: the project’s editors are told.')).toBeVisible();
  // He can neither upload nor reach the owner's pages.
  await expect(ben.page.locator('.entry-library').getByLabel('Add an image')).toHaveCount(0);
  expect((await ben.page.goto(`${project}/settings`))?.status()).toBe(404);

  // Asha finds the draft marked ready, reads it, and publishes it.
  await page.goto(`${project}/drafts`);
  await expect(page.getByRole('main').getByText('Ready', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'First post, revised' }).click();
  await expect(page.getByLabel('Title')).toHaveValue('First post, revised');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('button', { name: 'Publish now' }).click();
  await expect(page.getByText('Published as one commit.')).toBeVisible();

  const after = await head(request, repository);
  expect(after.author.name).toBe('Ben');
  expect(after.committer.name).toBe('plainwrite_bot');
  expect(await after.text('content/posts/first-post.md')).toContain('title: First post, revised');
  await ben.context.close();
});

test('an owner replaces their token, and an editor they invite publishes with it, needing none of their own and never shown it', async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  test.setTimeout(150_000);
  const repository = await writerSite(request);
  const project = await ownerWithProject(page, repository);

  // The owner replaces the token they made the project with; it stays shared.
  await page.goto(`${project}/settings`);
  await fill(page.getByLabel('GitHub token'), GITHUB_TOKENS.ownerRenewed);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(`Connected to ${repository}.`)).toBeVisible();
  await expect(page.getByText(`ends in ${GITHUB_TOKENS.ownerRenewed.slice(-4)}`)).toBeVisible();
  await expect(page.getByLabel('GitHub token')).toHaveValue('');
  await expect(page.getByLabel('Share my token')).toBeChecked();

  const email = newEmail('ben');
  const link = await invite(page, project, email, 'editor');
  const ben = await someoneElse(browser, baseURL);
  const toBen = answersTo(ben.context);
  await join(ben.page, link, 'Ben', email);

  // Ben has no token, and publishes.
  await editEntry(ben.page, project, 'First post');
  await fill(ben.page.getByLabel('Title'), 'First post, by Ben');
  await saved(ben.page);
  await ben.page.getByRole('button', { name: 'Publish', exact: true }).click();
  await ben.page.getByRole('button', { name: 'Publish now' }).click();
  await expect(ben.page.getByText('Published as one commit.')).toBeVisible();
  const after = await head(request, repository);
  expect(after.author.name).toBe('Ben');
  expect(after.committer.name).toBe('plainwrite_bot');
  expect(await after.text('content/posts/first-post.md')).toContain('title: First post, by Ben');

  // His token's page says he needs none, and nothing he was sent holds the owner's token or its end.
  await ben.page.goto(`${project}/token`);
  await expect(ben.page.getByText('The owner shares their token')).toBeVisible();
  await expect(ben.page.getByText('Add one')).toBeVisible();
  const seen = await toBen();
  for (const secret of [GITHUB_TOKENS.owner, GITHUB_TOKENS.ownerRenewed]) {
    for (const form of formsOf(secret)) expect(seen.includes(form), form).toBe(false);
  }
  expect(seen).not.toContain(`ends in ${GITHUB_TOKENS.ownerRenewed.slice(-4)}`);
  await ben.context.close();
});

test('journey 4: a change made elsewhere is settled, and nothing is written over it', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const repository = await writerSite(request);
  const project = await ownerWithProject(page, repository);

  await editEntry(page, project, 'First post');
  await fill(page.getByLabel('Title'), 'First post, mine');
  await saved(page);

  // Meanwhile someone fixes the description on GitHub.
  const pushed = await request.post(`${GITHUB}/__fake/commit`, {
    data: {
      repository,
      changes: {
        'content/posts/first-post.md':
          '---\ntitle: First post\ndate: 2026-01-05\ntags: [news]\ndescription: Fixed on GitHub.\n---\n\nThe first post of the sample site.\n',
      },
    },
  });
  expect(pushed.status()).toBe(201);
  const moved = await head(request, repository);

  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('A file changed since a draft began')).toBeVisible();
  await expect(
    page.getByText('Nothing was written, and nothing is written until each is settled.'),
  ).toBeVisible();
  expect((await head(request, repository)).sha).toBe(moved.sha);
  await page.getByRole('link', { name: 'Settle it' }).click();

  await expect(page.getByRole('heading', { name: 'This file changed elsewhere' })).toBeVisible();
  // Each side changed a different field, so each is taken: nothing is left to choose.
  await page.getByRole('button', { name: 'Settle and go back to the draft' }).click();
  await expect(page).toHaveURL(/\/drafts\/[^/]+$/);
  await expect(page.getByLabel('Title')).toHaveValue('First post, mine');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('button', { name: 'Publish now' }).click();
  await expect(page.getByText('Published as one commit.')).toBeVisible();

  const text = (await head(request, repository)).text('content/posts/first-post.md');
  const file = (await text) ?? '';
  expect(file).toContain('title: First post, mine');
  expect(file).toContain('description: Fixed on GitHub.');
});

test('journey 5: a project that is not shared asks an editor for a token of their own, which pushes their commit', async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  test.setTimeout(150_000);
  const repository = await writerSite(request);
  const project = await ownerWithProject(page, repository, false);
  const email = newEmail('ben');
  const link = await invite(page, project, email, 'editor');
  const ben = await someoneElse(browser, baseURL);
  await join(ben.page, link, 'Ben', email);

  await editEntry(ben.page, project, 'First post');
  await fill(ben.page.getByLabel('Title'), 'First post, by Ben');
  await saved(ben.page);
  await ben.page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(ben.page.getByText('This project’s token is not shared with you.')).toBeVisible();
  await ben.page.getByRole('dialog').getByRole('link', { name: 'Your GitHub token' }).click();
  await fill(ben.page.getByLabel('GitHub token'), GITHUB_TOKENS.editor);
  await ben.page.getByRole('button', { name: 'Save token' }).click();
  await expect(ben.page.getByText('Your token is saved.')).toBeVisible();

  await ben.page.goto(`${project}/drafts`);
  await ben.page.getByRole('link', { name: 'First post, by Ben' }).click();
  await ben.page.getByRole('button', { name: 'Publish', exact: true }).click();
  await ben.page.getByRole('button', { name: 'Publish now' }).click();
  await expect(ben.page.getByText('Published as one commit.')).toBeVisible();
  const after = await head(request, repository);
  expect(after.author.name).toBe('Ben');
  expect(after.committer.name).toBe('plainwrite_bot');
  await ben.context.close();
});
