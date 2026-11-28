import { getConfig } from '../config/current';
import { githubProvider } from '../provider/github/index';
import type { Provider, RepositoryRef } from '../provider/types';

/** A provider for a token on a repository, at the API this server was told of. */
export function providerFor(token: string, repository: RepositoryRef): Provider {
  return githubProvider({ apiUrl: getConfig().github.apiUrl, token, repository });
}
