import Link from 'next/link';
import { app } from '../brand';
import styles from './Wordmark.module.css';

/**
 * Plainwrite's wordmark: `plainwrite.`, as a link home — what the frame's header draws in place of core's badge (`Header`'s and
 * `AppFrame`'s `brand`, DESIGN.md §14). It is the suite's pattern (Shopper's `shopper.`, Ledger's `ledger.`): the name in lower case with a
 * dot after it, in the design system's own face at its heaviest and drawn close, so it reads as a mark and not as a title. The name it is
 * made from is the app's proper one, which is what a screen reader says and what every other place uses (`src/brand.ts`).
 */
export function Wordmark() {
  return (
    <Link href="/" className={styles.brand} aria-label={app.name}>
      <span className={styles.wordmark} aria-hidden>
        {app.mark}
      </span>
    </Link>
  );
}
