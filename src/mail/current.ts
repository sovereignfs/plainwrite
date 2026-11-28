import { getConfig } from '../config/current';
import type { Mailer } from './mailer';
import { smtpMailer } from './smtp';

/** This server's mailer, or nothing where no mail server is set. */
export function getMailer(): Mailer | undefined {
  const { mail } = getConfig();
  return mail ? smtpMailer(mail) : undefined;
}
