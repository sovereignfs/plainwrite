'use client';

import type { ReactNode } from 'react';
import { PageContainer } from '@sovereignfs/ui';

/**
 * **A page's body** (DESIGN.md §14): the page's `<main>` in `@sovereignfs/ui`'s `PageContainer` at the width core's launcher has (`lg`, up to
 * 1200px, with the container's own gutter), so that every page is as wide as the next and as wide as core's. The container owns the width and the
 * gutter; the app's `.page` gives only the space between what a page holds. Every page is drawn in it, in either frame, and a test holds that no
 * page opens a `<main>` of its own (`no-fork.test.ts`).
 */
export function Page({ children }: { children: ReactNode }) {
  return (
    <PageContainer maxWidth="lg">
      <main className="page">{children}</main>
    </PageContainer>
  );
}
