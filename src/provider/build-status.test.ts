import { describe, expect, it } from 'vitest';
import { HOST_REPORTS, type HostReport } from '../testing/github/host-reports';
import { type BuildReport, type BuildStatus, buildStatus } from './build-status';
import type { CheckRun, CommitStatus, Deployment } from './types';

/** What the three reads answered, of a report that could not be read as `null`. */
const asRead = (report: HostReport): BuildReport => ({
  statuses:
    report.statuses?.map((status) => ({
      context: status.context,
      state: status.state,
      url: status.target_url,
      description: status.description,
    })) ?? null,
  checkRuns:
    report.checkRuns?.map((run) => ({
      name: run.name,
      status: run.status,
      conclusion: run.conclusion,
      url: run.html_url,
    })) ?? null,
  deployments:
    report.deployments?.map((deployment) => ({
      environment: deployment.environment,
      // The provider reads a deployment's newest status, which GitHub lists first.
      state: deployment.statuses.at(0)?.state,
      url: deployment.statuses.at(0)?.environment_url,
      logUrl: deployment.statuses.at(0)?.log_url,
    })) ?? null,
});

const unreadable: BuildReport = { statuses: null, checkRuns: null, deployments: null };
const read = (over: Partial<BuildReport>): BuildReport => ({ ...unreadable, ...over });

const status = (state: CommitStatus['state']): CommitStatus => ({
  context: 'ci/site',
  state,
  url: 'https://ci.example',
  description: undefined,
});
const check = (run: 'queued' | 'in_progress' | 'completed', conclusion?: string): CheckRun => ({
  name: 'Workers Builds: site',
  status: run,
  conclusion,
  url: 'https://checks.example',
});
const deployment = (state: string | undefined, url?: string): Deployment => ({
  environment: 'Production',
  state,
  url,
  logUrl: undefined,
});

describe('what each host reports on a commit, reduced to one state (DESIGN.md §10.3)', () => {
  const expected = {
    vercel: { state: 'live', url: 'https://site.example' },
    netlify: { state: 'live', url: undefined },
    cloudflareWorkers: { state: 'live', url: undefined },
    githubPages: { state: 'live', url: 'https://pages.example' },
  } as const satisfies Record<string, BuildStatus>;

  it.each(Object.entries(HOST_REPORTS) as [keyof typeof HOST_REPORTS, HostReport][])(
    '%s, as recorded by the spike (research 0001 §3.3)',
    (host, report) => {
      expect(buildStatus(asRead(report))).toEqual(expected[host]);
    },
  );
});

describe('a token that may not read check runs (research 0001 §3.2)', () => {
  it('still shows live from a status, as Netlify reports a main branch', () => {
    expect(buildStatus({ ...asRead(HOST_REPORTS.netlify), checkRuns: null })).toEqual({
      state: 'live',
      url: undefined,
    });
  });

  it('still shows live from a deployment, as Vercel reports', () => {
    expect(buildStatus({ ...asRead(HOST_REPORTS.vercel), checkRuns: null })).toEqual({
      state: 'live',
      url: 'https://site.example',
    });
  });

  it('counts a Cloudflare build, which reports only check runs, as none reported', () => {
    expect(buildStatus({ ...asRead(HOST_REPORTS.cloudflareWorkers), checkRuns: null })).toEqual({
      state: 'none',
      url: undefined,
    });
  });
});

describe('nothing reported is no build, not an error (DESIGN.md §10.3)', () => {
  it('says none when every read was refused', () => {
    expect(buildStatus(unreadable)).toEqual({ state: 'none', url: undefined });
  });

  it('says none when every read came back empty', () => {
    expect(buildStatus(read({ statuses: [], checkRuns: [], deployments: [] }))).toEqual({
      state: 'none',
      url: undefined,
    });
  });
});

describe('any failure is failed', () => {
  it.each([
    ['a status of failure', read({ statuses: [status('failure')] })],
    ['a status of error', read({ statuses: [status('error')] })],
    ['a failed check run', read({ checkRuns: [check('completed', 'failure')] })],
    ['a check run that timed out', read({ checkRuns: [check('completed', 'timed_out')] })],
    ['a failed deployment', read({ deployments: [deployment('failure')] })],
    ['an errored deployment', read({ deployments: [deployment('error')] })],
  ] as const)('%s', (_why, report) => {
    expect(buildStatus(report).state).toBe('failed');
  });

  it('outranks a report still unfinished', () => {
    const report = read({
      statuses: [status('success'), status('failure')],
      checkRuns: [check('in_progress')],
    });
    expect(buildStatus(report).state).toBe('failed');
  });

  it('shows the address a deployment reported all the same', () => {
    const report = read({
      statuses: [status('failure')],
      deployments: [deployment('success', 'https://site.example')],
    });
    expect(buildStatus(report)).toEqual({ state: 'failed', url: 'https://site.example' });
  });
});

describe('anything unfinished is building', () => {
  it.each([
    ['a pending status', read({ statuses: [status('success'), status('pending')] })],
    ['a queued check run', read({ checkRuns: [check('queued')] })],
    ['a check run in progress', read({ checkRuns: [check('in_progress')] })],
    ['a check run completed with no conclusion yet', read({ checkRuns: [check('completed')] })],
    ['a deployment queued', read({ deployments: [deployment('queued')] })],
    ['a deployment in progress', read({ deployments: [deployment('in_progress')] })],
    ['a deployment with no status yet', read({ deployments: [deployment(undefined)] })],
  ] as const)('%s', (_why, report) => {
    expect(buildStatus(report).state).toBe('building');
  });

  it('shows the address a deployment reported, though it has not finished', () => {
    const report = read({ deployments: [deployment('in_progress', 'https://site.example')] });
    expect(buildStatus(report)).toEqual({ state: 'building', url: 'https://site.example' });
  });
});

describe('live once every report has finished without failing', () => {
  it.each([
    ['a status of success', read({ statuses: [status('success')] })],
    ['a check run of neutral conclusion', read({ checkRuns: [check('completed', 'neutral')] })],
    ['a check run that was skipped', read({ checkRuns: [check('completed', 'skipped')] })],
    ['a check run that succeeded', read({ checkRuns: [check('completed', 'success')] })],
    ['a deployment that succeeded', read({ deployments: [deployment('success')] })],
    ['a deployment made inactive by a newer one', read({ deployments: [deployment('inactive')] })],
  ] as const)('is the only report: %s', (_why, report) => {
    expect(buildStatus(report)).toEqual({ state: 'live', url: undefined });
  });
});

describe('what is not known to be finished and well is not live', () => {
  // A site that is said to be live when it is not is worse than one said to be building: only what is known to succeed is live.
  it.each([
    [
      'a check run that was cancelled: the commit is not on the site',
      read({ checkRuns: [check('completed', 'cancelled')] }),
    ],
    [
      'a check run waiting for a person to act',
      read({ checkRuns: [check('completed', 'action_required')] }),
    ],
    ['a check run marked stale', read({ checkRuns: [check('completed', 'stale')] })],
    [
      'a check run concluded in a way not known',
      read({ checkRuns: [check('completed', 'some_new_conclusion')] }),
    ],
    ['a deployment in a state not known', read({ deployments: [deployment('some_new_state')] })],
  ] as const)('is building: %s', (_why, report) => {
    expect(buildStatus(report).state).toBe('building');
  });

  it('is outranked by a failure, and does not hide one', () => {
    const report = read({
      checkRuns: [check('completed', 'some_new_conclusion')],
      deployments: [deployment('failure')],
    });
    expect(buildStatus(report).state).toBe('failed');
  });
});

describe('the address of a deployment, shown only when it is http(s)', () => {
  it.each([
    ['not a URL at all', 'not a url'],
    ['a scheme that is not the web', 'ftp://site.example'],
    ['a script wearing a colon', 'javascript:alert(1)'],
    ['an address with a name and password in it', 'https://user:pw@site.example/'],
  ] as const)('is hidden when a deployment reports %s', (_why, url) => {
    expect(buildStatus(read({ deployments: [deployment('success', url)] }))).toEqual({
      state: 'live',
      url: undefined,
    });
  });

  it('is a status’s or a check run’s URL never', () => {
    // Netlify's recorded report: its status links to its console, not to the site.
    expect(buildStatus(asRead(HOST_REPORTS.netlify)).url).toBeUndefined();
  });

  it('is the newest deployment that succeeded, before one still going', () => {
    const report = read({
      deployments: [
        deployment('queued', 'https://preview.example'),
        deployment('success', 'https://site.example'),
      ],
    });
    expect(buildStatus(report)).toEqual({ state: 'building', url: 'https://site.example' });
  });
});
