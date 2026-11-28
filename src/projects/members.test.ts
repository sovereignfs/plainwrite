import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import { dbRun } from '../db/exec';
import { appTable } from '../db/tables';
import { makeStore, testTarget } from '../db/test-support';
import { ensurePerson } from '../people/people';
import { changeRole, listMembers } from './members';
import { createProject, getProject, NOT_FOUND } from './projects';

const { leg } = testTarget();

describe(`members (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  let made = 0;
  beforeAll(async () => {
    store = await makeStore();
    database = store.database;
  });
  afterAll(async () => store.close());

  async function someone(name: string) {
    made += 1;
    const account = { id: `account-${made}`, name, email: `person${made}@example.com` };
    return (await ensurePerson(database, account)).id;
  }
  async function projectOf(owner: string) {
    const outcome = await createProject(database, owner, 'Field notes', { projectsPerPerson: 50 });
    if (!outcome.ok) throw new Error(outcome.error);
    return outcome.value.id;
  }
  const join = (projectId: string, personId: string, role: string) =>
    dbRun(
      database,
      sql`INSERT INTO ${appTable(database, 'member')} (project_id, person_id, role, added_at) VALUES (${projectId}, ${personId}, ${role}, 1)`,
    );

  it('are listed with the owner first and then by name', async () => {
    const asha = await someone('Asha');
    const project = await projectOf(asha);
    await join(project, await someone('chen'), 'contributor');
    await join(project, await someone('Ben'), 'editor');
    const members = await listMembers(database, asha, project);
    expect(members.map(({ name, role }) => [name, role])).toEqual([
      ['Asha', 'owner'],
      ['Ben', 'editor'],
      ['chen', 'contributor'],
    ]);
    expect(members[0]).toMatchObject({ personId: asha, email: expect.stringContaining('@') });
  });

  it('are changed between editor and contributor by the owner', async () => {
    const asha = await someone('Asha');
    const ben = await someone('Ben');
    const project = await projectOf(asha);
    await join(project, ben, 'contributor');
    await expect(changeRole(database, asha, project, ben, 'editor')).resolves.toEqual({
      ok: true,
      value: { role: 'editor' },
    });
    await expect(getProject(database, ben, project)).resolves.toMatchObject({ role: 'editor' });
  });

  it('are never made the owner, and the owner is never made anything else', async () => {
    const asha = await someone('Asha');
    const ben = await someone('Ben');
    const project = await projectOf(asha);
    await join(project, ben, 'editor');
    await expect(changeRole(database, asha, project, ben, 'owner')).resolves.toEqual({
      ok: false,
      error: 'Choose editor or contributor.',
    });
    await expect(changeRole(database, asha, project, asha, 'contributor')).resolves.toEqual({
      ok: false,
      error: NOT_FOUND,
    });
    await expect(getProject(database, asha, project)).resolves.toMatchObject({ role: 'owner' });
    await expect(getProject(database, ben, project)).resolves.toMatchObject({ role: 'editor' });
  });

  it('of another project are not reached by its owner naming them in their own', async () => {
    const asha = await someone('Asha');
    const dana = await someone('Dana');
    const ben = await someone('Ben');
    const mine = await projectOf(asha);
    const theirs = await projectOf(dana);
    await join(theirs, ben, 'contributor');
    for (const project of [theirs, mine]) {
      await expect(changeRole(database, asha, project, ben, 'editor')).resolves.toEqual({
        ok: false,
        error: NOT_FOUND,
      });
    }
    await expect(getProject(database, ben, theirs)).resolves.toMatchObject({
      role: 'contributor',
    });
    await expect(listMembers(database, asha, theirs)).resolves.toEqual([]);
  });
});
