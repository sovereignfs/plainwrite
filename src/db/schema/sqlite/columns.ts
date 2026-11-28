import { integer, text } from 'drizzle-orm/sqlite-core';

/**
 * The column vocabulary every table is written in, so that a kind of value has one representation on both dialects (DESIGN.md §18).
 * `schema/postgres/columns.ts` exports the same names; the schema parity test keeps the two in step. A table names these and never a
 * dialect's own type.
 *
 * - `id`        a row's key: text, a UUID made by the server.
 * - `ref`       a reference to another table's `id`: the same text, not a key itself.
 * - `epochMs`   a point in time as milliseconds since the epoch, a JS number: no time zones and no date parsing.
 * - `counter`   a 64-bit whole number that is a JS number: a count, a version.
 */
export const id = (name: string) => text(name).primaryKey();

export const ref = (name: string) => text(name);

export const epochMs = (name: string) => integer(name, { mode: 'number' });

export const counter = (name: string) => integer(name, { mode: 'number' });
