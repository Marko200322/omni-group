import { DeliverableFulfillmentRepository } from '../../modules/billing/repository/deliverable-fulfillment.repository';
import * as db from '../../database/connection';

jest.mock('../../database/connection');

const mockQuery = db.query as jest.MockedFunction<typeof db.query>;

describe('DeliverableFulfillmentRepository.listCompletedRetainers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockResolvedValue({ rows: [], rowCount: 0 } as never);
  });

  it('matches the base package and its industry SKUs, only released completed jobs', async () => {
    await new DeliverableFulfillmentRepository().listCompletedRetainers('lead-gen-retainer');

    const [sql, params] = mockQuery.mock.calls[0];
    expect(params).toEqual(['lead-gen-retainer']);
    expect(sql).toContain("deliverable_id = $1 OR starts_with(deliverable_id, $1 || '__')");
    expect(sql).toContain("status = 'completed'");
    expect(sql).toContain("review_status = 'approved'");
  });
});

describe('DeliverableFulfillmentRepository.countAdminAlerts', () => {
  beforeEach(() => jest.clearAllMocks());

  it('counts failed, stuck and QA-pending jobs separately', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ failed: '2', stuck: '1', pending_review: '4' }], rowCount: 1 } as never);

    await expect(new DeliverableFulfillmentRepository().countAdminAlerts(15)).resolves.toEqual({
      failed: 2,
      stuck: 1,
      pendingReview: 4,
    });
    const [sql, params] = mockQuery.mock.calls[0];
    expect(params).toEqual([15]);
    expect(sql).toContain("FILTER (WHERE status = 'failed')");
    expect(sql).toContain("status IN ('pending', 'running') AND updated_at < NOW() - make_interval(mins => $1::int)");
    expect(sql).toContain("status = 'completed' AND review_status = 'pending_review'");
  });

  it('returns zeros when the table is empty', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ failed: '0', stuck: '0', pending_review: '0' }], rowCount: 1 } as never);
    await expect(new DeliverableFulfillmentRepository().countAdminAlerts(15)).resolves.toEqual({
      failed: 0,
      stuck: 0,
      pendingReview: 0,
    });
  });
});
