'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, ChevronDown, Menu, X } from 'lucide-react';
import { useState } from 'react';
import { fadeUp, staggerContainer, tapScale } from '@/lib/animations';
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
    <header className="sticky top-0 z-50 border-b border-white/[0.04] bg-[#01040a]/45 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 lg:gap-6">
        <Link href={nav.logoHref} className="flex items-center gap-2.5" aria-label="Omni Group Tech — home">
          <svg viewBox="0 0 32 32" className="h-8 w-8 shrink-0" aria-hidden>
            <path d="M16 3.5 28.5 27H3.5L16 3.5Z" fill="none" stroke="#3ec6ff" strokeWidth="1.7" />
            <path d="M16 12.5 22.2 24H9.8L16 12.5Z" fill="#3ec6ff" />
          </svg>
          <span className="font-display text-[11px] font-bold leading-[1.05] tracking-[0.16em] text-[#3ec6ff]">
            OMNI
            <br />
            GROUP TECH
          </span>
        </Link>
        <nav className="hidden min-w-0 flex-1 items-center justify-center gap-1 lg:flex" aria-label="Primary">
          {links.map((item, index) => {
            const active = linkActive(pathname, item.href, index, links);
            const chevron = item.label !== 'Support' && item.label !== 'Kontakt' && item.label !== 'Impressum' && item.label !== 'Datenschutz' && item.label !== 'Start';
            return (
              <Link
                key={item.label}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-2 text-sm transition ${
                  active ? 'text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                {item.label}
                {chevron ? <ChevronDown className="h-3.5 w-3.5 opacity-70" aria-hidden /> : null}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto hidden items-center gap-3 lg:flex">
          <Link
            href={nav.portal.href}
            aria-label={nav.portal.label}
            className="grid h-9 w-9 place-items-center rounded-full text-slate-300 transition hover:bg-white/5 hover:text-white"
          >
            <Bell className="h-4 w-4" />
          </Link>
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
