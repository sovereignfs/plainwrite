import type { ReactNode } from 'react';
import { requirePerson, userOfSession } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { listDrafts } from '@/src/drafts/store';
import { listProjects, type Project } from '@/src/projects/projects';
import { viewSite } from '@/src/site/service';
import { tokenDeps } from '@/src/tokens/server';
import { homeBlocks, projectBlocks } from './blocks';
import { Frame } from './Frame';

/**
 * The two frames a signed-in page is drawn in (DESIGN.md §14): **home's**, with the person's projects, and **a project's**, with its collections,
 * drafts, media, history and settings. A frame only draws what the person may see: the pages in it decide for themselves, and a project's
 * layout finds the project through the person's membership, so a stranger is shown nothing of it.
 */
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
    >
      {children}
    </Frame>
  );
}
