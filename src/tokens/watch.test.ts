import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { dbAll, dbRun } from '../db/exec';
import { appTable } from '../db/tables';
import { makeStore, testTarget } from '../db/test-support';
import type { FakeGitHub } from '../testing/github/server';
import { openToken } from './secret';
import { connect } from './service';
import { depsFor, startGitHub, team, testRing, TOKENS } from './test-support';
import { DAY_MS, watchTokens, WEEK_MS } from './watch';

const { leg } = testTarget();

describe(`watching stored tokens (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  let github: FakeGitHub;
  let ring: KeyRing;
  beforeAll(async () => {
    store = await makeStore();
    database = store.database;
    github = await startGitHub();
    ring = testRing();
  });
  afterAll(async () => {
    await github.close();
    await store.close();
  });

  const NOW = 1_800_000_000_000;

  /** A connected project whose token ends at a time, or does not. */
  async function connected(expiresAt: number | null, state = 'working') {
    const t = await team(database);
    const outcome = await connect(depsFor(database, github, ring), t.owner.id, t.projectId, {
      repository: 'asha/site',
      branch: '',
      token: TOKENS.owner,
    });
    if (!outcome.ok) throw new Error(outcome.error);
    await dbRun(
      database,
      sql`UPDATE ${appTable(database, 'github_token')} SET expires_at = ${expiresAt}, state = ${state} WHERE project_id = ${t.projectId}`,
    );
    return t;
  }
  const notices = async (projectId: string) =>
    (
      await dbAll<{ kind: string; person_id: string }>(
        database,
        sql`SELECT kind, person_id FROM ${appTable(database, 'notice')} WHERE project_id = ${projectId} ORDER BY created_at, kind`,
      )
    ).map((notice) => notice.kind);

  it('tells the owner a week before and a day before, once each', async () => {
    const end = NOW + 30 * DAY_MS;
    const t = await connected(end);
    const at = async (time: number) => {
      await watchTokens(database, ring, time);
      return notices(t.projectId);
    };
    await expect(at(end - WEEK_MS - 1000)).resolves.toEqual([]);
    await expect(at(end - WEEK_MS + 1000)).resolves.toEqual(['token-expires-week']);
    await expect(at(end - WEEK_MS + 2000)).resolves.toEqual(['token-expires-week']);
    await expect(at(end - DAY_MS + 1000)).resolves.toEqual([
      'token-expires-week',
      'token-expires-day',
    ]);
    await expect(at(end - 1000)).resolves.toHaveLength(2);
    await expect(at(end + DAY_MS)).resolves.toHaveLength(2);
    const [row] = await dbAll<{ person_id: string }>(
      database,
      sql`SELECT person_id FROM ${appTable(database, 'notice')} WHERE project_id = ${t.projectId}`,
    );
    expect(row?.person_id).toBe(t.owner.id);
  });

  it('tells of a day alone when less than that is left, and of nothing without an end', async () => {
    const soon = await connected(NOW + DAY_MS / 2);
    const never = await connected(null);
    await watchTokens(database, ring, NOW);
    await watchTokens(database, ring, NOW + 1000);
    await expect(notices(soon.projectId)).resolves.toEqual(['token-expires-day']);
    await expect(notices(never.projectId)).resolves.toEqual([]);
  });

  it('tells once of a token GitHub refused', async () => {
    const t = await connected(null, 'refused');
    await watchTokens(database, ring, NOW);
    await watchTokens(database, ring, NOW + 1000);
    await expect(notices(t.projectId)).resolves.toEqual(['token-refused']);
  });

  it('raises each once when two processes watch at once', async () => {
    const t = await connected(NOW + DAY_MS / 2);
    await Promise.all([watchTokens(database, ring, NOW), watchTokens(database, ring, NOW)]);
    await expect(notices(t.projectId)).resolves.toEqual(['token-expires-day']);
  });

  it('warns afresh of a token saved in the place of one warned of', async () => {
    const t = await connected(NOW + DAY_MS / 2);
    await watchTokens(database, ring, NOW);
    await connect(depsFor(database, github, ring), t.owner.id, t.projectId, {
      repository: 'asha/site',
      branch: '',
      token: TOKENS.owner,
    });
    await dbRun(
      database,
      sql`UPDATE ${appTable(database, 'github_token')} SET expires_at = ${NOW + DAY_MS / 2} WHERE project_id = ${t.projectId}`,
    );
    await watchTokens(database, ring, NOW + 1000);
    await expect(notices(t.projectId)).resolves.toEqual(['token-expires-day', 'token-expires-day']);
  });

  it('seals every token anew while the key is being changed', async () => {
    await connected(null);
    const next = testRing(ring);
    await watchTokens(database, next, NOW);
    const rows = await dbAll<{ id: string; secret: string }>(
      database,
      sql`SELECT id, secret FROM ${appTable(database, 'github_token')}`,
    );
    expect(rows.length).toBeGreaterThan(0);
    // Each opens with the new key alone.
    const alone: KeyRing = { current: next.current };
    for (const row of rows) expect(openToken(row.secret, row.id, alone)).toBe(TOKENS.owner);
    ring = alone;
  });
});
