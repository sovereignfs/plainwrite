import { requirePerson } from '@/src/auth/session';
import { HomeFrame } from '@/src/frame/frames';
import { Page } from '@/src/frame/Page';
import { ButtonLink, PageHeader } from '../../ui';
import { NewProjectForm } from './form';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'New project' };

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
        <p>A project is one site. You connect its repository once the project is made.</p>
        <NewProjectForm />
      </Page>
    </HomeFrame>
  );
}
