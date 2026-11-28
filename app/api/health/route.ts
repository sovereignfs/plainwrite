import { sql } from 'drizzle-orm';
import { getStores } from '@/src/db/boot';
import { dbGet } from '@/src/db/exec';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' };
const TIMEOUT_MS = 2000;

/**
 * The instance asks this before it sends anyone to the app (the manifest's `health`), and a container's health check and CI ask it too. It
 * answers 200 only when both stores do, within two seconds, and says which dialect it is talking to, so that a fresh instance can be
 * checked against the one it was told to use (scripts/boot-check.mjs).
 */
export async function GET() {
  let timer: NodeJS.Timeout | undefined;
  try {
    const dialect = await Promise.race([
      (async () => {
        const { app, auth } = await getStores();
        await Promise.all([dbGet(app, sql`SELECT 1 AS one`), auth.ping(TIMEOUT_MS)]);
        return app.dialect;
      })(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timed out')), TIMEOUT_MS);
      }),
    ]);
    return Response.json({ status: 'ok', database: dialect }, { headers: NO_STORE });
  } catch {
    // Not the error: it can name an address, and this is answered to anyone.
    return Response.json({ status: 'database unavailable' }, { status: 503, headers: NO_STORE });
  } finally {
    clearTimeout(timer);
  }
}
