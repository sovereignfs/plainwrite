/**
 * What Plainwrite takes from core's address (DESIGN.md §13.2): one thing only, the picture of the person that core has, which is **the one
 * image a page shows from beyond this app** — everything else a page draws is served by Plainwrite itself, a site's own images included (§9).
 * Kept apart from the code that calls core so that the checking of an address is testable and the frame's only import of a foreign address is
 * this one.
 */

/**
 * The person's picture as core names it, **only when it is an address on core's own origin over http(s)**: the page's policy lets an image
 * come from this app and from core and nowhere else (`src/security/csp.ts`), so any other address would only break, and a `data:` or
 * `javascript:` one is never put in a page. Without a picture the avatar is the person's initials, which is what a standalone Plainwrite
 * always shows, having no core to ask.
 */
export function pictureOf(picture: string | null | undefined, core: string): string | undefined {
  if (typeof picture !== 'string' || picture === '') return undefined;
  let asked: URL;
  try {
    asked = new URL(picture);
  } catch {
    return undefined;
  }
  if (asked.protocol !== 'https:' && asked.protocol !== 'http:') return undefined;
  if (asked.username !== '' || asked.password !== '') return undefined;
  try {
    return asked.origin === new URL(core).origin ? asked.href : undefined;
  } catch {
    // No core to compare with, which is the same as no picture.
    return undefined;
  }
}
