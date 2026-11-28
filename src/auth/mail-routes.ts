/**
 * The sign-in routes that exist only with mail (DESIGN.md §13.1): asking for a reset and using one, and sending and using a verification
 * link. **Without mail they are not there:** they answer 404, as a route that does not exist, not a refusal that says mail is off.
 */
const ONLY_WITH_MAIL = [
  '/api/auth/request-password-reset',
  '/api/auth/reset-password',
  '/api/auth/send-verification-email',
  '/api/auth/verify-email',
];

export function needsMail(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '');
  return ONLY_WITH_MAIL.some((each) => path === each || path.startsWith(`${each}/`));
}
