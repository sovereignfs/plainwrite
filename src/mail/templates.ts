import type { Message } from './mailer';

/**
 * The messages sign-in sends (DESIGN.md §13.1), plain text, each with one link and nothing of the account but the address it goes to. What
 * the link does is the sign-in's: a verification link signs the person in, and a reset link is good once.
 */
export function verificationMessage(to: string, link: string): Message {
  return {
    to,
    subject: 'Confirm your address for Plainwrite',
    text: `Confirm this address for Plainwrite and sign in:\n\n${link}\n\nIf you did not ask for this, ignore it: nothing happens until the link is used.\n`,
  };
}

export function resetMessage(to: string, link: string): Message {
  return {
    to,
    subject: 'Reset your Plainwrite password',
    text: `Choose a new password for Plainwrite:\n\n${link}\n\nThe link can be used once and ends soon. Using it signs you out everywhere else. If you did not ask for this, ignore it: your password is not changed.\n`,
  };
}
