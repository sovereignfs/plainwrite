/**
 * **Who a commit says wrote it** (DESIGN.md §11.5): a member's commit identity, a name and an address they may set. Unset, it is their name
 * in Plainwrite and an address of Plainwrite's own that reaches nobody, made from their id: **the address they sign in with is never used
 * unless they put it there themselves.** Pure, for the settings page and the commit alike.
 */
export interface Identity {
  readonly name: string;
  readonly email: string;
}

export interface Writer {
  readonly id: string;
  readonly name: string;
  readonly commitName: string | null;
  readonly commitEmail: string | null;
}

export const MAX_COMMIT_NAME = 100;
const MAX_EMAIL = 254;

/** The address a member's commits carry when they set none: at this instance's host, where no mail goes. */
export function noReplyAddress(personId: string, appUrl: string): string {
  const { hostname } = new URL(appUrl);
  // An address cannot hold an IPv6 literal's brackets and colons; such an instance is only ever someone's own machine.
  const host = hostname.startsWith('[') ? 'localhost' : hostname;
  return `${personId}@users.noreply.${host}`;
}

/** What goes between a commit's name and its address: git reads `<`, `>` and the end of a line as the end of one. */
const BREAKS_AN_IDENTITY = /[<>\p{Cc}]/u;

/** A name as git can carry it. An account's name may hold what an identity cannot, so it is cleaned rather than refused. */
function usableName(name: string): string {
  const cleaned = name.replace(/[<>\p{Cc}\s]+/gu, ' ').trim();
  return cleaned === '' ? 'Plainwrite member' : [...cleaned].slice(0, MAX_COMMIT_NAME).join('');
}

/**
 * A stored address, believed only while git can carry it. It was checked when it was saved (`checkIdentity`); it is checked again where it is used,
 * since a commit identity goes into a commit message and into `Co-authored-by` lines, and a row may hold what no saving wrote.
 */
function usableEmail(email: string | null, personId: string, appUrl: string): string {
  if (email === null) return noReplyAddress(personId, appUrl);
  const plain = email.trim();
  const usable = !BREAKS_AN_IDENTITY.test(plain) && /^[^\s@]{1,64}@[^\s@]{1,250}$/.test(plain);
  return usable ? plain : noReplyAddress(personId, appUrl);
}

export function commitIdentity(writer: Writer, appUrl: string): Identity {
  return {
    name: usableName(writer.commitName ?? writer.name),
    email: usableEmail(writer.commitEmail, writer.id, appUrl),
  };
}

export type Checked =
  | {
      readonly ok: true;
      readonly value: { readonly name: string | null; readonly email: string | null };
    }
  | { readonly ok: false; readonly field: 'name' | 'email'; readonly error: string };

/** What a person typed for their identity: an empty box is the default. The address is checked for its shape only. */
export function checkIdentity(input: { name: string; email: string }): Checked {
  const name = input.name.trim();
  const email = input.email.trim();
  if ([...name].length > MAX_COMMIT_NAME) {
    return {
      ok: false,
      field: 'name',
      error: `A name is ${MAX_COMMIT_NAME} characters at most.`,
    };
  }
  if (BREAKS_AN_IDENTITY.test(name)) {
    return { ok: false, field: 'name', error: 'A name cannot hold <, > or a line break.' };
  }
  if (
    email !== '' &&
    (email.length > MAX_EMAIL || BREAKS_AN_IDENTITY.test(email) || !/^[^\s@]+@[^\s@]+$/.test(email))
  ) {
    return {
      ok: false,
      field: 'email',
      error: 'Give an email address, such as name@example.com, or leave this empty.',
    };
  }
  return { ok: true, value: { name: name || null, email: email || null } };
}
