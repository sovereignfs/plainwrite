import { index, primaryKey, pgSchema, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { APP_STORE } from '../../config';
import { counter, epochMs, id, ref } from './columns';

/** The app's schema; the sign-in's is `plainwrite_auth` (DESIGN.md §18.1). */
export const app = pgSchema(APP_STORE);

/** See `schema/sqlite/app.ts`. */
export const rateBucket = app.table(
  'rate_bucket',
  {
    key: id('key'),
    windowStart: epochMs('window_start').notNull(),
    count: counter('count').notNull(),
  },
  (table) => [index('rate_bucket_window_idx').on(table.windowStart)],
);

/** See `schema/sqlite/app.ts`. */
export const person = app.table(
  'person',
  {
    id: id('id'),
    accountId: ref('account_id'),
    coreSub: ref('core_sub'),
    name: text('name').notNull(),
    email: text('email').notNull(),
    commitName: text('commit_name'),
    commitEmail: text('commit_email'),
    deletedAt: epochMs('deleted_at'),
    createdAt: epochMs('created_at').notNull(),
    updatedAt: epochMs('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('person_account_id_idx').on(table.accountId),
    uniqueIndex('person_core_sub_idx').on(table.coreSub),
  ],
);

/** See `schema/sqlite/app.ts`. */
export const project = app.table(
  'project',
  {
    id: id('id'),
    name: text('name').notNull(),
    // What the site is, in a line, shown on the project's tile; none when its owner gave none (§12).
    description: text('description'),
    // What the site is built with, as its model last said when Plainwrite read it (`astro`), for the project's tile, which asks GitHub
    // nothing; none until a model has been read (§14).
    engine: text('engine'),
    ownerId: ref('owner_id').notNull(),
    // The repository, once the owner has connected it (§11.2): all four or none.
    provider: text('provider'),
    repoOwner: text('repo_owner'),
    repoName: text('repo_name'),
    branch: text('branch'),
    // Whether members who may publish do so with the owner's token (§11.3): 1 or 0.
    tokenShared: counter('token_shared').notNull().default(0),
    // Set when its owner deletes it: its members, tokens and invitations go at once, and a job takes the rest and then the row.
    deletedAt: epochMs('deleted_at'),
    createdAt: epochMs('created_at').notNull(),
    updatedAt: epochMs('updated_at').notNull(),
  },
  (table) => [index('project_owner_id_idx').on(table.ownerId)],
);

/** See `schema/sqlite/app.ts`. */
export const member = app.table(
  'member',
  {
    projectId: ref('project_id').notNull(),
    personId: ref('person_id').notNull(),
    role: text('role').notNull(),
    addedBy: ref('added_by'),
    addedAt: epochMs('added_at').notNull(),
  },
  (table) => [
    primaryKey({ name: 'member_pk', columns: [table.projectId, table.personId] }),
    index('member_person_id_idx').on(table.personId),
  ],
);

/** See `schema/sqlite/app.ts`. */
export const invitation = app.table(
  'invitation',
  {
    id: id('id'),
    projectId: ref('project_id').notNull(),
    email: text('email').notNull(),
    role: text('role').notNull(),
    tokenHash: text('token_hash').notNull(),
    createdBy: ref('created_by').notNull(),
    createdAt: epochMs('created_at').notNull(),
    expiresAt: epochMs('expires_at').notNull(),
    acceptedBy: ref('accepted_by'),
    acceptedAt: epochMs('accepted_at'),
    revokedAt: epochMs('revoked_at'),
  },
  (table) => [
    uniqueIndex('invitation_token_hash_idx').on(table.tokenHash),
    index('invitation_project_idx').on(table.projectId),
  ],
);

/** See `schema/sqlite/app.ts`. */
export const repoCache = app.table(
  'repo_cache',
  {
    projectId: ref('project_id').notNull(),
    kind: text('kind').notNull(),
    sha: text('sha').notNull(),
    value: text('value').notNull(),
    readAt: epochMs('read_at').notNull(),
  },
  (table) => [
    primaryKey({ name: 'repo_cache_pk', columns: [table.projectId, table.kind, table.sha] }),
    index('repo_cache_read_at_idx').on(table.readAt),
  ],
);

/** See `schema/sqlite/app.ts`. */
export const githubToken = app.table(
  'github_token',
  {
    id: id('id'),
    projectId: ref('project_id').notNull(),
    personId: ref('person_id').notNull(),
    secret: text('secret').notNull(),
    kind: text('kind').notNull(),
    login: text('login').notNull(),
    githubId: counter('github_id').notNull(),
    last4: text('last4').notNull(),
    expiresAt: epochMs('expires_at'),
    state: text('state').notNull(),
    checkedAt: epochMs('checked_at').notNull(),
    lastUsedAt: epochMs('last_used_at'),
    warnedWeekAt: epochMs('warned_week_at'),
    warnedDayAt: epochMs('warned_day_at'),
    refusedToldAt: epochMs('refused_told_at'),
    createdAt: epochMs('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('github_token_member_idx').on(table.projectId, table.personId),
    index('github_token_expires_idx').on(table.expiresAt),
  ],
);

/** See `schema/sqlite/app.ts`. */
export const notice = app.table(
  'notice',
  {
    id: id('id'),
    personId: ref('person_id').notNull(),
    projectId: ref('project_id'),
    kind: text('kind').notNull(),
    createdAt: epochMs('created_at').notNull(),
    readAt: epochMs('read_at'),
    /** When it was handed to core's bell and mail, or to mail, by the job that does (`notices/deliver.ts`); none until then. */
    deliveredAt: epochMs('delivered_at'),
  },
  (table) => [index('notice_person_idx').on(table.personId, table.createdAt)],
);

/** See `schema/sqlite/app.ts`. */
export const draft = app.table(
  'draft',
  {
    id: id('id'),
    projectId: ref('project_id').notNull(),
    collection: text('collection').notNull(),
    path: text('path'),
    newPath: text('new_path'),
    kind: text('kind').notNull(),
    baseSha: text('base_sha'),
    fields: text('fields').notNull(),
    body: text('body'),
    format: text('format'),
    ready: counter('ready').notNull().default(0),
    version: counter('version').notNull(),
    createdBy: ref('created_by').notNull(),
    updatedBy: ref('updated_by').notNull(),
    createdAt: epochMs('created_at').notNull(),
    updatedAt: epochMs('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('draft_entry_idx').on(table.projectId, table.collection, table.path),
    index('draft_project_idx').on(table.projectId, table.updatedAt),
  ],
);

/** See `schema/sqlite/app.ts`. */
export const publish = app.table(
  'publish',
  {
    id: id('id'),
    projectId: ref('project_id').notNull(),
    commitSha: text('commit_sha').notNull(),
    publishedBy: ref('published_by').notNull(),
    tokenId: ref('token_id'),
    paths: text('paths').notNull(),
    message: text('message').notNull(),
    state: text('state').notNull().default('published'),
    error: text('error'),
    createdAt: epochMs('created_at').notNull(),
  },
  (table) => [index('publish_project_idx').on(table.projectId, table.createdAt)],
);
