import { notFound } from 'next/navigation';
import { sendOnIfSignedIn } from '@/src/auth/session';
import { mailAvailable } from '@/src/auth/server';
import { AuthCard, BrandBadge } from '../ui';
import { ForgotPanel } from './panel';

export const dynamic = 'force-dynamic';

/** Asking for a link to choose a new password (DESIGN.md §13.1). Without mail there is nothing to send, and the page is not there. */
export default async function ForgotPasswordPage() {
  if (!mailAvailable()) notFound();
  await sendOnIfSignedIn('/');
  return (
    <AuthCard brand={<BrandBadge name="Plainwrite" />} title="Reset your password" legal={false}>
      <ForgotPanel />
    </AuthCard>
  );
}
