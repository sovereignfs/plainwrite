import { describe, expect, it } from 'vitest';
import { processEnv } from '../config/env';
import { GITHUB_API } from '../provider/config';
import { githubProvider } from '../provider/github/index';
import { parseRepository } from '../tokens/check';
import { committerOf, writeCommit } from './commit';

/**
 * **One commit on real GitHub** (DESIGN.md §22): the same writes as the fake answers, shown once against a sandbox repository kept for it.
 * Skipped unless both `PLAINWRITE_TEST_GITHUB_TOKEN` (a token that may write) and `PLAINWRITE_TEST_GITHUB_REPOSITORY` (`owner/name`) are
 * set. It begins a branch of its own, commits to it twice and checks that a stale head is refused; the branch is left for a person to look
 * at (research 0001 §4) and to delete.
 */
const env = processEnv();
const token = env.PLAINWRITE_TEST_GITHUB_TOKEN;
const repository = parseRepository(env.PLAINWRITE_TEST_GITHUB_REPOSITORY ?? '');

describe.skipIf(!token || !repository)('one commit on real GitHub', () => {
  it('begins a branch, adds to it, and refuses a head that is no longer the branch’s', async () => {
    const provider = githubProvider({
      apiUrl: GITHUB_API,
      token: token ?? '',
      repository: repository ?? { owner: '', name: '' },
    });
    const info = await provider.token();
    const committer = committerOf({ login: info.login, githubId: info.id });
    const author = { name: 'Plainwrite test', email: 'plainwrite-test@users.noreply.localhost' };
    const branch = `plainwrite-test/${Date.now()}`;
    const request = { branch, author, committer, message: '[skip ci] A test of Plainwrite' };
    const first = await writeCommit(provider, {
      ...request,
      head: null,
      changes: [{ path: 'one.md', content: Buffer.from('one\n') }],
    });
    const second = await writeCommit(provider, {
      ...request,
      head: first,
      changes: [
        { path: 'two.md', content: Buffer.from('two\n') },
        { path: 'one.md', remove: true },
      ],
    });
    await expect(provider.head(branch)).resolves.toBe(second);
    const listing = await provider.tree(second, []);
    expect(listing.files.map((file) => file.path)).toEqual(['two.md']);
    await expect(provider.commit(second)).resolves.toMatchObject({
      parents: [first],
      author,
      committer,
    });
    await expect(
      writeCommit(provider, {
        ...request,
        head: first,
        changes: [{ path: 'three.md', content: Buffer.from('three\n') }],
      }),
    ).rejects.toMatchObject({ kind: 'moved' });
    await expect(provider.head(branch)).resolves.toBe(second);
  }, 60_000);
});
