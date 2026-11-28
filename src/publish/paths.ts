/**
 * What may be written to a site's repository. A path is relative, its parts real names; **nothing is ever written under `.git` or
 * `.github`,** whatever asks: a workflow written there would run with the repository's secrets. Pure.
 */
export function isWritablePath(path: string): boolean {
  if (path === '' || path.length > 1000 || /[\p{Cc}\\]/u.test(path)) return false;
  const parts = path.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return false;
  return !parts.some((part) => /^\.git(hub)?$/i.test(part));
}
