/**
 * Why a call to the repository's host did not do what was asked (DESIGN.md §11.1), as few kinds as the screens have words for. **An error
 * carries nothing a person's token could be in:** its kind, the status, when to try again and the host's own sentence, and never the token,
 * the request or the rest of the answer.
 */
export type ProviderErrorKind =
  'no-access' | 'not-found' | 'moved' | 'protected' | 'rate-limited' | 'unavailable';

const WORDS: Readonly<Record<ProviderErrorKind, string>> = {
  'no-access': 'GitHub does not allow this token to do that.',
  'not-found': 'GitHub has nothing there that this token can see.',
  moved: 'The branch moved while the commit was being made.',
  protected: 'The branch is protected, and does not take this commit.',
  'rate-limited': 'This token has made all the requests GitHub allows it for now.',
  unavailable: 'GitHub could not be reached.',
};

export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    readonly details: {
      readonly status?: number | undefined;
      /** When the host will take requests again, in milliseconds since the epoch. */
      readonly retryAt?: number | undefined;
      /** The host's own sentence about it. */
      readonly said?: string | undefined;
    } = {},
  ) {
    super(WORDS[kind]);
    this.name = 'ProviderError';
  }
}
