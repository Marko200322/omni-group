'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { LogOut, Menu, Shield, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NotificationBell } from '@/components/platform/NotificationBell';
import { csrfFetch } from '@/lib/csrf-fetch';
import { isFactoryModuleAllowed } from '@/lib/factory-phase-guard';
import { getFactoryPhase } from '@/lib/factory-phase';
import { buildAdminNavItems, buildClientNavItems, type PlatformNavItem } from '@/lib/platform-nav';
import { isLeanProdMode } from '@/lib/prod-mode';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { displayAccountLabel } from '@/lib/workspace-display';
import { isPlatformNavActive } from '@/lib/workspace-routes';

export type PlatformVariant = 'admin' | 'client';

type Props = {
  variant: PlatformVariant;
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  sessionUser?: { name: string; email: string; role?: string | null; orgRole?: string | null } | null;
  isDemo?: boolean;
  /** Admin only — omit to use default client nav; pass from AdminClient for phase-aware links. */
  navItems?: PlatformNavItem[];
  children: ReactNode;
};

const focusRing =
  'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-300/60';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'OG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

function BrandLockup({ brand, onClose }: { brand: string; onClose?: () => void }) {
  return (
    <div className="flex h-16 shrink-0 items-center gap-3 border-b border-white/10 px-4">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#07080a] text-[11px] font-semibold tracking-tight text-cyan-300">
        OG
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-[#e7e8ea]">{brand}</p>
        <p className="truncate text-[10px] uppercase tracking-[0.16em] text-[#9aa0a8]">Omni Group Tech</p>
      </div>
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className={`rounded-md p-2 text-[#9aa0a8] transition-colors hover:bg-white/[0.04] hover:text-[#e7e8ea] ${focusRing}`}
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}

function ShellNav({
  items,
  pathname,
  onNavigate,
}: {
  items: PlatformNavItem[];
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Platform" className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 py-3">
      {items.map((item) => {
        const active = isPlatformNavActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={`flex items-center gap-3 rounded-md border-l-2 px-3 py-2 text-[13px] leading-5 transition-colors ${focusRing} ${
              active
                ? 'border-cyan-300 bg-cyan-400/10 text-cyan-300'
                : 'border-transparent text-[#c4c7cc] hover:bg-white/[0.04] hover:text-[#e7e8ea]'
            }`}
          >
            <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function ShellFooter({
  variant,
  isDemo,
  onLogout,
  onNavigate,
}: {
  variant: PlatformVariant;
  isDemo: boolean;
  onLogout: () => void;
  onNavigate?: () => void;
}) {
  return (
    <div className="shrink-0 space-y-2 border-t border-white/10 p-3">
      <Link
        href="/"
        onClick={onNavigate}
        className={`flex w-full items-center rounded-md px-3 py-2 text-[13px] text-[#9aa0a8] transition-colors hover:bg-white/[0.04] hover:text-[#e7e8ea] ${focusRing}`}
      >
        Public site
      </Link>
      <button
        type="button"
        onClick={onLogout}
        className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-[13px] text-[#9aa0a8] transition-colors hover:bg-white/[0.04] hover:text-[#e7e8ea] ${focusRing}`}
      >
        <LogOut className="h-4 w-4" /> Sign out
      </button>
      {isDemo && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
          <p className="font-medium text-amber-200">Demo preview</p>
          <p className="mt-1 text-amber-100/90">
            Billing, avatar, and AI memory work only with a real sign-in.
          </p>
          <Link
            href="/login"
            onClick={onNavigate}
            className="mt-2 inline-block font-medium text-[#e7e8ea] underline-offset-2 hover:underline"
          >
            Sign in →
          </Link>
        </div>
      )}
      {variant === 'admin' && !isDemo && (
        <div className="flex items-center gap-2 rounded-md border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-[#c4c7cc]">
          <Shield className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
          Admin session — owner tools only
        </div>
      )}
    </div>
  );
}

export function PlatformShell({
  variant,
  title,
  subtitle,
  badge,
  sessionUser,
  isDemo = false,
  navItems,
  children,
}: Props) {
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const defaultAdminNav = useMemo(() => {
    const phase = getFactoryPhase();
    return buildAdminNavItems({
      leanProd: isLeanProdMode(),
      hunterAllowed: isFactoryModuleAllowed('hunter', phase),
      autonomyAllowed: isFactoryModuleAllowed('autonomy', phase),
    });
  }, []);
  const clientNav = useMemo(() => buildClientNavItems(sessionUser), [sessionUser]);
  const nav = variant === 'admin' ? (navItems ?? defaultAdminNav) : clientNav;
  const brand = variant === 'admin' ? 'Omni Group Tech Ops' : 'Client Portal';
  const avatar = sessionUser ? initials(sessionUser.name) : 'OG';
  const accountLabel = displayAccountLabel(sessionUser?.name, sessionUser?.email);
  const accountEmail = sessionUser?.email?.trim() ?? '';
  const showAccountEmailSub = Boolean(
    accountEmail && accountLabel.toLowerCase() !== accountEmail.toLowerCase(),
  );

  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSidebarOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sidebarOpen]);

  async function handleLogout() {
    try {
      await csrfFetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.push('/login');
      router.refresh();
    }
  }

  const closeSidebar = () => setSidebarOpen(false);
  const drawerEase = [0.22, 1, 0.36, 1] as const;

  return (
    <div className="flex h-dvh min-h-0 overflow-hidden bg-[#07080a] text-[#e7e8ea] antialiased">
      <aside className="hidden h-full w-64 shrink-0 flex-col border-r border-white/10 bg-[#0b0d10] lg:flex">
        <BrandLockup brand={brand} />
        <ShellNav items={nav} pathname={pathname} />
        <ShellFooter variant={variant} isDemo={isDemo} onLogout={handleLogout} />
      </aside>

      <AnimatePresence>
        {sidebarOpen && (
          <>
            <motion.div
              key="platform-drawer-overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reducedMotion ? 0 : 0.18 }}
              className="fixed inset-0 z-40 bg-black/70 lg:hidden"
              onClick={closeSidebar}
            />
            <motion.aside
              key="platform-drawer"
              initial={{ x: reducedMotion ? 0 : '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: reducedMotion ? 0 : '-100%' }}
              transition={{ duration: reducedMotion ? 0 : 0.22, ease: drawerEase }}
              className="fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-white/10 bg-[#0b0d10] lg:hidden"
              aria-label={brand}
            >
              <BrandLockup brand={brand} onClose={closeSidebar} />
              <ShellNav items={nav} pathname={pathname} onNavigate={closeSidebar} />
              <ShellFooter
                variant={variant}
                isDemo={isDemo}
                onLogout={handleLogout}
                onNavigate={closeSidebar}
              />
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="z-30 flex h-16 shrink-0 items-center gap-3 border-b border-white/10 bg-[#0b0d10] px-4 md:px-6 lg:px-8">
          <button
            type="button"
            className={`rounded-md p-2 text-[#c4c7cc] transition-colors hover:bg-white/[0.04] hover:text-[#e7e8ea] lg:hidden ${focusRing}`}
            onClick={() => setSidebarOpen(true)}
            aria-label="Menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="min-w-0 truncate text-sm font-medium tracking-tight text-[#e7e8ea] md:text-[15px]">
                {title}
              </h1>
              {badge ? <span className="shrink-0">{badge}</span> : null}
            </div>
            {subtitle ? (
              <p className="truncate text-[11px] leading-4 text-[#9aa0a8]" title={subtitle}>
                {subtitle}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <NotificationBell disabled={isDemo || !sessionUser} />
            <div className="hidden h-6 w-px bg-white/10 sm:block" aria-hidden="true" />
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="hidden min-w-0 max-w-[14rem] text-right sm:block">
                <p className="truncate text-[13px] font-medium text-[#e7e8ea]">{accountLabel || title}</p>
                {showAccountEmailSub ? (
                  <p className="truncate text-[11px] text-[#9aa0a8]">{sessionUser?.email}</p>
                ) : null}
              </div>
              <div
                className="flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-[#07080a] text-[11px] font-medium tracking-wide text-[#e7e8ea]"
                aria-hidden="true"
              >
                {avatar}
              </div>
            </div>
          </div>
        </header>

        <main
          className={`platform-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4 md:px-6 md:pt-6 lg:px-8 lg:pt-8 ${
            variant === 'client' ? 'pb-28 md:pb-28 lg:pb-28' : 'pb-4 md:pb-6 lg:pb-8'
          }`}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
