import { requirePerson } from '@/src/auth/session';
import { HomeFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { ButtonLink, PageHeader } from '../../ui';
import { NewProjectForm } from './form';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'New project' };

/** The new project's form as a page: where a link to it opened in a tab of its own goes. From the home and the sidebar it opens in a dialog. */
export default async function NewProjectPage() {
  await requirePerson('/projects/new');
  return (
    <HomeFrame from="/projects/new">
      <Page>
        <PageHeader
          title="New project"
          action={
            <ButtonLink href="/" variant="secondary">
              Back
            </ButtonLink>
          }
        />
        <p>A project is one site, kept in a repository on GitHub.</p>
        <NewProjectForm />
      </Page>
    </HomeFrame>
  );
}
