'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import {
  AppFrame,
  type AppSidebarBlock,
  type AppSidebarLinkProps,
  UserMenu,
} from '@sovereignfs/ui';
import { signOut } from '@/app/actions';
import { forgetKept } from '@/src/drafts/autosave';
import { withActive } from './blocks';

/**
 * **The frame of every signed-in page** (DESIGN.md §14): `@sovereignfs/ui`'s `AppFrame`, which draws the header, the sidebar and the content on a wide
 * screen, and on a phone the header, the content and a drawer with the same places. Plainwrite gives it its wordmark, the places (`blocks.ts`) and the
 * person's menu; nothing here changes an address, and the screen alone decides what is drawn. In suite mode the launcher and the bell are given
 * as well (`launcher`, `notifications`).
 */
/** The browser's storage, or nothing where it is blocked: some browsers throw on the first touch of it. */
function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

const link = (_item: unknown, props: AppSidebarLinkProps): ReactNode => <Link {...props} />;

export function Frame({
  blocks,
  name,
  email,
  pageKind,
  launcher,
  notifications,
  children,
}: {
  blocks: readonly AppSidebarBlock[];
  /** The person's name and address, for their menu. */
  name: string;
  email: string;
  /** `home` or `project`: the sidebar is remembered for each kind. */
  pageKind: 'home' | 'project';
  launcher?: ReactNode;
  notifications?: ReactNode;
  children: ReactNode;
}) {
  const pathname = usePathname();
  return (
    <AppFrame
      appId="plainwrite"
      name="Plainwrite"
      pageKind={pageKind}
      brand={
        <Link href="/" className="wordmark">
          Plainwrite
        </Link>
      }
      blocks={withActive(blocks, pathname)}
      renderLink={link}
      launcher={launcher}
      notifications={notifications}
      avatarMenu={
        <UserMenu
          name={name}
          email={email}
          size="sm"
          items={[
            { label: 'Account', icon: 'user', href: '/account' },
            { label: 'Security', icon: 'shield', href: '/security' },
            {
              label: 'Sign out',
              icon: 'log-out',
              // What this browser kept of unsaved text is the person's: it goes with them.
              onSelect: () => {
                forgetKept(browserStorage());
                void signOut();
              },
              destructive: true,
            },
          ]}
        />
      }
    >
      {children}
    </AppFrame>
  );
}
