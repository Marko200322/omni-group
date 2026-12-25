export function BetaBanner() {
  return (
    <div
      className="border-b border-amber-500/30 bg-amber-950/50 px-4 py-2 text-center text-xs text-amber-100 sm:text-sm"
      role="status"
    >
      <strong className="font-semibold">BETA DESIGN PREVIEW</strong>
      <span className="mx-2 hidden sm:inline">·</span>
      <span className="block sm:inline">
        Isolated from production — links and CTAs are non-functional mockups.
      </span>
    </div>
  );
}