/**
 * Sending mail (DESIGN.md §13.2), behind one small interface so that the app is tested against a mailer a test can read and runs against
 * SMTP. **Mail is optional:** with no `PLAINWRITE_SMTP_HOST` there is no mailer, an address is not verified and a forgotten password is
 * not reset by mail, and no screen or route offers either.
 */
export interface Message {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

export interface Mailer {
  send(message: Message): Promise<void>;
}
