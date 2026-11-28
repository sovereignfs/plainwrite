import { index, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { counter, epochMs, id, ref } from './columns';

/**
 * What the server holds in the app store (`plainwrite`, DESIGN.md §18). An account is the sign-in's, in the other store, so a reference to
 * one is by value; there are no foreign keys, and every deletion names what it deletes. Each task adds its tables here, with its migration.
 */

/**
 * Counts for rate limits, in the database so that a limit holds across every process: a key, when its window began, and how many have been
 * counted in it. Swept when a window is long over.
 */
export const rateBucket = sqliteTable(
  'rate_bucket',
  {
    key: id('key'),
    windowStart: epochMs('window_start').notNull(),
    count: counter('count').notNull(),
  },
  (table) => [index('rate_bucket_window_idx').on(table.windowStart)],
);

/**
 * Someone who appears in projects (DESIGN.md §18.2): every account has exactly one, made with it (`src/people/`). `account_id` is the
 * sign-in's user id, a reference by value, and null once the account is deleted; `core_sub` is the person's id at core.
 */
export const person = sqliteTable(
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

/**
 * A project (DESIGN.md §12): one site, under a name. The repository it is connected to comes with connecting it. `owner_id` is its one
 * owner, who has a `member` row with that role as well.
 */
export const project = sqliteTable(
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

/**
 * Who is in a project, and as what (DESIGN.md §12). **Every statement that reaches something of a project joins this** (§5.2,
 * `src/access/membership.ts`).
 */
export const member = sqliteTable(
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

/**
 * An invitation to a project (DESIGN.md §12): a link, to an address, with the role whoever accepts it gets. The token is 32 random bytes and
 * **only its hash is stored**, so a read of the database makes no link; it is good until `expires_at`, for one acceptance (`accepted_by`,
 * set by the statement that claims it), unless revoked. Waiting means none of the three.
 */
export const invitation = sqliteTable(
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

/**
 * What was read of a project's repository, kept by the SHA it was read at, which never changes (DESIGN.md §5, §7.1): a cache and nothing
 * else, so deleting any of it loses nothing. Keyed by the project too, so that what one project's token read is only that project's, and a
 * project's deletion takes its rows. Pruned when long unread.
 */
export const repoCache = sqliteTable(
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
