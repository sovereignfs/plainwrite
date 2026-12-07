/**
 * **What the app calls itself, in one place** (DESIGN.md §14): the name a person signs in to, the name in a page title, the name the manifest
 * and the install prompts give, and the wordmark the header draws. As Shopper has `src/site.ts`, so Plainwrite has this; the difference is
 * that `src/site/` is already taken by the *site's* model, so the app's own name lives here.
 *
 * `name` is the proper name, which is what a screen reader says, what core and GitHub are told, and what prose about the app uses. The
 * wordmark is not a second name but `name` written as a mark (`markOf`), because no two places must hold the name themselves — a test, not
 * a copy, is what keeps the rest of the app reading it from here (`src/brand.test.ts`).
 */

/** The word `mark` is `name` written as: the suite's pattern (`shopper.`, `ledger.`), lower case with a dot after it. */
export function markOf(name: string): string {
  return `${name.toLowerCase()}.`;
}

const name = 'Plainwrite';

export const app = {
  name,
  /** The header's wordmark: the name in lower case with a dot after it, drawn as a mark and not as a title. Only the wordmark and the app's
   * own icon use it; the name keeps its capitals everywhere else, including in what a screen reader is given. */
  mark: markOf(name),
  description:
    'Write for your static site in forms and a friendly editor; publish straight to its GitHub repository',
} as const;
