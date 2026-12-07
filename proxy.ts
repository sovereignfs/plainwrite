import { type NextRequest, NextResponse } from 'next/server';
import { edgeSettings } from './src/config/edge';
import { contentSecurityPolicy, HSTS, newNonce } from './src/security/csp';

/**
 * **Every page is sent with a Content-Security-Policy** with a nonce of its own (`src/security/csp.ts`). The proxy makes the nonce and puts
 * the policy on the request, where Next reads it and puts the nonce on the scripts it adds, and on the response, where the browser enforces
 * it; the layout makes every page render per request, which a nonce needs. An API's answer is data, with no page to protect, so it gets
 * only the headers every response has (`next.config.ts`), and, over https, HSTS here.
 *
 * It only looks at the request: no database, no Node built-in, and never the only thing standing in a request's way.
 */
export function proxy(request: NextRequest) {
  const { secure, development, coreOrigin } = edgeSettings();
  const page = !request.nextUrl.pathname.startsWith('/api/');
  const nonce = newNonce();
  const policy = contentSecurityPolicy({
    nonce,
    secure,
    development,
    core: coreOrigin,
    // In suite mode core's origin is the one place an image comes from beyond this app: the person's picture, and the launcher's icons.
    imageOrigin: coreOrigin,
  });

  const headers = new Headers(request.headers);
  if (page) {
    headers.set('x-nonce', nonce);
    headers.set('content-security-policy', policy);
  }
  const response = NextResponse.next({ request: { headers } });
  if (page) response.headers.set('content-security-policy', policy);
  if (secure) response.headers.set('strict-transport-security', HSTS);
  return response;
}

/** Everything but the build's own static files, which are the same for everyone and cannot carry a nonce, and prefetches. */
export const config = {
  matcher: [
    {
      source: '/((?!_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
