import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  changeRoleAction,
  inviteAction,
  editProjectAction,
  revokeInvitationAction,
} from '@/app/projects/actions';
import {
  deleteProjectAction,
  handOverAction,
  leaveProjectAction,
  removeMemberAction,
} from '@/app/projects/lifecycle-actions';
import {
  connectRepositoryAction,
  removeTokenAction,
  saveTokenAction,
  setSharingAction,
} from '@/app/projects/token-actions';
import CollectionPage from '@/app/projects/[projectId]/collections/[collection]/page';
import DraftPage from '@/app/projects/[projectId]/drafts/[draftId]/page';
import ConflictPage from '@/app/projects/[projectId]/drafts/[draftId]/conflict/page';
import DraftsPage from '@/app/projects/[projectId]/drafts/page';
import HistoryPage from '@/app/projects/[projectId]/history/page';
import MediaPage from '@/app/projects/[projectId]/media/page';
import ModelPage from '@/app/projects/[projectId]/model/page';
import SetupPage from '@/app/projects/[projectId]/setup/page';
import TokenPage from '@/app/projects/[projectId]/token/page';
import { GET as buildOf } from '@/app/projects/[projectId]/build/[sha]/route';
import { GET as mediaFile } from '@/app/projects/[projectId]/media/[sha]/route';
import {
  deleteDraftAction,
  discardDraftAction,
  markReadyAction,
  renameDraftAction,
  saveDraftAction,
  startEditDraftAction,
  startNewDraftAction,
} from '@/app/projects/draft-actions';
import { uploadMediaAction } from '@/app/projects/media-actions';
import {
  previewPublishAction,
  publishAction,
  resolveConflictAction,
} from '@/app/projects/publish-actions';
import { commitSiteAction } from '@/app/projects/site-actions';
import ProjectPage from '@/app/projects/[projectId]/page';
import ProjectSettingsPage from '@/app/projects/[projectId]/settings/page';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { dbAll, dbRun } from '../db/exec';
import { appTable } from '../db/tables';
import { makeStore, testTarget } from '../db/test-support';
import { startDraft } from '../drafts/store';
import { blobSha } from '../media/library';
import { ensurePerson, type Person } from '../people/people';
import { createInvitation } from '../projects/invitations';
import type { FakeGitHub } from '../testing/github/server';
import { connect, saveOwnToken } from '../tokens/service';
import { depsFor, startGitHub, testRing, TOKENS } from '../tokens/test-support';
import { createProject, NOT_FOUND } from '../projects/projects';
import type { Role } from './membership';
import { ACCESS, type Access, type Who } from './routes';

/**
 * **Everything of a project, called as someone who may not** (DESIGN.md §5.2). Each entry of `routes.ts` that belongs to a project is
 * called as a person who is not a member, and as each member whose role is short of what it needs, and must answer not found and change
 * nothing, here or on GitHub; and as the least role that may, so that a call that never works cannot pass for one that refuses. A new
 * entry has no call here until one is written, and the first test fails.
 */
const { leg } = testTarget();

/** Who is signed in, and the store: what the pages and actions are given in place of a request's session and the server's database. */
const acting = vi.hoisted(() => ({
  person: undefined as unknown,
  database: undefined as unknown,
  config: undefined as unknown,
}));
vi.mock('@/src/auth/session', () => ({
  actingPerson: () => Promise.resolve(acting.person),
  requirePerson: () => Promise.resolve({ person: acting.person }),
}));
vi.mock('@/src/db/boot', () => ({ getDatabase: () => Promise.resolve(acting.database) }));
vi.mock('next/cache', () => ({ refresh: () => undefined }));
vi.mock('@/src/config/current', () => ({ getConfig: () => acting.config }));
vi.mock('@/src/mail/current', () => ({ getMailer: () => undefined }));

type ProjectWho = Extract<Who, 'member' | 'editor' | 'owner' | 'not-owner'>;
const MAY: Readonly<Record<ProjectWho, readonly Role[]>> = {
  member: ['owner', 'editor', 'contributor'],
  editor: ['owner', 'editor'],
  owner: ['owner'],
  'not-owner': ['editor', 'contributor'],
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
  readonly name: string;
}

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

/** A call of one entry, and what has to be there before it, which the call does not itself change. */
interface Call {
  readonly setup?: (target: Target, person: Person | undefined) => Promise<void>;
  readonly call: (target: Target) => Promise<Answer>;
}

/** What a call answered: `not-found` is the one refusal; anything it did or showed is `answered`. */
type Answer = 'not-found' | 'answered';

async function page(render: () => Promise<unknown>): Promise<Answer> {
  try {
    await render();
    return 'answered';
  } catch (error) {
    const { digest } = error as { digest?: string };
    if (digest === 'NEXT_HTTP_ERROR_FALLBACK;404') return 'not-found';
    // A page that sends the person on to another has answered them.
    if (digest?.startsWith('NEXT_REDIRECT')) return 'answered';
    throw error;
  }
}

async function action(call: () => Promise<{ ok: boolean; error?: string }>): Promise<Answer> {
  let result: { ok: boolean; error?: string };
  try {
    result = await call();
  } catch (error) {
    // An action that goes on to another page when it has done what was asked.
    if ((error as { digest?: string }).digest?.startsWith('NEXT_REDIRECT')) return 'answered';
    throw error;
  }
  if (result.ok) return 'answered';
  expect(result.error).toBe(NOT_FOUND);
  return 'not-found';
}

const params = ({ projectId }: Target) => ({ params: Promise.resolve({ projectId }) });

/** The project's repository connected, with the owner's token. */
let github: FakeGitHub;
let owner: Person;
const deps = () =>
  depsFor(acting.database as Database, github, (acting.config as { keys: KeyRing }).keys);

/** A library of images: a repository with a model that names a media folder, and one image already on the site. */
const IMAGE = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('hero'),
]);
const LIBRARY_MODEL = JSON.stringify({
  version: 1,
  engine: 'astro',
  media: { folder: 'src/assets' },
  collections: [
    { name: 'blog', folder: 'src/content/blog', fields: [{ name: 'title', type: 'text' }] },
  ],
});
const POST = '---\ntitle: Post\n---\nBody\n';
const POST_PATH = 'src/content/blog/post.md';

/** The draft a call is made on: begun by the person acting, where they are a member, and otherwise by the owner. */
let draftId = '';
async function withDraft(target: Target, person: Person | undefined) {
  await withLibrary(target, person);
  const database = acting.database as Database;
  const start = {
    collection: 'blog',
    path: POST_PATH,
    kind: 'edit' as const,
    baseSha: blobSha(Buffer.from(POST)),
    fields: { title: 'Post' },
    body: 'Body\n',
    format: 'md',
  };
  const draft =
    (person && (await startDraft(database, person.id, target.projectId, start))) ||
    (await startDraft(database, owner.id, target.projectId, start));
  if (!draft) throw new Error('no draft to call on');
  draftId = draft.id;
}

/** The project connected to the library repository, and, for an editor, with a token of their own to publish with. */
async function withLibrary({ projectId }: Target, person: Person | undefined) {
  const outcome = await connect(deps(), owner.id, projectId, {
    repository: 'asha/library',
    branch: '',
    token: TOKENS.owner,
  });
  if (!outcome.ok) throw new Error(outcome.error);
  if (person && person.id !== owner.id) {
    await saveOwnToken(deps(), person.id, projectId, { token: TOKENS.editor });
  }
}

async function connected({ projectId }: Target) {
  const outcome = await connect(deps(), owner.id, projectId, {
    repository: 'asha/site',
    branch: '',
    token: TOKENS.owner,
  });
  if (!outcome.ok) throw new Error(outcome.error);
}

const CALLS: Readonly<Record<string, Call>> = {
  'page /projects/[projectId]': { call: (target) => page(() => ProjectPage(params(target))) },
  'page /projects/[projectId]/settings': {
    call: (target) => page(() => ProjectSettingsPage(params(target))),
  },
  'page /projects/[projectId]/collections/[collection]': {
    setup: withLibrary,
    call: ({ projectId }) =>
      page(() =>
        CollectionPage({
          params: Promise.resolve({ projectId, collection: 'blog' }),
          searchParams: Promise.resolve({}),
        }),
      ),
  },
  'page /projects/[projectId]/drafts': {
    setup: withLibrary,
    call: (target) => page(() => DraftsPage(params(target))),
  },
  'page /projects/[projectId]/drafts/[draftId]': {
    setup: withDraft,
    call: ({ projectId }) =>
      page(() => DraftPage({ params: Promise.resolve({ projectId, draftId }) })),
  },
  'page /projects/[projectId]/drafts/[draftId]/conflict': {
    setup: withDraft,
    call: ({ projectId }) =>
      page(() => ConflictPage({ params: Promise.resolve({ projectId, draftId }) })),
  },
  'page /projects/[projectId]/history': {
    call: (target) => page(() => HistoryPage(params(target))),
  },
  'page /projects/[projectId]/media': {
    setup: withLibrary,
    call: (target) => page(() => MediaPage(params(target))),
  },
  'page /projects/[projectId]/model': {
    setup: connected,
    call: (target) =>
      page(() => ModelPage({ ...params(target), searchParams: Promise.resolve({}) })),
  },
  'page /projects/[projectId]/setup': {
    setup: connected,
    call: (target) => page(() => SetupPage(params(target))),
  },
  'route /projects/[projectId]/build/[sha]': {
    setup: (target) => withLibrary(target, undefined),
    call: async ({ projectId }) => {
      const response = await buildOf(new Request('http://localhost:3008/'), {
        params: Promise.resolve({ projectId, sha: 'head' }),
      } as Parameters<typeof buildOf>[1]);
      return response.status === 404 ? 'not-found' : 'answered';
    },
  },
  'route /projects/[projectId]/media/[sha]': {
    setup: (target) => withLibrary(target, undefined),
    call: async ({ projectId }) => {
      const response = await mediaFile(new Request('http://localhost:3008/'), {
        params: Promise.resolve({ projectId, sha: blobSha(IMAGE) }),
      } as Parameters<typeof mediaFile>[1]);
      return response.status === 404 ? 'not-found' : 'answered';
    },
  },
  'action app/projects/draft-actions.ts#startEditDraftAction': {
    setup: withLibrary,
    call: ({ projectId }) => action(() => startEditDraftAction(projectId, 'blog', POST_PATH)),
  },
  'action app/projects/draft-actions.ts#startNewDraftAction': {
    setup: withLibrary,
    call: ({ projectId }) => action(() => startNewDraftAction(projectId, 'blog')),
  },
  'action app/projects/draft-actions.ts#saveDraftAction': {
    setup: withDraft,
    call: ({ projectId }) =>
      action(() => saveDraftAction(projectId, draftId, 1, { title: 'Changed' }, 'Changed\n')),
  },
  'action app/projects/draft-actions.ts#discardDraftAction': {
    setup: withDraft,
    call: ({ projectId }) => action(() => discardDraftAction(projectId, draftId)),
  },
  'action app/projects/draft-actions.ts#renameDraftAction': {
    setup: withDraft,
    call: ({ projectId }) =>
      action(() => renameDraftAction(projectId, draftId, 1, 'src/content/blog/renamed.md')),
  },
  'action app/projects/draft-actions.ts#deleteDraftAction': {
    setup: withDraft,
    call: ({ projectId }) => action(() => deleteDraftAction(projectId, draftId, 1, true)),
  },
  'action app/projects/draft-actions.ts#markReadyAction': {
    setup: withDraft,
    call: ({ projectId }) => action(() => markReadyAction(projectId, draftId, true)),
  },
  'action app/projects/publish-actions.ts#previewPublishAction': {
    setup: withDraft,
    call: ({ projectId }) => action(() => previewPublishAction(projectId, { draftIds: [draftId] })),
  },
  'action app/projects/publish-actions.ts#publishAction': {
    setup: withDraft,
    call: ({ projectId }) => action(() => publishAction(projectId, { draftIds: [draftId] })),
  },
  'action app/projects/publish-actions.ts#resolveConflictAction': {
    setup: withDraft,
    call: ({ projectId }) =>
      action(() => resolveConflictAction(projectId, draftId, { version: 1 })),
  },
  'action app/projects/media-actions.ts#uploadMediaAction': {
    setup: withLibrary,
    call: ({ projectId }) =>
      action(() => {
        const data = new FormData();
        data.set('file', new File([IMAGE], 'new.png', { type: 'image/png' }));
        return uploadMediaAction(projectId, null, data);
      }),
  },
  'action app/projects/site-actions.ts#commitSiteAction': {
    setup: connected,
    call: ({ projectId }) =>
      action(async () => {
        const text = JSON.stringify({ version: 1, engine: 'astro', collections: [] });
        const result = await commitSiteAction(projectId, null, null, form({ text }));
        return result ?? { ok: true };
      }),
  },
  'page /projects/[projectId]/token': {
    call: (target) => page(() => TokenPage(params(target))),
  },
  'action app/projects/actions.ts#editProjectAction': {
    call: ({ projectId }) =>
      action(() =>
        editProjectAction(projectId, null, form({ name: 'Taken over', description: 'Mine now' })),
      ),
  },
  'action app/projects/actions.ts#changeRoleAction': {
    call: ({ projectId, otherId }) =>
      action(() => changeRoleAction(projectId, otherId, null, form({ role: 'editor' }))),
  },
  'action app/projects/actions.ts#inviteAction': {
    call: ({ projectId }) =>
      action(() =>
        inviteAction(projectId, null, form({ email: 'new@example.com', role: 'editor' })),
      ),
  },
  'action app/projects/actions.ts#revokeInvitationAction': {
    call: ({ projectId, invitationId }) =>
      action(() => revokeInvitationAction(projectId, invitationId, null, form({}))),
  },
  'action app/projects/lifecycle-actions.ts#deleteProjectAction': {
    call: ({ projectId, name }) =>
      action(() => deleteProjectAction(projectId, null, form({ name }))),
  },
  'action app/projects/lifecycle-actions.ts#handOverAction': {
    call: ({ projectId, otherId }) =>
      action(() => handOverAction(projectId, otherId, null, form({}))),
  },
  'action app/projects/lifecycle-actions.ts#leaveProjectAction': {
    call: ({ projectId }) => action(() => leaveProjectAction(projectId, null, form({}))),
  },
  'action app/projects/lifecycle-actions.ts#removeMemberAction': {
    call: ({ projectId, otherId }) =>
      action(() => removeMemberAction(projectId, otherId, null, form({}))),
  },
  'action app/projects/token-actions.ts#connectRepositoryAction': {
    call: ({ projectId }) =>
      action(() =>
        connectRepositoryAction(
          projectId,
          null,
          form({ repository: 'asha/site', branch: '', token: TOKENS.owner }),
        ),
      ),
  },
  'action app/projects/token-actions.ts#setSharingAction': {
    setup: connected,
    call: ({ projectId }) =>
      action(() => setSharingAction(projectId, null, form({ shared: 'on' }))),
  },
  'action app/projects/token-actions.ts#saveTokenAction': {
    setup: connected,
    call: ({ projectId }) =>
      action(() => saveTokenAction(projectId, null, form({ token: TOKENS.editor }))),
  },
  'action app/projects/token-actions.ts#removeTokenAction': {
    // A token of the person's own to remove, for those who may have one.
    setup: async (target, person) => {
      await connected(target);
      if (person) {
        await saveOwnToken(deps(), person.id, target.projectId, { token: TOKENS.editor });
      }
    },
    call: ({ projectId }) => action(() => removeTokenAction(projectId, null, form({}))),
  },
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
    github = await startGitHub();
    acting.config = {
      url: 'http://localhost:3008',
      mail: undefined,
      github: { apiUrl: github.url },
      keys: testRing(),
      limits: { projectsPerPerson: 1000, mediaFileMegabytes: 10 },
    };
    github.createRepository({
      owner: 'asha',
      name: 'library',
      collaborators: ['ben'],
      files: {
        'plainwrite.json': LIBRARY_MODEL,
        'src/assets/hero.png': IMAGE,
        'src/content/blog/post.md': POST,
      },
    });
    for (const name of ['owner', 'editor', 'contributor', 'stranger', 'other'] as const) {
      const account = { id: `account-${name}`, name, email: `${name}@example.com` };
      people[name] = await ensurePerson(database, account);
    }
    owner = people.owner;
  });
  afterAll(async () => {
    await github.close();
    await store.close();
  });

  // A project of its own for each test, with a member of every role, so that what one changes the next does not see.
  beforeEach(async () => {
    made += 1;
    // One test's tries at a limit are not the next's.
    await dbRun(database, sql`DELETE FROM ${appTable(database, 'rate_bucket')}`);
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
      name: `Project ${made}`,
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
    tokens: await dbAll(
      database,
      sql`SELECT * FROM ${appTable(database, 'github_token')} WHERE project_id = ${target.projectId} ORDER BY id`,
    ),
    drafts: await dbAll(
      database,
      sql`SELECT * FROM ${appTable(database, 'draft')} WHERE project_id = ${target.projectId} ORDER BY id`,
    ),
    notices: await dbAll(
      database,
      sql`SELECT person_id, kind FROM ${appTable(database, 'notice')} WHERE project_id = ${target.projectId} ORDER BY id`,
    ),
  });

  it('has a call for everything of a project that is listed, and no other', () => {
    expect(Object.keys(CALLS).sort()).toEqual(
      ofProjects.map((entry) => `${entry.kind} ${entry.address}`).sort(),
    );
  });

  describe.each(ofProjects)('$kind $address', (entry) => {
    const found = () => {
      const call = CALLS[`${entry.kind} ${entry.address}`];
      if (!call) throw new Error('no call for this entry');
      return call;
    };
    const refused: readonly (Role | 'stranger')[] = [
      'stranger',
      ...(['owner', 'editor', 'contributor'] as const).filter(
        (role) => !MAY[entry.who].includes(role),
      ),
    ];

    it.each(refused)('is not found, and changes nothing, for: %s', async (who) => {
      acting.person = people[who];
      await found().setup?.(target, people[who]);
      const before = await state();
      const asked = github.requests.length;
      await expect(found().call(target)).resolves.toBe('not-found');
      await expect(state()).resolves.toEqual(before);
      expect(github.requests).toHaveLength(asked);
    });

    it.each(MAY[entry.who])('answers the %s', async (role) => {
      acting.person = people[role];
      await found().setup?.(target, people[role]);
      await expect(found().call(target)).resolves.toBe('answered');
    });
  });
});
