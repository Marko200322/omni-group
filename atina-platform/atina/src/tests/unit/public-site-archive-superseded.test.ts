import * as db from '../../database/connection';
import { PublicSiteRepository } from '../../modules/public-site/repository/public-site.repository';

jest.mock('../../database/connection');

const mockQuery = db.query as jest.MockedFunction<typeof db.query>;

describe('PublicSiteRepository.archiveSupersededPaymentSites', () => {
  beforeEach(() => jest.clearAllMocks());

  it('archives only published sites of the same payment created before the new run', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ slug: 'acme-pay1-old' }], rowCount: 1 } as never);
    const before = new Date('2026-12-26T10:00:00Z');

    await expect(new PublicSiteRepository().archiveSupersededPaymentSites('pay-1', before)).resolves.toEqual([
      'acme-pay1-old',
    ]);

    const [sql, params] = mockQuery.mock.calls[0];
    expect(params).toEqual(['pay-1', before]);
    expect(sql).toContain("SET status = 'archived', published_at = NULL");
    expect(sql).toContain("p.metadata->>'paymentId' = $1");
    expect(sql).toContain('s.created_at < $2');
    expect(sql).toContain("s.status = 'published'");
  });
});
