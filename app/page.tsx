import { ROLE_NAMES } from '@/src/access/membership';
import { requirePerson, userOfSession } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { listProjects } from '@/src/projects/projects';
import { signOut } from './actions';
import { AppTile, Button, ButtonLink, EmptyState, Icon, PageHeader } from './ui';

// The page is for the person signed in, so it is made for each request.
export const dynamic = 'force-dynamic';

export default async function Home() {
  // Sends a person to sign in, and back here.
  const { session, person } = await requirePerson('/');
  const user = await userOfSession(session);
  const name = user.name ?? user.email;
  const projects = await listProjects(await getDatabase(), person.id);
  const newProject = <ButtonLink href="/projects/new">New project</ButtonLink>;

  return (
    <main className="page">
      <PageHeader title="Plainwrite" />
      {/* In the page and not the header's description, which a phone's width leaves out. */}
      <p>Signed in as {name}.</p>
      <h2>Projects</h2>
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
            {projects.map((project) => (
              <li key={project.id}>
                <AppTile
                  icon={<Icon name="folder" aria-hidden />}
                  name={project.name}
                  description={ROLE_NAMES[project.role]}
                  href={`/projects/${project.id}`}
                />
              </li>
            ))}
          </ul>
          <p>{newProject}</p>
        </>
      )}
      <form action={signOut}>
        <ButtonLink href="/account" variant="secondary">
          Account
        </ButtonLink>{' '}
        <ButtonLink href="/security" variant="secondary">
          Security
        </ButtonLink>{' '}
        <Button type="submit" variant="secondary">
          Sign out
        </Button>
      </form>
    </main>
  );
}
