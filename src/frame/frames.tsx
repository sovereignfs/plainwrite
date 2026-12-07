import type { ReactNode } from 'react';
import { pictureOf } from '@/src/auth/core-links';
import { requirePerson, userOfSession } from '@/src/auth/session';
import { getConfig } from '@/src/config/current';
import { getDatabase } from '@/src/db/boot';
import { listDrafts } from '@/src/drafts/store';
import { listNotices } from '@/src/notices/store';
import { wordsFor } from '@/src/notices/words';
import { listProjects, type Project } from '@/src/projects/projects';
import { viewSite } from '@/src/site/service';
import { tokenDeps } from '@/src/tokens/server';
import { homeBlocks, projectBlocks } from './blocks';
import { Bell, type BellItem } from './Bell';
import { Frame } from './Frame';
import { Launcher } from './Launcher';

/**
 * The two frames a signed-in page is drawn in (DESIGN.md §14): **home's**, with the person's projects, and **a project's**, with its collections,
 * drafts, media, history and settings. A frame only draws what the person may see: the pages in it decide for themselves, and a project's
 * layout finds the project through the person's membership, so a stranger is shown nothing of it.
 */
/** A moment, said the same way to everyone whatever the server's own place. */
const moment = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

/**
 * The person's picture, of core's and only as an address on core's own origin (`auth/core-links.ts`): the page's policy lets an image come from
 * this app and from core and nowhere else, and alone there is no core to ask (§13.2, §14). Nothing is passed when there is none, and the avatar
 * is the person's initials.
 */
function avatarOf(user: Awaited<ReturnType<typeof userOfSession>>): string | undefined {
  const core = getConfig().signIn.core;
  return core ? pictureOf(user.picture, core.url) : undefined;
}

/** The suite's launcher, in suite mode where there is an instance to ask; alone there is nothing to launch, and the header has no launcher (§13.2). */
function launcherOf(personId: string): ReactNode {
  const core = getConfig().signIn.core;
  return core ? <Launcher accountId={personId} core={core.url} /> : undefined;
}

/** The person's own notices for the bell, in words. */
async function bellOf(personId: string): Promise<BellItem[]> {
  const notices = await listNotices(await getDatabase(), personId);
  return notices.map((notice) => {
    const words = wordsFor(notice);
    return {
      id: notice.id,
      title: words.title,
      when: moment.format(notice.createdAt),
      href: words.path,
      read: notice.read,
    };
  });
}

export async function HomeFrame({ from, children }: { from: string; children: ReactNode }) {
  const { session, person } = await requirePerson(from);
  const user = await userOfSession(session);
  const projects = await listProjects(await getDatabase(), person.id);
  return (
    <Frame
      pageKind="home"
      blocks={homeBlocks(projects)}
      name={user.name ?? user.email ?? ''}
      email={user.email ?? ''}
      avatarUrl={avatarOf(user)}
      launcher={launcherOf(person.id)}
      notifications={<Bell items={await bellOf(person.id)} />}
    >
      {children}
    </Frame>
  );
}

export async function ProjectFrame({
  from,
  project,
  children,
}: {
  from: string;
  project: Project;
  children: ReactNode;
}) {
  const { session, person } = await requirePerson(from);
  const user = await userOfSession(session);
  const database = await getDatabase();
  const drafts = await listDrafts(database, person.id, project.id);
  // The collections are read from the repository (kept by commit); where it cannot be reached the rest of the places are still there.
  let collections;
  if (project.repository) {
    try {
      const view = await viewSite(await tokenDeps(), person.id, project.id);
      if (view.status === 'ready') {
        collections = view.site.collections.map((each) => ({
          name: each.name,
          label: each.label ?? each.name,
        }));
      }
    } catch {
      collections = undefined;
    }
  }
  return (
    <Frame
      pageKind="project"
      blocks={projectBlocks({
        project,
        collections,
        drafts: drafts.length,
        ready: drafts.filter((draft) => draft.ready).length,
      })}
      name={user.name ?? user.email ?? ''}
      email={user.email ?? ''}
      avatarUrl={avatarOf(user)}
      launcher={launcherOf(person.id)}
      notifications={<Bell items={await bellOf(person.id)} />}
    >
      {children}
    </Frame>
  );
}
