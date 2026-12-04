import { ROLE_NAMES } from '@/src/access/membership';
import { requirePerson, userOfSession } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { HomeFrame } from '@/src/frame/frames';
import { listProjects } from '@/src/projects/projects';
import { summaries } from '@/src/projects/summary';
import { AppTile, ButtonLink, EmptyState, Icon, PageHeader } from './ui';

const BUILD_WORDS: Readonly<Record<string, string>> = {
  published: 'published',
  building: 'building',
  live: 'live',
  failed: 'build failed',
  unreported: 'no build reported',
};

// The page is for the person signed in, so it is made for each request.
export const dynamic = 'force-dynamic';

// The home's document title is the app's name, the layout's default: a page in the root segment replaces the layout's whole title and so
// cannot take its `%s · Plainwrite` template, and every app of the suite has its home say the app's name alone. The page's own heading is
// still _Projects_.
export default async function Home() {
  // Sends a person to sign in, and back here.
  const { session, person } = await requirePerson('/');
  const user = await userOfSession(session);
  const name = user.name ?? user.email;
  const database = await getDatabase();
  const projects = await listProjects(database, person.id);
  const summary = await summaries(database, person.id);
  const newProject = <ButtonLink href="/projects/new">New project</ButtonLink>;

  return (
    <HomeFrame from="/">
      <main className="page">
        <PageHeader title="Projects" />
        {/* In the page and not the header's description, which a phone's width leaves out. */}
        <p>Signed in as {name}.</p>
        {projects.length === 0 ? (
          <EmptyState
            icon="folder-plus"
            heading="No projects yet"
            description="A project is one site you write for."
            action={newProject}
          />
        ) : (
          <>
            <ul className="projects">
              {projects.map((project) => {
                const seen = summary.get(project.id);
                const facts = [
                  ROLE_NAMES[project.role],
                  seen && seen.drafts > 0
                    ? `${seen.drafts} ${seen.drafts === 1 ? 'draft' : 'drafts'}${seen.ready > 0 ? `, ${seen.ready} ready` : ''}`
                    : undefined,
                  seen?.build ? (BUILD_WORDS[seen.build] ?? seen.build) : undefined,
                ].filter((each): each is string => each !== undefined);
                return (
                  <li key={project.id}>
                    <AppTile
                      icon={<Icon name="folder" aria-hidden />}
                      name={project.name}
                      description={facts.join(' · ')}
                      href={`/projects/${project.id}`}
                    />
                  </li>
                );
              })}
            </ul>
            <p>{newProject}</p>
          </>
        )}
      </main>
    </HomeFrame>
  );
}
