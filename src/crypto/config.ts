import type { Read } from '../config/env';
import { type KeyRing, parseKey, ringOf } from './keys';

/**
 * `PLAINWRITE_ENCRYPTION_KEY` (or `_FILE`), required: GitHub tokens are sealed with it and none is stored in plain text. While moving to
 * another key, the old one is `PLAINWRITE_ENCRYPTION_KEY_PREVIOUS`. A wrong setting is a problem that stops the server, and no message
 * carries a value.
 */
const HELP = 'It is 32 random bytes, in base64, URL-safe base64 or hex (openssl rand -base64 32).';

export function resolveKeys(read: Read, problems: string[]): KeyRing | undefined {
  const current = read('PLAINWRITE_ENCRYPTION_KEY');
  const previous = read('PLAINWRITE_ENCRYPTION_KEY_PREVIOUS');
  const key = current === undefined ? undefined : parseKey(current);
  const old = previous === undefined ? undefined : parseKey(previous);
  if (current === undefined) {
    problems.push(
      `PLAINWRITE_ENCRYPTION_KEY (or PLAINWRITE_ENCRYPTION_KEY_FILE) is required: GitHub tokens are sealed with it. ${HELP}`,
    );
  } else if (!key) problems.push(`PLAINWRITE_ENCRYPTION_KEY is not a key. ${HELP}`);
  if (previous !== undefined && !old) {
    problems.push(`PLAINWRITE_ENCRYPTION_KEY_PREVIOUS is not a key. ${HELP}`);
  }
  if (key && old && key.equals(old)) {
    problems.push(
      'PLAINWRITE_ENCRYPTION_KEY_PREVIOUS is the same key as PLAINWRITE_ENCRYPTION_KEY.',
    );
  }
  return ringOf(key, old);
}
