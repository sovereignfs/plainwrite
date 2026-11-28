import type { Config } from '../config';
import { getConfig } from '../config/current';
import { getDatabase } from '../db/boot';
import { finishDeletions } from '../projects/lifecycle';
import { pruneRepoCache } from '../provider/cache';
import { watchTokens } from '../tokens/watch';
import { JobRunner, realDeps, type JobDefinition, type RunnerDeps } from './runner';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Every job the app has. Each task that has one adds it here. */
export const jobs: readonly JobDefinition[] = [
  {
    name: 'prune-repo-cache',
    everyMs: DAY_MS,
    runAtStart: true,
    run: async ({ now }) => pruneRepoCache(await getDatabase(), now.getTime()),
  },
  {
    name: 'delete-projects',
    everyMs: DAY_MS / (24 * 60),
    runAtStart: true,
    run: async () => finishDeletions(await getDatabase()),
  },
  {
    name: 'watch-tokens',
    everyMs: DAY_MS / 24,
    runAtStart: true,
    run: async ({ now }) => watchTokens(await getDatabase(), getConfig().keys, now.getTime()),
  },
];

/**
 * Starts the jobs, or says why not. `PLAINWRITE_WORKER=off` runs nothing in this process: when several share a database, one runs the jobs
 * and the others only serve (DESIGN.md §5). Returns the runner, so that the server can stop it.
 */
export function startJobs(
  config: Pick<Config, 'worker'>,
  definitions: readonly JobDefinition[] = jobs,
  deps: RunnerDeps = realDeps,
): JobRunner | undefined {
  if (!config.worker) {
    deps.log('[plainwrite] jobs: off in this process (PLAINWRITE_WORKER=off)');
    return undefined;
  }
  const runner = new JobRunner(deps);
  for (const job of definitions) runner.register(job);
  runner.start();
  deps.log(
    `[plainwrite] jobs: running ${definitions.length} job${definitions.length === 1 ? '' : 's'}`,
  );
  return runner;
}
