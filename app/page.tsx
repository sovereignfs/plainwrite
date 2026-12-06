import { ROLE_NAMES } from '@/src/access/membership';
import { requirePerson } from '@/src/auth/session';
import { getDatabase } from '@/src/db/boot';
import { HomeFrame } from '@/src/frame/frames';
import { listProjects } from '@/src/projects/projects';
import { summaries } from '@/src/projects/summary';
import {
  AppTile,
  Badge,
  ButtonLink,
  CardTileGrid,
  EmptyState,
  Icon,
  PageContainer,
  PageHeader,
} from './ui';

const BUILD_WORDS: Readonly<Record<string, string>> = {
  published: 'published',
  building: 'building',
  live: 'live',
  failed: 'build failed',
  unreported: 'no build reported',
};

/** A tile's small label beneath its divider, as core's launcher writes its kinds of app: in lower case, in the mono badge. */
const tag = (label: string) => (
  <Badge variant="mono" size="sm" uppercase={false}>
    {label}
  </Badge>
);

// The page is for the person signed in, so it is made for each request.
export const dynamic = 'force-dynamic';

// The home's document title is the app's name, the layout's default: a page in the root segment replaces the layout's whole title and so
// cannot take its `%s · Plainwrite` template, and every app of the suite has its home say the app's name alone. The page's own heading is
// still _Projects_.
//
// The projects are laid out as core's launcher lays out apps: tiles in one grid, a dashed tile first that makes a new one, and beneath each
// tile's divider what it is to the person, their role. The person's name is the avatar menu's to say. The page is as wide as the launcher's,
// in the design system's container with its gutter, and not the narrow column of a page of text.
export default async function Home() {
  // Sends a person to sign in, and back here.
  const { person } = await requirePerson('/');
  const database = await getDatabase();
  const projects = await listProjects(database, person.id);
  const summary = await summaries(database, person.id);
  const newProject = <ButtonLink href="/projects/new">New project</ButtonLink>;

  return (
    <HomeFrame from="/">
      <PageContainer maxWidth="lg">
        <main className="tiles">
          <PageHeader title="Projects" />
          {projects.length === 0 ? (
            <EmptyState
              icon="folder-plus"
              heading="No projects yet"
              description="A project is one site you write for."
              action={newProject}
            />
          ) : (
            <CardTileGrid minTileWidth={260}>
              <AppTile
                variant="ghost"
                href="/projects/new"
                name="New project"
                description="Another site to write for"
                icon={<Icon name="plus" size="lg" aria-hidden />}
                tags={tag('new')}
              />
              {projects.map((project) => {
                const seen = summary.get(project.id);
                const facts = [
                  seen && seen.drafts > 0
                    ? `${seen.drafts} ${seen.drafts === 1 ? 'draft' : 'drafts'}${seen.ready > 0 ? `, ${seen.ready} ready` : ''}`
                    : undefined,
                  seen?.build ? (BUILD_WORDS[seen.build] ?? seen.build) : undefined,
                ].filter((each): each is string => each !== undefined);
                return (
                  <AppTile
                    key={project.id}
                    icon={<Icon name="folder" size="lg" aria-hidden />}
                    name={project.name}
                    {...(facts.length > 0 ? { description: facts.join(' · ') } : {})}
                    href={`/projects/${project.id}`}
                    tags={tag(ROLE_NAMES[project.role].toLowerCase())}
                    monochrome
                  />
                );
              })}
            </CardTileGrid>
          )}
        </main>
      </PageContainer>
    </HomeFrame>
  );
}
