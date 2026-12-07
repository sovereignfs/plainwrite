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

/**
 * A member's GitHub token for a project (DESIGN.md §11.2), sealed under the server's key to this row's id (`src/tokens/secret.ts`), with
 * only what may be shown of it in the clear. One a member a project. `warned_*` and `refused_told_at` are claimed once each, as the
 * notices about it are raised.
 */
export const githubToken = sqliteTable(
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

/**
 * Something a person is told (§13.2), by its kind: Plainwrite's bell shows them, and core's bell and mail, or Plainwrite's own mail, carry
 * them (`notices/deliver.ts`). Never a token, and no words of the repository's.
 */
export const notice = sqliteTable(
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

/**
 * An entry's unpublished change, kept here until it is published (DESIGN.md §8): one draft per entry per project, which every member who
 * may edit sees and continues. `path` is none for a new entry, whose file name comes only with publishing. `base_sha` is the blob the
 * entry's file had when the draft began, none for a new entry; the publish that would replace a changed file stops on the conflict
 * screen (§10.2). `version` counts saves, so a save made on top of a newer one is refused (§8). `ready` is the contributor's flag for
 * review (§13.2), not a workflow.
 */
export const draft = sqliteTable(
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
    // One draft per entry. A new entry has no path, and NULLs never collide, so many new entries may each have one.
    uniqueIndex('draft_entry_idx').on(table.projectId, table.collection, table.path),
    index('draft_project_idx').on(table.projectId, table.updatedAt),
  ],
);

/**
 * A publish: one commit of drafts to a project's branch (DESIGN.md §10.1), kept as its history (§14). `commit_sha` is the commit on the
 * branch; `published_by` is who pressed Publish, kept as their id and shown by their name, which stays when they leave; `token_id` is the
 * token that wrote it (§11.4), none once the token is deleted; `paths` is the JSON list of what it wrote and removed, with no content;
 * `message` is the commit's. `state` is what the host's build last said of the commit (§10.3): `published` until it is read, then
 * `building`, `live`, `failed` or `unreported`, with `error` holding the reason in words where it failed.
 */
export const publish = sqliteTable(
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
