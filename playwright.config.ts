import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { PORTS } from './e2e/ports.ts';
import { SETTING_NAMES } from './src/config/env.ts';

/**
 * Browser tests (`pnpm build && pnpm e2e`): the real app, built, in a real browser, with the fake GitHub beside it, so that nothing here
 * needs the network. They are where the things a unit test cannot show are shown: a page as a person sees it, a policy a browser enforces,
 * and a phone's width.
 *
 * Two instances of the app run. One is on the database the environment names (a leg of CI sets the variables an operator would set), and
 * with none on a SQLite file in a folder of its own, and has no mail. The other has a mail server, a fake one, and a SQLite file always,
 * since what it shows is the same on every database. Chromium and WebKit, Safari's engine, each at a desktop's and a phone's width; WebKit
 * here is a desktop build, which does not check touch.
 *
 * The secret below is for these throwaway instances only.
 */
// Playwright loads this file again in every worker: the first load makes the folder, and the others use it.
const folder = process.env.PLAINWRITE_E2E_DIR ?? mkdtempSync(join(tmpdir(), 'plainwrite-e2e-'));
process.env.PLAINWRITE_E2E_DIR = folder;

// Next reads `.env` and does not override what is already set, so a developer's own settings would reach this instance. Setting each name,
// even to nothing, keeps them out: an empty value is "not set" to the app. A database named in the environment is kept.
const given = process.env.PLAINWRITE_DB_DIALECT;
const blank = Object.fromEntries(
  SETTING_NAMES.flatMap((name) => [name, `${name}_FILE`])
    .filter((name) => !(given && /_(DB|SQLD|SQLITE|POSTGRES)_/.test(name)))
    .map((name) => [name, '']),
);
const database = given
  ? {}
  : {
      PLAINWRITE_DB_DIALECT: 'sqlite',
      PLAINWRITE_SQLITE_URL: `file:${join(folder, 'plainwrite.db')}`,
    };

/** What both instances are given, besides their address and database. */
const instance = {
  PLAINWRITE_AUTH_SECRET: 'e2e-only-secret-not-for-anything-real-0123456789',
  // 32 bytes in hex, for these throwaway instances only.
  PLAINWRITE_ENCRYPTION_KEY: 'e2e0'.repeat(16),
  PLAINWRITE_AUTH_LOCAL: 'true',
  PLAINWRITE_AUTH_SIGNUP: 'open',
  // The tests report each browser's address as a proxy in front of the instance would (e2e/helpers.ts).
  PLAINWRITE_AUTH_TRUSTED_PROXIES: '127.0.0.1,::1',
  // The fake GitHub started beside the app: nothing here reaches the network.
  PLAINWRITE_GITHUB_API_URL: `http://127.0.0.1:${PORTS.github}`,
};

mkdirSync(join(folder, 'mail'), { recursive: true });
const everySetting = Object.fromEntries(
  SETTING_NAMES.flatMap((name) => [name, `${name}_FILE`]).map((name) => [name, '']),
);

export default defineConfig({
  testDir: 'e2e',
  // One at a time: the instance shares one database, and the tests are quick.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${PORTS.app}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'chromium-phone', use: { ...devices['Pixel 7'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'webkit-phone', use: { ...devices['iPhone 15'] } },
  ],
  webServer: [
    {
      command: 'node e2e/fake-github-server.ts',
      url: `http://127.0.0.1:${PORTS.github}/__fake/health`,
      timeout: 30_000,
      reuseExistingServer: false,
    },
    {
      // What the server writes goes to a file too, which the tests of tokens read.
      command: `node scripts/serve-standalone.mjs ${PORTS.app} > "${join(folder, 'app.log')}" 2>&1`,
      url: `http://localhost:${PORTS.app}/api/health`,
      timeout: 90_000,
      reuseExistingServer: false,
      env: {
        ...blank,
        ...database,
        ...instance,
        PLAINWRITE_URL: `http://localhost:${PORTS.app}`,
      } as Record<string, string>,
    },
    {
      command: 'node e2e/fake-smtp-server.ts',
      url: `http://127.0.0.1:${PORTS.inbox}/messages`,
      timeout: 30_000,
      reuseExistingServer: false,
    },
    {
      command: `node scripts/serve-standalone.mjs ${PORTS.mailApp}`,
      url: `http://localhost:${PORTS.mailApp}/api/health`,
      timeout: 90_000,
      reuseExistingServer: false,
      env: {
        ...everySetting,
        ...instance,
        PLAINWRITE_URL: `http://localhost:${PORTS.mailApp}`,
        PLAINWRITE_DB_DIALECT: 'sqlite',
        PLAINWRITE_SQLITE_URL: `file:${join(folder, 'mail', 'plainwrite.db')}`,
        PLAINWRITE_SMTP_HOST: '127.0.0.1',
        PLAINWRITE_SMTP_PORT: String(PORTS.smtp),
        PLAINWRITE_SMTP_FROM: 'Plainwrite <plainwrite@example.com>',
      } as Record<string, string>,
    },
  ],
});
