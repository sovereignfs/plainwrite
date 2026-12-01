'use client';

import { useEffect, useState } from 'react';
import { pollBuild } from './poll';

/** What the build route answers for a commit. */
export interface BuildAnswer {
  readonly status: 'read';
  readonly state: 'building' | 'live' | 'failed' | 'none';
  readonly url: string | undefined;
  readonly needsClassicToken: boolean;
  readonly commitUrl: string;
}

/**
 * The host's build of a commit, read as the page opens and, while it is not over, every few seconds for a few minutes (`poll.ts`). With
 * `watch` false the page only reads once: the project page asks for the head as it is, and a publish's progress watches.
 */
export function useBuild(
  projectId: string,
  commit: string,
  watch: boolean,
): BuildAnswer | undefined {
  const [answer, setAnswer] = useState<BuildAnswer | undefined>();
  useEffect(() => {
    const read = async (): Promise<BuildAnswer | undefined> => {
      const response = await fetch(
        `/projects/${encodeURIComponent(projectId)}/build/${encodeURIComponent(commit)}`,
        { cache: 'no-store', signal: AbortSignal.timeout(15_000) },
      );
      if (!response.ok) return undefined;
      const body = (await response.json()) as { status: string } & Partial<BuildAnswer>;
      return body.status === 'read' ? (body as BuildAnswer) : undefined;
    };
    return pollBuild({
      read,
      onRead: setAnswer,
      visible: () => document.visibilityState === 'visible',
      ...(watch ? {} : { forMs: 0 }),
    });
  }, [projectId, commit, watch]);
  return answer;
}
