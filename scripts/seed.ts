import type { Database as AuthStore } from '@sovereignfs/auth/database';
import { loadConfig } from '../src/config';
import { processEnv } from '../src/config/env';
import { getStores } from '../src/db/boot';
import { newMemory } from '../src/provider/github/client';
import { githubProvider } from '../src/provider/github/index';
import {
  counts,
  PROJECTS,
  removeSeed,
  runSeed,
  SEED_PASSWORD,
  SEED_PEOPLE,
  seedRefusal,
} from '../src/seed/seed';
import { FakeGitHub } from '../src/testing/github/server';
import type { TokenDeps } from '../src/tokens/service';

/**
 * `pnpm seed`: a realistic Plainwrite to develop against (task 10.1; `src/seed/seed.ts` says what it makes). It starts the fake GitHub (no network is
 * used), makes the seed in the database your settings name, and then **keeps the fake GitHub running** until you stop it with Ctrl-C: the repositories
 * and the builds live in it, so the app must be started with `PLAINWRITE_GITHUB_API_URL` set to its address. A run replaces the last seed (`--remove`
 * only takes it away), since the commits the seed made are in the fake GitHub's memory and a new fake has none of them.
 *
 * Local only: its accounts have a password that is written in `src/seed/seed.ts`, so the seed itself refuses `NODE_ENV=production` and a database that
 * is not on this machine (`seedRefusal`, which the seed's own entry points call too).
 */
const PORT = Number(process.env.PLAINWRITE_DEV_GITHUB_PORT ?? 3014);

export async function main(argv: string[]): Promise<number> {
  const loaded = loadConfig(processEnv());
  if (!loaded.ok) {
    console.error('The settings are wrong:');
    for (const problem of loaded.problems) console.error(`  - ${problem}`);
    return 1;
  }
  const { config } = loaded;
  const refusal = seedRefusal(config);
  if (refusal !== undefined) {
    console.error(`Refused: ${refusal}`);
    return 1;
  }
  if (!config.signIn.ways.local) {
    console.error(
      'Plainwrite signs in through a core here, and the seed makes accounts of its own: unset PLAINWRITE_CORE_URL for the seed.',
    );
    return 1;
  }
  const stores = await getStores(config.database);
  const github = await new FakeGitHub().start(PORT);
  try {
    const deps: TokenDeps = {
      database: stores.app,
      ring: config.keys,
      provider: (token, repository) =>
        githubProvider({ apiUrl: github.url, token, repository, memory: newMemory() }),
    };
    const context = {
      app: stores.app,
      authStore: stores.auth as AuthStore,
      config,
      deps,
      github,
      now: Date.now(),
    };
    const removed = await removeSeed(context);
    if (removed > 0)
      console.log(`Removed the last seed (${removed} accounts and what only they had).`);
    if (argv.includes('--remove')) {
      if (removed === 0) console.log('There was no seed.');
      return 0;
    }
    const report = await runSeed(context);
    const rows = await counts(stores.app);
    console.log(
      `Made ${SEED_PEOPLE.map((each) => each.email).join(', ')}, with the password ${SEED_PASSWORD}.`,
    );
    console.log(
      `Projects: ${PROJECTS.fieldNotes.name} (${report.projects.fieldNotes}) and ${PROJECTS.agency.name} (${report.projects.agency}).`,
    );
    console.log(
      `Rows: ${Object.entries(rows)
        .map(([name, n]) => `${n} ${name}`)
        .join(', ')}.`,
    );
    console.log(
      `\nThe fake GitHub is at ${github.url}. Start Plainwrite with PLAINWRITE_GITHUB_API_URL=${github.url} (pnpm dev), and sign in.`,
    );
    console.log('Press Ctrl-C to stop the fake GitHub. Run the seed again for a new one.');
    await new Promise<void>((resolve) => {
      for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => resolve());
    });
    return 0;
  } finally {
    await github.close();
    await stores.close();
  }
}
