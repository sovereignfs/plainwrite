import type { Read } from '../config/env';
import { isLocalHost } from '../config/url';

/** Where GitHub's REST API is (DESIGN.md §11.1, §15). */
export interface GitHubSettings {
  /** With no slash at its end: a path of the API is added to it. */
  readonly apiUrl: string;
}

export const GITHUB_API = 'https://api.github.com';

/**
 * `PLAINWRITE_GITHUB_API_URL`, GitHub's own by default. **Every call carries a person's token to it,** so it is https, except on this
 * machine, where the tests run a GitHub of their own; a path is allowed, as GitHub Enterprise Server has one.
 */
export function resolveGitHub(read: Read, problems: string[]): GitHubSettings {
  const given = read('PLAINWRITE_GITHUB_API_URL');
  if (given === undefined) return { apiUrl: GITHUB_API };
  const wrong = (what: string) => {
    problems.push(`PLAINWRITE_GITHUB_API_URL ${what}`);
    return { apiUrl: GITHUB_API };
  };
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    return wrong('is not an address. Give it as https://host.example.com/api/v3.');
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalHost(url.hostname))) {
    return wrong('must be https, except on localhost.');
  }
  if (url.username || url.password || url.search || url.hash) {
    return wrong('is an address with no user name, password, query or fragment.');
  }
  return { apiUrl: `${url.origin}${url.pathname.replace(/\/+$/, '')}` };
}
