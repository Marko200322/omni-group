import { RetainerSchedulerService } from '../../modules/billing/service/retainer-scheduler.service';

const listCompletedRetainers = jest.fn();
const patchResultMetadata = jest.fn();
const persistMonthlyOpsPulse = jest.fn();
const persistSupportHealthCheck = jest.fn();

jest.mock('../../modules/billing/repository/deliverable-fulfillment.repository', () => ({
  DeliverableFulfillmentRepository: jest.fn().mockImplementation(() => ({
    listCompletedRetainers,
    patchResultMetadata,
  })),
}));

jest.mock('../../modules/billing/lib/deliverable-handlers/artifact-helpers', () => ({
  persistMonthlyOpsPulse: (...args: unknown[]) => persistMonthlyOpsPulse(...args),
  persistSupportHealthCheck: (...args: unknown[]) => persistSupportHealthCheck(...args),
}));

describe('RetainerSchedulerService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    listCompletedRetainers.mockResolvedValue([]);
    persistMonthlyOpsPulse.mockResolvedValue([{ filename: 'pulse.pdf' }]);
    persistSupportHealthCheck.mockResolvedValue([{ filename: 'health.pdf' }]);
  });

  it('does not run monthly work for one-time setups (outbound, email, reputation)', async () => {
    listCompletedRetainers.mockResolvedValue([
      { payment_id: 'pay-1', user_id: 'user-1', result: { metadata: {} } },
    ]);
    const svc = new RetainerSchedulerService();
    await svc.tick();
    const queried = listCompletedRetainers.mock.calls.map((c) => c[0]);
    expect(queried).not.toContain('lead-gen-retainer');
    expect(queried).not.toContain('email-marketing');
    expect(queried).not.toContain('reputation-management');
    expect(queried).toEqual(expect.arrayContaining(['support-priority', 'support-dedicated', 'vertical-package']));
  });

  it('skips when last monthly run is recent', async () => {
    listCompletedRetainers.mockImplementation(async (id: string) => {
      if (id !== 'vertical-package') return [];
      return [
        {
          payment_id: 'pay-1',
          user_id: 'user-1',
          result: { metadata: { lastMonthlyOpsPulseAt: new Date().toISOString() } },
        },
      ];
    });
    const svc = new RetainerSchedulerService();
    const out = await svc.tick();
    expect(out.processed).toBe(0);
    expect(persistMonthlyOpsPulse).not.toHaveBeenCalled();
  });

  it('refreshes the monthly pulse for vertical subscriptions when due', async () => {
    listCompletedRetainers.mockImplementation(async (id: string) => {
      if (id !== 'vertical-package') return [];
      return [
        {
          payment_id: 'pay-2',
          user_id: 'user-2',
          result: { metadata: { industryCategory: 'marketing' } },
        },
      ];
    });
    const svc = new RetainerSchedulerService();
    const out = await svc.tick();
    expect(out.processed).toBe(1);
    expect(persistMonthlyOpsPulse).toHaveBeenCalledTimes(1);
    expect(patchResultMetadata).toHaveBeenCalledWith(
      'pay-2',
      expect.objectContaining({ metadata: expect.objectContaining({ industryCategory: 'marketing' }) }),
    );
  });
});
