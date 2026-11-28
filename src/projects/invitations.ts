import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import { memberMay, type Role } from '../access/membership';
import type { Database } from '../db/client';
import { dbAll, dbGet, dbRun, transaction } from '../db/exec';
import { appTable } from '../db/tables';
import type { Limits } from '../limits/config';
import { TOKEN_PATTERN } from './invite-path';
import { givenRole, type GivenRole } from './members';
import { NOT_FOUND, type Outcome } from './projects';

/**
 * **Invitations** (DESIGN.md §12). People join a project only by accepting a link, never by being added. The link's token is random, **stored
 * only as its hash** and compared in constant time; it is good for `INVITATION_DAYS`, accepted once, and revocable by the project's owner.
 * Whoever holds it can accept it, whatever address it was sent to.
 *
 * The permission is in each statement (§5.2): making and revoking one hold the owner's condition, and accepting claims the invitation,
 * counts the members and adds one **in one transaction**, so a link cannot be used twice, the limit cannot be passed by two at once, and a
 * refusal leaves the link unused. Nothing here is logged with a token or an address.
 */
export const INVITATION_DAYS = 14;
export const INVITATION_TTL_MS = INVITATION_DAYS * 24 * 60 * 60 * 1000;
/** Invitations a project may have waiting at once. */
export const MAX_WAITING_INVITATIONS = 20;

const newToken = (): string => randomBytes(32).toString('base64url');
export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

/** Whether two hex hashes are equal, in constant time. */
function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** The condition of an invitation that is waiting: not accepted, not revoked, not past its end. */
const waiting = (now: number): SQL =>
  sql`accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ${now}`;

/** An address, checked for its shape only: whether mail reaches it, the mail says. */
export function checkEmail(email: string): string | undefined {
  const value = email.trim();
  return value.length <= 254 &&
    /^[^\s<>()",;:\\@]+@[^\s<>()",;:\\@]+\.[^\s<>()",;:\\@]+$/.test(value)
    ? value
    : undefined;
}

export interface Made {
  readonly id: string;
  /** Given once, for the link: only its hash is kept. */
  readonly token: string;
  readonly email: string;
  readonly role: GivenRole;
  readonly expiresAt: number;
}

/** Invites an address to a project with a role, for whoever manages it. */
export async function createInvitation(
  database: Database,
  actingId: string,
  projectId: string,
  input: { email: string; role: string },
  now = Date.now(),
): Promise<Outcome<Made>> {
  const email = checkEmail(input.email);
  if (!email) return { ok: false, error: 'Give an email address, such as name@example.com.' };
  const role = givenRole(input.role);
  if (!role) return { ok: false, error: 'Choose editor or contributor.' };
  const id = randomUUID();
  const token = newToken();
  const expiresAt = now + INVITATION_TTL_MS;
  const table = appTable(database, 'invitation');
  const manages = memberMay(database, sql`${projectId}`, actingId, 'manage');
  return transaction(database, async (tx) => {
    // Writing to the project's row first makes two invitations made at once take turns, so that the count holds.
    const held = await dbAll(
      tx,
      sql`UPDATE ${appTable(tx, 'project')} SET updated_at = updated_at WHERE id = ${projectId} AND ${manages} RETURNING id`,
    );
    if (held.length === 0) return { ok: false, error: NOT_FOUND };
    const member = await dbGet(
      tx,
      sql`SELECT m.person_id FROM ${appTable(tx, 'member')} AS m
          JOIN ${appTable(tx, 'person')} AS p ON p.id = m.person_id
          WHERE m.project_id = ${projectId} AND lower(p.email) = lower(${email})`,
    );
    if (member) return { ok: false, error: 'Someone with that address is a member already.' };
    const count = await dbGet<{ n: number | string }>(
      tx,
      sql`SELECT COUNT(*) AS n FROM ${table} WHERE project_id = ${projectId} AND ${waiting(now)}`,
    );
    if (Number(count?.n) >= MAX_WAITING_INVITATIONS) {
      return {
        ok: false,
        error: `A project can have ${MAX_WAITING_INVITATIONS} invitations waiting at once, and this one has them. Revoke one that is not needed.`,
      };
    }
    await dbRun(
      tx,
      sql`INSERT INTO ${table} (id, project_id, email, role, token_hash, created_by, created_at, expires_at)
          VALUES (${id}, ${projectId}, ${email}, ${role}, ${hashToken(token)}, ${actingId}, ${now}, ${expiresAt})`,
    );
    return { ok: true, value: { id, token, email, role, expiresAt } };
  });
}

export interface Waiting {
  readonly id: string;
  readonly email: string;
  readonly role: GivenRole;
  readonly expiresAt: number;
}

/** The invitations still waiting, oldest first, for whoever manages the project; nothing for anyone else. A link is never among them. */
export function waitingInvitations(
  database: Database,
  actingId: string,
  projectId: string,
  now = Date.now(),
): Promise<Waiting[]> {
  return dbAll<Waiting>(
    database,
    sql`SELECT id, email, role, expires_at AS "expiresAt" FROM ${appTable(database, 'invitation')}
        WHERE project_id = ${projectId} AND ${waiting(now)}
          AND ${memberMay(database, sql`${projectId}`, actingId, 'manage')}
        ORDER BY created_at, id`,
  );
}

/** Takes back a waiting invitation, for whoever manages its project. */
export async function revokeInvitation(
  database: Database,
  actingId: string,
  projectId: string,
  invitationId: string,
  now = Date.now(),
): Promise<Outcome<null>> {
  const revoked = await dbAll(
    database,
    sql`UPDATE ${appTable(database, 'invitation')} SET revoked_at = ${now}
        WHERE id = ${invitationId} AND project_id = ${projectId} AND ${waiting(now)}
          AND ${memberMay(database, sql`${projectId}`, actingId, 'manage')}
        RETURNING id`,
  );
  return revoked.length > 0 ? { ok: true, value: null } : { ok: false, error: NOT_FOUND };
}

/** A waiting invitation by its token, or nothing, whatever the reason it is not waiting. */
async function findWaiting(
  database: Database,
  token: string,
  now: number,
): Promise<{ createdBy: string; email: string } | undefined> {
  if (!TOKEN_PATTERN.test(token)) return undefined;
  const hash = hashToken(token);
  const row = await dbGet<{ tokenHash: string; createdBy: string; email: string }>(
    database,
    sql`SELECT token_hash AS "tokenHash", created_by AS "createdBy", email
        FROM ${appTable(database, 'invitation')} WHERE token_hash = ${hash} AND ${waiting(now)}`,
  );
  return row && sameHash(row.tokenHash, hash) ? row : undefined;
}

/** Whether a link is waiting to be accepted. */
export async function invitationIsWaiting(
  database: Database,
  token: string,
  now = Date.now(),
): Promise<boolean> {
  return (await findWaiting(database, token, now)) !== undefined;
}

/**
 * Whether an account may be made for `email` with this link, where sign-up is by invitation (§13.1): the invitation is waiting and was sent
 * to that address. One address makes one account, so one link does.
 */
export async function invitationAdmits(
  database: Database,
  token: string,
  email: string,
  now = Date.now(),
): Promise<boolean> {
  const found = await findWaiting(database, token, now);
  return found !== undefined && found.email.toLowerCase() === email.toLowerCase();
}

/**
 * **What an invitation's page may say of a link: who invited, and nothing else** (no project, no role, no address). Nothing for a link that
 * is not waiting, so that the page says one thing for every link that does not work.
 */
export async function previewInvitation(
  database: Database,
  token: string,
  now = Date.now(),
): Promise<{ invitedBy: string } | undefined> {
  const found = await findWaiting(database, token, now);
  if (!found) return undefined;
  const inviter = await dbGet<{ name: string }>(
    database,
    sql`SELECT name FROM ${appTable(database, 'person')} WHERE id = ${found.createdBy}`,
  );
  return { invitedBy: inviter?.name ?? '' };
}

export type Accepted =
  | { readonly status: 'joined'; readonly projectId: string }
  /** Already a member: nothing changed, and the link is still waiting for someone else. */
  | { readonly status: 'already'; readonly projectId: string }
  /** Unknown, expired, used or revoked: one answer. */
  | { readonly status: 'invalid' }
  | { readonly status: 'refused'; readonly message: string };

/** Thrown inside the transaction, so that the claim is undone and the link still waits. */
class Undo extends Error {
  constructor(readonly outcome: Accepted) {
    super('the invitation was not taken');
  }
}

/** Accepts an invitation as a person: they become a member with the role it names. */
export async function acceptInvitation(
  database: Database,
  personId: string,
  token: string,
  limits: Pick<Limits, 'projectMembers'>,
  now = Date.now(),
): Promise<Accepted> {
  if (!TOKEN_PATTERN.test(token)) return { status: 'invalid' };
  const hash = hashToken(token);
  try {
    return await transaction(database, async (tx): Promise<Accepted> => {
      const claimed = await dbGet<{
        projectId: string;
        role: Role;
        createdBy: string;
        tokenHash: string;
      }>(
        tx,
        sql`UPDATE ${appTable(tx, 'invitation')} SET accepted_by = ${personId}, accepted_at = ${now}
            WHERE token_hash = ${hash} AND ${waiting(now)}
            RETURNING project_id AS "projectId", role, created_by AS "createdBy", token_hash AS "tokenHash"`,
      );
      if (!claimed || !sameHash(claimed.tokenHash, hash)) return { status: 'invalid' };
      const { projectId } = claimed;
      // Writing to the project's row first makes two people joining at once take turns, so that the count of members holds.
      const project = await dbAll(
        tx,
        sql`UPDATE ${appTable(tx, 'project')} SET updated_at = updated_at WHERE id = ${projectId} AND deleted_at IS NULL RETURNING id`,
      );
      if (project.length === 0) throw new Undo({ status: 'invalid' });
      const members = appTable(tx, 'member');
      const already = await dbGet(
        tx,
        sql`SELECT person_id FROM ${members} WHERE project_id = ${projectId} AND person_id = ${personId}`,
      );
      if (already) throw new Undo({ status: 'already', projectId });
      const count = await dbGet<{ n: number | string }>(
        tx,
        sql`SELECT COUNT(*) AS n FROM ${members} WHERE project_id = ${projectId}`,
      );
      if (Number(count?.n) >= limits.projectMembers) {
        throw new Undo({
          status: 'refused',
          message: `This project has ${count?.n} members, and ${limits.projectMembers} is the most one may have here. Ask whoever invited you to make room.`,
        });
      }
      await dbRun(
        tx,
        sql`INSERT INTO ${members} (project_id, person_id, role, added_by, added_at)
            VALUES (${projectId}, ${personId}, ${claimed.role}, ${claimed.createdBy}, ${now})`,
      );
      return { status: 'joined', projectId };
    });
  } catch (error) {
    if (error instanceof Undo) return error.outcome;
    throw error;
  }
}
