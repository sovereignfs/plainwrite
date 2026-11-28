import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../db/client';
import { makeStore, testTarget } from '../db/test-support';
import { checkIdentity, commitIdentity, MAX_COMMIT_NAME, noReplyAddress } from './identity';
import { ensurePerson, personOfAccount, setCommitIdentity } from './people';

const URL = 'https://write.example.org';
const writer = {
  id: '4b3c',
  name: 'Asha',
  commitName: null,
  commitEmail: null,
};

describe('the identity a commit carries', () => {
  it('is by default the member’s name and an address of the instance’s own, never the sign-in’s', () => {
    expect(commitIdentity(writer, URL)).toEqual({
      name: 'Asha',
      email: '4b3c@users.noreply.write.example.org',
    });
  });

  it('takes the instance’s host without its port', () => {
    expect(noReplyAddress('4b3c', 'http://localhost:3012')).toBe('4b3c@users.noreply.localhost');
    expect(noReplyAddress('4b3c', 'http://[::1]:3012')).toBe('4b3c@users.noreply.localhost');
  });

  it('is what the member set, each of the two on its own', () => {
    expect(commitIdentity({ ...writer, commitName: 'A. Perera' }, URL)).toMatchObject({
      name: 'A. Perera',
      email: '4b3c@users.noreply.write.example.org',
    });
    expect(commitIdentity({ ...writer, commitEmail: 'asha@example.com' }, URL)).toEqual({
      name: 'Asha',
      email: 'asha@example.com',
    });
  });

  it('cleans a name a commit cannot carry', () => {
    expect(commitIdentity({ ...writer, name: 'Asha <admin>\nRoot' }, URL).name).toBe(
      'Asha admin Root',
    );
    expect(commitIdentity({ ...writer, name: '<>' }, URL).name).toBe('Plainwrite member');
    expect(commitIdentity({ ...writer, name: 'a'.repeat(500) }, URL).name).toHaveLength(
      MAX_COMMIT_NAME,
    );
  });

  it('takes empty boxes as the default', () => {
    expect(checkIdentity({ name: '  ', email: '' })).toEqual({
      ok: true,
      value: { name: null, email: null },
    });
  });

  it('checks an address for its shape only, GitHub’s no-reply one among them', () => {
    for (const email of ['12+asha@users.noreply.github.com', 'asha@localhost']) {
      expect(checkIdentity({ name: 'Asha', email })).toMatchObject({ ok: true });
    }
    for (const email of ['asha', 'a b@c', 'a@b@c', '<a@b.com>', `${'a'.repeat(260)}@b.com`]) {
      expect(checkIdentity({ name: 'Asha', email })).toMatchObject({ ok: false, field: 'email' });
    }
  });

  it('refuses a name that would change what a commit says', () => {
    for (const name of ['Asha <x@y>', 'two\nlines', 'a'.repeat(MAX_COMMIT_NAME + 1)]) {
      expect(checkIdentity({ name, email: '' })).toMatchObject({ ok: false, field: 'name' });
    }
  });
});

const { leg } = testTarget();

describe(`a stored identity (${leg})`, () => {
  let store: { database: Database; close(): Promise<void> };
  beforeAll(async () => {
    store = await makeStore();
  });
  afterAll(async () => store.close());

  it('is the default for a new member, is set by them, and stays when their account is renamed', async () => {
    const account = { id: 'account-1', name: 'Asha', email: 'asha@sign-in.example' };
    const other = { id: 'account-2', name: 'Ben', email: 'ben@sign-in.example' };
    const asha = await ensurePerson(store.database, account);
    await ensurePerson(store.database, other);
    expect(commitIdentity(asha, URL).email).toBe(`${asha.id}@users.noreply.write.example.org`);

    await setCommitIdentity(store.database, asha.id, { name: 'A. P.', email: 'ap@example.com' });
    const renamed = await ensurePerson(store.database, { ...account, name: 'Asha Perera' });
    expect(commitIdentity(renamed, URL)).toEqual({ name: 'A. P.', email: 'ap@example.com' });
    // Nobody else's changed.
    await expect(personOfAccount(store.database, other.id)).resolves.toMatchObject({
      commitName: null,
      commitEmail: null,
    });

    await setCommitIdentity(store.database, asha.id, { name: null, email: null });
    const reset = await personOfAccount(store.database, account.id);
    expect(reset && commitIdentity(reset, URL)).toEqual({
      name: 'Asha Perera',
      email: `${asha.id}@users.noreply.write.example.org`,
    });
  });
});
