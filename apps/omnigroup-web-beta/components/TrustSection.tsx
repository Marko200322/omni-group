"use client";

import { motion } from "framer-motion";

const PLACEHOLDER_LOGOS: Array<{ name: string; className: string }> = [
  { name: "Microsoft", className: "text-xl font-semibold tracking-tight" },
  { name: "Google", className: "text-xl font-medium" },
  { name: "Meta", className: "text-2xl font-bold italic" },
  { name: "amazon", className: "text-xl font-normal lowercase" },
  { name: "ORACLE", className: "text-lg font-bold tracking-[0.18em]" },
  { name: "IBM", className: "text-2xl font-extrabold tracking-wide" },
];

export function TrustSection() {
  return (
    <section
      className="relative z-10 px-6 py-12 sm:px-10 sm:py-14"
      aria-labelledby="trust-heading"
    >
      <motion.h2
        initial={{ opacity: 0 }}
        whileInView={{ opacity: 1 }}
        viewport={{ once: true }}
        id="trust-heading"
        className="mb-8 text-center text-[11px] font-semibold tracking-[0.28em] text-cyan-300 uppercase"
      >
        Trusted by Global Leaders
      </motion.h2>
      <p className="sr-only">
        Placeholder only: Omni Group Tech has no clients or partnerships with
        Microsoft, Google, Meta, Amazon, Oracle, or IBM.
      </p>
      <ul className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-10 gap-y-4 sm:gap-x-14">
        {PLACEHOLDER_LOGOS.map((logo) => (
          <li key={logo.name}>
            <span
              className={`trust-logo font-display ${logo.className}`}
              title="Placeholder — not an endorsement"
            >
              {logo.name}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-5 text-center text-[10px] tracking-[0.22em] text-slate-500 uppercase">
        placeholder — not affiliated partners
      </p>
    </section>
  );
}