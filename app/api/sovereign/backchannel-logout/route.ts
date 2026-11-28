// Core's logout notice (auth.md §8): the back-channel address in sovereign.manifest.json.
import { notices } from '@/src/sovereign/notices';
import { waysIn } from '@/src/auth/server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!waysIn().core) return new Response(null, { status: 404 });
  return (await notices()).backChannelLogout(request);
}
