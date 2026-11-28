/**
 * **Whose token a call to the repository uses** (DESIGN.md §11.3, §11.4), once `src/access/` has allowed the call. Reading uses the owner's,
 * shared or not, so that a member without a token can draft. Publishing uses the member's own where they have one, and otherwise the
 * owner's where the owner shares it. A token that GitHub has refused, or that has ended, counts as none. Pure.
 */
export type Purpose = 'read' | 'publish';

export interface Candidate {
  readonly id: string;
  readonly state: 'working' | 'refused';
  readonly expiresAt: number | null;
}

export interface Held {
  readonly shared: boolean;
  /** The owner's token. */
  readonly owners: Candidate | undefined;
  /** The acting member's own; for the owner, the same as `owners`. */
  readonly own: Candidate | undefined;
}

export type Choice =
  | { readonly use: string }
  /** What is missing: the member's own token, or the owner's. */
  | { readonly needs: 'own' | 'owners' };

const works = (token: Candidate | undefined, now: number): token is Candidate =>
  token !== undefined &&
  token.state === 'working' &&
  (token.expiresAt === null || token.expiresAt > now);

export function chooseToken(purpose: Purpose, held: Held, now: number): Choice {
  if (purpose === 'read') {
    return works(held.owners, now) ? { use: held.owners.id } : { needs: 'owners' };
  }
  if (works(held.own, now)) return { use: held.own.id };
  if (!held.shared) return { needs: 'own' };
  return works(held.owners, now) ? { use: held.owners.id } : { needs: 'owners' };
}
