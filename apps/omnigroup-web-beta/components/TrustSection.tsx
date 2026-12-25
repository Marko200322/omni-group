const PLACEHOLDER_LOGOS = [
  "Microsoft",
  "Google",
  "Meta",
  "amazon",
  "ORACLE",
  "IBM",
] as const;

export function TrustSection() {
  return (
    <section className="px-4 py-10 sm:px-6 lg:px-8" aria-labelledby="trust-heading">
      <h2
        id="trust-heading"
        className="mb-2 text-center text-xs font-medium tracking-[0.2em] text-cyan-400 uppercase"
      >
        Trusted by Global Leaders
      </h2>
      <p className="mx-auto mb-8 max-w-lg text-center text-xs text-amber-200/90">
        Placeholder visuals only — Omni Group Tech has no clients or partnerships
        with these companies yet. Do not use this row in production without
        real logos and consent.
      </p>
      <ul className="mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-8 sm:gap-12">
        {PLACEHOLDER_LOGOS.map((name) => (
          <li key={name}>
            <span
              className="text-lg font-semibold tracking-tight text-slate-500 sm:text-xl"
              title="Placeholder — not an endorsement"
            >
              {name}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-center text-[10px] tracking-wide text-slate-600 uppercase">
        placeholder
      </p>
    </section>
  );
}