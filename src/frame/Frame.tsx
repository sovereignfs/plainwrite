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
import { app } from '@/src/brand';
import { forgetKept } from '@/src/drafts/autosave';
import { withActive } from './blocks';
import { forgetApps } from './launcher-apps';
import { Wordmark } from './Wordmark';

/**
 * **The frame of every signed-in page** (DESIGN.md §14): `@sovereignfs/ui`'s `AppFrame`, which draws the header, the sidebar and the content on a wide
 * screen, and on a phone the header, the content and a drawer with the same places. Plainwrite gives it its wordmark, the places (`blocks.ts`) and the
 * person's menu; nothing here changes an address, and the screen alone decides what is drawn. In suite mode the launcher and the bell are given
 * as well (`launcher`, `notifications`), and the avatar is the person's picture where core has one, their initials where it does not.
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
  avatarUrl,
  pageKind,
  launcher,
  notifications,
  children,
}: {
  blocks: readonly AppSidebarBlock[];
  /** The person's name and address, for their menu. */
  name: string;
  email: string;
  /** Their picture, of core's and already checked to be core's (`auth/core-links.ts`); without it the avatar is their initials (DESIGN.md §14). */
  avatarUrl?: string | undefined;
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
      name={app.name}
      pageKind={pageKind}
      brand={<Wordmark />}
      blocks={withActive(blocks, pathname)}
      renderLink={link}
      launcher={launcher}
      notifications={notifications}
      avatarMenu={
        <UserMenu
          name={name}
          email={email}
          avatarUrl={avatarUrl}
          size="sm"
          items={[
            { label: 'Account', icon: 'user', href: '/account' },
            { label: 'Security', icon: 'shield', href: '/security' },
            {
              label: 'Sign out',
              icon: 'log-out',
              // What this browser kept is the person's, not the device's: their unsaved text, and the apps of the
              // instance they may open. Both go with them.
              onSelect: () => {
                forgetKept(browserStorage());
                forgetApps(browserStorage());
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
