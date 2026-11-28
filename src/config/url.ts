/** localhost, an address on this machine, or a name under `.localhost`: the only places plain http is allowed. */
export function isLocalHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost')
  );
}

/**
 * Checks an address that people or secrets go to: https, except on this machine, with no user, path, query or fragment. Returns its
 * origin, or says what is wrong in words that name the setting and never its value.
 */
export function checkOrigin(name: string, value: string): { origin: string } | { problem: string } {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { problem: `${name} is not an address. Give it as https://host.example.com.` };
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalHost(url.hostname))) {
    return { problem: `${name} must be https, except on localhost.` };
  }
  if (url.username || url.password) {
    return { problem: `${name} must not carry a user name or password.` };
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    return { problem: `${name} is an address with no path, query or fragment.` };
  }
  return { origin: url.origin };
}
