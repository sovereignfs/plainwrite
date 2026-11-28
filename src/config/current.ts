import { type Config, loadConfig } from './index';
import { processEnv } from './env';

/** The settings were wrong. `problems` name them, never their values. */
export class SettingsError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Plainwrite's settings are wrong: ${problems.join(' ')}`);
    this.name = 'SettingsError';
  }
}

let current: Config | undefined;

/**
 * The settings of this process, read and checked on first use and then kept. The server checks them at start-up and stops on a wrong one
 * (instrumentation-node.ts), so by the time a request asks, they are right; this throws only where that did not run, such as a test.
 */
export function getConfig(): Config {
  if (!current) {
    const result = loadConfig(processEnv());
    if (!result.ok) throw new SettingsError(result.problems);
    current = result.config;
  }
  return current;
}

/** The secret sessions are signed with, for the few places that derive a key of their own from it. */
export function authSecret(): string {
  return getConfig().signIn.settings.secret;
}
