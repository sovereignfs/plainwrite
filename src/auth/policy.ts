import { type Registration, signUpPolicy } from '@sovereignfs/auth/server';
import type { Database } from '@sovereignfs/auth/database';

/** Whether the sign-up being made holds an invitation Plainwrite issued, read from the request that makes it. */
export type HoldsInvitation = (
  context: Parameters<Registration>[1],
  email: string,
) => Promise<boolean>;

/**
 * Who may make an account (DESIGN.md §13.1, `PLAINWRITE_AUTH_SIGNUP`), decided where every account is made, so that no way in passes it by:
 * `open`, anyone; `closed`, the first account only; `invite`, the first account and whoever holds an invitation. A sign-in through core
 * always gets an account. The first two are the package's rules; `invite` is its `closed` with the invitation let through first.
 */
export function registrationFor(
  database: Database,
  mode: 'open' | 'closed' | 'invite',
  holdsInvitation: HoldsInvitation,
): Registration {
  if (mode !== 'invite') return signUpPolicy(database, mode);
  const closed = signUpPolicy(database, 'closed');
  return async (user, context, fields, arrival) => {
    if (arrival.via === 'local' && (await holdsInvitation(context, user.email))) return fields;
    return closed(user, context, fields, arrival);
  };
}
