const resetForManualRetry = jest.fn();
const getPaymentIndustryCategory = jest.fn();

jest.mock('../../database/connection');
jest.mock('../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../modules/billing/repository/deliverable-fulfillment.repository', () => {
  const actual = jest.requireActual('../../modules/billing/repository/deliverable-fulfillment.repository');
  return {
    ...actual,
    DeliverableFulfillmentRepository: Object.assign(
      jest.fn().mockImplementation(() => ({ resetForManualRetry, getPaymentIndustryCategory })),
      { readAttemptNumber: actual.DeliverableFulfillmentRepository.readAttemptNumber },
    ),
  };
});

import * as db from '../../database/connection';
import {
  DeliverableFulfillmentService,
  STALE_JOB_MINUTES,
} from '../../modules/billing/service/deliverable-fulfillment.service';

const mockQuery = db.query as jest.MockedFunction<typeof db.query>;

describe('DeliverableFulfillmentService.retryDelivery', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQuery.mockResolvedValue({
      rows: [{ email: 'owner@client.test', name: 'Owner', company: 'Client GmbH' }],
      rowCount: 1,
    } as never);
  });

  it('re-runs a failed job with the payment industry and the client brand', async () => {
    resetForManualRetry.mockResolvedValueOnce({
      id: 'job-1',
      payment_id: 'pay-1',
      user_id: 'user-1',
      purchase_type: 'deliverable',
      deliverable_id: 'audit',
      plan_slug: null,
      status: 'pending',
    });
    getPaymentIndustryCategory.mockResolvedValueOnce('retail');
    const service = new DeliverableFulfillmentService();
    const run = jest.spyOn(service, 'enqueueAndRun').mockResolvedValue(null);

    await expect(service.retryDelivery('pay-1')).resolves.toBe(true);

    expect(resetForManualRetry).toHaveBeenCalledWith('pay-1', STALE_JOB_MINUTES);
    expect(run).toHaveBeenCalledWith({
      paymentId: 'pay-1',
      userId: 'user-1',
      purchaseType: 'deliverable',
      deliverableId: 'audit',
      planSlug: null,
      industryCategory: 'retail',
      clientName: 'Client GmbH',
      clientEmail: 'owner@client.test',
    });
  });

  it('refuses when the job is completed, fresh or missing (nothing reset)', async () => {
    resetForManualRetry.mockResolvedValueOnce(null);
    const service = new DeliverableFulfillmentService();
    const run = jest.spyOn(service, 'enqueueAndRun').mockResolvedValue(null);

    await expect(service.retryDelivery('pay-2')).resolves.toBe(false);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('DeliverableFulfillmentRepository.resetForManualRetry', () => {
  it('only resets failed jobs or pending/running jobs older than the stale window', async () => {
    const { DeliverableFulfillmentRepository } = jest.requireActual(
      '../../modules/billing/repository/deliverable-fulfillment.repository',
    );
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

    await expect(new DeliverableFulfillmentRepository().resetForManualRetry('pay-3', 15)).resolves.toBeNull();

    const [sql, params] = mockQuery.mock.calls[0];
    expect(params).toEqual(['pay-3', 15]);
    expect(sql).toContain("status = 'failed'");
    expect(sql).toContain("status IN ('pending', 'running') AND updated_at < NOW() - make_interval(mins => $2::int)");
    expect(sql).not.toMatch(/status\s*=\s*'completed'/);
  });
});
