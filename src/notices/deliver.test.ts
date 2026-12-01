import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import { dbAll, dbRun } from '../db/exec';
import { appTable } from '../db/tables';
import { makeStore, testTarget } from '../db/test-support';
import { MemoryMailer } from '../mail/memory';
import { team } from '../tokens/test-support';
import { coreWorld, type CoreWorld } from '../testing/core/world';
import { type Channels, deliverNotices } from './deliver';
import { raiseNotice } from './raise';
import { listNotices } from './store';

/** What reaches whom (DESIGN.md §13.2): hosted, core's bell, email and activity; alone, mail; and Plainwrite's own bell always. */
const { leg } = testTarget();
const APP = 'https://write.example.org';

describe(`telling people (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  let world: CoreWorld;
  beforeAll(async () => {
    store = await makeStore();
    database = store.database;
    world = coreWorld();
  });
  afterAll(() => store.close());

  /** The person's id at core, by their account: what the sign-in's own store would say. */
  const subs = new Map<string, string>();
  const hosted = (over: Partial<Channels> = {}): Channels => ({
    core: world.sovereign.app,
    subOf: (accountId) => Promise.resolve(subs.get(accountId)),
    mailer: undefined,
    appUrl: APP,
    ...over,
  });

  async function setup() {
    const t = await team(database);
    const sub = `sub-${t.editor.id}`;
    subs.set(t.editor.accountId, sub);
    world.core.addPerson({ sub, email: t.editor.email, name: t.editor.name } as never);
    return { ...t, sub };
  }
  const raise = (
    t: Awaited<ReturnType<typeof setup>>,
    kind: Parameters<typeof raiseNotice>[1]['kind'],
    now = Date.now(),
  ) => raiseNotice(database, { personId: t.editor.id, projectId: t.projectId, kind }, now);
  const sentTo = (sub: string) => ({
    notifications: world.core.notificationsSent.filter(
      (each) => (each as { to?: string }).to === sub || JSON.stringify(each).includes(sub),
    ),
    emails: world.core.emailsSent.filter((each) => JSON.stringify(each).includes(sub)),
    activity: world.core.activityRecorded.filter((each) => JSON.stringify(each).includes(sub)),
  });

  it('hosted: reaches core’s bell, its email and the person’s activity there, and is in Plainwrite’s bell as well', async () => {
    const t = await setup();
    await raise(t, 'sharing-off');
    expect(await deliverNotices(database, hosted())).toBeGreaterThanOrEqual(1);
    const got = sentTo(t.sub);
    expect(got.notifications).toHaveLength(1);
    expect(JSON.stringify(got.notifications[0])).toContain(
      'The owner stopped sharing their GitHub token',
    );
    expect(JSON.stringify(got.notifications[0])).toContain(`${APP}/projects/${t.projectId}/token`);
    expect(got.emails).toHaveLength(1);
    expect(got.activity).toHaveLength(1);
    expect((await listNotices(database, t.editor.id)).map((notice) => notice.kind)).toEqual([
      'sharing-off',
    ]);
  });

  it('hosted: a notice that is only for the bell is not mailed, and still reaches core’s bell', async () => {
    const t = await setup();
    await raise(t, 'draft-ready');
    await deliverNotices(database, hosted());
    const got = sentTo(t.sub);
    expect(got.notifications).toHaveLength(1);
    expect(got.emails).toHaveLength(0);
  });

  it('is handed on once: a second run, or a second process at once, sends nothing more', async () => {
    const t = await setup();
    await raise(t, 'token-refused');
    const [one, two] = await Promise.all([
      deliverNotices(database, hosted()),
      deliverNotices(database, hosted()),
    ]);
    expect(one + two).toBeGreaterThanOrEqual(1);
    expect(sentTo(t.sub).notifications).toHaveLength(1);
    expect(await deliverNotices(database, hosted())).toBe(0);
    expect(sentTo(t.sub).notifications).toHaveLength(1);
  });

  it('hosted: core refusing or not answering changes nothing but that call, and the notice stays in the bell', async () => {
    const t = await setup();
    await raise(t, 'token-expires-day');
    world.core.fail({ kind: 'status', status: 403 }, { target: 'api', times: 3 });
    await expect(deliverNotices(database, hosted())).resolves.toBeGreaterThanOrEqual(1);
    world.core.heal();
    expect((await listNotices(database, t.editor.id)).map((notice) => notice.kind)).toEqual([
      'token-expires-day',
    ]);
    expect(sentTo(t.sub).notifications).toHaveLength(0);
  });

  it('hosted: a person who did not come through core is told nothing by core, and nothing is sent to another person’s id', async () => {
    const t = await setup();
    subs.delete(t.editor.accountId);
    await raise(t, 'sharing-off');
    const before = world.core.notificationsSent.length;
    await deliverNotices(database, hosted());
    expect(world.core.notificationsSent.length).toBe(before);
  });

  it('alone: mails what is worth mailing, with the link, and not what is only for the bell', async () => {
    const t = await setup();
    const mailer = new MemoryMailer();
    await raise(t, 'sharing-off');
    await raise(t, 'draft-ready');
    await deliverNotices(database, { core: undefined, mailer, appUrl: APP });
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({
      to: t.editor.email,
      subject: 'The owner stopped sharing their GitHub token',
    });
    expect(mailer.sent[0]?.text).toContain(`${APP}/projects/${t.projectId}/token`);
    expect((await listNotices(database, t.editor.id)).map((notice) => notice.kind).sort()).toEqual([
      'draft-ready',
      'sharing-off',
    ]);
  });

  it('alone, with no mail: the bell alone, and nothing fails', async () => {
    const t = await setup();
    await raise(t, 'sharing-off');
    await expect(
      deliverNotices(database, { core: undefined, mailer: undefined, appUrl: APP }),
    ).resolves.toBeGreaterThanOrEqual(1);
    expect(await listNotices(database, t.editor.id)).toHaveLength(1);
  });

  it('alone: a mail server that does not take it changes nothing else', async () => {
    const t = await setup();
    const mailer = new MemoryMailer();
    mailer.failNext = 1;
    await raise(t, 'token-refused');
    await expect(
      deliverNotices(database, { core: undefined, mailer, appUrl: APP }),
    ).resolves.toBeGreaterThanOrEqual(1);
    expect(await listNotices(database, t.editor.id)).toHaveLength(1);
  });

  it('tells no one who has left, and sends nothing late: one older than a week stays in the bell only', async () => {
    const t = await setup();
    const mailer = new MemoryMailer();
    await raise(t, 'sharing-off', Date.now() - 8 * 24 * 60 * 60 * 1000);
    await deliverNotices(database, { core: undefined, mailer, appUrl: APP });
    expect(mailer.sent).toHaveLength(0);
    const leaver = await setup();
    await raise(leaver, 'token-refused');
    await dbRun(
      database,
      sql`UPDATE ${appTable(database, 'person')} SET deleted_at = 1, email = '' WHERE id = ${leaver.editor.id}`,
    );
    await deliverNotices(database, { core: undefined, mailer, appUrl: APP });
    expect(mailer.sent).toHaveLength(0);
    // The notice was claimed all the same: it is not looked at again.
    const left = await dbAll(
      database,
      sql`SELECT 1 FROM ${appTable(database, 'notice')} WHERE person_id = ${leaver.editor.id} AND delivered_at IS NOT NULL`,
    );
    expect(left).toHaveLength(1);
  });
});
