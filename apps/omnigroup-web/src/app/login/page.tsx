'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { motion } from 'framer-motion';
import { ArrowLeft, Lock, Mail, AlertCircle, ShieldCheck } from 'lucide-react';
import { useEffect, useState, Suspense } from 'react';
import { AnimatedBackground } from '@/components/platform/AnimatedBackground';
import { OmniGroupLogo } from '@/components/brand/OmniGroupLogo';
import { OmniGroupLogoMark } from '@/components/brand/OmniGroupLogoMark';
import { staggerContainer, fadeUp, tapScale } from '@/lib/animations';
import { safeInternalPath } from '@/lib/safe-internal-path';
import { isPublicRegistrationOpen } from '@/lib/registration-public';
import { OAuthButtons } from '@/components/auth/OAuthButtons';
import { CookieSettingsButton } from '@/components/marketing/CookieSettingsButton';

function friendlyLoginError(code: string | undefined, status: number): string {
  switch (code) {
    case 'atina_unreachable':
      return 'Our sign-in service is temporarily unavailable. Please try again in a moment.';
    case 'invalid_credentials':
      return 'Incorrect email or password. Please try again.';
    case 'email_and_password_required':
      return 'Please enter both your email and password.';
    case 'invalid_code':
      return 'That authenticator code was not accepted. Try a new code, or a backup code.';
    case 'code_required':
      return 'Enter the 6-digit code from your authenticator app.';
    case 'rate_limited':
      return 'Too many attempts. Please wait a few minutes and try again.';
    case 'server_error':
      return 'Something went wrong on our end. Please try again shortly.';
    case 'network':
      return 'Network error. Check your connection and try again.';
    case 'not_configured':
      return 'That social sign-in provider is not configured yet.';
    case 'provider_denied':
      return 'Social sign-in was cancelled. You can try again or use email.';
    case 'invalid_state':
    case 'missing_code':
    case 'exchange_failed':
      return 'Social sign-in failed. Please try again.';
    case 'email_unverified':
      return 'Your Google email must be verified before signing in.';
    case 'bridge_not_configured':
    case 'login_failed':
    case 'session_error':
      return 'Social sign-in could not complete. Please try email sign-in or contact support.';
    case '2fa_required':
      return '';
    default:
      return `Unable to sign in right now. Please try again.${status ? '' : ''}`;
  }
}

function readOAuth2faCookie(): string {
  if (typeof document === 'undefined') return '';
  const match = document.cookie.match(/(?:^|;\s*)og_oauth_2fa=([^;]+)/);
  if (!match?.[1]) return '';
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function clearOAuth2faCookie(): void {
  if (typeof document === 'undefined') return;
  document.cookie = 'og_oauth_2fa=; Path=/; Max-Age=0; SameSite=Lax';
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = safeInternalPath(searchParams.get('next'));
  const oauthErr = searchParams.get('oauth');
  const emailVerified = searchParams.get('verified');
  const oauthNeeds2fa = oauthErr === '2fa_required';
  const registerHref = nextPath
    ? `/register?next=${encodeURIComponent(nextPath)}`
    : '/register';
  const demoEnabled = process.env.NODE_ENV !== 'production';
  const [status, setStatus] = useState<'idle' | 'loading' | 'demo' | 'err'>(
    oauthErr && !oauthNeeds2fa ? 'err' : 'idle',
  );
  const [errMsg, setErrMsg] = useState(() =>
    oauthErr && !oauthNeeds2fa ? friendlyLoginError(oauthErr, 0) : '',
  );
  const [challengeToken, setChallengeToken] = useState('');
  const [code, setCode] = useState('');

  useEffect(() => {
    if (!oauthNeeds2fa) return;
    const tok = readOAuth2faCookie();
    if (tok) {
      setChallengeToken(tok);
      clearOAuth2faCookie();
    } else {
      setStatus('err');
      setErrMsg(friendlyLoginError('session_error', 0));
    }
  }, [oauthNeeds2fa]);

  useEffect(() => {
    if (oauthNeeds2fa || status === 'loading' || status === 'demo') return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/auth/session-active', { credentials: 'include' });
        if (cancelled || !res.ok) return;
        const data = (await res.json()) as { active?: boolean };
        if (data.active) {
          router.replace(nextPath ?? '/dashboard');
          router.refresh();
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [oauthNeeds2fa, router, nextPath, status]);

  async function startDemo(variant: 'client' | 'admin') {
    setStatus('demo');
    setErrMsg('');
    try {
      const res = await fetch('/api/auth/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ variant }),
      });
      const data = (await res.json()) as { ok?: boolean; redirectTo?: string; error?: string };
      if (!res.ok || !data.ok) {
        setStatus('err');
        setErrMsg(friendlyLoginError(data.error, res.status));
        return;
      }
      router.push(nextPath ?? data.redirectTo ?? '/dashboard');
      router.refresh();
    } catch {
      setStatus('err');
      setErrMsg(friendlyLoginError('network', 0));
    }
  }

  return (
    <motion.form
      method="post"
      variants={fadeUp}
      className="glass-strong mt-10 max-w-md space-y-4 p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        setStatus('loading');
        setErrMsg('');
        const fd = new FormData(e.currentTarget);
        try {
          if (challengeToken) {
            const res = await fetch('/api/auth/login/2fa', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ challengeToken, code: String(fd.get('code') || code) }),
            });
            const data = (await res.json()) as { ok?: boolean; redirectTo?: string; error?: string };
            if (!res.ok || !data.ok) {
              setStatus('err');
              setErrMsg(friendlyLoginError(data.error, res.status));
              return;
            }
            router.push(nextPath ?? data.redirectTo ?? '/dashboard');
            router.refresh();
            return;
          }
          const payload = {
            email: String(fd.get('email') || ''),
            password: String(fd.get('password') || ''),
            rememberMe: false,
          };
          const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const data = (await res.json()) as {
            ok?: boolean;
            redirectTo?: string;
            error?: string;
            requiresTwoFactor?: boolean;
            challengeToken?: string;
          };
          if (!res.ok || !data.ok) {
            setStatus('err');
            setErrMsg(friendlyLoginError(data.error, res.status));
            return;
          }
          if (data.requiresTwoFactor && data.challengeToken) {
            setChallengeToken(data.challengeToken);
            setStatus('idle');
            return;
          }
          router.push(nextPath ?? data.redirectTo ?? '/dashboard');
          router.refresh();
        } catch {
          setStatus('err');
          setErrMsg(friendlyLoginError('network', 0));
        }
      }}
    >
      {emailVerified === '1' && (
        <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200">
          Your email address is verified. Sign in to continue.
        </p>
      )}
      {emailVerified === '0' && (
        <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          This verification link is invalid or was already used. If you can sign in, your email is already verified.
        </p>
      )}
      {status === 'err' && errMsg && (
        <p className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {errMsg}
        </p>
      )}
      {challengeToken ? (
        <>
          <p className="flex items-start gap-2 text-sm text-slate-300">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
            Enter the 6-digit code from your authenticator app, or a backup code.
          </p>
          <label className="block text-sm text-slate-400">
            Authentication code
            <div className="relative mt-1">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={status === 'loading'}
                placeholder="123456"
                className="w-full rounded-xl border border-white/10 bg-black/40 py-3 pl-10 pr-4 text-white outline-none transition-shadow focus:border-violet-500/50 focus:shadow-[0_0_24px_rgba(139,92,246,0.2)]"
              />
            </div>
          </label>
          <motion.button
            type="submit"
            disabled={status === 'loading'}
            className="btn-primary w-full disabled:opacity-60"
            whileHover={{ scale: 1.03, y: -2 }}
            whileTap={tapScale}
          >
            {status === 'loading' ? 'Verifying…' : 'Verify and continue'}
          </motion.button>
          <button
            type="button"
            className="w-full text-center text-xs text-slate-500 underline-offset-2 hover:underline"
            onClick={() => {
              setChallengeToken('');
              setCode('');
              setErrMsg('');
              setStatus('idle');
            }}
          >
            Use a different account
          </button>
        </>
      ) : (
        <>
      <label className="block text-sm text-slate-400">
        Email
        <div className="relative mt-1">
          <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            name="email"
            type="email"
            required
            disabled={status === 'loading' || status === 'demo'}
            placeholder="you@company.com"
            className="w-full rounded-xl border border-white/10 bg-black/40 py-3 pl-10 pr-4 text-white outline-none transition-shadow focus:border-violet-500/50 focus:shadow-[0_0_24px_rgba(139,92,246,0.2)]"
          />
        </div>
      </label>
      <label className="block text-sm text-slate-400">
        Password
        <div className="relative mt-1">
          <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            name="password"
            type="password"
            required
            disabled={status === 'loading' || status === 'demo'}
            placeholder="••••••••"
            className="w-full rounded-xl border border-white/10 bg-black/40 py-3 pl-10 pr-4 text-white outline-none transition-shadow focus:border-violet-500/50 focus:shadow-[0_0_24px_rgba(139,92,246,0.2)]"
          />
        </div>
      </label>
      <motion.button
        type="submit"
        disabled={status === 'loading' || status === 'demo'}
        className="btn-primary w-full disabled:opacity-60"
        whileHover={{ scale: 1.03, y: -2 }}
        whileTap={tapScale}
      >
        {status === 'loading' ? 'Signing in…' : 'Sign in'}
      </motion.button>
      <OAuthButtons nextPath={nextPath} disabled={status === 'loading' || status === 'demo'} />
        </>
      )}
      {!challengeToken ? (
        <>
      <p className="text-center text-xs text-slate-500">
        <Link href="/forgot-password" className="text-violet-300 underline-offset-2 hover:underline">
          Forgot password?
        </Link>
      </p>
      <p className="text-center text-xs text-slate-500">
        {isPublicRegistrationOpen() ? (
          <>
            No account?{' '}
            <Link href={registerHref} className="text-violet-300 underline-offset-2 hover:underline">
              Create one
            </Link>{' '}
            or{' '}
          </>
        ) : (
          'Need an account? '
        )}
        <Link href="/contact" className="text-violet-300 underline-offset-2 hover:underline">
          contact us
        </Link>{' '}
        for enterprise access.
      </p>
      {demoEnabled && (
        <motion.button
          type="button"
          disabled={status === 'loading' || status === 'demo'}
          className="btn-glass w-full text-center text-sm disabled:opacity-60"
          whileHover={{ scale: 1.02 }}
          whileTap={tapScale}
          onClick={() => startDemo('client')}
        >
          {status === 'demo' ? 'Opening preview…' : 'Preview demo portal'}
        </motion.button>
      )}
        </>
      ) : null}
    </motion.form>
  );
}

export default function LoginPage() {
  return (
    <motion.div
      className="relative flex min-h-screen"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.4 }}
    >
      <AnimatedBackground variant="client" />
      <div className="relative z-10 flex w-full flex-col lg:flex-row">
        <motion.div
          variants={staggerContainer}
          initial="hidden"
          animate="visible"
          className="flex flex-1 flex-col justify-center px-6 py-16 lg:px-16"
        >
          <motion.div variants={fadeUp} className="mb-8">
            <OmniGroupLogo href="/" size="sm" />
          </motion.div>
          <motion.div variants={fadeUp}>
            <Link
              href="/"
              className="mb-6 inline-flex items-center gap-2 text-sm text-slate-400 hover:text-white"
            >
              <motion.span whileHover={{ x: -4 }}>
                <ArrowLeft className="inline h-4 w-4" />
              </motion.span>{' '}
              Back to site
            </Link>
          </motion.div>
          <motion.div variants={fadeUp}>
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-violet-300">Omni Group Tech</p>
            <h1 className="mt-2 font-display text-4xl font-bold text-white md:text-5xl">
              Client <span className="text-gradient animate-gradient-text">portal</span>
            </h1>
            <p className="mt-4 max-w-md text-slate-400">
              Track orders, projects, and support in one place. Card payments, video consultations, and delivery
              status — all at your fingertips.
            </p>
          </motion.div>

          <Suspense fallback={<div className="mt-10 h-64 animate-pulse rounded-2xl bg-white/5" />}>
            <LoginForm />
          </Suspense>
          <p className="mt-8 text-xs text-slate-500">
            <CookieSettingsButton className="underline-offset-2 hover:text-slate-300 hover:underline" />
          </p>
        </motion.div>

        <div className="hidden flex-1 items-center justify-center border-l border-white/[0.06] bg-white/[0.02] p-12 lg:flex">
          <motion.div
            initial={{ opacity: 0, scale: 0.9, rotate: -5 }}
            animate={{ opacity: 1, scale: 1, rotate: 0 }}
            transition={{ delay: 0.25, type: 'spring', stiffness: 200 }}
            className="max-w-sm text-center"
          >
            <motion.div
              className="mx-auto mb-8 flex h-32 w-32 items-center justify-center rounded-full border border-violet-500/30 bg-gradient-to-br from-violet-600/20 to-cyan-500/10 shadow-glow"
              animate={{
                scale: [1, 1.05, 1],
                boxShadow: [
                  '0 0 30px rgba(139,92,246,0.2)',
                  '0 0 50px rgba(34,211,238,0.35)',
                  '0 0 30px rgba(139,92,246,0.2)',
                ],
              }}
              transition={{ duration: 4, repeat: Infinity }}
            >
              <OmniGroupLogoMark size={72} />
            </motion.div>
            <p className="font-display text-2xl font-bold text-gradient">Your digital delivery</p>
            <p className="mt-4 text-sm text-slate-400">
              Custom software, tested before delivery. Every order is isolated — your data and code remain exclusively
              yours.
            </p>
          </motion.div>
        </div>
      </div>
    </motion.div>
  );
}
