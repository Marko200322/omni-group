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
