import type { Limiter, Rule } from '../limits/rate';

/**
 * **What stands in front of core's notices** (DESIGN.md §13.3, auth.md §8): the package's `coreNotices` verifies each notice (signature,
 * issuer, audience, event, expiry), remembers its `jti` so that a replay, even to another process, ends nothing, ends the sessions through
 * better-auth's adapter and drops the refresh token. Plainwrite adds two guards: a notice is a small form, so **a body over 16 KB is refused
 * unread**, and the routes take **no more than 300 notices a minute**, counted in the database so that it holds across processes. The 300 is the whole
 * app's, not one person's or one core's: a flood spends it, and a real notice arriving in that minute is answered 429 and sent again by core. The
 * signed check is what refuses a notice that is not core's; this only says a stranger cannot make the app read bodies all minute.
 */
export const MAX_BODY_BYTES = 16 * 1024;
export const NOTICE_RATE: Rule = { limit: 300, windowMs: 60 * 1000 };

const answer = (status: number, headers: Record<string, string> = {}) =>
  new Response(null, { status, headers: { 'cache-control': 'no-store', ...headers } });

/** The body, read no further than the limit, or nothing where it is larger. */
async function capped(request: Request): Promise<Uint8Array | undefined> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return undefined;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** One of the package's handlers behind the guards. */
export function guarded(
  handle: (request: Request) => Promise<Response>,
  limiter: Limiter | undefined,
): (request: Request) => Promise<Response> {
  return async (request) => {
    if (limiter) {
      const taken = await limiter.take('sovereign-notice', NOTICE_RATE);
      if (!taken.ok) {
        return answer(429, { 'retry-after': String(Math.ceil(taken.retryAfterMs / 1000)) });
      }
    }
    let body: Uint8Array | undefined;
    try {
      body = await capped(request);
    } catch {
      return answer(400);
    }
    if (body === undefined) return answer(413);
    return handle(
      new Request(request.url, {
        method: 'POST',
        headers: request.headers,
        body: body as BodyInit,
      }),
    );
  };
}
