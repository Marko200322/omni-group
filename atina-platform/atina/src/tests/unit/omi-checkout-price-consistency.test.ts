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
import { buildOmiConsultPacket } from '../../modules/omi/omi-page-context';
import { generateAgentReply } from '../../modules/video-meetings/providers/avatar-ai-chat.provider';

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

async function ask(message: string, commerce: OmiCommerceFacts | null = facts(), prior: string[] = []) {
  const packet = buildOmiConsultPacket(message, {}, prior, prior.length, commerce);
  const reply = await generateAgentReply({
    agentType: 'support',
    systemPersona: '',
    history: prior.map((content) => ({ role: 'user' as const, content })),
    userMessage: message,
    audience: 'public',
    verifiedContext: packet.context,
    allowAi: false,
  });
  return { packet, reply, text: reply.content };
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

  it('loads facts from the same checkout source and quotes them in the reply + AI context', async () => {
    resetOmiCommerceFactsCache();
    const service = await checkoutService(7);
    const loaded = await loadOmiCommerceFacts({
      getDeliverableIntroPromoStatus: async () => ({ redeemed: 7 }),
      getPaymentMethods: () => BANK_ONLY,
    });
    const { text, packet } = await ask('How much does Quick setup cost?', loaded);
    const checkout = await service.resolveDeliverableCheckoutPrice(getPackageAnchorEur('setup-quick'));
    expect(text).toContain(`€${checkout.chargeEur} one-time`);
    expect(text).toContain(`regular price €${checkout.listPriceEur}`);
    expect(text).toMatch(/43 of 50 intro slots are left/);
    expect(packet.context).toContain(`setup-quick: checkout charges €${checkout.chargeEur} one-time now (intro), regular €${checkout.listPriceEur}`);
    expect(packet.context).toMatch(/Card payment is NOT available yet/);
    expect(packet.meta.recommendReasons[0]).toMatchObject({ skuId: 'setup-quick', chargeEur: checkout.chargeEur });
    resetOmiCommerceFactsCache();
  });

  it('quotes the regular price once the intro slots are gone', async () => {
    const { text } = await ask('How much does Quick setup cost?', facts(50));
    expect(text).toMatch(/€690 one-time/);
    expect(text).not.toMatch(/intro/i);
  });

  it('never claims an intro price when the redeemed count is unknown', async () => {
    const { text } = await ask('How much does Quick setup cost?', facts(null));
    expect(text).toMatch(/€690 one-time/);
    expect(text).not.toMatch(/intro/i);
  });
});
