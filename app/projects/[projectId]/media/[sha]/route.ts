import { actingPerson } from '@/src/auth/session';
import { readMedia } from '@/src/media/service';
import { tokenDeps } from '@/src/tokens/server';

export const dynamic = 'force-dynamic';

/**
 * A library file for a member of the project, read through the provider so that a private repository's images show with no request to
 * GitHub from the browser (DESIGN.md §9). Only a blob the library lists is served, and only as the image its bytes are. A blob's SHA
 * names its bytes for good, so the answer never changes; it is `private` so that no shared cache keeps a private repository's image.
 */
export async function GET(
  _request: Request,
  context: RouteContext<'/projects/[projectId]/media/[sha]'>,
) {
  const person = await actingPerson();
  const { projectId, sha } = await context.params;
  const notFound = () =>
    new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
  if (!person) return notFound();
  const file = await readMedia(await tokenDeps(), person.id, projectId, sha);
  if (file.status !== 'found') return notFound();
  return new Response(Buffer.from(file.bytes), {
    headers: {
      'content-type': file.type,
      'content-length': String(file.bytes.length),
      'cache-control': 'private, max-age=31536000, immutable',
      // Whatever the bytes turn out to be, they are shown as an image and run as nothing.
      'content-security-policy': "default-src 'none'; sandbox",
      'content-disposition': 'inline',
    },
  });
}
