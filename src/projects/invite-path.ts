/**
 * The address of an invitation, `/invite/<token>`, which a link carries and the sign-in and sign-up pages keep as where to go next. A token
 * is 32 random bytes as base64url: 43 characters; anything else is not one. Pure, for the pages and the server alike.
 */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const invitePath = (token: string): string => `/invite/${token}`;

/** The token of an invitation a person is on their way to, if where they are going is one. */
export function invitationIn(path: string): string | undefined {
  const token = /^\/invite\/([^/?#]+)$/.exec(path)?.[1];
  return token !== undefined && TOKEN_PATTERN.test(token) ? token : undefined;
}
