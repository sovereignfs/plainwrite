import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import { dbAll, dbRun } from '../db/exec';
import { appTable } from '../db/tables';
import { makeStore, testTarget } from '../db/test-support';
import { ensurePerson } from '../people/people';
import { MAX_PROJECT_NAME } from './name';
import {
  createProject,
  editProject,
  getProject,
  listProjects,
  NOT_FOUND,
  recordEngine,
} from './projects';

const { leg } = testTarget();

describe(`projects (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  let made = 0;
  beforeAll(async () => {
    store = await makeStore();
    database = store.database;
  });
  afterAll(async () => store.close());

  const someone = async (name = 'Asha') => {
    made += 1;
    const account = { id: `account-${made}`, name, email: `person${made}@example.com` };
    return (await ensurePerson(database, account)).id;
  };
  const limits = { projectsPerPerson: 3 };
  async function project(owner: string, name: string) {
    const outcome = await createProject(database, owner, name, limits);
    if (!outcome.ok) throw new Error(outcome.error);
    return outcome.value;
  }
  const members = (projectId: string) =>
    dbAll<{ person_id: string; role: string }>(
      database,
      sql`SELECT person_id, role FROM ${appTable(database, 'member')} WHERE project_id = ${projectId}`,
    );

  it('is made with a name, by a person who then owns it', async () => {
    const asha = await someone();
    const made = await project(asha, '  Field notes  ');
    expect(made).toMatchObject({ name: 'Field notes', role: 'owner' });
    await expect(getProject(database, asha, made.id)).resolves.toEqual(made);
    await expect(members(made.id)).resolves.toEqual([{ person_id: asha, role: 'owner' }]);
  });

  it('is listed to its members alone, by name', async () => {
    const asha = await someone();
    const ben = await someone('Ben');
    await project(asha, 'b second');
    await project(asha, 'A first');
    await project(ben, 'Ben’s');
    expect((await listProjects(database, asha)).map((each) => each.name)).toEqual([
      'A first',
      'b second',
    ]);
    expect((await listProjects(database, ben)).map((each) => each.name)).toEqual(['Ben’s']);
    await expect(listProjects(database, await someone())).resolves.toEqual([]);
  });

  it('is not found by anyone who is not a member, to read or to rename', async () => {
    const asha = await someone();
    const stranger = await someone('Chen');
    const made = await project(asha, 'Field notes');
    await expect(getProject(database, stranger, made.id)).resolves.toBeUndefined();
    await expect(editProject(database, stranger, made.id, { name: 'Mine now' })).resolves.toEqual({
      ok: false,
      error: NOT_FOUND,
    });
    // The same words as for a project that is not there.
    await expect(editProject(database, asha, 'no-such-project', { name: 'Mine' })).resolves.toEqual(
      {
        ok: false,
        error: NOT_FOUND,
      },
    );
    await expect(getProject(database, asha, made.id)).resolves.toMatchObject({
      name: 'Field notes',
    });
  });

  it('is renamed by its owner', async () => {
    const asha = await someone();
    const made = await project(asha, 'Feild notes');
    await expect(editProject(database, asha, made.id, { name: ' Field notes ' })).resolves.toEqual({
      ok: true,
      value: { name: 'Field notes', description: null },
    });
    await expect(getProject(database, asha, made.id)).resolves.toMatchObject({
      name: 'Field notes',
      description: null,
    });
  });

  it('is described by its owner in a line, and the line is taken away by leaving it empty', async () => {
    const asha = await someone();
    const made = await project(asha, 'Field notes');
    await expect(
      editProject(database, asha, made.id, {
        name: 'Field notes',
        description: ' Notes from the field ',
      }),
    ).resolves.toEqual({
      ok: true,
      value: { name: 'Field notes', description: 'Notes from the field' },
    });
    await expect(listProjects(database, asha)).resolves.toMatchObject([
      { name: 'Field notes', description: 'Notes from the field' },
    ]);
    for (const [description, error] of [
      ['x'.repeat(161), 'A project’s description is 160 characters at most.'],
      ['Two\nlines', 'A project’s description is one line of text.'],
    ] as const) {
      await expect(
        editProject(database, asha, made.id, { name: 'Field notes', description }),
      ).resolves.toEqual({ ok: false, error });
    }
    await editProject(database, asha, made.id, { name: 'Field notes', description: '  ' });
    await expect(getProject(database, asha, made.id)).resolves.toMatchObject({ description: null });
  });

  it.each(['editor', 'contributor'])('is not renamed by a member who is an %s', async (role) => {
    const asha = await someone();
    const ben = await someone('Ben');
    const made = await project(asha, 'Field notes');
    await dbRun(
      database,
      sql`INSERT INTO ${appTable(database, 'member')} (project_id, person_id, role, added_at) VALUES (${made.id}, ${ben}, ${role}, 1)`,
    );
    await expect(getProject(database, ben, made.id)).resolves.toMatchObject({ role });
    await expect(editProject(database, ben, made.id, { name: 'Mine now' })).resolves.toEqual({
      ok: false,
      error: NOT_FOUND,
    });
    await expect(getProject(database, asha, made.id)).resolves.toMatchObject({
      name: 'Field notes',
    });
  });

  it('keeps what its site is built with, as a member read it, for its tile; and nothing once the model is gone', async () => {
    const asha = await someone();
    const stranger = await someone('Ben');
    const made = await project(asha, 'Field notes');
    const engine = async () =>
      (await listProjects(database, asha)).find((each) => each.id === made.id)?.engine;
    // Nothing until a model has been read.
    await expect(engine()).resolves.toBeNull();
    // Someone who is not a member reads nothing of it, and so records nothing.
    await recordEngine(database, stranger, made.id, 'astro');
    await expect(engine()).resolves.toBeNull();
    await recordEngine(database, asha, made.id, 'astro');
    await expect(engine()).resolves.toBe('astro');
    await recordEngine(database, asha, made.id, 'astro');
    await expect(getProject(database, asha, made.id)).resolves.toMatchObject({ engine: 'astro' });
    // A branch with no plainwrite.json any more.
    await recordEngine(database, asha, made.id, null);
    await expect(engine()).resolves.toBeNull();
  });

  it('wants a name, of one line and not too long, and says so', async () => {
    const asha = await someone();
    const longest = 'é'.repeat(MAX_PROJECT_NAME);
    await expect(createProject(database, asha, longest, limits)).resolves.toMatchObject({
      ok: true,
    });
    for (const [name, words] of [
      ['', 'Give the project a name.'],
      ['   ', 'Give the project a name.'],
      [`${longest}é`, 'A project’s name is 80 characters at most.'],
      ['two\nlines', 'A project’s name is one line of text.'],
    ] as const) {
      await expect(createProject(database, asha, name, limits)).resolves.toEqual({
        ok: false,
        error: words,
      });
    }
    expect(await listProjects(database, asha)).toHaveLength(1);
  });

  it('refuses a project past the most one person may own, in words', async () => {
    const asha = await someone();
    for (const name of ['One', 'Two', 'Three']) await project(asha, name);
    await expect(createProject(database, asha, 'Four', limits)).resolves.toEqual({
      ok: false,
      error: 'You own 3 projects, and 3 is the most one person may own here.',
    });
    expect(await listProjects(database, asha)).toHaveLength(3);
    // Only what a person owns counts, and another person has their own count.
    const ben = await someone('Ben');
    await expect(createProject(database, ben, 'One', limits)).resolves.toMatchObject({ ok: true });
  });

  it('holds the limit when several are made at once', async () => {
    const asha = await someone();
    const outcomes = await Promise.all(
      ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => createProject(database, asha, name, limits)),
    );
    expect(outcomes.filter((each) => each.ok)).toHaveLength(3);
    expect(await listProjects(database, asha)).toHaveLength(3);
  });
});
