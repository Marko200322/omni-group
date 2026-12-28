import { config } from '../../config';
import {
  isLegalReviewScrapeTarget,
  isScrapeTargetAllowed,
} from '../../utils/restricted-scrape-targets';
import { countJobBoardPlatforms, listJobBoardPlatforms } from '../../modules/client-hunter/data/job-board-catalog';
import { ScraperClient } from '../../integrations/scraper-client';
import { scrapeWithAxios } from '../../modules/scraper/service/scraper-engine';

const RESTRICTED_SLUGS = ['linkedin_jobs', 'upwork', 'fiverr'];

describe('restricted scrape targets (LinkedIn, Upwork, Fiverr)', () => {
  const original = config.hunt.restrictedPlatformsEnabled;

  afterEach(() => {
    config.hunt.restrictedPlatformsEnabled = original;
  });

  it('is off by default', () => {
    expect(original).toBe(false);
  });

  it('matches the hosts and their subdomains only', () => {
    expect(isLegalReviewScrapeTarget('https://www.linkedin.com/jobs/search/')).toBe(true);
    expect(isLegalReviewScrapeTarget('https://de.linkedin.com/jobs')).toBe(true);
    expect(isLegalReviewScrapeTarget('https://www.upwork.com/nx/search/jobs/')).toBe(true);
    expect(isLegalReviewScrapeTarget('https://fiverr.com/search/gigs')).toBe(true);
    expect(isLegalReviewScrapeTarget('https://notlinkedin.com/')).toBe(false);
    expect(isLegalReviewScrapeTarget('https://www.stepstone.de/jobs')).toBe(false);
    expect(isLegalReviewScrapeTarget('not a url')).toBe(false);
  });

  it('blocks restricted hosts unless the flag is set', () => {
    config.hunt.restrictedPlatformsEnabled = false;
    expect(isScrapeTargetAllowed('https://www.upwork.com/nx/search/jobs/')).toBe(false);
    expect(isScrapeTargetAllowed('https://www.indeed.com/jobs')).toBe(true);
    config.hunt.restrictedPlatformsEnabled = true;
    expect(isScrapeTargetAllowed('https://www.upwork.com/nx/search/jobs/')).toBe(true);
  });

  it('hides restricted boards from the Client Hunter catalog by default', () => {
    config.hunt.restrictedPlatformsEnabled = false;
    const listed = listJobBoardPlatforms({ enabledOnly: true }).map((p) => p.slug);
    for (const slug of RESTRICTED_SLUGS) expect(listed).not.toContain(slug);
    const offTotal = countJobBoardPlatforms().total;

    config.hunt.restrictedPlatformsEnabled = true;
    const listedOn = listJobBoardPlatforms({ enabledOnly: true }).map((p) => p.slug);
    for (const slug of RESTRICTED_SLUGS) expect(listedOn).toContain(slug);
    expect(countJobBoardPlatforms().total).toBe(offTotal + RESTRICTED_SLUGS.length);
  });

  it('scraper client and direct scrape refuse restricted hosts', async () => {
    config.hunt.restrictedPlatformsEnabled = false;
    const client = new ScraperClient({ url: 'https://agg.local', key: 'token' });
    await expect(client.scrape({ url: 'https://www.fiverr.com/search/gigs' })).resolves.toBeNull();
    await expect(scrapeWithAxios('https://www.linkedin.com/jobs/search/')).rejects.toThrow(/legal review/);
  });
});
