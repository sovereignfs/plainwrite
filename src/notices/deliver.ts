import { sql } from 'drizzle-orm';
import type { Sovereign } from '@sovereignfs/sdk';
import type { Database } from '../db/client';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';
import type { Mailer } from '../mail/mailer';
import type { NoticeKind } from './raise';
import { wordsFor } from './words';

/**
 * **Telling people** (DESIGN.md §13.2): a notice is in Plainwrite's own bell from the moment it is raised, whatever else happens. This hands
 * each to where else it can reach the person, once: hosted, **core's bell, its email and the person's activity there**
 * (`notifications:send`, `email:send`, `activity:write`); alone, **mail**, if there is a mail server, for the kinds that are worth one. **A call
 * that fails or is refused changes nothing but itself:** the notice stays in the bell, and nothing else is told. Each notice is claimed in the
 * database, so that two runs, or two processes, send it once; one older than a week is not sent late.
 */
export interface Channels {
  /** Core's calls as the app, in suite mode. */
  readonly core: Sovereign['app'] | undefined;
  /** The person's id at core (their `sub`), from the account they signed in through core with; nothing for one who did not. */
  readonly subOf?: ((accountId: string) => Promise<string | undefined>) | undefined;
  readonly mailer: Mailer | undefined;
  /** Where Plainwrite is, for the links in what is sent. */
  readonly appUrl: string;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MOST_AT_ONCE = 100;

interface Claimed {
  id: string;
  personId: string;
  projectId: string | null;
  kind: NoticeKind;
}

interface Whom {
  accountId: string | null;
  sub: string | null;
  email: string | null;
  deleted: number | string | null;
}

/** How many notices were handed on. */
export async function deliverNotices(
  database: Database,
  channels: Channels,
  now: number = Date.now(),
): Promise<number> {
  const notice = appTable(database, 'notice');
  // Claimed and read in one statement: whoever claims it sends it.
  const claimed = await dbAll<Claimed>(
    database,
    sql`UPDATE ${notice} SET delivered_at = ${now}
        WHERE id IN (SELECT id FROM ${notice} WHERE delivered_at IS NULL AND created_at > ${now - WEEK_MS} ORDER BY created_at LIMIT ${MOST_AT_ONCE})
          AND delivered_at IS NULL
        RETURNING id, person_id AS "personId", project_id AS "projectId", kind`,
  );
  let handed = 0;
  for (const each of claimed) {
    // One notice that cannot be handed on (the database, a person's row) must not cost the others theirs, which are already claimed.
    try {
      await hand(database, channels, each);
      handed += 1;
    } catch {
      // It stays in the person's bell, which is where a notice always is; what it cannot reach is nothing else's failure.
    }
  }
  return handed;
}

async function hand(database: Database, channels: Channels, each: Claimed): Promise<void> {
  const [whom] = await dbAll<Whom>(
    database,
    sql`SELECT account_id AS "accountId", core_sub AS sub, email, deleted_at AS deleted FROM ${appTable(database, 'person')} WHERE id = ${each.personId}`,
  );
  // Someone who has left is told nothing.
  if (!whom || whom.deleted !== null) return;
  const [project] =
    each.projectId === null
      ? []
      : await dbAll<{ id: string; name: string }>(
          database,
          sql`SELECT id, name FROM ${appTable(database, 'project')} WHERE id = ${each.projectId} AND deleted_at IS NULL`,
        );
  const words = wordsFor({ kind: each.kind, project });
  const link = new URL(words.path, channels.appUrl).href;

  const { core } = channels;
  const sub = core
    ? (whom.sub ??
      (whom.accountId ? await channels.subOf?.(whom.accountId).catch(() => undefined) : undefined))
    : undefined;
  if (core && sub) {
    // Each call by itself: core refusing one, or not being there, leaves the rest and the notice in the bell.
    const calls: (() => Promise<unknown>)[] = [
      () =>
        core.notifications.send({
          to: sub,
          title: words.title,
          body: words.body,
          url: link,
          key: each.id,
        }),
      ...(words.mail
        ? [
            () =>
              core.email.sendToUser({
                to: sub,
                subject: words.title,
                body: words.body,
                link,
                key: each.id,
              }),
          ]
        : []),
      () => core.activity.log({ to: sub, summary: words.title, link, key: each.id }),
    ];
    for (const call of calls) await call().catch(() => undefined);
    return;
  }
  if (channels.mailer && words.mail && whom.email) {
    await channels.mailer
      .send({ to: whom.email, subject: words.title, text: `${words.body}\n\n${link}\n` })
      .catch(() => undefined);
  }
}
