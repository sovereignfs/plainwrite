/**
 * The Content-Security-Policy every page is sent with, and the headers that go with it (DESIGN.md §5.3). Plainwrite shows content that
 * people and repositories wrote, so a page must stay safe even if a way to put markup in it were found: nothing may run that the server did
 * not mark, and nothing loads from another site.
 *
 * - **Scripts** run only with this request's nonce, or when a script that has it loads them (`'strict-dynamic'`): the bundles Next adds.
 *   No inline handler, no `javascript:` address, no `eval` but in development, where React wants it. WebAssembly alone beyond that
 *   (`'wasm-unsafe-eval'`), for the value the sign-in derives from a password (auth.md §4).
 * - **Style elements** carry the nonce too. **Style attributes are allowed**: React's `style` props and the design system's overlays
 *   position things with them, and an attribute can change how something looks but cannot run anything.
 * - **Everything else is this origin's**: images (and `blob:`, for a picture a person is uploading; the repository's images are served by
 *   Plainwrite, §9), fonts, what the page fetches, the service worker and the manifest. The **one** exception is core's own origin, in suite
 *   mode, **for images alone**: the picture of the person core has, and the icons of the apps its launcher lists (§13.2, §14) — held to core's
 *   origin by `src/auth/core-links.ts`, so nothing else a person or core names can be loaded. No frames, no plugins, nobody may frame a page,
 *   and `<base>` cannot be changed.
 * - **Forms** go to this app and to core: signing out posts here, and the answer may send the browser on to core.
 * - **`upgrade-insecure-requests`** only over https: on `http://localhost` it would send the page's own requests to a port that does not
 *   speak https.
 *
 * The nonce is new for every request and unguessable; a page that uses it cannot be prerendered, so every page is rendered per request.
 * Kept free of Node's built-ins, since the proxy imports it.
 */
export interface PolicyOptions {
  readonly nonce: string;
  /** The app is served over https (`PLAINWRITE_URL`). */
  readonly secure: boolean;
  /** `next dev`, which needs `eval` and inline styles for its overlay. */
  readonly development: boolean;
  /** Core's origin when core is the way in, where signing out goes on to. */
  readonly core?: string | undefined;
  /** Core's origin when core is the way in: the one place an image may come from beyond this app, for the person's picture and the launcher's icons. */
  readonly imageOrigin?: string | undefined;
}

export function contentSecurityPolicy({
  nonce,
  secure,
  development,
  core,
  imageOrigin,
}: PolicyOptions): string {
  // `next dev`'s own overlay draws itself with inline `<style>` elements that cannot be given a nonce, and a nonce in the list would make
  // browsers ignore `'unsafe-inline'`, so in development it stands alone. The production policy is the one tested and shipped.
  const styles = development ? "'self' 'unsafe-inline'" : `'self' 'nonce-${nonce}'`;
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${development ? " 'unsafe-eval'" : ''}`,
    `style-src ${styles}`,
    `style-src-elem ${styles}`,
    "style-src-attr 'unsafe-inline'",
    `img-src 'self' blob:${imageOrigin ? ` ${imageOrigin}` : ''}`,
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    `form-action 'self'${core ? ` ${core}` : ''}`,
    "frame-ancestors 'none'",
    ...(secure ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

/** An unguessable value for one request: 128 bits from the platform's random source. */
export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

/** Headers for every response, pages and APIs alike (next.config.ts). `Strict-Transport-Security` is sent only over https, by the proxy. */
export const SECURITY_HEADERS: readonly { key: string; value: string }[] = [
  // A response is what its `Content-Type` says it is: a repository's file cannot be sniffed into a script.
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // For browsers that do not know `frame-ancestors`.
  { key: 'X-Frame-Options', value: 'DENY' },
  // No other site is told where a link was followed from. `same-origin`, not `no-referrer`, under which a browser also sends `Origin: null`
  // with a form's `POST`, which every check of where a change comes from would refuse.
  { key: 'Referrer-Policy', value: 'same-origin' },
  // Nothing here needs a device's camera, microphone or place.
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
  // Another site's window cannot hold a reference to this one's after a link is followed.
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

/** A year, and the subdomains: the app is served over https or not at all. */
export const HSTS = 'max-age=31536000; includeSubDomains';
