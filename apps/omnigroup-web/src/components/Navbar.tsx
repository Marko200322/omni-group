'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { fadeUp, staggerContainer, tapScale } from '@/lib/animations';
import { OmniGroupLogo } from '@/components/brand/OmniGroupLogo';
import { marketingNavForPath } from '@/lib/marketing-nav';

function linkActive(pathname: string, href: string, index: number, links: { href: string }[]) {
  const match = pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
  if (!match) return false;
  return links.findIndex((item) => item.href === href) === index;
}

export function Navbar() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname() ?? '/';
  const nav = marketingNavForPath(pathname);
  const links = nav.links;
  const primary = nav.getStarted ?? nav.register;
  const showRegister = Boolean(nav.getStarted);

  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-[#070b10]/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 lg:gap-6">
        <OmniGroupLogo href={nav.logoHref} size="sm" />
        <nav className="hidden min-w-0 flex-1 items-center justify-center gap-0.5 lg:flex" aria-label="Primary">
          {links.map((item, index) => {
            const active = linkActive(pathname, item.href, index, links);
            return (
              <Link
                key={item.label}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`whitespace-nowrap rounded-md px-2.5 py-2 text-sm transition ${
                  active ? 'text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto hidden items-center gap-3 lg:flex">
          <Link href={nav.portal.href} className="whitespace-nowrap text-sm text-slate-400 transition hover:text-white">
            {nav.portal.label}
          </Link>
          {showRegister ? (
            <Link
              href={nav.register.href}
              className="whitespace-nowrap text-sm text-slate-500 transition hover:text-slate-200"
            >
              {nav.register.label}
            </Link>
          ) : null}
          <Link href={primary.href} className="btn-primary whitespace-nowrap px-4 py-2 text-sm">
            {primary.label}
          </Link>
        </div>
        <button
          type="button"
          className="ml-auto rounded-lg p-2 text-white lg:hidden"
          aria-label={nav.menuLabel}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <X /> : <Menu />}
        </button>
      </div>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden border-t border-white/10 lg:hidden"
          >
            <motion.div variants={staggerContainer} initial="hidden" animate="visible" className="px-4 py-4">
              {links.map((item) => (
                <motion.div key={item.label} variants={fadeUp}>
                  <Link
                    href={item.href}
                    className="block py-2.5 text-slate-200"
                    onClick={() => setOpen(false)}
                  >
                    {item.label}
                  </Link>
                </motion.div>
              ))}
              <motion.div variants={fadeUp} className="mt-3 grid gap-2" whileTap={tapScale}>
                <Link href={nav.portal.href} className="btn-ghost block text-center" onClick={() => setOpen(false)}>
                  {nav.portal.label}
                </Link>
                {showRegister ? (
                  <Link href={nav.register.href} className="btn-glass block text-center" onClick={() => setOpen(false)}>
                    {nav.register.label}
                  </Link>
                ) : null}
                <Link href={primary.href} className="btn-primary block text-center" onClick={() => setOpen(false)}>
                  {primary.label}
                </Link>
              </motion.div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
