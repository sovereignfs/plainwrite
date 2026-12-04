import { getSession, userOfSession } from '@/src/auth/session';
import { sovereign } from '@/src/auth/sovereign';
import { getConfig } from '@/src/config/current';
import { tilesOf } from '@/src/frame/launcher-apps';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' };
const reply = (apps: unknown[] | null): Response => Response.json({ apps }, { headers: NO_STORE });

/**
 * **The apps this person may open**, for the launcher in the header, in suite mode (DESIGN.md §13.2, §14): core's `listMyApps` through the SDK, **as
 * the session's own person, with their own refresh token**, and held to what a page may draw (`frame/launcher-apps.ts`). The request names no one:
 * who is asked is who is signed in, and Plainwrite itself is left out of its own launcher.
 *
 * Standalone there is no instance to list, so there is nothing to answer and the route is not found. Anything else that goes wrong — core out of
 * reach, a core that lists no apps, a person with no token for it yet, which is everyone who signed in before this existed — is `{ apps: null }`: the
 * launcher keeps what this device had and nothing else changes, and none of it is logged (§5.3).
 */
export async function GET(): Promise<Response> {
  const session = await getSession();
  if (!session) return new Response(null, { status: 401, headers: NO_STORE });
  const core = getConfig().signIn.core;
  if (!core) return new Response('Not found', { status: 404, headers: NO_STORE });
  const { sub } = await userOfSession(session);
  if (!sub) return reply(null);
  try {
    const answer = await sovereign().as({ sub }).apps.list();
    return reply(tilesOf(answer.apps, core.url, core.clientId));
  } catch {
    return reply(null);
  }
}
