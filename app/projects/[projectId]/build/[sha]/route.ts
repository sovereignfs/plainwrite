import { actingPerson } from '@/src/auth/session';
import { readBuild } from '@/src/publish/status';
import { tokenDeps } from '@/src/tokens/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' };

/**
 * What the host's build says of a commit of the project, or of its branch's head as `head`, for a member (DESIGN.md §10.3). Read with the
 * owner's token and never kept by a cache: it changes while a build runs. A person who is no member, and a commit that is not there, are
 * both not found.
 */
export async function GET(
  _request: Request,
  context: RouteContext<'/projects/[projectId]/build/[sha]'>,
) {
  const person = await actingPerson();
  const { projectId, sha } = await context.params;
  const notFound = () => new Response('Not found', { status: 404, headers: NO_STORE });
  if (!person) return notFound();
  const view = await readBuild(await tokenDeps(), person.id, projectId, sha);
  if (view.status === 'not-found') return notFound();
  if (view.status !== 'read') return Response.json({ status: view.status }, { headers: NO_STORE });
  const { state, url, needsClassicToken, commitUrl } = view;
  return Response.json(
    { status: 'read', state, url, needsClassicToken, commitUrl },
    { headers: NO_STORE },
  );
}
