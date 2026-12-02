import { sql } from 'drizzle-orm';
import type { ExportWriter } from '@sovereignfs/export';
import type { Database } from '../db/client';
import { dbAll } from '../db/exec';
import { appTable } from '../db/tables';
import { personOfAccount } from '../people/people';

/** The account as the sign-in knows it, which §16 puts at the head of a person's export. */
export interface ExportAccount {
  readonly name: string;
  readonly email: string;
  readonly createdAt: Date | string;
}

interface MembershipRow {
  projectId: string;
  projectName: string;
  provider: string | null;
  repoOwner: string | null;
  repoName: string | null;
  branch: string | null;
  role: string;
  addedAt: number | string;
}

interface DraftRow {
  id: string;
  projectId: string;
  projectName: string;
  collection: string;
  path: string | null;
  newPath: string | null;
  kind: string;
  fields: string;
  body: string | null;
  format: string | null;
  ready: number | string;
  version: number | string;
  createdAt: number | string;
  updatedAt: number | string;
}

const iso = (time: number | string): string => new Date(Number(time)).toISOString();

/**
 * Everything this app keeps of one person (DESIGN.md §16), added to an export core asked for: the account and its commit identity, its
 * memberships, and the drafts the person last wrote. Never a token, in any shape, and no media or published content, which are in the
 * repositories already. Nothing of anyone else: every statement names the person, from `sub`'s account alone, and a record file is left
 * out entirely when the person has none of that kind.
 */
export async function writeExportPart(options: {
  readonly app: Database;
  readonly accountId: string;
  readonly account: ExportAccount;
  readonly writer: ExportWriter;
}): Promise<void> {
  const { app, accountId, account, writer } = options;
  // The person may be gone of its own (the account deleted but core not yet told), and then only the account is here to give.
  const person = await personOfAccount(app, accountId);

  await writer.addRecords('apps/plainwrite/records/account.jsonl', 'account', [
    {
      name: account.name,
      email: account.email,
      createdAt: new Date(account.createdAt).toISOString(),
      // The commit identity (§2.5) is the person's, so it belongs with the account; null is the default of never having set one.
      commitName: person?.commitName ?? null,
      commitEmail: person?.commitEmail ?? null,
    },
  ]);

  const memberships = person
    ? await dbAll<MembershipRow>(
        app,
        sql`SELECT pr.id AS "projectId", pr.name AS "projectName", pr.provider, pr.repo_owner AS "repoOwner",
                   pr.repo_name AS "repoName", pr.branch, m.role, m.added_at AS "addedAt"
            FROM ${appTable(app, 'member')} m
            JOIN ${appTable(app, 'project')} pr ON pr.id = m.project_id
            WHERE m.person_id = ${person.id}
            ORDER BY m.added_at, pr.name`,
      )
    : [];
  if (memberships.length > 0) {
    await writer.addRecords(
      'apps/plainwrite/records/membership.jsonl',
      'membership',
      memberships.map((row) => ({
        projectId: row.projectId,
        projectName: row.projectName,
        provider: row.provider,
        repoOwner: row.repoOwner,
        repoName: row.repoName,
        branch: row.branch,
        role: row.role,
        addedAt: iso(row.addedAt),
      })),
    );
  }

  // “The drafts it last wrote” (§16): where `updated_by` names them, whoever began the draft. A draft is the project's (§8) and stays
  // there when the person goes; until then it is theirs to take with them, and its content is not in the repository yet.
  const drafts = person
    ? await dbAll<DraftRow>(
        app,
        sql`SELECT d.id, d.project_id AS "projectId", pr.name AS "projectName", d.collection, d.path,
                   d.new_path AS "newPath", d.kind, d.fields, d.body, d.format, d.ready, d.version,
                   d.created_at AS "createdAt", d.updated_at AS "updatedAt"
            FROM ${appTable(app, 'draft')} d
            JOIN ${appTable(app, 'project')} pr ON pr.id = d.project_id
            WHERE d.updated_by = ${person.id}
            ORDER BY d.updated_at, d.id`,
      )
    : [];
  if (drafts.length > 0) {
    await writer.addRecords(
      'apps/plainwrite/records/draft.jsonl',
      'draft',
      drafts.map((row) => ({
        id: row.id,
        projectId: row.projectId,
        projectName: row.projectName,
        collection: row.collection,
        path: row.path,
        newPath: row.newPath,
        kind: row.kind,
        fields: JSON.parse(row.fields) as unknown,
        body: row.body,
        format: row.format,
        ready: Number(row.ready) === 1,
        version: Number(row.version),
        createdAt: iso(row.createdAt),
        updatedAt: iso(row.updatedAt),
      })),
    );
  }
}
