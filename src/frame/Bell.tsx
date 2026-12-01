'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { Icon, NotificationsPanel } from '@sovereignfs/ui';
import { dismissNoticeAction, markNoticesReadAction } from '@/app/notices-actions';

/** One notice as the bell shows it: already in words (`notices/words.ts`) and with its time said, which a page says the same way to everyone. */
export interface BellItem {
  readonly id: string;
  readonly title: string;
  readonly when: string;
  readonly href: string;
  readonly read: boolean;
}

/**
 * **Plainwrite's own bell** (DESIGN.md §13.2, §14): every notice raised for the person, whether or not core also has it. Choosing one goes where it
 * is about; _Mark all read_ and a notice's dismiss are the person's own, and refresh the page.
 */
export function Bell({ items }: { items: readonly BellItem[] }) {
  const router = useRouter();
  const [, start] = useTransition();
  const act = (work: () => Promise<unknown>) =>
    start(async () => {
      await work();
      router.refresh();
    });
  return (
    <NotificationsPanel
      items={items.map((item) => ({
        id: item.id,
        icon: <Icon name="bell" aria-hidden />,
        title: item.title,
        timeLabel: item.when,
        read: item.read,
        href: item.href,
        onDismiss: () => act(() => dismissNoticeAction(item.id)),
      }))}
      unreadCount={items.filter((item) => !item.read).length}
      onMarkAllRead={() => act(() => markNoticesReadAction())}
      emptyMessage="Nothing new."
      align="right"
    />
  );
}
