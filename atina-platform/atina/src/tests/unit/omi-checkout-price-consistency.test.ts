import { getPackageAnchorEur } from '../../modules/billing/lib/package-delivery-spec';
import {
  buildOmiCommerceFacts,
  loadOmiCommerceFacts,
  quoteOmiPackage,
  resetOmiCommerceFactsCache,
  formatOmiCommerceFactsBlock,
  type OmiCommerceFacts,
  type OmiPaymentMethodsSnapshot,
} from '../../modules/omi/omi-commerce-facts';

jest.mock('../../integrations', () => ({
  getAiClient: () => ({ isConfigured: () => false }),
  getFinanceClient: () => ({ isConfigured: () => false }),
  getKriptomanClient: () => ({ isConfigured: () => false }),
}));

const BANK_ONLY: OmiPaymentMethodsSnapshot = {
  mode: 'manual',
  stripeLivemode: false,
  methods: [{ id: 'manual', label: 'Bank transfer', available: true }],
};

function facts(redeemed: number | null = 0, payments: OmiPaymentMethodsSnapshot | null = BANK_ONLY): OmiCommerceFacts {
  return buildOmiCommerceFacts({ introRedeemed: redeemed, payments, env: {}, reverseChargeEnabled: true });
}

describe('Omi chat price equals checkout price', () => {
  const ids = ['setup-quick', 'audit', 'landing', 'website-business', 'seo-audit', 'vertical-package', 'landing__healthcare'];

  async function checkoutService(redeemed: number) {
    let service: { resolveDeliverableCheckoutPrice(list: number): Promise<{ chargeEur: number; listPriceEur: number }> } | null =
      null;
    jest.isolateModules(() => {
      jest.doMock('../../database/connection', () => ({
        query: jest.fn(async () => ({ rows: [{ n: String(redeemed) }] })),
        transaction: jest.fn(),
      }));
      jest.doMock('../../modules/billing/service/deliverable-fulfillment.service', () => ({
        DeliverableFulfillmentService: jest.fn().mockImplementation(() => ({ dispatchAfterPaymentConfirm: jest.fn() })),
      }));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { PaymentsService } = require('../../modules/payments/service/payments.service');
      service = new PaymentsService();
    });
    return service!;
  }

  it.each([0, 12, 49, 50])('matches resolveDeliverableCheckoutPrice with %s intro slots redeemed', async (redeemed) => {
    const service = await checkoutService(redeemed);
    const commerce = facts(redeemed);
    for (const id of ids) {
      const checkout = await service.resolveDeliverableCheckoutPrice(getPackageAnchorEur(id));
      const chat = quoteOmiPackage(id, commerce)!;
      expect({ id, charge: chat.chargeEur, list: chat.listPriceEur }).toEqual({
        id,
        charge: checkout.chargeEur,
        list: checkout.listPriceEur,
      });
    }
  });

  it('loads facts from the payments source and caches them', async () => {
    resetOmiCommerceFactsCache();
    const source = {
      getDeliverableIntroPromoStatus: jest.fn(async () => ({ redeemed: 7 })),
      getPaymentMethods: jest.fn(() => BANK_ONLY),
    };
    const loaded = await loadOmiCommerceFacts(source);
    await loadOmiCommerceFacts(source);
    expect(source.getDeliverableIntroPromoStatus).toHaveBeenCalledTimes(1);
    const service = await checkoutService(7);
    const checkout = await service.resolveDeliverableCheckoutPrice(getPackageAnchorEur('setup-quick'));
    expect(quoteOmiPackage('setup-quick', loaded)).toMatchObject({
      chargeEur: checkout.chargeEur,
      listPriceEur: checkout.listPriceEur,
      introApplied: true,
    });
    expect(formatOmiCommerceFactsBlock(loaded, ['setup-quick'])).toContain(
      `setup-quick: checkout charges €${checkout.chargeEur} one-time now (intro), regular €${checkout.listPriceEur}`,
    );
    expect(formatOmiCommerceFactsBlock(loaded, ['setup-quick'])).toMatch(/Card payment is NOT available yet/);
    resetOmiCommerceFactsCache();
  });

  it('quotes the list price without intro when slots are gone or the count is unknown', () => {
    for (const redeemed of [50, null]) {
      expect(quoteOmiPackage('setup-quick', facts(redeemed))).toMatchObject({ chargeEur: 690, introApplied: false });
    }
  });
});
