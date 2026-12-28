import { listJobBoardPlatforms } from '../../modules/client-hunter/data/job-board-catalog';
import {
  effectiveHuntExcludeKinds,
  isPlatformAllowedForAutomatedHunt,
  rankPublicJobPostingsForHunt,
} from '../../modules/client-hunter/lib/hunt-platform-filter';

describe('hunt-platform-filter', () => {
  it('excludes aggregators by default (LinkedIn/Indeed opt-in off)', () => {
    const kinds = effectiveHuntExcludeKinds(['government'], false);
    expect(kinds).toContain('aggregator');
    expect(kinds).toContain('government');
    const commercial = listJobBoardPlatforms({ excludeKinds: kinds, limit: 50 });
    expect(commercial.some((p) => p.slug === 'linkedin_jobs')).toBe(false);
    expect(commercial.some((p) => p.slug === 'indeed_de')).toBe(false);
    expect(commercial.some((p) => p.slug === 'stepstone_de')).toBe(true);
  });

  it('allows aggregators when HUNT_SCRAPE_AGGREGATORS_ENABLED', () => {
    const kinds = effectiveHuntExcludeKinds(['government'], true);
    expect(kinds).not.toContain('aggregator');
    expect(isPlatformAllowedForAutomatedHunt({ kind: 'aggregator', slug: 'indeed_de' }, true, ['government'])).toBe(
      true,
    );
  });

  it('blocks explicit aggregator slug when opt-in is off', () => {
    expect(
      isPlatformAllowedForAutomatedHunt({ kind: 'aggregator', slug: 'linkedin_jobs' }, false, ['government']),
    ).toBe(false);
  });

  it('ranks richer postings first when hot rank is enabled', () => {
    const platform = listJobBoardPlatforms({ slugs: ['stepstone_de'] })[0];
    const thin = {
      companyName: 'A GmbH',
      roleTitle: 'Clerk',
      jobPostingExcerpt: 'short',
    };
    const rich = {
      companyName: 'B GmbH',
      roleTitle: 'Director Ops',
      city: 'Berlin',
      jobPostingExcerpt: 'x'.repeat(200),
      salaryGrossMonthlyEur: 4200,
      hasEmail: true,
    };
    const ordered = rankPublicJobPostingsForHunt([thin, rich], platform, {
      hotRankEnabled: true,
      huntIntensity: 70,
      maxPerPlatform: 2,
    });
    expect(ordered[0]).toBe(rich);
  });

  it('preserves source order when hot rank is disabled', () => {
    const platform = listJobBoardPlatforms({ slugs: ['stepstone_de'] })[0];
    const a = { companyName: 'First Co', roleTitle: 'A' };
    const b = { companyName: 'Second Co', roleTitle: 'B', jobPostingExcerpt: 'x'.repeat(200) };
    const ordered = rankPublicJobPostingsForHunt([a, b], platform, { hotRankEnabled: false });
    expect(ordered).toEqual([a, b]);
  });
});