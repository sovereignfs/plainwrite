import type { Message } from './mailer';

/**
 * The messages Plainwrite sends (DESIGN.md §13.1, §13.2), plain text, each with one link and nothing of anyone's but the address it goes
 * to and, for an invitation, who invites. A verification link signs the person in; a reset link and an invitation are good once.
 */
export function verificationMessage(to: string, link: string): Message {
  return {
    to,
    subject: 'Confirm your address for Plainwrite',
    text: `Confirm this address for Plainwrite and sign in:\n\n${link}\n\nIf you did not ask for this, ignore it: nothing happens until the link is used.\n`,
  };
}

/** An invitation to a project. It says who invites, as the invitation's page does, and nothing of the project. */
export function invitationMessage(to: string, invitedBy: string, link: string): Message {
  return {
    to,
    subject: 'An invitation on Plainwrite',
    text: `${invitedBy} invites you to work with them on Plainwrite:\n\n${link}\n\nIf you need an account there, make it with this email address. The link can be used once and works for 14 days. If you did not expect it, ignore it: you join nothing until you accept.\n`,
  };
}

export function resetMessage(to: string, link: string): Message {
  return {
    to,
    subject: 'Reset your Plainwrite password',
    text: `Choose a new password for Plainwrite:\n\n${link}\n\nThe link can be used once and ends soon. Using it signs you out everywhere else. If you did not ask for this, ignore it: your password is not changed.\n`,
  };
}
