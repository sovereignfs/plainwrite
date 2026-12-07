import { WEEK_MS } from '@/src/tokens/watch';
import type { TokenSummary } from '@/src/tokens/store';
import { Alert } from '../../../ui';

/** A day, said the same way to everyone, whatever the server's own place. */
const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });

const KINDS = { fine_grained: 'Fine-grained', classic: 'Classic' } as const;

/** What may be shown of a stored token (DESIGN.md §11.2): whose, what kind, its last four characters, its use and its end. */
export function TokenSummaryView({ token, now }: { token: TokenSummary; now: number }) {
  const ended = token.expiresAt !== null && token.expiresAt <= now;
  const ending = token.expiresAt !== null && !ended && token.expiresAt <= now + WEEK_MS;
  return (
    <>
      {token.state === 'refused' || ended ? (
        <Alert variant="error">GitHub no longer accepts this token. Save another.</Alert>
      ) : ending ? (
        <Alert variant="warning">This token ends soon. Save another before it does.</Alert>
      ) : null}
      <dl className="facts">
        <dt>Account</dt>
        <dd>{token.login}</dd>
        <dt>Kind</dt>
        <dd>
          {KINDS[token.kind]}
          {token.kind === 'classic' ? ', which reaches every repository of the account' : ''}
        </dd>
        <dt>Token</dt>
        <dd>ends in {token.last4}</dd>
        <dt>Ends</dt>
        <dd>{token.expiresAt === null ? 'GitHub reports no end' : day.format(token.expiresAt)}</dd>
        <dt>Last used</dt>
        <dd>{token.lastUsedAt === null ? 'Not yet' : day.format(token.lastUsedAt)}</dd>
      </dl>
    </>
  );
}
