import { type CoreNoticeOptions, coreNotices, userIdForSub } from '@sovereignfs/auth/core';
import pkg from '../../package.json' with { type: 'json' };
import { getConfig } from '@/src/config/current';
import { signIn } from '../auth/server';
import { getDatabase } from '../db/boot';
import type { Database } from '../db/client';
import { type Limiter, RateLimiter } from '../limits/rate';
import { deleteAccount } from './delete-account';
import { guarded } from './guards';
import { writeExportPart } from './export';
import { sovereign, tokenStore } from '../auth/sovereign';

export type Notices = ReturnType<typeof coreNotices>;

/** What the notices act on: the sign-in's store, the app's, and core. A test makes its own, on a fake core. */
export interface NoticeWiring {
  readonly auth: CoreNoticeOptions['auth'];
  readonly authStore: Parameters<typeof coreNotices>[0]['database'];
  readonly app: Database;
  readonly coreUrl: string;
  readonly clientId: string;
  readonly limiter?: Limiter | undefined;
  readonly fetch?: typeof fetch;
  readonly dropRefreshToken: (sub: string) => Promise<void>;
}

/**
 * Core's two notices (auth.md §8): a logout ends this app's sessions of that core session, or of that person; an account deleted at the
 * instance deletes the person here first, and core keeps telling the app until it has. It must be safe to run twice. Behind `guards.ts`.
 */
export function buildNotices(wiring: NoticeWiring): Notices {
  const handlers = coreNotices({
    database: wiring.authStore,
    auth: wiring.auth,
    coreUrl: wiring.coreUrl,
    clientId: wiring.clientId,
    ...(wiring.fetch ? { fetch: wiring.fetch } : {}),
    dropRefreshToken: wiring.dropRefreshToken,
    // Everything of theirs, before core is told it is done; core tells again until then, and a person nobody here knows is done.
    onAccountDeleted: async (sub) => {
      const userId = await userIdForSub(wiring.authStore, sub);
      if (!userId) return;
      await deleteAccount({ app: wiring.app, auth: wiring.authStore }, userId);
    },
  });
  return {
    backChannelLogout: guarded(handlers.backChannelLogout, wiring.limiter),
    accountDeleted: guarded(handlers.accountDeleted, wiring.limiter),
  };
}

let made: Notices | undefined;

/** The server's notices, made once from its own stores and core's settings. */
export async function notices(): Promise<Notices> {
  if (made) return made;
  const { auth, database } = await signIn();
  const { core } = getConfig().signIn;
  if (!core) throw new Error('Core’s notices are answered only with a core.');
  const app = await getDatabase();
  made = buildNotices({
    auth,
    authStore: database,
    app,
    coreUrl: core.url,
    clientId: core.clientId,
    limiter: new RateLimiter(app),
    dropRefreshToken: async (sub) => {
      await tokenStore().delete?.(sub);
    },
  });
  return made;
}

/**
 * Core's request for a person's part of their export from the instance (core-app §4.7.2): what this app keeps of them, and nothing of
 * anyone else. The SDK checks core's signed request and writes the format; a person with no account here gets an empty part. What the
 * app keeps of them is `src/sovereign/export.ts` (DESIGN.md §16).
 */
export async function exportPart(request: Request) {
  const { auth, database } = await signIn();
  return sovereign().auth.handleExportRequest(
    request,
    { prefix: 'plainwrite', version: pkg.version },
    async ({ sub, writer }) => {
      const userId = await userIdForSub(database, sub);
      if (!userId) return;
      const user = await (await auth.$context).internalAdapter.findUserById(userId);
      if (!user) return;
      await writeExportPart({
        app: await getDatabase(),
        accountId: userId,
        account: { name: user.name, email: user.email, createdAt: user.createdAt },
        writer,
      });
    },
  );
}
