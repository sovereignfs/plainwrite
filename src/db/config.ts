import type { Read } from '../config/env';

/**
 * Which database Plainwrite runs on, read from the settings in one place (DESIGN.md §18.1). The names are Sovereign's (`contracts/env.md`),
 * with this app's prefix.
 *
 *   PLAINWRITE_DB_DIALECT             sqld (default), sqlite or postgres
 *   PLAINWRITE_SQLD_URL               an sqld service, http(s)://host:port (default http://sqld:8080)
 *   PLAINWRITE_SQLD_ADMIN_URL         its admin API, used to create the namespaces (default http://sqld:8081)
 *   PLAINWRITE_SQLITE_URL             file:/path/plainwrite.db, a database file (required with sqlite)
 *   PLAINWRITE_POSTGRES_URL[_FILE]    postgres://... (required with postgres); a secret, since it can carry a password
 *   PLAINWRITE_POSTGRES_DIRECT_URL    the same database never through a pooler, for the migrations' lock (default: the line above)
 *   PLAINWRITE_POSTGRES_POOL_MAX      connections in the pool, at least 2 (default 10)
 *   PGSSLROOTCERT                     CA file for sslmode=verify-ca / verify-full
 *   PLAINWRITE_DB_CONNECT_TIMEOUT_MS  how long to wait for a database that is still starting (default 30000)
 *   PLAINWRITE_MIGRATIONS_DIR         where the migrations are, if not `migrations/` beside the server
 *
 * Nothing infers the dialect from a URL: `PLAINWRITE_DB_DIALECT` says which, and a URL that does not fit it is an error, not a guess.
 */

/** The two logical databases: the app's tables and the sign-in's. */
export const APP_STORE = 'plainwrite';
export const AUTH_STORE = 'plainwrite_auth';

/** Which of the two a handle is for. */
export type Store = 'app' | 'auth';

const DEFAULT_SQLD_URL = 'http://sqld:8080';
const DEFAULT_SQLD_ADMIN_URL = 'http://sqld:8081';
const DEFAULT_POOL_MAX = 10;
const DEFAULT_CONNECT_TIMEOUT_MS = 30_000;

export type DatabaseConfig = SqldConfig | FileConfig | PostgresConfig;

/** SQLite through an sqld service: one namespace per store. */
export interface SqldConfig {
  readonly dialect: 'sqlite';
  readonly form: 'sqld';
  readonly url: string;
  readonly adminUrl: string;
}

/** SQLite in a plain file, with the sign-in's store beside it as `plainwrite_auth.db`. */
export interface FileConfig {
  readonly dialect: 'sqlite';
  readonly form: 'file';
  /** The app database's file path. */
  readonly path: string;
  /** The sign-in database's file path, in the same directory. */
  readonly authPath: string;
}

/** PostgreSQL: one schema per store. */
export interface PostgresConfig {
  readonly dialect: 'postgres';
  readonly url: string;
  /** Where migrations run, so that their lock holds: never through a pooler. */
  readonly directUrl: string;
  readonly poolMax: number;
  /** The CA file named by PGSSLROOTCERT, read by the client. */
  readonly sslRootCertPath?: string;
}

/** What starting the database needs to know beyond which one it is. */
export interface DatabaseSettings {
  readonly database: DatabaseConfig;
  /** How long to wait for a database that is still starting, in milliseconds. */
  readonly connectTimeoutMs: number;
  /** Where the migrations are, when it is not `migrations/` beside the server. */
  readonly migrationsDir: string | undefined;
}

/** The settings of the database, or `undefined` with what is wrong pushed to `problems`. No message carries an address. */
export function resolveDatabase(
  read: Read,
  sslRootCert: string | undefined,
  problems: string[],
): DatabaseSettings | undefined {
  const before = problems.length;
  const whole = (name: string, fallback: number, least: number) => {
    const raw = read(name);
    if (raw === undefined) return fallback;
    const parsed = Number(raw);
    if (!/^\d+$/.test(raw) || parsed < least) {
      problems.push(`${name} is a whole number, ${least} or more.`);
      return fallback;
    }
    return parsed;
  };
  const connectTimeoutMs = whole('PLAINWRITE_DB_CONNECT_TIMEOUT_MS', DEFAULT_CONNECT_TIMEOUT_MS, 1);
  const dialect = read('PLAINWRITE_DB_DIALECT') ?? 'sqld';

  let database: DatabaseConfig | undefined;
  if (dialect === 'postgres') {
    const url = postgresUrl('PLAINWRITE_POSTGRES_URL', read, problems, true);
    const directUrl = postgresUrl('PLAINWRITE_POSTGRES_DIRECT_URL', read, problems, false);
    const poolMax = whole('PLAINWRITE_POSTGRES_POOL_MAX', DEFAULT_POOL_MAX, 2);
    if (url !== undefined) {
      database = {
        dialect: 'postgres',
        url,
        directUrl: directUrl ?? url,
        poolMax,
        ...(sslRootCert?.trim() ? { sslRootCertPath: sslRootCert.trim() } : {}),
      };
    }
  } else if (dialect === 'sqld') {
    const url = httpUrl('PLAINWRITE_SQLD_URL', read, DEFAULT_SQLD_URL, problems);
    const adminUrl = httpUrl('PLAINWRITE_SQLD_ADMIN_URL', read, DEFAULT_SQLD_ADMIN_URL, problems);
    if (url !== undefined && adminUrl !== undefined) {
      database = { dialect: 'sqlite', form: 'sqld', url, adminUrl };
    }
  } else if (dialect === 'sqlite') {
    database = fileDatabase(read, problems);
  } else {
    problems.push('PLAINWRITE_DB_DIALECT is sqld, sqlite or postgres.');
  }

  if (problems.length > before || database === undefined) return undefined;
  return { database, connectTimeoutMs, migrationsDir: read('PLAINWRITE_MIGRATIONS_DIR') };
}

function postgresUrl(
  name: string,
  read: Read,
  problems: string[],
  required: boolean,
): string | undefined {
  const value = read(name);
  if (value === undefined) {
    if (required) {
      problems.push(`PLAINWRITE_DB_DIALECT=postgres requires ${name} (or ${name}_FILE).`);
    }
    return undefined;
  }
  // The value is in no message: it can carry a password.
  let protocol: string;
  try {
    protocol = new URL(value).protocol;
  } catch {
    problems.push(`${name} is not a valid address.`);
    return undefined;
  }
  if (protocol !== 'postgres:' && protocol !== 'postgresql:') {
    problems.push(`${name} must be a postgres:// address.`);
    return undefined;
  }
  return value;
}

function httpUrl(
  name: string,
  read: Read,
  fallback: string,
  problems: string[],
): string | undefined {
  const value = read(name) ?? fallback;
  try {
    const { protocol } = new URL(value);
    if (protocol === 'http:' || protocol === 'https:') return value.replace(/\/+$/, '');
  } catch {
    // Said below.
  }
  problems.push(
    `${name} must be an http(s)://host:port address of an sqld service; a database file is PLAINWRITE_DB_DIALECT=sqlite.`,
  );
  return undefined;
}

function fileDatabase(read: Read, problems: string[]): FileConfig | undefined {
  const url = read('PLAINWRITE_SQLITE_URL');
  if (url === undefined || !url.startsWith('file:')) {
    problems.push(
      'PLAINWRITE_DB_DIALECT=sqlite requires PLAINWRITE_SQLITE_URL, a database file (file:/data/plainwrite.db).',
    );
    return undefined;
  }
  // `file:/abs/path`, `file:///abs/path` and `file:relative/path` all name a path.
  let path = url.slice('file:'.length);
  if (path.startsWith('//')) path = path.slice(2);
  if (path === '' || path.startsWith(':memory:') || path.endsWith('/')) {
    problems.push('PLAINWRITE_SQLITE_URL must name a database file, not a folder or memory.');
    return undefined;
  }
  const slash = path.lastIndexOf('/');
  const directory = slash === -1 ? '' : path.slice(0, slash + 1);
  return { dialect: 'sqlite', form: 'file', path, authPath: `${directory}${AUTH_STORE}.db` };
}

/** What is safe to print about a configuration: no password, no token. */
export function describeDatabase(config: DatabaseConfig): string {
  if (config.dialect === 'postgres') {
    const url = new URL(config.url);
    return `postgres ${url.hostname}${url.port ? `:${url.port}` : ''}${url.pathname}`;
  }
  return config.form === 'sqld'
    ? `sqlite via sqld at ${new URL(config.url).origin}`
    : `sqlite file ${config.path}`;
}
