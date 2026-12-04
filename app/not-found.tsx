import { ButtonLink, EmptyState } from './ui';

export const metadata = { title: 'Not found' };

/** What there is to say of an address with nothing at it, and of one that is not the person's to open: the two read the same. */
export default function NotFound() {
  return (
    <main className="page">
      <EmptyState
        icon="search"
        heading="Not found"
        description="There is nothing at this address that you can open."
        action={
          <ButtonLink href="/" variant="secondary">
            Home
          </ButtonLink>
        }
      />
    </main>
  );
}
