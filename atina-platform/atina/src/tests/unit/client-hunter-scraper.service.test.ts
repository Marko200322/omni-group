import { ClientHunterService } from '../../modules/client-hunter/service/client-hunter.service';

// eslint-disable-next-line no-var
var hunterRepo: {
  getOwned: jest.Mock;
  createRun: jest.Mock;
  updateAfterRun: jest.Mock;
};

const mockScraper = {
  isConfigured: jest.fn().mockReturnValue(true),
  scrape: jest.fn().mockResolvedValue({ links: ['a', 'b', 'c', 'd', 'e'] }),
};

const mockLeadDb = {
  isEnrichmentActive: jest.fn().mockReturnValue(false),
  enrichFromHuntContext: jest.fn().mockResolvedValue([]),
  getStatus: jest.fn().mockReturnValue({ phase: 'F0', enabled: false }),
};

jest.mock('../../integrations', () => ({
  getScraperClient: () => mockScraper,
  getLeadDatabaseService: () => mockLeadDb,
}));

const mockRecordFromHunt = jest.fn().mockResolvedValue(null);
jest.mock('../../modules/client-hunter/service/hot-clients.service', () => ({
  HotClientsService: jest.fn().mockImplementation(() => ({
    list: jest.fn().mockResolvedValue([]),
    stats: jest.fn().mockResolvedValue({}),
    recordFromHunt: (...args: unknown[]) => mockRecordFromHunt(...args),
  })),
}));

jest.mock('../../utils/ecosystem-idempotency', () => ({
  normalizeEcosystemIdempotencyKey: (raw?: string | null) => (typeof raw === 'string' ? raw.trim() : ''),
  withEcosystemIdempotencyLock: async (_a: string, _b: string, work: () => Promise<unknown>) => work(),
  findRecentEcosystemRunByIdempotencyKey: jest.fn().mockResolvedValue({ rows: [] }),
  ECOSYSTEM_IDEMPOTENCY_RUN_LOOKBACK_SQL: "NOW() - INTERVAL '24 hours'",
}));

jest.mock('../../modules/client-hunter/repository/client-hunter.repository', () => {
  hunterRepo = {
    getOwned: jest.fn().mockResolvedValue({ rows: [{ id: 'h1' }] }),
    createRun: jest.fn().mockResolvedValue({ rows: [{ id: 'run-1' }] }),
    updateAfterRun: jest.fn().mockResolvedValue({ rowCount: 1 }),
  };
  return {
    ClientHunterRepository: jest.fn().mockImplementation(() => hunterRepo),
  };
});

describe('ClientHunterService scraper hunt', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockScraper.scrape.mockResolvedValue({ links: ['a', 'b', 'c', 'd', 'e'] });
  });

  it('aggregates scrape hits on hunt mode', async () => {
    const service = new ClientHunterService();
    await service.run('h1', 'u1', { mode: 'hunt', intensity: 50 });
    const payload = hunterRepo.createRun.mock.calls[0][2] as {
      platforms_scraped: string[];
      leadsDiscovered: number;
    };
    expect(payload.platforms_scraped.length).toBeGreaterThan(0);
    expect(payload.leadsDiscovered).toBeGreaterThan(5);
    expect(mockScraper.scrape).toHaveBeenCalled();
  });

  it('never records the job board as a hot client when no hiring company is on the page', async () => {
    await new ClientHunterService().run('h1', 'u1', {
      mode: 'hunt',
      intensity: 50,
      platforms: ['stepstone_de'],
    });
    expect(mockRecordFromHunt).not.toHaveBeenCalled();
    const payload = hunterRepo.createRun.mock.calls[0][2] as {
      hot_clients_skipped: string[];
      hiring_companies_found: number;
    };
    expect(payload.hot_clients_skipped).toEqual(['stepstone_de:no_hiring_company']);
    expect(payload.hiring_companies_found).toBe(0);
  });

  it('records the hiring company with its source URL, not the board', async () => {
    mockScraper.scrape.mockResolvedValue({
      url: 'https://www.stepstone.de/jobs',
      links: ['https://cdn.stepstone.de/app.js', 'https://www.stepstone.de/stellenangebote--1.html'],
      jobPostings: [
        { title: 'Account Manager', company: 'StepStone GmbH', url: 'https://www.stepstone.de/stellenangebote--2.html' },
        {
          title: 'Sachbearbeiter Datenerfassung',
          company: 'Müller Logistik GmbH',
          city: 'Frankfurt am Main',
          url: 'https://www.stepstone.de/stellenangebote--1.html',
        },
      ],
    });
    mockRecordFromHunt.mockResolvedValue({ id: 'hot-1' });

    await new ClientHunterService().run('h1', 'u1', {
      mode: 'hunt',
      intensity: 50,
      platforms: ['stepstone_de'],
    });

    expect(mockRecordFromHunt).toHaveBeenCalledTimes(1);
    expect(mockRecordFromHunt.mock.calls[0][0]).toMatchObject({
      platformSlug: 'stepstone_de',
      companyName: 'Müller Logistik GmbH',
      city: 'Frankfurt am Main',
      jobUrl: 'https://www.stepstone.de/stellenangebote--1.html',
      metadata: expect.objectContaining({
        source_url: 'https://www.stepstone.de/stellenangebote--1.html',
        source_type: 'public_job_posting',
      }),
    });
    const payload = hunterRepo.createRun.mock.calls[0][2] as { sample_links: string[]; hiring_companies_found: number };
    expect(payload.sample_links).toEqual(['https://www.stepstone.de/stellenangebote--1.html']);
    expect(payload.hiring_companies_found).toBe(1);
  });

  it('counts postings already stored as deduplicated, not as new hiring companies', async () => {
    mockScraper.scrape.mockResolvedValueOnce({
      jobPostings: [{ title: 'Buchhalter (m/w/d)', companyName: 'Rheinwerk Steuerberatung PartG', url: 'https://www.stepstone.de/stellenangebote--2.html' }],
    });
    mockRecordFromHunt.mockResolvedValue({ id: 'hot-1', deduplicated: true });

    await new ClientHunterService().run('h1', 'u1', { mode: 'hunt', intensity: 50, platforms: ['stepstone_de'] });

    const payload = hunterRepo.createRun.mock.calls[0][2] as { hiring_companies_found: number; hot_clients_deduplicated: number };
    expect(payload.hiring_companies_found).toBe(0);
    expect(payload.hot_clients_deduplicated).toBe(1);
  });
});
