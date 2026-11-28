import { loadConfig } from './src/config';
import { processEnv } from './src/config/env';

/**
 * Brings the server up, or stops it. The standalone server would otherwise stay up and answer, and an instance would find the mistake from a
 * person using it:
 *
 * 1. The settings are checked, and a wrong one stops the server, naming it and never its value.
 * 2. The app applies its own migrations and the sign-in's before it takes a request (contracts/app-manifest.md §4), and does not start if
 *    it cannot.
 */
export async function start(): Promise<void> {
  const result = loadConfig(processEnv());
  if (!result.ok) {
    console.error('Plainwrite cannot start, because of its settings:');
    for (const problem of result.problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  const { ignored } = result.config.signIn;
  if (ignored.length > 0) {
    // Once, at start-up: an instance with both ways in runs in suite mode. Names only, never a value.
    console.warn(
      `Plainwrite signs people in through Sovereign only: a core is set, so its own accounts are off. Remove ${ignored.join(', ')}.`,
    );
  }

  try {
    const { migrate } = await import('./lib/migrate');
    await migrate();
  } catch (error) {
    console.error('Plainwrite cannot start, because its database is not usable:');
    console.error(`  - ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
