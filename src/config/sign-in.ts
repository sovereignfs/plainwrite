import {
  type AuthSettings,
  resolveAuthSettings,
  resolveWaysIn,
  WaysInError,
  type WaysIn,
} from '@sovereignfs/auth/server';
import { ConfigError } from '@sovereignfs/config';
import { app } from '../brand';
import type { Read } from './env';
import { checkOrigin } from './url';

/**
 * How people sign in (DESIGN.md §13.1), checked once at start-up. The rules are `@sovereignfs/auth`'s (`resolveWaysIn`,
 * `resolveAuthSettings`) with one of Plainwrite's own: **one way in, never both**. With a core it is suite mode, through core only; without,
 * standalone, Plainwrite's own accounts. An instance that sets both starts in suite mode and is told which settings do nothing.
 */
export interface SignInConfig {
  readonly mode: 'suite' | 'standalone';
  /** What `@sovereignfs/auth` is given: in suite mode, core only. */
  readonly ways: WaysIn;
  /** The package's settings: the address, the secret, the password policy and the rest. */
  readonly settings: AuthSettings;
  /** Core, in suite mode. */
  readonly core: { readonly url: string; readonly clientId: string } | undefined;
  /** In suite mode, the settings of local sign-in that were given and do nothing, to say once at start-up. */
  readonly ignored: readonly string[];
}

export const MIN_SECRET_LENGTH = 32;
const DEFAULT_PASSWORD_MIN_LENGTH = 8;

const CORE = ['PLAINWRITE_CORE_URL', 'PLAINWRITE_CORE_CLIENT_ID', 'PLAINWRITE_CORE_CLIENT_SECRET'];
const LOCAL_ONLY = [
  'PLAINWRITE_AUTH_LOCAL',
  'PLAINWRITE_AUTH_SIGNUP',
  'PLAINWRITE_AUTH_PASSWORD_MIN_LENGTH',
];

const list = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

/** The settings of sign-in, or `undefined` with what is wrong pushed to `problems`. `url` is `PLAINWRITE_URL` once checked. */
export function resolveSignIn(
  read: Read,
  url: string | undefined,
  problems: string[],
): SignInConfig | undefined {
  const before = problems.length;

  // Core: all three settings or none, and an address of its own.
  const given = CORE.filter((name) => read(name) !== undefined);
  if (given.length > 0 && given.length < CORE.length) {
    const missing = CORE.filter((name) => !given.includes(name));
    problems.push(
      `Sign-in through Sovereign needs all of its settings or none, and ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing.`,
    );
  }
  let core: SignInConfig['core'];
  const rawCore = read('PLAINWRITE_CORE_URL');
  if (rawCore !== undefined) {
    const checked = checkOrigin('PLAINWRITE_CORE_URL', rawCore);
    if ('problem' in checked) problems.push(checked.problem);
    else core = { url: checked.origin, clientId: read('PLAINWRITE_CORE_CLIENT_ID') ?? '' };
  }

  const secret = read('PLAINWRITE_AUTH_SECRET');
  if (secret === undefined) {
    problems.push('PLAINWRITE_AUTH_SECRET (or PLAINWRITE_AUTH_SECRET_FILE) is required.');
  } else if (secret.length < MIN_SECRET_LENGTH) {
    problems.push(
      `PLAINWRITE_AUTH_SECRET must be at least ${MIN_SECRET_LENGTH} characters (openssl rand -base64 48 makes one).`,
    );
  }

  const rawLength = read('PLAINWRITE_AUTH_PASSWORD_MIN_LENGTH');
  let passwordMinLength = DEFAULT_PASSWORD_MIN_LENGTH;
  if (rawLength !== undefined) {
    const parsed = Number(rawLength);
    if (!/^\d+$/.test(rawLength) || parsed < 8 || parsed > 128) {
      problems.push('PLAINWRITE_AUTH_PASSWORD_MIN_LENGTH is a whole number from 8 to 128.');
    } else passwordMinLength = parsed;
  }

  let ways: WaysIn | undefined;
  try {
    ways = resolveWaysIn({
      local: read('PLAINWRITE_AUTH_LOCAL'),
      signUp: read('PLAINWRITE_AUTH_SIGNUP'),
      coreUrl: rawCore,
    });
  } catch (error) {
    if (!(error instanceof WaysInError)) throw error;
    // The package names its settings without the prefix.
    problems.push(error.message.replace(/\b(AUTH_LOCAL|AUTH_SIGNUP|CORE_URL)\b/g, 'PLAINWRITE_$1'));
  }

  if (url === undefined || secret === undefined || ways === undefined) return undefined;

  let settings: AuthSettings;
  try {
    settings = resolveAuthSettings(
      {
        url,
        authSecret: { reveal: () => secret },
        authTrustedOrigins: list(read('PLAINWRITE_AUTH_TRUSTED_ORIGINS')),
        authTrustedProxies: list(read('PLAINWRITE_AUTH_TRUSTED_PROXIES')),
        authCookieDomain: undefined,
        authPasswordMinLength: passwordMinLength,
        authPasswordRequireUppercase: false,
        authPasswordRequireLowercase: false,
        authPasswordRequireNumber: false,
        authPasswordRequireSymbol: false,
        authRequireEmailVerification: false,
        authWebauthnRpId: undefined,
        authWebauthnRpName: app.name,
        authWebauthnOrigin: [],
      },
      { prefix: 'PLAINWRITE', appName: app.name },
    );
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    problems.push(...error.problems.map((problem) => `${problem.variable} ${problem.message}.`));
    return undefined;
  }
  if (problems.length > before) return undefined;

  if (core) {
    // Suite mode wins: core is the way in, never beside Plainwrite's own accounts, and anyone core signs in gets an account.
    return {
      mode: 'suite',
      ways: { local: false, core: core.url, signUp: 'open' },
      settings,
      core,
      ignored: LOCAL_ONLY.filter(
        (name) =>
          read(name) !== undefined && !(name === 'PLAINWRITE_AUTH_LOCAL' && read(name) === 'false'),
      ),
    };
  }
  return { mode: 'standalone', ways, settings, core: undefined, ignored: [] };
}
