// The sign-in's routes (better-auth on `@sovereignfs/auth`), and signing in through core: /api/auth/sign-in/sovereign and
// /api/auth/callback/sovereign, the address in sovereign.manifest.json.
import { needsMail } from '@/src/auth/mail-routes';
import { mailAvailable, signIn } from '@/src/auth/server';

export const dynamic = 'force-dynamic';

const handle = async (request: Request) => {
  // Without mail a password is not reset and an address not verified: those routes are not there.
  if (needsMail(new URL(request.url).pathname) && !mailAvailable()) {
    return new Response(null, { status: 404 });
  }
  return (await signIn()).auth.handler(request);
};

export const GET = handle;
export const POST = handle;
