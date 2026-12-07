/**
 * What the proxy needs of the settings. It runs on the Edge runtime, where `node:fs` is not there, so it cannot use `./env` (which reads
 * secret files), and it needs only a few settings, none of them a secret. `process.env` is read here, in `src/config`, as everywhere (see
 * process-env.test.ts). Nothing in this file may import a Node built-in.
 */
export function edgeSettings(env: Record<string, string | undefined> = process.env): {
  /** The app is served over https (`PLAINWRITE_URL`). */
  secure: boolean;
  /** `next dev`. */
  development: boolean;
  /**
   * Core's origin when `PLAINWRITE_CORE_URL` is an address, and `undefined` running alone or when it is not one. The proxy needs it twice:
   * where a form may be sent after signing out, and — for images alone — the one place an image comes from beyond this app.
   */
  coreOrigin: string | undefined;
} {
  return {
    secure: (env.PLAINWRITE_URL ?? '').trim().startsWith('https://'),
    development: env.NODE_ENV === 'development',
    coreOrigin: originOf(env.PLAINWRITE_CORE_URL),
  };
}

/** The origin of an http(s) address, or nothing: the server refuses to start on a wrong one, so this only keeps the proxy from throwing. */
function originOf(value: string | undefined): string | undefined {
  try {
    const url = new URL((value ?? '').trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}
