import { describe, expect, it } from 'vitest';
import { type Env, type ReadFile } from './env';
import { type Config, loadConfig } from './index';

const SECRET = 'x'.repeat(48);

/** The smallest settings that start Plainwrite alone, with a database file. */
const KEY = Buffer.alloc(32, 7).toString('base64url');

const alone = {
  PLAINWRITE_URL: 'https://plainwrite.example.com',
  PLAINWRITE_AUTH_SECRET: SECRET,
  PLAINWRITE_ENCRYPTION_KEY: KEY,
  PLAINWRITE_DB_DIALECT: 'sqlite',
  PLAINWRITE_SQLITE_URL: 'file:/data/plainwrite.db',
};

const core = {
  PLAINWRITE_CORE_URL: 'https://sovereign.example.com',
  PLAINWRITE_CORE_CLIENT_ID: 'plainwrite',
  PLAINWRITE_CORE_CLIENT_SECRET: 'core-secret-value',
};

function ok(env: Env, readFile?: ReadFile): Config {
  const result = loadConfig(env, readFile);
  if (!result.ok) throw new Error(`expected settings to load, got: ${result.problems.join(' ')}`);
  return result.config;
}

function problems(env: Env, readFile?: ReadFile): string {
  const result = loadConfig(env, readFile);
  if (result.ok) throw new Error('expected settings to be refused');
  return result.problems.join('\n');
}

const without = (env: Env, name: string): Env =>
  Object.fromEntries(Object.entries(env).filter(([key]) => key !== name));

describe('loading the settings', () => {
  it('starts alone with an address, a secret and a database, and defaults the rest', () => {
    const config = ok(alone);
    expect(config.url).toBe('https://plainwrite.example.com');
    expect(config.worker).toBe(true);
    expect(config.mail).toBeUndefined();
    expect(config.signIn).toMatchObject({
      mode: 'standalone',
      ways: { local: true, core: undefined, signUp: 'closed' },
      ignored: [],
    });
    expect(config.signIn.settings.passwordPolicy.minLength).toBe(8);
    expect(config.limits).toEqual({
      projectsPerPerson: 20,
      projectMembers: 50,
      mediaFileMegabytes: 10,
      draftBodyKilobytes: 1024,
      projectDrafts: 1000,
      publishFiles: 100,
    });
  });

  it('names a missing setting', () => {
    expect(problems(without(alone, 'PLAINWRITE_URL'))).toContain('PLAINWRITE_URL');
    expect(problems(without(alone, 'PLAINWRITE_AUTH_SECRET'))).toContain('PLAINWRITE_AUTH_SECRET');
    expect(problems(without(alone, 'PLAINWRITE_ENCRYPTION_KEY'))).toContain(
      'PLAINWRITE_ENCRYPTION_KEY',
    );
    expect(problems(without(alone, 'PLAINWRITE_SQLITE_URL'))).toContain('PLAINWRITE_SQLITE_URL');
  });

  it('names every problem at once, and no value', () => {
    const found = problems({
      PLAINWRITE_URL: 'http://plainwrite.example.com',
      PLAINWRITE_AUTH_SECRET: 'short-but-secret',
      PLAINWRITE_AUTH_LOCAL: 'yes',
      PLAINWRITE_AUTH_PASSWORD_MIN_LENGTH: '3',
      PLAINWRITE_WORKER: 'sometimes',
      PLAINWRITE_DB_DIALECT: 'postgres',
      PLAINWRITE_POSTGRES_URL: 'mysql://user:hunter2@db/plainwrite',
      PLAINWRITE_LIMIT_PUBLISH_FILES: '0',
      PLAINWRITE_SMTP_HOST: 'smtp.example.com',
    });
    for (const name of [
      'PLAINWRITE_URL',
      'PLAINWRITE_AUTH_SECRET',
      'PLAINWRITE_AUTH_LOCAL',
      'PLAINWRITE_AUTH_PASSWORD_MIN_LENGTH',
      'PLAINWRITE_WORKER',
      'PLAINWRITE_POSTGRES_URL',
      'PLAINWRITE_LIMIT_PUBLISH_FILES',
      'PLAINWRITE_SMTP_FROM',
    ]) {
      expect(found).toContain(name);
    }
    for (const value of ['short-but-secret', 'hunter2', 'plainwrite.example.com', 'smtp.example']) {
      expect(found).not.toContain(value);
    }
  });

  it('refuses http except on localhost, and a path in the address', () => {
    expect(ok({ ...alone, PLAINWRITE_URL: 'http://localhost:3008' }).url).toBe(
      'http://localhost:3008',
    );
    expect(problems({ ...alone, PLAINWRITE_URL: 'http://plainwrite.example.com' })).toContain(
      'must be https',
    );
    expect(problems({ ...alone, PLAINWRITE_URL: 'https://example.com/write' })).toContain(
      'no path',
    );
  });

  it('reads a secret from a file, and refuses both forms or a file for a plain setting', () => {
    const readFile = (path: string) => {
      if (path !== '/run/secrets/auth') throw new Error('no such file');
      return `${SECRET}\n`;
    };
    const fromFile = {
      ...without(alone, 'PLAINWRITE_AUTH_SECRET'),
      PLAINWRITE_AUTH_SECRET_FILE: '/run/secrets/auth',
    };
    expect(ok(fromFile, readFile).signIn.settings.secret).toBe(SECRET);
    expect(
      problems({ ...alone, PLAINWRITE_AUTH_SECRET_FILE: '/run/secrets/auth' }, readFile),
    ).toContain('PLAINWRITE_AUTH_SECRET');
    expect(problems({ ...alone, PLAINWRITE_URL_FILE: '/x' })).toContain(
      'only a secret can be given as a file',
    );
  });

  it('takes only true or false for accounts of its own, and refuses to have no way in', () => {
    expect(problems({ ...alone, PLAINWRITE_AUTH_LOCAL: '1' })).toContain(
      'PLAINWRITE_AUTH_LOCAL must be true or false',
    );
    expect(problems({ ...alone, PLAINWRITE_AUTH_LOCAL: 'false' })).toContain('no way in');
  });

  it('takes open, closed or invite for who may sign up', () => {
    for (const signUp of ['open', 'closed', 'invite']) {
      expect(ok({ ...alone, PLAINWRITE_AUTH_SIGNUP: signUp }).signIn.ways.signUp).toBe(signUp);
    }
    expect(problems({ ...alone, PLAINWRITE_AUTH_SIGNUP: 'maybe' })).toContain(
      'PLAINWRITE_AUTH_SIGNUP',
    );
  });

  it('signs people in through core alone when one is set, and everyone core signs in may', () => {
    const config = ok({ ...alone, ...core });
    expect(config.signIn).toMatchObject({
      mode: 'suite',
      ways: { local: false, core: 'https://sovereign.example.com', signUp: 'open' },
      core: { url: 'https://sovereign.example.com', clientId: 'plainwrite' },
      ignored: [],
    });
  });

  it('starts in suite mode when both ways are set, and names what does nothing', () => {
    const config = ok({
      ...alone,
      ...core,
      PLAINWRITE_AUTH_LOCAL: 'true',
      PLAINWRITE_AUTH_SIGNUP: 'invite',
    });
    expect(config.signIn.ways.local).toBe(false);
    expect(config.signIn.ignored).toEqual(['PLAINWRITE_AUTH_LOCAL', 'PLAINWRITE_AUTH_SIGNUP']);
    expect(ok({ ...alone, ...core, PLAINWRITE_AUTH_LOCAL: 'false' }).signIn.ignored).toEqual([]);
  });

  it('takes core’s three settings together, at its own address', () => {
    const partial = problems({ ...alone, PLAINWRITE_CORE_URL: core.PLAINWRITE_CORE_URL });
    expect(partial).toContain('PLAINWRITE_CORE_CLIENT_ID, PLAINWRITE_CORE_CLIENT_SECRET');
    const wrong = problems({ ...alone, ...core, PLAINWRITE_CORE_URL: 'https://host/api/auth' });
    expect(wrong).toContain('PLAINWRITE_CORE_URL');
    expect(wrong).not.toContain('core-secret-value');
  });

  it('defaults to sqld, and takes each form of database', () => {
    const none = without(without(alone, 'PLAINWRITE_DB_DIALECT'), 'PLAINWRITE_SQLITE_URL');
    expect(ok(none).database.database).toMatchObject({ form: 'sqld', url: 'http://sqld:8080' });
    expect(ok(alone).database.database).toEqual({
      dialect: 'sqlite',
      form: 'file',
      path: '/data/plainwrite.db',
      authPath: '/data/plainwrite_auth.db',
    });
    const postgres = ok({
      ...alone,
      PLAINWRITE_DB_DIALECT: 'postgres',
      PLAINWRITE_POSTGRES_URL: 'postgres://app:pw@db/plainwrite',
    });
    expect(postgres.database.database).toMatchObject({ dialect: 'postgres', poolMax: 10 });
    expect(problems({ ...alone, PLAINWRITE_DB_DIALECT: 'mysql' })).toContain(
      'PLAINWRITE_DB_DIALECT',
    );
  });

  it('reads mail and the limits', () => {
    const config = ok({
      ...alone,
      PLAINWRITE_SMTP_HOST: 'smtp.example.com',
      PLAINWRITE_SMTP_FROM: 'Plainwrite <write@example.com>',
      PLAINWRITE_LIMIT_PROJECT_MEMBERS: '3',
    });
    expect(config.mail).toMatchObject({ port: 587, secure: false });
    expect(config.limits.projectMembers).toBe(3);
    expect(problems({ ...alone, PLAINWRITE_LIMIT_PROJECT_DRAFTS: '1.5' })).toContain(
      'PLAINWRITE_LIMIT_PROJECT_DRAFTS',
    );
  });

  it('takes a blank setting as no setting', () => {
    expect(ok({ ...alone, PLAINWRITE_WORKER: '  ', PLAINWRITE_SMTP_HOST: '' }).worker).toBe(true);
  });
});
