import { sql } from 'drizzle-orm';
import type { Database as AuthStore } from '@sovereignfs/auth/database';
import { signInDerivation } from '@sovereignfs/auth/client';
import { AppVault } from '@sovereignfs/sdk/vault';
import { createAuth } from '../auth/server';
import { processEnv, type Env } from '../config/env';
import type { Config } from '../config';
import type { Database } from '../db/client';
import type { DatabaseConfig } from '../db/config';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';
import { beginEdit, beginNew, planDeletion, saveEdits } from '../drafts/service';
import { markReady } from '../drafts/ready';
import { ensurePerson, type Person } from '../people/people';
import { acceptInvitation, createInvitation } from '../projects/invitations';
import { finishDeletions } from '../projects/lifecycle';
import { createProject, listProjects } from '../projects/projects';
import { publish } from '../publish/service';
import { readBuild } from '../publish/status';
import type { FakeGitHub } from '../testing/github/server';
import { DEMO_SITE } from '../testing/github/demo-site';
import { connect } from '../tokens/service';
import { setSharing } from '../tokens/sharing';
import type { TokenDeps } from '../tokens/service';

/**
 * **A realistic Plainwrite to develop against** (task 10.1): `pnpm seed`, with `pnpm dev:github` beside it, which is the fake GitHub and so needs no
 * network. Everything goes **through the app's own paths**: accounts through better-auth, projects and members as a person would make them, a
 * repository connected with a token, drafts begun, edited and published by the services the screens call. So what it makes is what the app would
 * have made, with the checks the app makes. What there is to look at, once seeded:
 *
 * - **Asha** owns **Field notes** (`asha/field-notes`), whose token is shared; **Ben** is its editor and **Chen** its contributor. It has a draft Chen
 *   marked ready, a draft of Ben's whose file changed on GitHub since (in conflict), a draft that deletes a post, and a history of publishes with
 *   each state its build can be in: live, building, failed and no build reported.
 * - **Dana** owns **Agency site** (`dana/agency-site`), which is **not shared**: Ben is an editor there with no token of his own, and is asked for one
 *   when he presses Publish.
 *
 * It is **idempotent** (a second run finds it done), **local only** (it refuses a database that is not on this machine and `NODE_ENV=production`, since
 * its accounts have a password that is written here), and **removes only its own** (`--remove`).
 */
export const SEED_PASSWORD = 'plainwrite-development-only';

export const SEED_PEOPLE = [
  { key: 'asha', name: 'Asha', email: 'asha@example.test' },
  { key: 'ben', name: 'Ben', email: 'ben@example.test' },
  { key: 'chen', name: 'Chen', email: 'chen@example.test' },
  { key: 'dana', name: 'Dana', email: 'dana@example.test' },
] as const;
type Key = (typeof SEED_PEOPLE)[number]['key'];

/** The tokens the fake GitHub (`scripts/dev-github.ts`) knows, in no shape GitHub issues. */
export const DEV_TOKENS = {
  asha: 'ghp_dev_asha_token',
  ben: 'github_pat_dev_ben_token',
  dana: 'ghp_dev_dana_token',
} as const;

export const PROJECTS = {
  fieldNotes: { name: 'Field notes', repository: 'asha/field-notes' },
  agency: { name: 'Agency site', repository: 'dana/agency-site' },
} as const;

/** What the fake GitHub needs to hold for the seed: its tokens and the two sites. */
export function plantGitHub(github: FakeGitHub): void {
  github.addToken(DEV_TOKENS.asha, {
    user: { login: 'asha', id: 101, name: 'Asha' },
    kind: 'classic',
    scopes: ['repo'],
  });
  github.addToken(DEV_TOKENS.dana, {
    user: { login: 'dana', id: 103, name: 'Dana' },
    kind: 'classic',
    scopes: ['repo'],
  });
  github.addToken(DEV_TOKENS.ben, {
    user: { login: 'ben', id: 102, name: 'Ben' },
    kind: 'fine_grained',
    permissions: { contents: 'write', statuses: 'read', deployments: 'read' },
  });
  for (const [owner, name, collaborators] of [
    ['asha', 'field-notes', ['ben']],
    ['dana', 'agency-site', ['ben']],
  ] as const) {
    if (!github.repository(`${owner}/${name}`)) {
      github.createRepository({ owner, name, collaborators, files: DEMO_SITE });
    }
  }
}

export interface SeedContext {
  readonly app: Database;
  /** The sign-in's store, as `@sovereignfs/auth` takes it, which makes the accounts. */
  readonly authStore: AuthStore;
  readonly config: Config;
  readonly deps: TokenDeps;
  readonly github: FakeGitHub;
  /** The moment the seed is made at: the same on every run, so that a second run changes nothing. */
  readonly now: number;
}

export interface Report {
  readonly accounts: Record<Key, Person>;
  readonly projects: { readonly fieldNotes: string; readonly agency: string };
  /** Whether this run made the seed, or found it made. */
  readonly made: boolean;
}

/**
 * Where the seed may be run (its reason, or nothing where it may). Its accounts have a password that is written in this file, so it is refused on a
 * production server and on a database that is not on this machine. Checked here rather than only in `pnpm seed`, so that nothing that reaches the seed
 * can step past it.
 */
export function seedRefusal(config: Config, env: Env = processEnv()): string | undefined {
  if (env.NODE_ENV === 'production') {
    return 'NODE_ENV is production, and the seed makes accounts with a password that is written in its source.';
  }
  if (!isLocalDatabase(config.database.database)) {
    return 'the database is not on this machine, and the seed makes accounts with a password that is written in its source.';
  }
  return undefined;
}

const isLocalHost = (host: string): boolean =>
  ['localhost', '127.0.0.1', '[::1]', '::1'].includes(host) || host.endsWith('.localhost');

const isLocalDatabase = (config: DatabaseConfig): boolean => {
  if (config.dialect === 'postgres') return isLocalHost(new URL(config.url).hostname);
  // A database file is on this machine by definition; sqld is a service, so its address is asked.
  if (config.form === 'file') return true;
  return (
    isLocalHost(new URL(config.url).hostname) && isLocalHost(new URL(config.adminUrl).hostname)
  );
};

const LIMITS = { projectsPerPerson: 20, projectMembers: 50 };
const DRAFTS = { bodyBytes: 1_000_000, projectDrafts: 1000 };
const PUBLISH = { publishFiles: 100 };

/** What the sign-in page sends for the seed's password: the value derived with this database's vault id, so that an account signs in by hand. */
export async function signInValue(authStore: AuthStore, email: string): Promise<string> {
  // The package's derivation is the page's, which lets the browser paint between its steps; a server has no frames, and goes on at once.
  const frames = globalThis as { requestAnimationFrame?: (run: () => void) => number };
  frames.requestAnimationFrame ??= (run) => setTimeout(run, 0) as unknown as number;
  const vaultId = await new AppVault(authStore).vaultId();
  const { signInValue: derive } = signInDerivation(() =>
    Promise.resolve(new Uint8Array(Buffer.from(vaultId, 'base64url'))),
  );
  return derive(SEED_PASSWORD, email.trim().toLowerCase());
}

async function accountOf(context: SeedContext, who: (typeof SEED_PEOPLE)[number]): Promise<Person> {
  const { authStore, app, config } = context;
  const found = await authStore.run('SELECT id FROM users WHERE lower(email) = lower(?)', [
    who.email,
  ]);
  let id = found.rows[0] ? String(found.rows[0].id) : undefined;
  if (!id) {
    // Sign-up open for this call whatever the instance says: it is making a development account.
    const auth = createAuth({
      config: {
        ...config.signIn,
        ways: { ...config.signIn.ways, local: true, signUp: 'open' } as never,
        mode: 'standalone',
        core: undefined,
      },
      database: authStore,
      holdsInvitation: () => Promise.resolve(false),
      onAccountCreated: async (account) => void (await ensurePerson(app, account, context.now)),
    });
    const made = await auth.api.signUpEmail({
      body: { name: who.name, email: who.email, password: await signInValue(authStore, who.email) },
    });
    id = made.user.id;
  }
  return ensurePerson(app, { id, name: who.name, email: who.email }, context.now);
}

async function projectOf(
  app: Database,
  owner: Person,
  name: string,
): Promise<{ id: string; fresh: boolean }> {
  const existing = (await listProjects(app, owner.id)).find(
    (each) => each.name === name && each.role === 'owner',
  );
  if (existing) return { id: existing.id, fresh: false };
  const made = await createProject(app, owner.id, name, LIMITS);
  if (!made.ok) throw new Error(made.error);
  return { id: made.value.id, fresh: true };
}

async function join(
  context: SeedContext,
  owner: Person,
  member: Person,
  projectId: string,
  role: 'editor' | 'contributor',
) {
  const invited = await createInvitation(
    context.app,
    owner.id,
    projectId,
    { email: member.email, role },
    context.now,
  );
  if (!invited.ok) throw new Error(invited.error);
  const accepted = await acceptInvitation(
    context.app,
    member.id,
    invited.value.token,
    LIMITS,
    context.now,
  );
  if (accepted.status !== 'joined') throw new Error(`the seed was not let in: ${accepted.status}`);
}

/** Runs the seed; idempotent. */
export async function runSeed(context: SeedContext): Promise<Report> {
  const refusal = seedRefusal(context.config);
  if (refusal !== undefined) throw new Error(`Refused: ${refusal}`);
  plantGitHub(context.github);
  const people = {} as Record<Key, Person>;
  for (const who of SEED_PEOPLE) people[who.key] = await accountOf(context, who);
  const { asha, ben, chen, dana } = people;
  const { app, deps } = context;

  const notes = await projectOf(app, asha, PROJECTS.fieldNotes.name);
  const agency = await projectOf(app, dana, PROJECTS.agency.name);
  const report = (made: boolean): Report => ({
    accounts: people,
    projects: { fieldNotes: notes.id, agency: agency.id },
    made,
  });
  if (!notes.fresh && !agency.fresh) return report(false);

  const connected = async (owner: Person, projectId: string, repository: string, token: string) => {
    const done = await connect(deps, owner.id, projectId, { repository, branch: '', token });
    if (!done.ok) throw new Error(done.error);
  };

  if (notes.fresh) {
    await connected(asha, notes.id, PROJECTS.fieldNotes.repository, DEV_TOKENS.asha);
    await setSharing(app, asha.id, notes.id, true);
    await join(context, asha, ben, notes.id, 'editor');
    await join(context, asha, chen, notes.id, 'contributor');
    await historyOf(context, people, notes.id);
  }
  if (agency.fresh) {
    await connected(dana, agency.id, PROJECTS.agency.repository, DEV_TOKENS.dana);
    // Not shared: Ben is an editor with no token of his own, and is asked for one when he publishes.
    await join(context, dana, ben, agency.id, 'editor');
    const begun = await beginNew(deps, DRAFTS, ben.id, agency.id, { collection: 'posts' });
    if (begun.ok) {
      await saveEdits(deps, DRAFTS, ben.id, agency.id, begun.draft.id, {
        version: 1,
        fields: { title: 'A post waiting for a token' },
        body: 'Ben cannot publish this yet: this project’s token is not shared.\n',
      });
    }
  }
  return report(true);
}

/** Publishes, then says what the host's build says of it, as a build would. */
async function publishPost(
  context: SeedContext,
  publisher: Person,
  projectId: string,
  title: string,
  body: string,
  build: 'live' | 'building' | 'failed' | 'none',
) {
  const { deps, github } = context;
  const begun = await beginNew(deps, DRAFTS, publisher.id, projectId, { collection: 'posts' });
  if (!begun.ok) throw new Error(begun.error);
  const saved = await saveEdits(deps, DRAFTS, publisher.id, projectId, begun.draft.id, {
    version: 1,
    fields: { title },
    body,
  });
  if (!saved.ok) throw new Error(saved.error);
  const done = await publish(
    deps,
    PUBLISH,
    publisher,
    projectId,
    context.config.url,
    { draftIds: [begun.draft.id] },
    () => new Date(context.now),
  );
  if (done.status !== 'published') throw new Error(`the seed could not publish: ${done.status}`);
  const repo = github.repository(PROJECTS.fieldNotes.repository);
  if (repo) {
    const status = { live: 'success', building: 'pending', failed: 'failure' } as const;
    if (build !== 'none')
      repo.statuses.set(done.commit, [{ state: status[build], context: 'deploy/dev' }]);
  }
  await readBuild(deps, publisher.id, projectId, done.commit);
}

async function historyOf(context: SeedContext, people: Record<Key, Person>, projectId: string) {
  const { asha, ben, chen } = people;
  const { deps, github, app } = context;
  await publishPost(
    context,
    asha,
    projectId,
    'Hello from the seed',
    'The first post, built and live.\n',
    'live',
  );
  await publishPost(
    context,
    ben,
    projectId,
    'A post still building',
    'Ben’s post, being built.\n',
    'building',
  );
  await publishPost(
    context,
    asha,
    projectId,
    'A post whose build failed',
    'The host said this one failed.\n',
    'failed',
  );
  await publishPost(
    context,
    asha,
    projectId,
    'A post with no build reported',
    'No host reports on this repository.\n',
    'none',
  );

  // A draft Chen marked ready, for an editor to read.
  const ready = await beginNew(deps, DRAFTS, chen.id, projectId, { collection: 'posts' });
  if (ready.ok) {
    await saveEdits(deps, DRAFTS, chen.id, projectId, ready.draft.id, {
      version: 1,
      fields: { title: 'Chen’s post, ready for review' },
      body: 'Written by a contributor.\n',
    });
    await markReady(app, chen.id, projectId, ready.draft.id, true, context.now);
  }
  // A draft Ben made of an existing post, whose file then changed on GitHub: in conflict.
  const edit = await beginEdit(deps, DRAFTS, ben.id, projectId, {
    collection: 'posts',
    path: 'content/posts/first-post.md',
  });
  if (edit.ok) {
    await saveEdits(deps, DRAFTS, ben.id, projectId, edit.draft.id, {
      version: 1,
      fields: { ...edit.draft.fields, title: 'First post, Ben’s title' },
      body: edit.draft.body,
    });
    github.repository(PROJECTS.fieldNotes.repository)?.commit({
      'content/posts/first-post.md':
        '---\ntitle: First post\ndate: 2026-01-05\ntags: [news]\ndescription: Fixed on GitHub meanwhile.\n---\n\nThe first post of the sample site.\n',
    });
  }
  // A draft that deletes a post.
  const gone = await beginEdit(deps, DRAFTS, ben.id, projectId, {
    collection: 'posts',
    path: 'content/posts/second-post.md',
  });
  if (gone.ok)
    await planDeletion(deps, ben.id, projectId, gone.draft.id, { version: 1, remove: true });
}

/** A name and nothing else: how many rows of each table the seed's projects hold, for the runner to say. */
export async function counts(app: Database): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const table of [
    'person',
    'project',
    'member',
    'draft',
    'publish',
    'github_token',
    'notice',
  ]) {
    const [row] = await dbAll<{ n: number | string }>(
      app,
      sql`SELECT COUNT(*) AS n FROM ${appTable(app, table)}`,
    );
    out[table] = Number(row?.n ?? 0);
  }
  return out;
}

/** Takes the seed's accounts away as a person deleting theirs would, and with them the projects nobody else is in. */
export async function removeSeed(context: SeedContext): Promise<number> {
  const refusal = seedRefusal(context.config);
  if (refusal !== undefined) throw new Error(`Refused: ${refusal}`);
  const { deleteAccount } = await import('../sovereign/delete-account');
  let removed = 0;
  for (const who of SEED_PEOPLE) {
    const found = await context.authStore.run(
      'SELECT id FROM users WHERE lower(email) = lower(?)',
      [who.email],
    );
    const id = found.rows[0] ? String(found.rows[0].id) : undefined;
    if (!id) continue;
    await deleteAccount({ app: context.app, auth: context.authStore }, id, context.now);
    removed += 1;
  }
  // A project nobody else is in is marked deleted with its last member, and the job that finishes it runs now rather than in a minute.
  await finishDeletions(context.app);
  return removed;
}
