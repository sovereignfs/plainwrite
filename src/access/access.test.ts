import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  changeRoleAction,
  inviteAction,
  renameProjectAction,
  revokeInvitationAction,
} from '@/app/projects/actions';
import ProjectPage from '@/app/projects/[projectId]/page';
import ProjectSettingsPage from '@/app/projects/[projectId]/settings/page';
import type { Database } from '../db/client';
import { dbAll, dbRun } from '../db/exec';
import { appTable } from '../db/tables';
import { makeStore, testTarget } from '../db/test-support';
import { ensurePerson, type Person } from '../people/people';
import { createInvitation } from '../projects/invitations';
import { createProject, NOT_FOUND } from '../projects/projects';
import type { Role } from './membership';
import { ACCESS, type Access, type Who } from './routes';

/**
 * **Everything of a project, called as someone who may not** (DESIGN.md §5.2). Each entry of `routes.ts` that belongs to a project is
 * called as a person who is not a member, and as each member whose role is short of what it needs, and must answer not found and change
 * nothing; and as the least role that may, so that a call that never works cannot pass for one that refuses. A new entry has no call here
 * until one is written, and the first test fails.
 */
const { leg } = testTarget();

/** Who is signed in, and the store: what the pages and actions are given in place of a request's session and the server's database. */
const acting = vi.hoisted(() => ({
  person: undefined as unknown,
  database: undefined as unknown,
}));
vi.mock('@/src/auth/session', () => ({
  actingPerson: () => Promise.resolve(acting.person),
  requirePerson: () => Promise.resolve({ person: acting.person }),
}));
vi.mock('@/src/db/boot', () => ({ getDatabase: () => Promise.resolve(acting.database) }));
vi.mock('next/cache', () => ({ refresh: () => undefined }));
vi.mock('@/src/config/current', () => ({
  getConfig: () => ({ url: 'http://localhost:3012', mail: undefined }),
}));
vi.mock('@/src/mail/current', () => ({ getMailer: () => undefined }));

type ProjectWho = Extract<Who, 'member' | 'editor' | 'owner'>;
const MAY: Readonly<Record<ProjectWho, readonly Role[]>> = {
  member: ['owner', 'editor', 'contributor'],
  editor: ['owner', 'editor'],
  owner: ['owner'],
};
const ofProjects = ACCESS.filter((entry): entry is Access & { who: ProjectWho } =>
  Object.hasOwn(MAY, entry.who),
);

interface Target {
  readonly projectId: string;
  /** A member who is neither the owner nor the one acting, for acts on a member. */
  readonly otherId: string;
  /** A waiting invitation of the project. */
  readonly invitationId: string;
}

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

/** What a call answered: `not-found` is the one refusal; anything it did or showed is `answered`. */
type Answer = 'not-found' | 'answered';

async function page(render: () => Promise<unknown>): Promise<Answer> {
  try {
    await render();
    return 'answered';
  } catch (error) {
    if ((error as { digest?: string }).digest === 'NEXT_HTTP_ERROR_FALLBACK;404') {
      return 'not-found';
    }
    throw error;
  }
}

async function action(call: () => Promise<{ ok: boolean; error?: string }>): Promise<Answer> {
  const result = await call();
  if (result.ok) return 'answered';
  expect(result.error).toBe(NOT_FOUND);
  return 'not-found';
}

const params = ({ projectId }: Target) => ({ params: Promise.resolve({ projectId }) });

const CALLS: Readonly<Record<string, (target: Target) => Promise<Answer>>> = {
  'page /projects/[projectId]': (target) => page(() => ProjectPage(params(target))),
  'page /projects/[projectId]/settings': (target) =>
    page(() => ProjectSettingsPage(params(target))),
  'action app/projects/actions.ts#renameProjectAction': ({ projectId }) =>
    action(() => renameProjectAction(projectId, null, form({ name: 'Taken over' }))),
  'action app/projects/actions.ts#changeRoleAction': ({ projectId, otherId }) =>
    action(() => changeRoleAction(projectId, otherId, null, form({ role: 'editor' }))),
  'action app/projects/actions.ts#inviteAction': ({ projectId }) =>
    action(() => inviteAction(projectId, null, form({ email: 'new@example.com', role: 'editor' }))),
  'action app/projects/actions.ts#revokeInvitationAction': ({ projectId, invitationId }) =>
    action(() => revokeInvitationAction(projectId, invitationId, null, form({}))),
};

describe(`who may use what of a project (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  const people = {} as Record<Role | 'stranger' | 'other', Person>;
  let target: Target;
  let made = 0;

  beforeAll(async () => {
    store = await makeStore();
    database = store.database;
    acting.database = database;
    for (const name of ['owner', 'editor', 'contributor', 'stranger', 'other'] as const) {
      const account = { id: `account-${name}`, name, email: `${name}@example.com` };
      people[name] = await ensurePerson(database, account);
    }
  });
  afterAll(async () => store.close());

  // A project of its own for each test, with a member of every role, so that what one changes the next does not see.
  beforeEach(async () => {
    made += 1;
    const outcome = await createProject(database, people.owner.id, `Project ${made}`, {
      projectsPerPerson: 1000,
    });
    if (!outcome.ok) throw new Error(outcome.error);
    const invited = await createInvitation(database, people.owner.id, outcome.value.id, {
      email: 'invited@example.com',
      role: 'contributor',
    });
    if (!invited.ok) throw new Error(invited.error);
    target = {
      projectId: outcome.value.id,
      otherId: people.other.id,
      invitationId: invited.value.id,
    };
    for (const [person, role] of [
      [people.editor, 'editor'],
      [people.contributor, 'contributor'],
      [people.other, 'contributor'],
    ] as const) {
      await dbRun(
        database,
        sql`INSERT INTO ${appTable(database, 'member')} (project_id, person_id, role, added_at) VALUES (${target.projectId}, ${person.id}, ${role}, 1)`,
      );
    }
  });

  /** Everything of the project that a call could change. */
  const state = async () => ({
    project: await dbAll(
      database,
      sql`SELECT * FROM ${appTable(database, 'project')} WHERE id = ${target.projectId}`,
    ),
    members: await dbAll(
      database,
      sql`SELECT * FROM ${appTable(database, 'member')} WHERE project_id = ${target.projectId} ORDER BY person_id`,
    ),
    invitations: await dbAll(
      database,
      sql`SELECT * FROM ${appTable(database, 'invitation')} WHERE project_id = ${target.projectId} ORDER BY id`,
    ),
  });

  it('has a call for everything of a project that is listed, and no other', () => {
    expect(Object.keys(CALLS).sort()).toEqual(
      ofProjects.map((entry) => `${entry.kind} ${entry.address}`).sort(),
    );
  });

  describe.each(ofProjects)('$kind $address', (entry) => {
    const call = () => {
      const found = CALLS[`${entry.kind} ${entry.address}`];
      if (!found) throw new Error('no call for this entry');
      return found(target);
    };
    const refused: readonly (Role | 'stranger')[] = [
      'stranger',
      ...(['owner', 'editor', 'contributor'] as const).filter(
        (role) => !MAY[entry.who].includes(role),
      ),
    ];

    it.each(refused)('is not found, and changes nothing, for: %s', async (who) => {
      acting.person = people[who];
      const before = await state();
      await expect(call()).resolves.toBe('not-found');
      await expect(state()).resolves.toEqual(before);
    });

    it.each(MAY[entry.who])('answers the %s', async (role) => {
      acting.person = people[role];
      await expect(call()).resolves.toBe('answered');
    });
  });
});
