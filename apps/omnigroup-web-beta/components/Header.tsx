"use client";

import { Bell, ChevronDown, Search } from "lucide-react";
import Link from "next/link";

const NAV = [
  "Platform",
  "Marketplace",
  "Solutions",
  "Industries",
  "Support",
] as const;

function LogoMark() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden
      className="shrink-0 drop-shadow-[0_0_12px_rgba(34,211,238,0.8)]"
    >
      <path
        d="M16 2L28 26H4L16 2Z"
        stroke="#22d3ee"
        strokeWidth="1.5"
        fill="rgba(34,211,238,0.15)"
      />
      <path d="M16 10v12M11 18h10" stroke="#67e8f9" strokeWidth="1.2" />
    </svg>
  );
}

export function Header() {
  return (
    <header className="sticky top-0 z-50 border-b border-white/5 bg-bg-deep/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <Link
          href="#"
          className="flex items-center gap-2 text-sm font-semibold tracking-wide text-white sm:text-base"
          aria-label="OMNI GROUP TECH home"
        >
          <LogoMark />
          <span>OMNI GROUP TECH</span>
        </Link>

        <nav
          className="hidden items-center gap-6 lg:flex"
          aria-label="Primary (preview)"
        >
          {NAV.map((item) => (
            <button
              key={item}
              type="button"
              className="flex items-center gap-0.5 text-sm text-slate-300 transition hover:text-cyan-300"
              aria-disabled
            >
              {item}
              <ChevronDown className="h-3.5 w-3.5 opacity-60" aria-hidden />
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            className="rounded-full p-2 text-slate-300 transition hover:bg-white/5 hover:text-white"
            aria-label="Search (preview)"
          >
            <Search className="h-5 w-5" />
          </button>
          <button
            type="button"
            className="hidden rounded-full p-2 text-slate-300 transition hover:bg-white/5 hover:text-white sm:block"
            aria-label="Notifications (preview)"
          >
            <Bell className="h-5 w-5" />
          </button>
          <button
            type="button"
            className="btn-primary rounded-full px-4 py-2 text-sm font-medium text-slate-950 transition sm:px-5"
          >
            Get Started
          </button>
        </div>
      </div>
    </header>
  );
}