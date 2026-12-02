import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newMemory } from '../provider/github/client';
import { githubProvider } from '../provider/github/index';
import { loadConfig, type Config } from '../config';
import { createAuth } from '../auth/server';
import { migrateAuthStore } from '../auth/migrate';
import { openAuthStore } from '../auth/store';
import type { Database as AuthStore } from '@sovereignfs/auth/database';
import type { Database } from '../db/client';
import { runMigrations } from '../db/migrate';
import { freshDatabase, testTarget } from '../db/test-support';
import { listDrafts } from '../drafts/store';
import { listNotices } from '../notices/store';
import { listPublishes } from '../publish/status';
import { previewPublish } from '../publish/service';
import { viewConflict } from '../publish/conflicts';
import { listProjects } from '../projects/projects';
import { FakeGitHub } from '../testing/github/server';
import type { TokenDeps } from '../tokens/service';
import {
  counts,
  PROJECTS,
  removeSeed,
  runSeed,
  seedRefusal,
  type SeedContext,
  SEED_PASSWORD,
  SEED_PEOPLE,
  signInValue,
} from './seed';

/**
 * The seed (task 10.1) is what a developer walks: it is made through the app's own paths, so this runs it on an empty database and the fake GitHub,
 * and looks for what it promises to leave: accounts that sign in with its password, a shared and an unshared project, drafts (one ready, one in
 * conflict, one deleting), and publishes with each state a build can be in. Run again it changes nothing, and `--remove` takes its own away.
 */
const { leg } = testTarget();

describe(`the seed (${leg})`, () => {
  let app: Database;
  let authStore: AuthStore;
  let github: FakeGitHub;
  let config: Config;
  let context: SeedContext;
  let closers: (() => Promise<void>)[] = [];

  beforeAll(async () => {
    const fresh = await freshDatabase();
    app = fresh.database;
    await runMigrations(app);
    authStore = await openAuthStore(fresh.config, app);
    await migrateAuthStore(authStore);
    closers = [() => authStore.close().catch(() => undefined), () => app.close()];
    github = await new FakeGitHub().start();
    closers.push(() => github.close());
    const env: Record<string, string> = {
      PLAINWRITE_URL: 'http://localhost:3008',
      PLAINWRITE_AUTH_SECRET: 'test-secret-'.padEnd(40, 'x'),
      PLAINWRITE_AUTH_LOCAL: 'true',
      PLAINWRITE_ENCRYPTION_KEY: 'e2e0'.repeat(16),
      PLAINWRITE_DB_DIALECT: 'sqlite',
      PLAINWRITE_SQLITE_URL: 'file:./seed-test.db',
    };
    const loaded = loadConfig(env);
    if (!loaded.ok) throw new Error(loaded.problems.join(' '));
    config = loaded.config;
    const deps: TokenDeps = {
      database: app,
      ring: config.keys,
      provider: (token, repository) =>
        githubProvider({ apiUrl: github.url, token, repository, memory: newMemory() }),
    };
    context = { app, authStore, config, deps, github, now: Date.UTC(2026, 10, 1, 9, 0, 0) };
  });
  afterAll(async () => {
    for (const close of closers.reverse()) await close();
  });

  it('makes the accounts, the two projects and their members, and says it made them', async () => {
    const report = await runSeed(context);
    expect(report.made).toBe(true);
    expect(Object.keys(report.accounts)).toEqual(SEED_PEOPLE.map((each) => each.key));
    const asha = await listProjects(app, report.accounts.asha.id);
    expect(asha.map((project) => [project.name, project.role, project.tokenShared])).toEqual([
      [PROJECTS.fieldNotes.name, 'owner', true],
    ]);
    expect(
      (await listProjects(app, report.accounts.ben.id))
        .map((project) => [project.name, project.role])
        .sort(),
    ).toEqual([
      [PROJECTS.agency.name, 'editor'],
      [PROJECTS.fieldNotes.name, 'editor'],
    ]);
    expect(
      (await listProjects(app, report.accounts.chen.id)).map((project) => project.role),
    ).toEqual(['contributor']);
    const dana = await listProjects(app, report.accounts.dana.id);
    expect(dana.map((project) => [project.name, project.tokenShared])).toEqual([
      [PROJECTS.agency.name, false],
    ]);
  });

  it('lets each account sign in by hand with the seed’s password', async () => {
    const auth = createAuth({
      config: config.signIn,
      database: authStore,
      holdsInvitation: () => Promise.resolve(false),
      onAccountCreated: () => Promise.resolve(),
    });
    for (const who of SEED_PEOPLE) {
      const signedIn = await auth.api.signInEmail({
        body: { email: who.email, password: await signInValue(authStore, who.email) },
      });
      expect(signedIn.user.email).toBe(who.email);
    }
    expect(SEED_PASSWORD.length).toBeGreaterThan(12);
  });

  it('leaves the drafts to look at: one ready, one in conflict, one that deletes a post', async () => {
    const report = await runSeed(context);
    const asha = report.accounts.asha;
    const notes = report.projects.fieldNotes;
    const drafts = await listDrafts(app, asha.id, notes);
    expect(drafts.some((draft) => draft.ready)).toBe(true);
    expect(drafts.some((draft) => draft.kind === 'delete')).toBe(true);
    const conflict = drafts.find((draft) => draft.path === 'content/posts/first-post.md');
    expect(conflict).toBeDefined();
    const view = await viewConflict(context.deps, asha.id, notes, conflict?.id ?? '');
    expect(view.status).toBe('changed');
  });

  it('leaves publishes in each state a build can be in, and tells the one whose build failed', async () => {
    const report = await runSeed(context);
    const publishes = await listPublishes(app, report.accounts.asha.id, report.projects.fieldNotes);
    expect(publishes.map((each) => each.state).sort()).toEqual([
      'building',
      'failed',
      'live',
      'unreported',
    ]);
    const told = await listNotices(app, report.accounts.asha.id);
    expect(told.some((notice) => notice.kind === 'build-failed')).toBe(true);
  });

  it('is not shared where it says so: Ben is asked for a token of his own on Agency site', async () => {
    const report = await runSeed(context);
    const [draft] = await listDrafts(app, report.accounts.ben.id, report.projects.agency);
    const preview = await previewPublish(
      context.deps,
      { publishFiles: 100 },
      report.accounts.ben,
      report.projects.agency,
      { draftIds: [draft?.id ?? ''] },
    );
    expect(preview).toEqual({ status: 'needs-token', whose: 'own' });
  });

  it('changes nothing when it is run again', async () => {
    const before = await counts(app);
    const again = await runSeed(context);
    expect(again.made).toBe(false);
    expect(await counts(app)).toEqual(before);
  });

  it('refuses a production server and a database that is not on this machine, from wherever it is called', async () => {
    expect(seedRefusal(config)).toBeUndefined();
    // A database elsewhere is refused by its own address, whatever NODE_ENV says, and the seed refuses to run on it at all.
    const away: Config = {
      ...config,
      database: {
        ...config.database,
        database: {
          dialect: 'postgres',
          url: 'postgres://db.example.org:5432/plainwrite',
          poolMax: 2,
        },
      },
    };
    expect(seedRefusal(away)).toContain('not on this machine');
    expect(seedRefusal(config, { NODE_ENV: 'production' })).toContain('production');
    await expect(runSeed({ ...context, config: away })).rejects.toThrow('not on this machine');
    const env = process.env as Record<string, string | undefined>;
    const was = env.NODE_ENV;
    env.NODE_ENV = 'production';
    try {
      expect(seedRefusal(config)).toContain('production');
      await expect(removeSeed(context)).rejects.toThrow('production');
    } finally {
      if (was === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = was;
    }
  });

  it('takes away only its own accounts, and what only they had', async () => {
    const removed = await removeSeed(context);
    expect(removed).toBe(SEED_PEOPLE.length);
    const after = await counts(app);
    expect(after.project).toBe(0);
    expect(after.draft).toBe(0);
    expect(after.github_token).toBe(0);
  });
});
