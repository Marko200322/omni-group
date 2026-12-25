import { CATALOG_STATS } from "@/lib/catalog-stats";
import { Box, Globe2, MapPin, Sparkles } from "lucide-react";

const stats = [
  {
    icon: Globe2,
    label: `${CATALOG_STATS.industryCategories} Industries`,
    hint: "INDUSTRY_CATEGORIES count",
  },
  {
    icon: Box,
    label: `${CATALOG_STATS.sellableSkus.toLocaleString()}+ Packages`,
    hint: "Sellable matrix SKUs",
  },
  {
    icon: MapPin,
    label: "Global Coverage",
    hint: "Positioning label",
  },
  {
    icon: Sparkles,
    label: `${CATALOG_STATS.basePackages} Base Solutions`,
    hint: "Replaces mockup uptime claim",
  },
] as const;

export function StatsRow() {
  return (
    <section
      className="stats-bar absolute right-0 bottom-0 left-0 z-20"
      aria-label="Catalog highlights"
    >
      <div className="mx-auto grid max-w-[1440px] grid-cols-2 gap-y-5 px-6 py-5 sm:grid-cols-4 sm:gap-0 sm:px-10 sm:py-6">
        {stats.map((stat, i) => (
          <div
            key={stat.label}
            className={`flex items-center justify-center gap-3 sm:justify-start ${
              i > 0 ? "sm:border-l sm:border-cyan-400/15 sm:pl-8" : ""
            }`}
          >
            <stat.icon
              className="stat-icon-glow h-7 w-7 shrink-0 text-cyan-300 sm:h-8 sm:w-8"
              strokeWidth={1.5}
              aria-hidden
            />
            <div>
              <p className="font-display text-[15px] font-semibold tracking-wide text-white sm:text-base">
                {stat.label}
              </p>
              <p className="sr-only">{stat.hint}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}