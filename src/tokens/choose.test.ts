import { describe, expect, it } from 'vitest';
import { type Candidate, chooseToken, type Held } from './choose';

const NOW = 1_000_000;
const token = (id: string, over: Partial<Candidate> = {}): Candidate => ({
  id,
  state: 'working',
  expiresAt: null,
  ...over,
});
const owners = token('owners');
const own = token('own');
const publish = (held: Partial<Held>) =>
  chooseToken('publish', { shared: false, owners, own: undefined, ...held }, NOW);
const read = (held: Partial<Held>) =>
  chooseToken('read', { shared: false, owners, own: undefined, ...held }, NOW);

describe('whose token publishes (DESIGN.md §11.4)', () => {
  it.each([
    ['shared', 'has none', true, undefined, { use: 'owners' }],
    ['shared', 'has their own', true, own, { use: 'own' }],
    ['not shared', 'has their own', false, own, { use: 'own' }],
    ['not shared', 'has none', false, undefined, { needs: 'own' }],
  ] as const)('%s, and the member %s', (_p, _m, shared, mine, choice) => {
    expect(publish({ shared, own: mine })).toEqual(choice);
  });

  it.each([
    ['GitHub refused', token('own', { state: 'refused' })],
    ['has ended', token('own', { expiresAt: NOW })],
  ])('counts a token that %s as none', (_why, dead) => {
    expect(publish({ own: dead })).toEqual({ needs: 'own' });
    expect(publish({ own: dead, shared: true })).toEqual({ use: 'owners' });
    expect(publish({ shared: true, owners: dead })).toEqual({ needs: 'owners' });
  });

  it('uses a token that has not ended yet', () => {
    expect(publish({ own: token('own', { expiresAt: NOW + 1 }) })).toEqual({ use: 'own' });
  });

  it('asks for the owner’s where it is shared and missing', () => {
    expect(publish({ shared: true, owners: undefined })).toEqual({ needs: 'owners' });
  });
});

describe('whose token reads', () => {
  it('is the owner’s, shared or not, whatever the member has', () => {
    for (const shared of [true, false]) {
      for (const mine of [undefined, own]) {
        expect(read({ shared, own: mine })).toEqual({ use: 'owners' });
      }
    }
  });

  it('is missing without a working one of the owner’s, and never the member’s instead', () => {
    expect(read({ owners: undefined, own })).toEqual({ needs: 'owners' });
    expect(read({ owners: token('owners', { state: 'refused' }), own })).toEqual({
      needs: 'owners',
    });
  });
});
