import { sql } from 'drizzle-orm';
import { ExportWriter, readExport } from '@sovereignfs/export';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import { dbRun } from '../db/exec';
import { appTable } from '../db/tables';
import { testTarget } from '../db/test-support';
import { MemoryMailer } from '../mail/memory';
import { personOfAccount, setCommitIdentity } from '../people/people';
import { acceptInvitation, createInvitation } from '../projects/invitations';
import { createProject } from '../projects/projects';
import { makeAuth, type TestAuth } from '../auth/test-support';
import { writeExportPart } from './export';

/**
 * The export of an account (DESIGN.md §16, task 9.2): what core gets back when it asks for a person's part is what §16 lists — the
 * account, its memberships, its commit identity and the drafts the person last wrote — in the real export format, checked as it is
 * read; never a token in any form; and nothing of anyone else.
 */
const { leg } = testTarget();
const LIMITS = { projectsPerPerson: 20, projectMembers: 50 };

/** Bytes of an export written the way `exportPart` writes one: the part declared, the records added, then finished and read back. */
async function writePart(
  app: Database,
  accountId: string,
  account: { name: string; email: string; createdAt: Date },
): Promise<{ bytes: Buffer; records: Map<string, unknown[]> }> {
  const writer = new ExportWriter({
    head: {
      format: 1,
      kind: 'person',
      producer: { name: 'plainwrite', version: '0.0.0-test' },
      app: 'plainwrite',
      sub: 'core-sub',
      takenAt: new Date().toISOString(),
    },
  });
  writer.addPart({ name: 'plainwrite', status: 'complete', version: '0.0.0-test' });
  // The format is a stream: the bytes are only written as they are taken, so the read runs beside the adding.
  const draining = (async () => {
    const chunks: Uint8Array[] = [];
    const reader = writer.readable.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    return Buffer.concat(chunks);
  })();
  await writeExportPart({ app, accountId, account, writer });
  await writer.finish();
  const bytes = await draining;
  const records = new Map<string, unknown[]>();
  await readExport(bytes, {
    onFile: async ({ path, body }) => {
      const text = Buffer.concat(await asyncToArray(body, (chunk) => Buffer.from(chunk))).toString(
        'utf8',
      );
      records.set(
        path,
        text
          .split('\n')
          .filter((line) => line !== '')
          .map((line) => JSON.parse(line) as unknown),
      );
    },
  });
  return { bytes, records };
}

async function asyncToArray<T, R>(body: AsyncIterable<T>, keep: (chunk: T) => R): Promise<R[]> {
  const kept: R[] = [];
  for await (const chunk of body) kept.push(keep(chunk));
  return kept;
}

const ACCOUNT = { name: 'Exporting Person', email: 'exporting.person@example.com' };
const OTHER = { name: 'Ed', email: 'editor@example.com' };
const COMMIT = 'commits@exporting.example';
const CREATED_AT = new Date('2026-01-01T00:00:00.000Z');

describe(`the export of an account (${leg})`, () => {
  let t: TestAuth;
  beforeAll(async () => {
    t = await makeAuth({ mailer: new MemoryMailer() });
  });
  afterAll(async () => t.close());

  /** An account made as a person makes one, with its ids. */
  async function account(name: string, email: string) {
    const reply = await t
      .client()
      .from(`10.1.1.${email.length}`)
      .post('/api/auth/sign-up/email', { name, email, password: 'correct horse battery' });
    expect(reply.status).toBe(200);
    const { rows } = await t.store.run('SELECT id FROM users WHERE email = ?', [email]);
    const accountId = String(rows[0]?.id);
    const person = await personOfAccount(t.app, accountId);
    if (!person) throw new Error('no person');
    return { accountId, personId: person.id };
  }

  const value = <T>(outcome: { ok: true; value: T } | { ok: false; error: string }): T => {
    if (!outcome.ok) throw new Error(outcome.error);
    return outcome.value;
  };

  it('holds the account, its commit identity, its memberships, and the drafts it last wrote, and nothing of anyone else', async () => {
    const leaver = await account(ACCOUNT.name, ACCOUNT.email);
    const ed = await account(OTHER.name, OTHER.email);

    // One project of their own, connected to a repository, and one of Ed's they joined as an editor.
    const mine = value(await createProject(t.app, leaver.personId, 'Mine', LIMITS));
    await dbRun(
      t.app,
      sql`UPDATE ${appTable(t.app, 'project')}
          SET provider = 'github', repo_owner = 'acme', repo_name = 'site', branch = 'main'
          WHERE id = ${mine.id}`,
    );
    const theirs = value(await createProject(t.app, ed.personId, 'Theirs', LIMITS));
    const invite = value(
      await createInvitation(t.app, ed.personId, theirs.id, {
        email: ACCOUNT.email,
        role: 'editor',
      }),
    );
    await acceptInvitation(t.app, leaver.personId, invite.token, LIMITS);
    await setCommitIdentity(t.app, leaver.personId, { name: 'EP', email: COMMIT });

    // Drafts: one they began and last wrote; one Ed began and they last wrote; one they began and Ed last wrote; one of Ed's alone.
    const draft = async (
      id: string,
      projectId: string,
      path: string,
      createdBy: string,
      updatedBy: string,
      at: number,
    ) => {
      await dbRun(
        t.app,
        sql`INSERT INTO ${appTable(t.app, 'draft')} (id, project_id, collection, path, kind, base_sha,
                fields, body, format, ready, version, created_by, updated_by, created_at, updated_at)
             VALUES (${id}, ${projectId}, 'posts', ${path}, 'edit', 'sha', '{"title":"An entry"}',
                '# An entry', 'md', 1, 3, ${createdBy}, ${updatedBy}, ${at}, ${at})`,
      );
    };
    await draft('d-mine', mine.id, 'posts/mine.md', leaver.personId, leaver.personId, 1);
    await draft('d-continued', mine.id, 'posts/continued.md', ed.personId, leaver.personId, 2);
    await draft('d-taken', mine.id, 'posts/taken.md', leaver.personId, ed.personId, 3);
    await draft('d-ed', theirs.id, 'posts/ed.md', ed.personId, ed.personId, 4);

    // A token of theirs, a waiting invitation of theirs, and a refresh token of the sign-in's: none may leave with the export.
    const SECRET = 'ghp_a-secret-token-that-must-never-travel';
    const REFRESH = 'a-sealed-refresh-token-that-must-never-travel';
    const HASH = 'an-invitation-token-hash-that-must-never-travel';
    await dbRun(
      t.app,
      sql`INSERT INTO ${appTable(t.app, 'github_token')} (id, project_id, person_id, secret, kind, login,
              github_id, last4, state, checked_at, created_at)
           VALUES ('t', ${mine.id}, ${leaver.personId}, ${SECRET}, 'classic', 'exporting-person', 1,
              'abcd', 'working', 1, 1)`,
    );
    await dbRun(
      t.app,
      sql`INSERT INTO ${appTable(t.app, 'invitation')} (id, project_id, email, role, token_hash, created_by,
              created_at, expires_at)
           VALUES ('i', ${theirs.id}, 'friend@example.com', 'editor', ${HASH}, ${leaver.personId}, 1,
              4102444800000)`,
    );
    await t.store.run('INSERT INTO sv_tokens (sub, sealed, fingerprint) VALUES (?, ?, ?)', [
      'core-sub',
      REFRESH,
      'f',
    ]);

    const { bytes, records } = await writePart(t.app, leaver.accountId, {
      name: ACCOUNT.name,
      email: ACCOUNT.email,
      createdAt: CREATED_AT,
    });

    const files = [...records.keys()].sort();
    expect(files).toEqual([
      'apps/plainwrite/records/account.jsonl',
      'apps/plainwrite/records/draft.jsonl',
      'apps/plainwrite/records/membership.jsonl',
    ]);

    const [self] = records.get('apps/plainwrite/records/account.jsonl') as Record<
      string,
      unknown
    >[];
    expect(self).toEqual({
      name: ACCOUNT.name,
      email: ACCOUNT.email,
      createdAt: CREATED_AT.toISOString(),
      commitName: 'EP',
      commitEmail: COMMIT,
    });

    const memberships = records.get('apps/plainwrite/records/membership.jsonl') as Record<
      string,
      unknown
    >[];
    expect(memberships.map((m) => [m.projectName, m.role])).toEqual([
      ['Mine', 'owner'],
      ['Theirs', 'editor'],
    ]);
    const connected = memberships.find((m) => m.projectName === 'Mine') as Record<string, unknown>;
    expect(connected).toMatchObject({
      projectId: mine.id,
      provider: 'github',
      repoOwner: 'acme',
      repoName: 'site',
      branch: 'main',
    });

    const drafts = records.get('apps/plainwrite/records/draft.jsonl') as Record<string, unknown>[];
    // What they last wrote, whoever began it; not what another last wrote, nor another's draft in their own project.
    expect(drafts.map((d) => d.id).sort()).toEqual(['d-continued', 'd-mine']);
    const own = drafts.find((d) => d.id === 'd-mine') as Record<string, unknown>;
    expect(own).toMatchObject({
      projectId: mine.id,
      projectName: 'Mine',
      collection: 'posts',
      path: 'posts/mine.md',
      newPath: null,
      kind: 'edit',
      fields: { title: 'An entry' },
      body: '# An entry',
      format: 'md',
      ready: true,
      version: 3,
    });

    // No token in any form: not the GitHub token or its seal's shape, not the sign-in's, and not an invitation's hash; nor is
    // anything of anyone else in the file, since their draft and Ed's membership of their own project are absent.
    const text = bytes.toString('latin1').toLowerCase();
    for (const forbidden of [SECRET.toLowerCase(), REFRESH, HASH, 'ghp_', 'token_hash']) {
      expect(text, forbidden).not.toContain(forbidden);
    }
    const everything = JSON.stringify([...records.values()]);
    expect(everything).not.toContain('posts/taken.md');
    expect(everything).not.toContain('posts/ed.md');
    expect(everything).toContain('An entry');
  });

  it('gives a person with nothing of theirs but the account a file with their account alone', async () => {
    const alone = await account('Alone Person', 'alone.person@example.com');
    const { records } = await writePart(t.app, alone.accountId, {
      name: 'Alone Person',
      email: 'alone.person@example.com',
      createdAt: CREATED_AT,
    });
    expect([...records.keys()]).toEqual(['apps/plainwrite/records/account.jsonl']);
    const [self] = records.get('apps/plainwrite/records/account.jsonl') as Record<
      string,
      unknown
    >[];
    expect(self).toEqual({
      name: 'Alone Person',
      email: 'alone.person@example.com',
      createdAt: CREATED_AT.toISOString(),
      commitName: null,
      commitEmail: null,
    });
  });
});
