import { index, sqliteTable } from 'drizzle-orm/sqlite-core';
import { counter, epochMs, id } from './columns';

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
