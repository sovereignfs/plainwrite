import { resolveKeys } from '../crypto/config';
import type { KeyRing } from '../crypto/keys';
import { type DatabaseSettings, resolveDatabase } from '../db/config';
import { type Limits, resolveLimits } from '../limits/config';
import { type MailSettings, resolveMail } from '../mail/config';
import { type GitHubSettings, resolveGitHub } from '../provider/config';
import { type Env, readEnvironment, type ReadFile } from './env';
import { resolveSignIn, type SignInConfig } from './sign-in';
import { checkOrigin } from './url';

/** What the app was told, once it has been checked (DESIGN.md §15). It grows as the tasks that read a setting are built. */
export interface Config {
  /** The address people use, with no path. */
  readonly url: string;
  /** Whether this process runs the background jobs (DESIGN.md §5): off for all but one process when several share a database. */
  readonly worker: boolean;
  /** How people sign in. */
  readonly signIn: SignInConfig;
  /** Which database, and how to wait for it and migrate it (DESIGN.md §18.1). */
  readonly database: DatabaseSettings;
  /** Where mail goes, or `undefined`: then nothing that needs mail is offered. */
  readonly mail: MailSettings | undefined;
  /** The operator's limits (DESIGN.md §17). */
  readonly limits: Limits;
  /** Where GitHub's API is. */
  readonly github: GitHubSettings;
  /** The keys GitHub tokens are sealed under. */
  readonly keys: KeyRing;
}

export type LoadResult =
  | { readonly ok: true; readonly config: Config }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * Reads and checks every setting the app has been told. It never throws and never reads the process: the environment and the way to read a
 * file are given, so a test can try every mistake. Every problem is found at once; each names a setting, and a value appears in none.
 */
export function loadConfig(env: Env, readFile?: ReadFile): LoadResult {
  // A file that cannot be read, or a secret given both ways, is reported alone, since the settings that depend on it would only add
  // problems of their own.
  const reading = readEnvironment(env, readFile);
  if (!reading.ok) return { ok: false, problems: reading.problems };
  const { read } = reading;
  const problems: string[] = [];

  let url: string | undefined;
  const rawUrl = read('PLAINWRITE_URL');
  if (rawUrl === undefined) {
    problems.push(
      'PLAINWRITE_URL (the address people use) is required: links, cookies and the sign-in redirect are made from it.',
    );
  } else {
    const checked = checkOrigin('PLAINWRITE_URL', rawUrl);
    if ('problem' in checked) problems.push(checked.problem);
    else url = checked.origin;
  }

  const signIn = resolveSignIn(read, url, problems);

  const worker = read('PLAINWRITE_WORKER');
  if (worker !== undefined && worker !== 'on' && worker !== 'off') {
    problems.push('PLAINWRITE_WORKER is on or off.');
  }

  const database = resolveDatabase(read, env.PGSSLROOTCERT, problems);
  const mail = resolveMail(read, problems);
  const limits = resolveLimits(read, problems);
  const github = resolveGitHub(read, problems);
  const keys = resolveKeys(read, problems);

  if (problems.length > 0 || !url || !signIn || !database || !keys) return { ok: false, problems };
  return {
    ok: true,
    config: { url, worker: worker !== 'off', signIn, database, mail, limits, github, keys },
  };
}
