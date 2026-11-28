import type { Database } from '@sovereignfs/auth/database';

/**
 * The address a password-reset link was sent to, while the link is good: the new password's sign-in value is derived with it (auth.md §4).
 * Whoever holds the link was sent it at that address, so it tells them nothing new; a token that is not good gives nothing.
 */
export async function resetAddress(
  database: Database,
  token: string,
  now = Date.now(),
): Promise<string | undefined> {
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(token)) return undefined;
  const { rows } = await database.run(
    'SELECT u.email AS email, v.expires_at AS expires FROM verifications v JOIN users u ON u.id = v.value WHERE v.identifier = ?',
    [`reset-password:${token}`],
  );
  const row = rows[0];
  if (!row) return undefined;
  const expires = row.expires instanceof Date ? row.expires.getTime() : Number(row.expires);
  return Number.isFinite(expires) && expires > now ? String(row.email) : undefined;
}
