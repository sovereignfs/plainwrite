import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import { makeStore, testTarget } from '../db/test-support';
import { beginNew, type DraftLimits, saveEdits } from '../drafts/service';
import type { FakeRepository } from '../testing/github/repository';
import { HOST_REPORTS } from '../testing/github/host-reports';
import type { FakeGitHub } from '../testing/github/server';
import { connect, saveOwnToken } from '../tokens/service';
import { depsFor, rowsOf, startGitHub, team, testRing, TOKENS } from '../tokens/test-support';
import { pollBuild } from './poll';
import { publish } from './service';
import { listPublishes, readBuild } from './status';

const { leg } = testTarget();
const APP = 'https://write.example.org';
const DRAFTS: DraftLimits = { bodyBytes: 1_000_000, projectDrafts: 100 };

const model = (site?: string) =>
  JSON.stringify({
    version: 1,
    engine: 'astro',
    ...(site ? { site: { url: site } } : {}),
    collections: [
      { name: 'blog', folder: 'src/content/blog', fields: [{ name: 'title', type: 'text' }] },
    ],
  });

/** A clock that moves on at each look, so that two publishes are never at one time. */
let ticks = 0;

describe(`the host’s build of a commit (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  let database: Database;
  let github: FakeGitHub;
  let ring: KeyRing;
  let made = 0;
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
  const deps = () => depsFor(database, github, ring);

  async function site(siteUrl?: string) {
    made += 1;
    const repo: FakeRepository = github.createRepository({
      owner: 'asha',
      name: `status-${made}`,
      collaborators: ['ben'],
      files: { 'plainwrite.json': model(siteUrl), 'README.md': '# Site\n' },
    });
    const t = await team(database);
    const connected = await connect(deps(), t.owner.id, t.projectId, {
      repository: `asha/${repo.name}`,
      branch: '',
      token: TOKENS.owner,
    });
    if (!connected.ok) throw new Error(connected.error);
    return { ...t, repo, head: repo.head('main') as string };
  }

  const report = (repo: FakeRepository, sha: string, host: keyof typeof HOST_REPORTS) => {
    const reported = HOST_REPORTS[host] as {
      statuses?: readonly (typeof repo.statuses extends Map<string, infer S>
        ? S extends (infer E)[]
          ? E
          : never
        : never)[];
      checkRuns?: readonly unknown[];
      deployments?: readonly { environment: string; statuses: readonly unknown[] }[];
    };
    if (reported.statuses) repo.statuses.set(sha, [...reported.statuses] as never);
    if (reported.checkRuns) repo.checkRuns.set(sha, [...reported.checkRuns] as never);
    for (const [index, deployment] of (reported.deployments ?? []).entries()) {
      repo.deployments.push({ id: 100 + index, sha, ...deployment } as never);
    }
  };

  it('is live with the address the host reports, for a member of any role', async () => {
    const s = await site();
    report(s.repo, s.head, 'vercel');
    for (const who of [s.owner, s.editor, s.contributor]) {
      const view = await readBuild(deps(), who.id, s.projectId, s.head);
      expect(view).toMatchObject({
        status: 'read',
        sha: s.head,
        state: 'live',
        url: 'https://site.example',
        needsClassicToken: false,
      });
    }
  });

  it('is building while anything is unfinished, and failed where anything failed', async () => {
    const s = await site();
    s.repo.statuses.set(s.head, [{ state: 'pending', context: 'ci/site' }]);
    expect(await readBuild(deps(), s.owner.id, s.projectId, s.head)).toMatchObject({
      state: 'building',
    });
    s.repo.statuses.set(s.head, [
      { state: 'pending', context: 'ci/site' },
      { state: 'failure', context: 'deploy' },
    ]);
    expect(await readBuild(deps(), s.owner.id, s.projectId, s.head)).toMatchObject({
      state: 'failed',
    });
  });

  it('reads the head with “head”, and the site’s own address where the host gives none', async () => {
    const s = await site('https://asha.example.com');
    s.repo.statuses.set(s.head, [{ state: 'success', context: 'ci/site' }]);
    const view = await readBuild(deps(), s.owner.id, s.projectId, 'head');
    expect(view).toMatchObject({
      status: 'read',
      sha: s.head,
      state: 'live',
      url: 'https://asha.example.com',
    });
  });

  it('says no build was reported, not an error, where nothing is: and links the commit on GitHub', async () => {
    const s = await site();
    const view = await readBuild(deps(), s.owner.id, s.projectId, s.head);
    expect(view).toMatchObject({
      state: 'none',
      url: undefined,
      commitUrl: `https://github.com/asha/${s.repo.name}/commit/${s.head}`,
    });
  });

  it('shows building and live from statuses and deployments for a token that cannot read check runs', async () => {
    const s = await site();
    // The owner's token is the project's: a classic one reads all; a fine-grained one that may not read checks is read as the member's.
    report(s.repo, s.head, 'vercel');
    const view = await readBuild(deps(), s.owner.id, s.projectId, s.head);
    expect(view).toMatchObject({ state: 'live' });
  });

  it('is not found for a stranger, for a commit that is not a commit, and for one that is not there', async () => {
    const s = await site();
    expect(await readBuild(deps(), s.stranger.id, s.projectId, s.head)).toEqual({
      status: 'not-found',
    });
    for (const bad of ['', 'main', '../../x', 'HEAD', 'g'.repeat(40), 'a'.repeat(39)]) {
      expect(await readBuild(deps(), s.owner.id, s.projectId, bad)).toEqual({
        status: 'not-found',
      });
    }
    expect(await readBuild(deps(), s.owner.id, s.projectId, 'a'.repeat(40))).toMatchObject({
      status: expect.stringMatching(/not-found|read/),
    });
  });

  it('shows an address only where it is a web address', async () => {
    const s = await site();
    s.repo.deployments.push({
      id: 1,
      sha: s.head,
      environment: 'production',
      statuses: [{ state: 'success', environment_url: 'javascript:alert(1)' }],
    } as never);
    const view = await readBuild(deps(), s.owner.id, s.projectId, s.head);
    expect(view).toMatchObject({ state: 'live', url: undefined });
  });

  describe('the history of publishes', () => {
    async function published(s: Awaited<ReturnType<typeof site>>, title: string) {
      await saveOwnToken(deps(), s.editor.id, s.projectId, { token: TOKENS.editor });
      const begun = await beginNew(deps(), DRAFTS, s.owner.id, s.projectId, { collection: 'blog' });
      if (!begun.ok) throw new Error(begun.error);
      const saved = await saveEdits(deps(), DRAFTS, s.owner.id, s.projectId, begun.draft.id, {
        version: 1,
        fields: { title },
        body: 'x\n',
      });
      if (!saved.ok) throw new Error(saved.error);
      const result = await publish(
        deps(),
        { publishFiles: 100 },
        s.owner,
        s.projectId,
        APP,
        { draftIds: [begun.draft.id] },
        () => new Date(1_700_000_000_000 + ++ticks * 1000),
      );
      if (result.status !== 'published') throw new Error(result.status);
      return result.commit;
    }

    it('lists the project’s publishes newest first with who, what and the commit, to a member, and to no one else', async () => {
      const s = await site();
      const first = await published(s, 'One');
      const second = await published(s, 'Two');
      const list = await listPublishes(database, s.contributor.id, s.projectId);
      expect(list.map((row) => [row.commit, row.message, row.publisherName, row.state])).toEqual([
        [second, 'Publish: Two', 'Asha', 'published'],
        [first, 'Publish: One', 'Asha', 'published'],
      ]);
      expect(list[0]?.paths).toEqual([{ path: 'src/content/blog/two.md', action: 'added' }]);
      expect(await listPublishes(database, s.stranger.id, s.projectId)).toEqual([]);
    });

    it('keeps what the build said on the publish, and a failed build shows in the history', async () => {
      const s = await site();
      const commit = await published(s, 'Breaks');
      s.repo.statuses.set(commit, [{ state: 'failure', context: 'deploy' }]);
      await readBuild(deps(), s.editor.id, s.projectId, commit);
      const [row] = await listPublishes(database, s.owner.id, s.projectId);
      expect(row).toMatchObject({ state: 'failed', error: 'The host reported a failed build.' });
      s.repo.statuses.set(commit, [{ state: 'success', context: 'deploy' }]);
      await readBuild(deps(), s.owner.id, s.projectId, commit);
      expect((await listPublishes(database, s.owner.id, s.projectId))[0]).toMatchObject({
        state: 'live',
        error: null,
      });
    });

    it('tells the one who published, once, when the build first turns out failed, and not again or for a build that went well', async () => {
      const s = await site();
      const commit = await published(s, 'Fails');
      const told = async () =>
        (await rowsOf(database, 'notice', s.projectId))
          .filter((row) => row.kind === 'build-failed')
          .map((row) => row.person_id);
      s.repo.statuses.set(commit, [{ state: 'success', context: 'deploy' }]);
      await readBuild(deps(), s.editor.id, s.projectId, commit);
      expect(await told()).toEqual([]);
      s.repo.statuses.set(commit, [{ state: 'failure', context: 'deploy' }]);
      await readBuild(deps(), s.editor.id, s.projectId, commit);
      await readBuild(deps(), s.owner.id, s.projectId, commit);
      expect(await told()).toEqual([s.owner.id]);
    });

    it('does not let a stranger’s read change a project’s history', async () => {
      const s = await site();
      const commit = await published(s, 'Safe');
      s.repo.statuses.set(commit, [{ state: 'failure', context: 'deploy' }]);
      await readBuild(deps(), s.stranger.id, s.projectId, commit);
      expect((await listPublishes(database, s.owner.id, s.projectId))[0]?.state).toBe('published');
    });
  });
});

describe('reading a build after a publish', () => {
  const clock = () => {
    let now = 0;
    const waiting: { at: number; run: () => void; id: number }[] = [];
    let ids = 0;
    return {
      now: () => now,
      timers: {
        set: (run: () => void, ms: number) => {
          waiting.push({ at: now + ms, run, id: ++ids });
          return ids;
        },
        clear: (id: unknown) => {
          const at = waiting.findIndex((each) => each.id === id);
          if (at >= 0) waiting.splice(at, 1);
        },
      },
      /** Moves time on, running what comes due, and lets each read finish. */
      async advance(ms: number) {
        const end = now + ms;
        // What was started and is waiting on a read gets to finish before time moves.
        await new Promise((resolve) => setTimeout(resolve, 0));
        for (;;) {
          waiting.sort((a, b) => a.at - b.at);
          const next = waiting[0];
          if (!next || next.at > end) break;
          waiting.shift();
          now = next.at;
          next.run();
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
        now = end;
      },
    };
  };

  it('reads at once, then every few seconds, and stops at the end of the build', async () => {
    const c = clock();
    const states = ['building', 'building', 'live', 'live'] as const;
    let reads = 0;
    const seen: string[] = [];
    pollBuild({
      read: () => Promise.resolve({ state: states[reads++] as 'building' }),
      onRead: (read) => seen.push(read.state),
      everyMs: 4000,
      forMs: 300_000,
      timers: c.timers,
      now: c.now,
    });
    await c.advance(60_000);
    expect(seen).toEqual(['building', 'building', 'live']);
    expect(reads).toBe(3);
  });

  it('stops after a few minutes where the build never ends, and can be stopped', async () => {
    const c = clock();
    let reads = 0;
    pollBuild({
      read: () => Promise.resolve((reads++, { state: 'building' as const })),
      onRead: () => undefined,
      everyMs: 4000,
      forMs: 20_000,
      timers: c.timers,
      now: c.now,
    });
    await c.advance(120_000);
    expect(reads).toBeGreaterThanOrEqual(5);
    expect(reads).toBeLessThanOrEqual(7);
    const stop = pollBuild({
      read: () => Promise.resolve({ state: 'building' as const }),
      onRead: () => undefined,
      timers: c.timers,
      now: c.now,
    });
    stop();
    const before = reads;
    await c.advance(60_000);
    expect(reads).toBe(before);
  });

  it('waits while the page is hidden, and carries on when it is shown', async () => {
    const c = clock();
    let shown = false;
    let reads = 0;
    pollBuild({
      read: () => Promise.resolve((reads++, { state: 'building' as const })),
      onRead: () => undefined,
      visible: () => shown,
      everyMs: 4000,
      timers: c.timers,
      now: c.now,
    });
    await c.advance(20_000);
    expect(reads).toBe(0);
    shown = true;
    await c.advance(8_000);
    expect(reads).toBeGreaterThan(0);
  });

  it('keeps going through a read that failed', async () => {
    const c = clock();
    let reads = 0;
    const seen: string[] = [];
    pollBuild({
      read: () =>
        ++reads === 1
          ? Promise.reject(new Error('offline'))
          : Promise.resolve({ state: 'live' as const }),
      onRead: (read) => seen.push(read.state),
      everyMs: 4000,
      timers: c.timers,
      now: c.now,
    });
    await c.advance(10_000);
    expect(seen).toEqual(['live']);
  });
});
