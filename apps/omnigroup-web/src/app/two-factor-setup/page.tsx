import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getServerSession, isAdminRole } from '@/lib/auth-session';
import { TwoFactorSetupClient } from './TwoFactorSetupClient';

export const metadata: Metadata = {
  title: 'Set up two-factor authentication',
};

export const dynamic = 'force-dynamic';

export default async function TwoFactorSetupPage() {
  const session = await getServerSession();
  if (!session) redirect('/login?next=/two-factor-setup');
  const home = isAdminRole(session.user.role) ? '/admin' : '/dashboard';
  if (session.demo || !session.user.mfaEnrollmentRequired) redirect(home);

  return (
    <main className="relative flex min-h-screen items-center justify-center px-4 py-16">
      <div className="glass-strong w-full max-w-xl p-6 sm:p-8">
        <h1 className="font-display text-2xl font-semibold text-white">Two-factor authentication is required</h1>
        <p className="mt-2 text-sm text-slate-400">
          Administrator accounts must sign in with a password and a 6-digit authenticator code. Set it up once to
          continue to the operator console.
        </p>
        <TwoFactorSetupClient email={session.user.email} home={home} />
      </div>
    </main>
  );
}
