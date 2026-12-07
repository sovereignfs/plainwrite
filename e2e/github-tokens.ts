/** The fake GitHub's tokens, in no shape GitHub issues, so that nothing here can be taken for a secret. */
export const GITHUB_TOKENS = {
  owner: 'ghp_e2e_owner_token',
  /** Another of the owner's, for the same account: the one that replaces the first. */
  ownerRenewed: 'github_pat_e2e_owner_renewed',
  editor: 'github_pat_e2e_editor_token',
} as const;
