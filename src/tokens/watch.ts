import { sql, type SQL } from 'drizzle-orm';
import { fingerprintOfSealed } from '../crypto/envelope';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { dbAll, transaction } from '../db/exec';
import { appTable } from '../db/tables';
import { type NoticeKind, raiseNotice } from '../notices/raise';
import { moveToCurrentKey } from './secret';

/**
 * What is watched over stored tokens (DESIGN.md §11.2), by a job: their owners are told 7 days and 1 day before one ends, and when GitHub
 * has refused one, **each once**; and while the key is being changed, each is sealed anew. It compares what is stored and asks GitHub
 * nothing. Safe to run twice and from two processes: a notice is raised by whoever claims it, in one transaction.
 */
export const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEK_MS = 7 * DAY_MS;

interface Due {
  id: string;
  personId: string;
  projectId: string;
}

/**
 * Raises one kind of notice for every token it is due for. `claim` sets what says it was raised, and holds the same condition as the
 * search, so that of two processes one raises it.
 */
async function raise(
  database: Database,
  kind: NoticeKind,
  due: SQL,
  set: SQL,
  now: number,
): Promise<void> {
  const table = appTable(database, 'github_token');
  const rows = await dbAll<Due>(
    database,
    sql`SELECT id, person_id AS "personId", project_id AS "projectId" FROM ${table} WHERE ${due}`,
  );
  for (const row of rows) {
    await transaction(database, async (tx) => {
      const won = await dbAll(
        tx,
        sql`UPDATE ${appTable(tx, 'github_token')} SET ${set} WHERE id = ${row.id} AND ${due} RETURNING id`,
      );
      if (won.length > 0) {
        await raiseNotice(tx, { personId: row.personId, projectId: row.projectId, kind }, now);
      }
    });
  }
}

export async function watchTokens(database: Database, ring: KeyRing, now = Date.now()) {
  await moveKeys(database, ring);
  const ending = (within: number) =>
    sql`state = 'working' AND expires_at IS NOT NULL AND expires_at > ${now} AND expires_at <= ${now + within}`;
  // The nearer warning first: a token with less than a day left is told of once, as that.
  await raise(
    database,
    'token-expires-day',
    sql`${ending(DAY_MS)} AND warned_day_at IS NULL`,
    sql`warned_day_at = ${now}, warned_week_at = COALESCE(warned_week_at, CAST(${now} AS BIGINT))`,
    now,
  );
  await raise(
    database,
    'token-expires-week',
    sql`${ending(WEEK_MS)} AND warned_week_at IS NULL`,
    sql`warned_week_at = ${now}`,
    now,
  );
  await raise(
    database,
    'token-refused',
    sql`state = 'refused' AND refused_told_at IS NULL`,
    sql`refused_told_at = ${now}`,
    now,
  );
}

/** Seals under the current key every token still sealed under the previous one. */
async function moveKeys(database: Database, ring: KeyRing): Promise<void> {
  if (!ring.previous) return;
  const table = appTable(database, 'github_token');
  const rows = await dbAll<{ id: string; secret: string }>(
    database,
    sql`SELECT id, secret FROM ${table}`,
  );
  for (const row of rows) {
    if (fingerprintOfSealed(row.secret) !== ring.previous.fingerprint) continue;
    const moved = moveToCurrentKey(row.secret, row.id, ring);
    // Only while it is still what was read: a token saved meanwhile is already under the current key.
    await dbAll(
      database,
      sql`UPDATE ${table} SET secret = ${moved} WHERE id = ${row.id} AND secret = ${row.secret} RETURNING id`,
    );
  }
}
