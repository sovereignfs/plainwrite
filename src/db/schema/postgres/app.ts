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
    ownerId: ref('owner_id').notNull(),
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
