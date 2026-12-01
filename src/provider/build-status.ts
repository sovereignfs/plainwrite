import type { CheckRun, CommitStatus, Deployment } from './types';

/**
 * **Building, live, failed or no build for a commit** (DESIGN.md §10.3), reduced from the three reads GitHub answers of it: commit statuses,
 * check runs and deployments (research 0001 §3.3). Pure; read on view and after a publish.
 *
 * Any failure is failed, whatever else says; anything still unfinished, cancelled, waiting on a person or not known here is building; a
 * commit everything has reported on as succeeded is live; nothing reported on is none, which is no build reported, not an error. A report a token may not read (check runs are a fine-grained
 * token's to refuse, research 0001 §3.2) counts as nothing reported from it, so a Cloudflare build read only by a fine-grained token shows
 * none. The address is the newest deployment that succeeded, or the newest that reported one, shown only where it is a web address; a
 * status's or a check run's URL links to the host's console, never to the site.
 */
export interface BuildReport {
  /** What the statuses read answered; `null` where the token may not read them. */
  readonly statuses: readonly CommitStatus[] | null;
  readonly checkRuns: readonly CheckRun[] | null;
  readonly deployments: readonly Deployment[] | null;
}

export type BuildState = 'building' | 'live' | 'failed' | 'none';

export interface BuildStatus {
  readonly state: BuildState;
  /** Where the site is, where a deployment reported it as a web address. */
  readonly url: string | undefined;
}

const failedStatus = (status: CommitStatus): boolean =>
  status.state === 'error' || status.state === 'failure';

const unfinishedStatus = (status: CommitStatus): boolean => status.state === 'pending';

const failedCheck = (run: CheckRun): boolean =>
  run.status === 'completed' && (run.conclusion === 'failure' || run.conclusion === 'timed_out');

/**
 * What a completed check run concluded that says the build is well. Only these are live: a cancelled run left nothing on the site, one that
 * needs a person (`action_required`) is waiting, and a conclusion not known here is not taken to be well, so any of them is building.
 */
const WELL_CHECK = ['success', 'neutral', 'skipped'];

const unfinishedCheck = (run: CheckRun): boolean =>
  run.status !== 'completed' ||
  run.conclusion === undefined ||
  !(failedCheck(run) || WELL_CHECK.includes(run.conclusion));

const failedDeployment = (deployment: Deployment): boolean =>
  deployment.state === 'failure' || deployment.state === 'error';

/**
 * Only a deployment that succeeded, or was made inactive by a newer one, is well. One with no status yet is still ahead of itself, and a
 * state not known here is not taken to be well, so it is building.
 */
const WELL_DEPLOYMENT = ['success', 'inactive'];

const unfinishedDeployment = (deployment: Deployment): boolean =>
  !failedDeployment(deployment) &&
  !(deployment.state !== undefined && WELL_DEPLOYMENT.includes(deployment.state));

const reported = <T>(list: readonly T[] | null): readonly T[] => list ?? [];

const isWebAddress = (url: string | undefined): url is string => {
  if (url === undefined) return false;
  try {
    const { protocol, username, password } = new URL(url);
    // A name or password in an address is no place a host reports a site at, and is shown to people as a link.
    return (protocol === 'http:' || protocol === 'https:') && username === '' && password === '';
  } catch {
    return false;
  }
};

const address = (deployments: readonly Deployment[]): string | undefined => {
  const sites = deployments.filter((deployment) => isWebAddress(deployment.url));
  return sites.find((deployment) => deployment.state === 'success')?.url ?? sites[0]?.url;
};

export function buildStatus(report: BuildReport): BuildStatus {
  const statuses = reported(report.statuses);
  const checkRuns = reported(report.checkRuns);
  const deployments = reported(report.deployments);
  const url = address(deployments);
  if (
    statuses.some(failedStatus) ||
    checkRuns.some(failedCheck) ||
    deployments.some(failedDeployment)
  ) {
    return { state: 'failed', url };
  }
  if (
    statuses.some(unfinishedStatus) ||
    checkRuns.some(unfinishedCheck) ||
    deployments.some(unfinishedDeployment)
  ) {
    return { state: 'building', url };
  }
  if (statuses.length + checkRuns.length + deployments.length === 0) {
    return { state: 'none', url: undefined };
  }
  return { state: 'live', url };
}
