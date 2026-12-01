import { coreNotices, userIdForSub } from '@sovereignfs/auth/core';
import pkg from '../../package.json' with { type: 'json' };
import { getConfig } from '@/src/config/current';
import { signIn } from '../auth/server';
import { getDatabase } from '../db/boot';
import { deleteAccount } from './delete-account';
import { writeExportPart } from './export';
import { sovereign, tokenStore } from '../auth/sovereign';

/**
 * Core's two notices (auth.md §8): a logout ends this app's sessions of that core session, or of that person; an account deleted at the
 * instance deletes the person here first, and core keeps telling the app until it has. It must be safe to run twice.
 */
export async function notices() {
  const { auth, database } = await signIn();
  const { core } = getConfig().signIn;
  if (!core) throw new Error('Core’s notices are answered only with a core.');
  return coreNotices({
    database,
    auth,
    coreUrl: core.url,
    clientId: core.clientId,
    dropRefreshToken: async (sub) => {
      await tokenStore().delete?.(sub);
    },
    // Everything of theirs, before core is told it is done; core tells again until then.
    onAccountDeleted: async (sub) => {
      const userId = await userIdForSub(database, sub);
      if (!userId) return;
      await deleteAccount({ app: await getDatabase(), auth: database }, userId);
    },
  });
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
