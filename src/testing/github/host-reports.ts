import type { CheckRun, Deployment, Status } from './repository.ts';

/**
 * What sites' hosts report on a commit, in the shapes the spike read on public repositories (research 0001 §3.3), without addresses: what
 * build status reads. Cloudflare Pages is not here: its documentation says check runs, and no real one was read.
 */
export interface HostReport {
  readonly statuses?: readonly Status[];
  readonly checkRuns?: readonly CheckRun[];
  readonly deployments?: readonly Omit<Deployment, 'id' | 'sha'>[];
}

const at = (name: string) => `https://${name}.example`;

export const HOST_REPORTS = {
  vercel: {
    statuses: [{ state: 'success', context: 'Vercel – site', target_url: at('vercel') }],
    deployments: [
      {
        environment: 'Production – site',
        statuses: [{ state: 'success', environment_url: at('site') }],
      },
    ],
  },
  netlify: {
    statuses: [{ state: 'success', context: 'deploy/netlify', target_url: at('netlify') }],
    checkRuns: [{ name: 'Pages changed - site', status: 'completed', conclusion: 'neutral' }],
  },
  cloudflareWorkers: {
    checkRuns: [{ name: 'Workers Builds: site', status: 'completed', conclusion: 'success' }],
  },
  githubPages: {
    deployments: [
      {
        environment: 'github-pages',
        statuses: [{ state: 'success', environment_url: at('pages') }],
      },
    ],
  },
} as const satisfies Record<string, HostReport>;
