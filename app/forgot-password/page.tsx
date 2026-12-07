import { notFound } from 'next/navigation';
import { sendOnIfSignedIn } from '@/src/auth/session';
import { mailAvailable } from '@/src/auth/server';
import { app } from '@/src/brand';
import { AuthCard, BrandBadge } from '../ui';
import { ForgotPanel } from './panel';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Reset your password' };

/** Asking for a link to choose a new password (DESIGN.md §13.1). Without mail there is nothing to send, and the page is not there. */
export default async function ForgotPasswordPage() {
  if (!mailAvailable()) notFound();
  await sendOnIfSignedIn('/');
  return (
    <AuthCard brand={<BrandBadge name={app.name} />} title="Reset your password" legal={false}>
      <ForgotPanel />
    </AuthCard>
  );
}
