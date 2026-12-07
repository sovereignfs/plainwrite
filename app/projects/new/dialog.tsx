'use client';

import { usePathname } from 'next/navigation';
import {
  createContext,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useState,
} from 'react';
import { AppTile, Badge, ButtonLink, Dialog, Icon } from '@sovereignfs/ui';
import { NewProjectForm } from './form';

/**
 * **The new project's dialog** (DESIGN.md §14): `NewProjectForm` over the page it was opened from, by the home's dashed tile, its empty
 * state's button or the sidebar's _New project_. Each of those is still a link to `/projects/new`, the same form as a page, which is what a
 * link opened in a tab of its own, or followed before the page has its script, reaches. The dialog is the frame's, so that it opens from
 * the sidebar on any page; it closes when the person goes to another page, the project they made among them, and forgets what was typed
 * when it closes, the token with it.
 */
const Opener = createContext<(() => void) | null>(null);

export const NEW_PROJECT = '/projects/new';

export function NewProjectDialog({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  // A page gone to closes it: the project just made, or anywhere else. Set while drawing, as React has a value follow another.
  const [shownOn, setShownOn] = useState(pathname);
  if (shownOn !== pathname) {
    setShownOn(pathname);
    setOpen(false);
  }
  const show = useCallback(() => setOpen(true), []);
  return (
    <Opener.Provider value={show}>
      {children}
      <Dialog open={open} onClose={() => setOpen(false)} title="New project" header="New project">
        <div className="new-project">
          <NewProjectForm />
        </div>
      </Dialog>
    </Opener.Provider>
  );
}

/** What opens the dialog, where there is one: nothing on a page drawn without it. */
export function useNewProject(): (() => void) | null {
  return useContext(Opener);
}

/** A link to `/projects/new` that opens the dialog instead, where there is one and the click is a plain one. */
function opening(show: (() => void) | null) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (!show || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    show();
  };
}

/** The home's dashed tile, first in the grid, as core's launcher has its _Add_. */
export function NewProjectTile() {
  const show = useNewProject();
  return (
    <AppTile
      variant="ghost"
      href={NEW_PROJECT}
      onClick={opening(show)}
      name="New project"
      description="Another site to write for"
      icon={<Icon name="plus" size="lg" aria-hidden />}
      tags={
        <Badge variant="mono" size="sm" uppercase={false}>
          new
        </Badge>
      }
    />
  );
}

/** The empty home's button. */
export function NewProjectButton() {
  const show = useNewProject();
  return (
    <ButtonLink href={NEW_PROJECT} onClick={opening(show)}>
      New project
    </ButtonLink>
  );
}
