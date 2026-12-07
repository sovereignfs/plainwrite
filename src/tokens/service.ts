import { may, type Operation } from '../access/membership';
import type { KeyRing } from '../crypto/keys';
import type { Database } from '../db/client';
import type { Limits } from '../limits/config';
import { RateLimiter } from '../limits/rate';
import type { Provider, RepositoryRef } from '../provider/types';
import {
  checkProjectDetails,
  getProject,
  NOT_FOUND,
  type Outcome,
  type Project,
  type ProjectDetails,
  roomForProject,
} from '../projects/projects';
import { checkToken, cleanToken, NOT_A_TOKEN, parseRepository } from './check';
import { connectRepository, createConnectedProject, saveToken } from './store';

/**
 * Saving a token, in the order that matters (DESIGN.md §11.2): **who is asking and what their role may do, then the rate limit, and only
 * then GitHub** (the check writes to the repository), and the token is stored once it is found good.
 */
export interface TokenDeps {
  readonly database: Database;
  readonly ring: KeyRing;
  /** A provider for a token and a repository: `provider.ts` in the server, one for the fake GitHub in a test. */
  readonly provider: (token: string, repository: RepositoryRef) => Provider;
}

/** Tokens one person may have checked: far above setting up and replacing them, and far below trying strings against GitHub. */
export const CHECKING = { limit: 10, windowMs: 10 * 60_000 };

async function allowed(
  { database }: TokenDeps,
  personId: string,
  projectId: string,
  operation: Operation,
): Promise<Outcome<Project>> {
  const project = await getProject(database, personId, projectId);
  if (!project || !may(project.role, operation)) return { ok: false, error: NOT_FOUND };
  const taken = await tryChecking(database, personId);
  return taken.ok ? { ok: true, value: project } : taken;
}

/** One of the tries the person has at having a token checked, or why not. */
async function tryChecking(database: Database, personId: string): Promise<Outcome<null>> {
  const taken = await new RateLimiter(database).take(`token-check:${personId}`, CHECKING);
  return taken.ok
    ? { ok: true, value: null }
    : { ok: false, error: 'Too many tokens were checked just now. Wait a few minutes.' };
}

export interface Connected {
  readonly repository: string;
  readonly replacedRepository: boolean;
  readonly warnings: readonly string[];
}

/** The owner's token, which connects the project to a repository and a branch, the repository's default one when none is named. */
export async function connect(
  deps: TokenDeps,
  personId: string,
  projectId: string,
  input: { repository: string; branch: string; token: string },
): Promise<Outcome<Connected>> {
  const held = await allowed(deps, personId, projectId, 'manage');
  if (!held.ok) return held;
  const repository = parseRepository(input.repository);
  if (!repository) return { ok: false, error: NOT_A_REPOSITORY };
  const token = cleanToken(input.token);
  if (!token) return { ok: false, error: NOT_A_TOKEN };
  const checked = await checkToken(deps.provider(token, repository), {
    repository,
    branch: input.branch.trim() || undefined,
  });
  if (!checked.ok) return checked;
  const saved = await connectRepository(
    deps.database,
    deps.ring,
    personId,
    projectId,
    token,
    checked.value,
  );
  if (!saved.ok) return saved;
  return {
    ok: true,
    value: {
      repository: `${checked.value.repository.owner}/${checked.value.repository.name}`,
      replacedRepository: saved.value.replacedRepository,
      warnings: checked.value.warnings,
    },
  };
}

export const NOT_A_REPOSITORY = 'Give the repository as owner/name, or its address on GitHub.';

/** What a project made and connected at once is: its id, and what GitHub's answer warns of (§11.2). */
export interface Created {
  readonly id: string;
  readonly warnings: readonly string[];
}

/**
 * **A project made and connected at once** (DESIGN.md §14, the new project's dialog): its name and description, the repository and the
 * maker's token, which connects it on the repository's default branch, and whether that token is shared (§11.3), as the maker chose in the
 * dialog. Whoever is signed in may make a project, and owns the one they make, so the role is theirs before it is written. In the same order
 * as `connect`, and **nothing is written until GitHub has found the token good**: first what needs no network (the details, the
 * repository's and token's form, room for one more project), then a try of the rate limit, then GitHub, and then the project, its owner and
 * the token, in one transaction.
 */
export async function createConnected(
  deps: TokenDeps,
  personId: string,
  input: ProjectDetails & {
    readonly repository: string;
    readonly token: string;
    readonly shared: boolean;
  },
  limits: Pick<Limits, 'projectsPerPerson'>,
): Promise<Outcome<Created>> {
  const details = checkProjectDetails(input);
  if (!details.ok) return details;
  const repository = parseRepository(input.repository);
  if (!repository) return { ok: false, error: NOT_A_REPOSITORY };
  const token = cleanToken(input.token);
  if (!token) return { ok: false, error: NOT_A_TOKEN };
  const room = await roomForProject(deps.database, personId, limits);
  if (!room.ok) return room;
  const taken = await tryChecking(deps.database, personId);
  if (!taken.ok) return taken;
  const checked = await checkToken(deps.provider(token, repository), {
    repository,
    branch: undefined,
  });
  if (!checked.ok) return checked;
  const made = await createConnectedProject(
    deps.database,
    deps.ring,
    personId,
    details.value,
    token,
    checked.value,
    input.shared,
    limits,
  );
  return made.ok
    ? { ok: true, value: { id: made.value.id, warnings: checked.value.warnings } }
    : made;
}

/** A member's own token for the repository the project is connected to. */
export async function saveOwnToken(
  deps: TokenDeps,
  personId: string,
  projectId: string,
  input: { token: string },
): Promise<Outcome<{ warnings: readonly string[] }>> {
  const held = await allowed(deps, personId, projectId, 'publish');
  if (!held.ok) return held;
  const { repository } = held.value;
  if (!repository) {
    return {
      ok: false,
      error: 'The project has no repository yet. Its owner connects one first.',
    };
  }
  const token = cleanToken(input.token);
  if (!token) return { ok: false, error: NOT_A_TOKEN };
  const checked = await checkToken(deps.provider(token, repository), {
    repository,
    branch: repository.branch,
  });
  if (!checked.ok) return checked;
  const saved = await saveToken(
    deps.database,
    deps.ring,
    personId,
    projectId,
    token,
    checked.value,
  );
  return saved.ok ? { ok: true, value: { warnings: checked.value.warnings } } : saved;
}
