import type { JobBoardKind, JobBoardPlatform } from '../data/job-board-catalog';
import {
  computeHeatScore,
  type HotClientHeatInput,
} from '../service/hot-clients.service';

/** Kinds skipped from automated hunts unless explicitly opted in via env. */
export const HUNT_RESTRICTED_KINDS_WITHOUT_OPT_IN: readonly JobBoardKind[] = ['aggregator'];

export function effectiveHuntExcludeKinds(
  configuredExcludes: readonly string[],
  scrapeAggregatorsEnabled: boolean,
): JobBoardKind[] {
  const blocked = new Set<string>(configuredExcludes);
  if (!scrapeAggregatorsEnabled) {
    for (const k of HUNT_RESTRICTED_KINDS_WITHOUT_OPT_IN) blocked.add(k);
  }
  return [...blocked].filter((k): k is JobBoardKind =>
    ['job_board', 'freelance', 'government', 'aggregator', 'application_portal'].includes(k),
  );
}

export function isPlatformAllowedForAutomatedHunt(
  platform: Pick<JobBoardPlatform, 'kind' | 'slug'>,
  scrapeAggregatorsEnabled: boolean,
  excludeKinds: readonly string[],
): boolean {
  const effective = effectiveHuntExcludeKinds(excludeKinds, scrapeAggregatorsEnabled);
  return !effective.includes(platform.kind);
}

export type HuntJobPostingHeatInput = Pick<
  HotClientHeatInput,
  | 'companyName'
  | 'roleTitle'
  | 'city'
  | 'jobPostingExcerpt'
  | 'salaryGrossMonthlyEur'
  | 'hasEmail'
  | 'huntIntensity'
>;

/**
 * When hot rank is off, returns postings in source order (optional max slice).
 * When on, sorts by deterministic heat score (public posting signals only).
 */
export function rankPublicJobPostingsForHunt<T extends HuntJobPostingHeatInput>(
  postings: T[],
  platform: JobBoardPlatform | undefined,
  opts: {
    hotRankEnabled: boolean;
    huntIntensity?: number;
    maxPerPlatform?: number;
    baseHeatInput?: Partial<HotClientHeatInput>;
  },
): T[] {
  const max = opts.maxPerPlatform && opts.maxPerPlatform > 0 ? opts.maxPerPlatform : postings.length;
  if (!opts.hotRankEnabled || postings.length <= 1) {
    return postings.slice(0, max);
  }
  const intensity = opts.huntIntensity ?? 0;
  const scored = postings.map((posting, index) => {
    const heatInput: HotClientHeatInput = {
      userId: opts.baseHeatInput?.userId ?? 'hunt-rank',
      platformSlug: opts.baseHeatInput?.platformSlug ?? platform?.slug ?? 'unknown',
      companyName: posting.companyName,
      roleTitle: posting.roleTitle,
      city: posting.city,
      jobPostingExcerpt: posting.jobPostingExcerpt,
      salaryGrossMonthlyEur: posting.salaryGrossMonthlyEur,
      hasEmail: posting.hasEmail,
      huntIntensity: posting.huntIntensity ?? intensity,
    };
    return { posting, index, score: computeHeatScore(heatInput, platform) };
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.slice(0, max).map((s) => s.posting);
}