'use client';

import { Alert, Badge } from '@sovereignfs/ui';
import { useBuild } from '@/src/publish/use-build';

const WORDS = {
  building: 'Building',
  live: 'Live',
  failed: 'Build failed',
  none: 'No build reported',
} as const;
const STATUS = { building: 'pending', live: 'active', failed: 'failed', none: 'neutral' } as const;

/**
 * The host's build of a commit, or of the branch's head, and the site's link (DESIGN.md §10.3). Read as the page opens; `watch` reads again
 * every few seconds for a few minutes, as after a publish. Nothing reported is not an error; a failure is said as one.
 */
export function BuildBadge({
  projectId,
  commit,
  watch = false,
}: {
  projectId: string;
  commit: string;
  watch?: boolean;
}) {
  const build = useBuild(projectId, commit, watch);
  if (!build)
    return (
      <Badge variant="status" status="neutral" uppercase={false}>
        Reading the build…
      </Badge>
    );
  return (
    <span className="build">
      <Badge variant="status" status={STATUS[build.state]} uppercase={false}>
        {WORDS[build.state]}
      </Badge>{' '}
      {build.url ? (
        <a href={build.url} rel="noreferrer noopener" target="_blank">
          Open the site
        </a>
      ) : null}{' '}
      {build.commitUrl ? (
        <a href={build.commitUrl} rel="noreferrer noopener" target="_blank">
          The commit on GitHub
        </a>
      ) : null}
      {build.needsClassicToken ? (
        <Alert variant="info">
          This host reports its build in a way a fine-grained token cannot read. Use a classic token
          to see it here, or follow the commit on GitHub.
        </Alert>
      ) : null}
    </span>
  );
}
