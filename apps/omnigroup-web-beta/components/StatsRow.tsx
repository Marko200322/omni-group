import { Box, Globe2, Layers, MapPin } from "lucide-react";
import { CATALOG_STATS } from "@/lib/catalog-stats";

const stats = [
  {
    icon: Globe2,
    label: `${CATALOG_STATS.industryCategories} Industries`,
    hint: "From INDUSTRY_CATEGORIES in catalog",
  },
  {
    icon: Box,
    label: `${CATALOG_STATS.sellableSkus.toLocaleString()}+ Packages`,
    hint: "Sellable industry × product SKUs in matrix",
  },
  {
    icon: MapPin,
    label: "Global Coverage",
    hint: "Positioning — not a deployed footprint claim",
  },
  {
    icon: Layers,
    label: `${CATALOG_STATS.basePackages} Base Solutions`,
    hint: "Core catalog products (replaces mockup uptime stat)",
  },
] as const;

export function StatsRow() {
  return (
    <section
      className="border-y border-white/5 bg-slate-950/40 py-6 backdrop-blur-sm"
      aria-label="Catalog highlights"
    >
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-4 sm:px-6 md:grid-cols-4 lg:px-8">
        {stats.map((stat, i) => (
          <div
            key={stat.label}
            className={`relative flex flex-col items-center gap-2 text-center sm:flex-row sm:text-left ${
              i > 0 ? "md:border-l md:border-white/10 md:pl-6" : ""
            }`}
          >
            <stat.icon
              className="h-8 w-8 shrink-0 text-cyan-400 drop-shadow-[0_0_8px_rgba(34,211,238,0.5)]"
              aria-hidden
            />
            <div>
              <p className="text-sm font-semibold text-white sm:text-base">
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