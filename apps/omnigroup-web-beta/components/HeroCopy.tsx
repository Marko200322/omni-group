"use client";

import { CATALOG_STATS } from "@/lib/catalog-stats";
import { motion } from "framer-motion";
import { ArrowRight, Play } from "lucide-react";

export function HeroCopy() {
  const sellableLabel = CATALOG_STATS.sellableSkus.toLocaleString();

  return (
    <motion.div
      initial={{ opacity: 0, x: -28 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.7, ease: "easeOut" }}
      className="relative z-10 flex max-w-[34rem] flex-col justify-center px-6 pt-28 pb-8 lg:px-10 lg:pt-36 lg:pb-16"
    >
      <p className="mb-4 text-[11px] font-semibold tracking-[0.34em] text-cyan-300 uppercase">
        Global AI Business Ecosystem
      </p>
      <h1 className="hero-copy-glow font-display text-[clamp(2.75rem,6vw,4.65rem)] leading-[0.95] font-extrabold tracking-tight text-white">
        <span className="block">OMNI</span>
        <span className="block bg-gradient-to-r from-cyan-200 via-white to-blue-100 bg-clip-text text-transparent">
          GROUP TECH
        </span>
      </h1>
      <p className="mt-5 text-[clamp(1.05rem,2vw,1.35rem)] leading-snug font-medium text-slate-100">
        Powering the Next Generation of Business Intelligence
      </p>
      <p className="mt-4 max-w-md text-[15px] leading-relaxed text-text-muted">
        {sellableLabel}+ Premium Business Solutions.{" "}
        {CATALOG_STATS.industryCategories} Industries. Infinite Possibilities.
      </p>
      <p className="sr-only">
        Catalog verified in repo: {sellableLabel} sellable SKUs from{" "}
        {CATALOG_STATS.basePackages} base packages.
      </p>
      <div className="mt-9 flex flex-col gap-3.5 sm:flex-row sm:items-center">
        <motion.button
          type="button"
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.99 }}
          className="btn-primary font-display inline-flex items-center justify-center gap-2 rounded-full px-7 py-3.5 text-[14px] font-semibold text-slate-950"
        >
          Explore Platform
          <ArrowRight className="h-4 w-4" aria-hidden />
        </motion.button>
        <motion.button
          type="button"
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.99 }}
          className="btn-ghost inline-flex items-center justify-center gap-2.5 rounded-full px-6 py-3 text-[14px] font-medium text-white"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full border border-cyan-400/45 bg-cyan-500/5">
            <Play className="h-3.5 w-3.5 fill-current pl-0.5" aria-hidden />
          </span>
          Watch Video
        </motion.button>
      </div>
    </motion.div>
  );
}