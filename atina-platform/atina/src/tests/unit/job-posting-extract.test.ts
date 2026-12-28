import { readFileSync } from 'fs';
import { join } from 'path';
import {
  extractJobPostingsFromHtml,
  isAssetUrl,
  isJobBoardOperator,
  isPlatformSelf,
  registrableDomain,
  resolveHiringCompanies,
} from '../../modules/client-hunter/lib/job-posting-extract';
import { getJobBoardPlatform } from '../../modules/client-hunter/data/job-board-catalog';

const html = readFileSync(join(__dirname, '../fixtures/job-boards/stepstone-de-listing.html'), 'utf8');
const stepstone = getJobBoardPlatform('stepstone_de')!;

describe('job-posting-extract', () => {
  it('reads JobPosting entries nested in an ItemList and ignores non-posting JSON-LD', () => {
    const postings = extractJobPostingsFromHtml(html, stepstone.seedUrl);
    expect(postings.map((p) => p.companyName)).toEqual([
      'Müller Logistik GmbH',
      'StepStone GmbH',
      'Rheinwerk Steuerberatung PartG',
      'Müller Logistik GmbH',
    ]);
    expect(postings[0]).toMatchObject({
      title: 'Sachbearbeiter Datenerfassung (m/w/d)',
      city: 'Frankfurt am Main',
      companyUrl: 'https://www.mueller-logistik.example',
      description: 'Manuelle Erfassung von Lieferscheinen und Rechnungen in SAP.',
    });
    expect(postings[0].sourceUrl).toContain('stepstone.de/stellenangebote');
  });

  it('never returns the job board itself as the hiring company and dedupes companies', () => {
    const resolved = resolveHiringCompanies({ url: stepstone.seedUrl, html }, stepstone);
    expect(resolved.postings.map((p) => p.companyName)).toEqual([
      'Müller Logistik GmbH',
      'Rheinwerk Steuerberatung PartG',
    ]);
    expect(resolved.skipped).toEqual(
      expect.arrayContaining([
        { reason: 'platform_self', companyName: 'StepStone GmbH' },
        { reason: 'duplicate', companyName: 'Müller Logistik GmbH' },
      ]),
    );
  });

  it('accepts gateway-normalized jobPostings and skips entries without a company', () => {
    const xing = getJobBoardPlatform('xing_jobs')!;
    const resolved = resolveHiringCompanies(
      {
        url: xing.seedUrl,
        jobPostings: [
          { title: 'Recruiter', company: 'XING Jobs', url: 'https://www.xing.com/jobs/1' },
          { title: 'Office Manager', company: 'New Work SE', companyUrl: 'https://www.xing.com/' },
          { title: 'Assistenz', url: 'https://www.xing.com/jobs/2' },
          { title: 'Sachbearbeitung', companyName: 'Beispiel Bau GmbH', url: 'https://cdn.xing.com/app.js' },
        ],
      },
      xing,
    );
    expect(resolved.postings).toHaveLength(1);
    expect(resolved.postings[0]).toMatchObject({ companyName: 'Beispiel Bau GmbH', postingUrl: null });
    expect(resolved.skipped.map((s) => s.reason)).toEqual(['no_company', 'platform_self', 'platform_self']);
  });

  it('returns no postings for a board page that only has links (the old behaviour stored the board)', () => {
    const resolved = resolveHiringCompanies(
      { url: stepstone.seedUrl, links: ['https://www.stepstone.de/a', 'https://cdn.x/app.js'] },
      stepstone,
    );
    expect(resolved.postings).toEqual([]);
  });

  it('detects platform self-references by name, brand token and domain', () => {
    const indeed = getJobBoardPlatform('indeed_de')!;
    expect(isPlatformSelf('Indeed Germany', null, indeed)).toBe(true);
    expect(isPlatformSelf('Indeed Deutschland GmbH', null, indeed)).toBe(true);
    expect(isPlatformSelf('Recruiting Team', 'https://de.indeed.com/cmp/x', indeed)).toBe(true);
    expect(isPlatformSelf('', null, indeed)).toBe(true);
    expect(isPlatformSelf('Müller Logistik GmbH', 'https://mueller-logistik.example', indeed)).toBe(false);
  });

  it('does not treat every .co.uk or .com.au employer as the job board itself', () => {
    const reed = getJobBoardPlatform('reed_uk')!;
    const seek = getJobBoardPlatform('seek_au')!;
    expect(registrableDomain('reed.co.uk')).toBe('reed.co.uk');
    expect(registrableDomain('northwind-analytics.co.uk')).toBe('northwind-analytics.co.uk');
    expect(registrableDomain('seek.com.au')).toBe('seek.com.au');
    expect(isPlatformSelf('Northwind Analytics Ltd', 'https://www.northwind-analytics.co.uk', reed)).toBe(false);
    expect(isJobBoardOperator('Northwind Analytics Ltd', 'https://www.northwind-analytics.co.uk')).toBe(false);
    expect(isPlatformSelf('Harbour Logistics Pty', 'https://www.harbour-logistics.com.au', seek)).toBe(false);
    expect(isPlatformSelf('Reed.co.uk', 'https://www.reed.co.uk/company', reed)).toBe(true);
    const resolved = resolveHiringCompanies(
      {
        url: reed.seedUrl,
        jobPostings: [
          {
            title: 'Operations Coordinator',
            companyName: 'Northwind Analytics Ltd',
            companyUrl: 'https://www.northwind-analytics.co.uk',
            postingUrl: 'https://www.reed.co.uk/jobs/northwind-analytics-operations',
            city: 'London',
            description: 'Coordinate client reporting for a London analytics firm.',
          },
        ],
      },
      reed,
    );
    expect(resolved.postings.map((p) => p.companyName)).toEqual(['Northwind Analytics Ltd']);
  });

  it('treats the operator of any catalog board as a non-client, without matching ordinary employers', () => {
    expect(isJobBoardOperator('StepStone GmbH', null)).toBe(true);
    expect(isJobBoardOperator('Indeed Deutschland GmbH', null)).toBe(true);
    expect(isJobBoardOperator('XING SE', null)).toBe(true);
    expect(isJobBoardOperator('Recruiting Team', 'https://www.stepstone.de/karriere')).toBe(true);
    expect(isJobBoardOperator('Next Level Logistik GmbH', null)).toBe(false);
    expect(isJobBoardOperator('Greenhouse Gartenbau GmbH', null)).toBe(false);
    expect(isJobBoardOperator('Reed Elektrotechnik KG', null)).toBe(false);
    expect(isJobBoardOperator('Müller Logistik GmbH', 'https://www.mueller-logistik.example')).toBe(false);
  });

  it('skips a board operator advertising its own vacancy on another board', () => {
    const indeed = getJobBoardPlatform('indeed_de')!;
    const res = resolveHiringCompanies({ html, url: indeed.seedUrl }, indeed);
    expect(res.postings.map((p) => p.companyName)).toEqual(['Müller Logistik GmbH', 'Rheinwerk Steuerberatung PartG']);
    expect(res.skipped).toEqual(
      expect.arrayContaining([{ reason: 'job_board_operator', companyName: 'StepStone GmbH' }]),
    );
  });

  it('flags static asset URLs', () => {
    expect(isAssetUrl('https://cdn.example/chunk.js')).toBe(true);
    expect(isAssetUrl('https://cdn.example/app.css?v=2')).toBe(true);
    expect(isAssetUrl('https://www.stepstone.de/stellenangebote--x--1.html')).toBe(false);
  });
});
