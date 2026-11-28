import { ProviderError } from '../provider/errors';
import { isBranch, isOwner, isRepositoryName } from '../provider/names';
import type { Provider, RepositoryRef, TokenInfo } from '../provider/types';
import type { Outcome } from '../projects/projects';

/**
 * **A token is checked when it is saved** (DESIGN.md §11.2): whose it is, that it reaches the repository and its branch, and that it may
 * write. GitHub documents no way to ask the last without writing (research 0001 §3.2), so the check writes an object that no branch
 * names, which changes nothing of the site; the screen says so.
 */
export interface CheckedToken {
  readonly info: TokenInfo;
  /** As GitHub writes it. */
  readonly repository: RepositoryRef;
  readonly branch: string;
  /** What the token cannot do that a person may want it to. */
  readonly warnings: readonly string[];
}

/** What the write check writes: the same each time, so that a repository gains one object however often a token is checked. */
export const WRITE_CHECK =
  'Plainwrite checks here that a token may write. No branch names this object.\n';

/** A repository as a person types or pastes it: `owner/name`, or its address on GitHub. */
export function parseRepository(text: string): RepositoryRef | undefined {
  const path = text
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '');
  const [owner, name, ...rest] = path.split('/');
  return owner && name && rest.length === 0 && isOwner(owner) && isRepositoryName(name)
    ? { owner, name }
    : undefined;
}

/** A token as pasted: one run of letters, digits and underscores. Its exact form is GitHub's to change, so little is asked of it. */
export function cleanToken(text: string): string | undefined {
  const token = text.trim();
  return /^[A-Za-z0-9_]{10,255}$/.test(token) ? token : undefined;
}

export const NOT_A_TOKEN = 'Paste the whole token, as GitHub showed it.';

/** What a failure of GitHub's means while a token is being checked. */
function explain(error: ProviderError, notFound: string, noAccess: string): string {
  if (error.kind === 'rate-limited') {
    const at = error.details.retryAt;
    return `GitHub is taking no more requests from this token for now.${at ? ` Try again after ${new Date(at).toISOString().slice(11, 16)} UTC.` : ''}`;
  }
  if (error.kind === 'unavailable') return 'GitHub could not be reached. Try again in a while.';
  if (error.details.status === 401) {
    return 'GitHub does not accept this token. Check that you pasted the whole of it, and that it has not expired.';
  }
  return error.kind === 'not-found' ? notFound : noAccess;
}

export async function checkToken(
  provider: Provider,
  wanted: { repository: RepositoryRef; branch: string | undefined },
): Promise<Outcome<CheckedToken>> {
  const { owner, name } = wanted.repository;
  const asked = `${owner}/${name}`;
  if (wanted.branch !== undefined && !isBranch(wanted.branch)) {
    return { ok: false, error: 'That is not the name of a branch.' };
  }
  const unseen = `This token cannot see ${asked}. Check the name, and that the token has access to that repository.`;
  let step = { notFound: unseen, noAccess: unseen };
  try {
    const info = await provider.token();
    const repository = await provider.repository();
    const branch = wanted.branch ?? repository.defaultBranch;
    step = {
      notFound: `${asked} has no branch “${branch}”, or no commit yet.`,
      noAccess: 'This token cannot read the repository’s files. Give it Contents: read and write.',
    };
    const head = await provider.head(branch);
    const cannotWrite =
      'This token can read the repository but not write to it. Give it Contents: read and write.';
    step = { notFound: cannotWrite, noAccess: cannotWrite };
    await provider.createBlob(Buffer.from(WRITE_CHECK));
    const warnings: string[] = [];
    if ((await provider.statuses(head)) === null || (await provider.deployments(head)) === null) {
      warnings.push(
        'It cannot read what builds report: for build status, also give it Commit statuses: read and Deployments: read.',
      );
    }
    return {
      ok: true,
      value: {
        info,
        repository: { owner: repository.owner, name: repository.name },
        branch,
        warnings,
      },
    };
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    return { ok: false, error: explain(error, step.notFound, step.noAccess) };
  }
}
