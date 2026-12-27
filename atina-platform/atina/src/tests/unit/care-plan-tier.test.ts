import { careTierIdFromMetadata, loadPaidCareTierId } from '../../modules/billing/lib/care-plan-tier';
import { runFulfillmentQualityChecklist } from '../../modules/billing/lib/fulfillment-quality-checklist';
import { CARE_PLAN_TIERS, STANDALONE_CARE_TIER_ID, carePlanScope } from '../../modules/billing/lib/package-maintenance-tiers';
import { withCommercialDeliveryProof } from './helpers/commercial-delivery-proof';

const mockQuery = jest.fn();
jest.mock('../../database/connection', () => ({ query: (...args: unknown[]) => mockQuery(...args) }));
jest.mock('../../utils/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

describe('Care delivery tier', () => {
  beforeEach(() => mockQuery.mockReset());

  it('uses the tier the payment pays for, else the standalone tier', () => {
    expect(careTierIdFromMetadata({ maintenanceTierId: 'essential' })).toBe('essential');
    expect(careTierIdFromMetadata({ maintenanceTierId: 'premium' })).toBe('premium');
    expect(careTierIdFromMetadata({ maintenanceTierId: 'gold' })).toBe(STANDALONE_CARE_TIER_ID);
    expect(careTierIdFromMetadata({ maintenanceTierId: 'constructor' })).toBe(STANDALONE_CARE_TIER_ID);
    expect(careTierIdFromMetadata({})).toBe(STANDALONE_CARE_TIER_ID);
    expect(careTierIdFromMetadata(null)).toBe(STANDALONE_CARE_TIER_ID);
  });

  it('reads the tier from the payment, so retries and staff re-runs deliver the same tier', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ metadata: { maintenanceTierId: 'premium' } }] });
    await expect(loadPaidCareTierId('pay-1')).resolves.toBe('premium');
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('FROM payments'), ['pay-1']);

    mockQuery.mockResolvedValueOnce({ rows: [{ metadata: JSON.stringify({ maintenanceTierId: 'essential' }) }] });
    await expect(loadPaidCareTierId('pay-2')).resolves.toBe('essential');

    mockQuery.mockRejectedValueOnce(new Error('db down'));
    await expect(loadPaidCareTierId('pay-3')).resolves.toBe(STANDALONE_CARE_TIER_ID);
  });

  it.each(Object.keys(CARE_PLAN_TIERS) as Array<keyof typeof CARE_PLAN_TIERS>)(
    '%s passes QA when the support queue uses the tier response target',
    (tierId) => {
      const care = carePlanScope(tierId);
      const checklist = runFulfillmentQualityChecklist(
        'support-priority',
        withCommercialDeliveryProof({
          status: 'completed',
          projectId: 'proj-s',
          artifacts: [
            { type: 'pdf', filename: 'support-priority-welcome.pdf', storagePath: '/p' },
            { type: 'sla_onboarding_pack', filename: 'support-priority-sla-onboarding.md', storagePath: '/s' },
            { type: 'support_faq_seed', filename: 'support-faq-seed.md', storagePath: '/f' },
            { type: 'health_check', filename: 'support-priority-health-check.pdf', storagePath: '/hc' },
          ],
          metadata: {
            supportAutomation: { slaHours: care.slaHours, modulesActivated: ['notifications'] },
            carePlan: care,
            modulesActivated: ['notifications', 'support-avatar'],
            kickoffTicketId: 'ticket-1',
          },
        }),
      );
      expect(checklist.items.find((i) => i.id === 'care_plan_scope')?.passed).toBe(true);
      expect(checklist.passed).toBe(true);
    },
  );
});
