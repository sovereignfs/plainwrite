/**
 * What may name a repository, a branch, an object and a folder. **Every one of these goes into the address of a request that carries a
 * token,** so each is checked against what it can be before it gets there: a name such as `..` would make the address mean another. Pure.
 */
export const isOwner = (value: string): boolean => /^[A-Za-z0-9_-]{1,100}$/.test(value);

export const isRepositoryName = (value: string): boolean =>
  /^[A-Za-z0-9._-]{1,100}$/.test(value) && value !== '.' && value !== '..';

export const isSha = (value: string): boolean => /^[0-9a-f]{40}$/.test(value);

/** Git's rules for a branch's name (git-check-ref-format), the ones that matter to an address among them. */
export function isBranch(value: string): boolean {
  if (value === '' || value.length > 255 || value === '@') return false;
  // Space, control characters and what git reserves.
  if (/[\p{Cc} ~^:?*[\\]/u.test(value) || value.includes('..') || value.includes('@{')) {
    return false;
  }
  if (value.endsWith('.')) return false;
  return value
    .split('/')
    .every((part) => part !== '' && !part.startsWith('.') && !part.endsWith('.lock'));
}

/** A folder of a repository as Plainwrite writes it: no slash at either end, the root as `''`. Nothing for what is not a folder's path. */
export function folderPath(value: string): string | undefined {
  const path = value.replace(/^(\.\/)+/, '').replace(/^\/+|\/+$/g, '');
  if (path === '' || path === '.') return '';
  const parts = path.split('/');
  return parts.every((part) => part !== '' && part !== '.' && part !== '..') ? path : undefined;
}
