import { index, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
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
