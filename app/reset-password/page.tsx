import { notFound } from 'next/navigation';
import { describePasswordPolicy } from '@sovereignfs/auth';
import { resetAddress } from '@/src/auth/reset';
import { mailAvailable, signIn, signInSettings } from '@/src/auth/server';
import { app } from '@/src/brand';
import { AuthCard, BrandBadge } from '../ui';
import { ResetPanel } from './panel';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Choose a new password' };

/**
 * Choosing a new password with the link that was sent (DESIGN.md §13.1). The link is good once; the page finds the address it was sent
 * to, which the new password's sign-in value is made with. A link that has run out or was used says so and offers a new one.
 */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  if (!mailAvailable()) notFound();
  const { token } = await searchParams;
  const { database } = await signIn();
  const address = typeof token === 'string' ? await resetAddress(database, token) : undefined;
  const policy = signInSettings().passwordPolicy;
  return (
    <AuthCard brand={<BrandBadge name={app.name} />} title="Choose a new password" legal={false}>
      <ResetPanel
        link={typeof token === 'string' && address ? { token, address } : undefined}
        policy={policy}
        hint={describePasswordPolicy(policy)}
      />
    </AuthCard>
  );
}
