import { PlainFrame } from '@/src/frame/PlainFrame';
import { Page } from '@/src/frame/Page';
import { ButtonLink, EmptyState } from './ui';

export const metadata = { title: 'Not found' };

/**
 * What there is to say of an address with nothing at it, and of one that is not the person's to open: the two read the same (§5.2). It is a page for
 * no one in particular, so it is drawn in `PlainFrame` (§14): the wordmark and the page, with nothing of anyone's sidebar or menu — and the shell
 * root the design system's overlays need, which a bare page outside a frame would not have.
 */
export default function NotFound() {
  return (
    <PlainFrame>
      <Page>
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
      </Page>
    </PlainFrame>
  );
}
