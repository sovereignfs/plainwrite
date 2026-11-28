import type { Database } from '@sovereignfs/auth/database';
import { type Registration, signUpPolicy } from '@sovereignfs/auth/server';
import { APIError } from 'better-auth/api';
import { INVITATION_FIELD } from './invitation-field';

/** Whether the sign-up being made holds an invitation Plainwrite issued, read from the request that makes it. */
export type HoldsInvitation = (
  context: Parameters<Registration>[1],
  email: string,
) => Promise<boolean>;

/**
 * Holding an invitation is sending the token of one that is waiting **for the address signing up.** The link alone is not enough: passed on,
 * it would make any number of accounts, since making one does not use it up (joining its project does).
 */
export function heldInRequest(
  admits: (token: string, email: string) => Promise<boolean>,
): HoldsInvitation {
  return async (context, email) => {
    const body = context?.body as Record<string, unknown> | undefined;
    const token = body?.[INVITATION_FIELD];
    return typeof token === 'string' && (await admits(token, email));
  };
}

/**
 * Who may make an account (DESIGN.md §13.1, `PLAINWRITE_AUTH_SIGNUP`), decided where every account is made, so that no way in passes it by:
 * `open`, anyone; `closed`, the first account only; `invite`, the first account and an invitation's holder. A sign-in through core always
 * gets an account. The first two are the package's rules; `invite` is its `closed` with the invitation let through first, and a refusal
 * that says an invitation is what is missing.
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
    try {
      return await closed(user, context, fields, arrival);
    } catch (error) {
      if ((error as { body?: { code?: unknown } }).body?.code !== 'SIGNUP_CLOSED') throw error;
      // The code the sign-in package's pages put into words (auth.md §5).
      throw new APIError('UNPROCESSABLE_ENTITY', {
        code: 'INVITE_REQUIRED',
        message: 'There is no invitation for this address.',
      });
    }
  };
}
