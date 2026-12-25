'use client';

import { useState } from 'react';
import { TwoFactorSettings } from '@/components/platform/TwoFactorSettings';
import { csrfFetch } from '@/lib/csrf-fetch';

export function TwoFactorSetupClient({ email, home }: { email: string; home: string }) {
  const [enabled, setEnabled] = useState(false);

  async function signOut() {
    await csrfFetch('/api/auth/logout', { method: 'POST' });
    window.location.assign('/login');
  }

  return (
    <>
      <p className="mt-4 text-xs text-slate-500">Signed in as {email}</p>
      <TwoFactorSettings isDemo={false} required onEnabled={() => setEnabled(true)} onAlreadyEnabled={signOut} />
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {enabled ? (
          <a href={home} className="btn-primary text-sm">
            I saved my backup codes, continue
          </a>
        ) : null}
        <button type="button" className="btn-glass text-sm" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    </>
  );
}
