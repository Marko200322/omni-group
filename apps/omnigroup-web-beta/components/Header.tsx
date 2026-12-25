"use client";

import { motion } from "framer-motion";
import { ArrowRight, Bell, ChevronDown, Search } from "lucide-react";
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
      width="32"
      height="32"
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden
      className="shrink-0 drop-shadow-[0_0_14px_rgba(46,231,255,0.9)]"
    >
      <path
        d="M18 3L33 30H3L18 3Z"
        stroke="#2ee7ff"
        strokeWidth="1.4"
        fill="rgba(46,231,255,0.12)"
      />
      <path
        d="M18 9v15M12 19.5h12"
        stroke="#7df9ff"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Header() {
  return (
    <header className="absolute top-0 right-0 left-0 z-50">
      <motion.div
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, ease: "easeOut" }}
        className="mx-auto grid max-w-[1440px] grid-cols-[1fr_auto_1fr] items-center gap-4 px-6 py-5 lg:px-10"
      >
        <Link
          href="#"
          className="flex items-center gap-2.5 text-[15px] font-semibold tracking-[0.06em] text-white"
          aria-label="OMNI GROUP TECH home"
        >
          <LogoMark />
          <span className="font-display">OMNI GROUP TECH</span>
        </Link>

        <nav
          className="hidden items-center justify-center gap-7 lg:flex"
          aria-label="Primary (preview)"
        >
          {NAV.map((item) => (
            <button
              key={item}
              type="button"
              className="flex items-center gap-1 text-[13px] font-normal tracking-wide text-slate-300/95 transition hover:text-cyan-200"
            >
              {item}
              <ChevronDown className="h-3.5 w-3.5 opacity-50" aria-hidden />
            </button>
          ))}
        </nav>

        <div className="flex items-center justify-end gap-1.5 sm:gap-2">
          <button
            type="button"
            className="rounded-full p-2 text-slate-300 transition hover:text-white"
            aria-label="Search (preview)"
          >
            <Search className="h-[18px] w-[18px] stroke-[1.75]" />
          </button>
          <button
            type="button"
            className="hidden rounded-full p-2 text-slate-300 transition hover:text-white sm:block"
            aria-label="Notifications (preview)"
          >
            <Bell className="h-[18px] w-[18px] stroke-[1.75]" />
          </button>
          <button
            type="button"
            className="btn-primary font-display ml-1 flex items-center gap-1.5 rounded-full px-5 py-2.5 text-[13px] font-semibold text-slate-950"
          >
            Get Started
            <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </motion.div>
    </header>
  );
}