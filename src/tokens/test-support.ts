import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { type KeyRing, ringOf } from '../crypto/keys';
import type { Database } from '../db/client';
import { dbAll, dbRun } from '../db/exec';
import { appTable } from '../db/tables';
import { ensurePerson, type Person } from '../people/people';
import { createProject } from '../projects/projects';
import type { Role } from '../access/membership';
import { newMemory } from '../provider/github/client';
import { githubProvider } from '../provider/github/index';
import { FakeGitHub } from '../testing/github/server';
import type { TokenDeps } from './service';

/** What the tests of tokens share: a GitHub with tokens of several kinds, and people in a project. */

/** Tokens in no shape GitHub issues, so that nothing here can be taken for a secret. */
export const TOKENS = {
  /** The owner's: classic, reaches everything. */
  owner: 'ghp_test_owner_token',
  /** An editor's own: fine-grained, with what Plainwrite asks for. */
  editor: 'github_pat_test_editor_token',
  /** Writes files, and may not read what builds report. */
  noReports: 'github_pat_test_no_reports',
  readOnly: 'github_pat_test_read_only',
  elsewhere: 'github_pat_test_elsewhere',
} as const;

export interface Fake {
  readonly github: FakeGitHub;
  close(): Promise<void>;
}

export async function startGitHub(): Promise<FakeGitHub> {
  const github = await new FakeGitHub().start();
  const asha = { login: 'asha', id: 101, name: 'Asha' };
  const ben = { login: 'ben', id: 102 };
  github.addToken(TOKENS.owner, { user: asha, kind: 'classic', scopes: ['repo'] });
  const all = {
    contents: 'write',
    statuses: 'read',
    deployments: 'read',
  } as const;
  github.addToken(TOKENS.editor, { user: ben, kind: 'fine_grained', permissions: all });
  github.addToken(TOKENS.noReports, {
    user: ben,
    kind: 'fine_grained',
    permissions: { contents: 'write' },
  });
  github.addToken(TOKENS.readOnly, {
    user: ben,
    kind: 'fine_grained',
    permissions: { contents: 'read' },
  });
  github.addToken(TOKENS.elsewhere, {
    user: ben,
    kind: 'fine_grained',
    permissions: all,
    repositories: ['asha/another'],
  });
  for (const name of ['site', 'another']) {
    github.createRepository({
      owner: 'asha',
      name,
      collaborators: ['ben'],
      files: { 'README.md': `# ${name}\n` },
    });
  }
  github.createRepository({ owner: 'asha', name: 'empty' });
  return github;
}

export function testRing(previous?: KeyRing): KeyRing {
  const ring = ringOf(randomBytes(32), previous?.current.key);
  if (!ring) throw new Error('no ring');
  return ring;
}

export const depsFor = (database: Database, github: FakeGitHub, ring: KeyRing): TokenDeps => ({
  database,
  ring,
  provider: (token, repository) =>
    githubProvider({ apiUrl: github.url, token, repository, memory: newMemory() }),
});

let made = 0;

/** A project with a person in each role, each of them new, so that one test's limits and tokens are not another's. */
export async function team(database: Database) {
  const person = async (name: string): Promise<Person> => {
    made += 1;
    const account = { id: `account-${made}`, name, email: `person${made}@example.com` };
    return ensurePerson(database, account);
  };
  const people = {
    owner: await person('Asha'),
    editor: await person('Ben'),
    contributor: await person('Chen'),
    stranger: await person('Dana'),
  };
  const project = await createProject(database, people.owner.id, 'Field notes', {
    projectsPerPerson: 100,
  });
  if (!project.ok) throw new Error(project.error);
  const projectId = project.value.id;
  const join = (personId: string, role: Role) =>
    dbRun(
      database,
      sql`INSERT INTO ${appTable(database, 'member')} (project_id, person_id, role, added_at) VALUES (${projectId}, ${personId}, ${role}, 1)`,
    );
  await join(people.editor.id, 'editor');
  await join(people.contributor.id, 'contributor');
  return { ...people, projectId };
}

/** The database, with `change` made as soon as its statement number `after` has answered: something happening in between. */
export function interrupted(
  database: Database,
  after: number,
  change: () => Promise<unknown>,
): Database {
  let answered = 0;
  const db = new Proxy(database.db as object, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key);
      if (typeof value !== 'function') return value;
      // The methods `db/exec.ts` runs a statement with, on either dialect.
      if (key !== 'all' && key !== 'run' && key !== 'execute') return value.bind(target) as unknown;
      return async (...args: unknown[]) => {
        const rows: unknown = await value.apply(target, args);
        if (++answered === after) await change();
        return rows;
      };
    },
  });
  return { ...database, db } as Database;
}

export const rowsOf = (database: Database, table: string, projectId: string) =>
  dbAll<Record<string, unknown>>(
    database,
    sql`SELECT * FROM ${appTable(database, table)} WHERE project_id = ${projectId} ORDER BY 1`,
  );
