import type { ReactNode } from 'react';
import { Header } from '@sovereignfs/ui';
import { app } from '@/src/brand';
import { Wordmark } from './Wordmark';
import styles from './PlainFrame.module.css';

/**
 * The frame of a page that is for no one in particular (DESIGN.md §14): a page with nothing at it, or one that is not the person's to open, which
 * read the same (§5.2). **The design system's `Header` with the app's own wordmark, and the page:** no sidebar, no bell, no menu, since there is no
 * person to give them to, and a person who wants in will be sent to sign in by the page they ask for. This is the shell root (`#sv-app-shell`) that
 * the design system's overlays portal into, as `Frame` is for everything signed in.
 */
export function PlainFrame({ children }: { children: ReactNode }) {
  return (
    <div id="sv-app-shell" className={styles.shell}>
      <Header instanceName={app.name} homeHref="/" brand={<Wordmark />} />
      <div className={styles.body}>{children}</div>
    </div>
  );
}
