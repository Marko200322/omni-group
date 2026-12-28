import {
  buildGuidedReviewCard,
  detectActivatePackagesIntent,
  extractRequestedPackageCount,
  isGuidedCheckoutAffirm,
  runOmiGuidedCheckoutTurn,
} from '../../modules/omi/omi-guided-checkout';
import { recommendOmiProducts } from '../../modules/omi/omi-recommend';
import { PaymentsService } from '../../modules/payments/service/payments.service';

jest.mock('../../modules/payments/service/payments.service');

describe('omi-guided-checkout', () => {
  it('detects activate-packages intent for automotive and construction', () => {
    expect(
      detectActivatePackagesIntent(
        'Please activate the packages for the auto industry and construction',
      ),
    ).toBe(true);
  });

  it('builds ~10 packages across automotive + construction with invoice disclosure', () => {
    expect(extractRequestedPackageCount('start about 10 packages for auto and construction')).toBe(10);
    const rec = recommendOmiProducts({
      message: 'We need websites for automotive and construction — recommend packages',
      priorUserMessages: [
        'automotive shop needs more leads',
        'construction company same problem',
        'what should I buy',
      ],
    });
    const card = buildGuidedReviewCard({
      recommend: rec,
      userMessage: 'please start about 10 packages for automotive industry and construction',
    });
    expect(card).not.toBeNull();
    expect(card!.lines.length).toBeGreaterThanOrEqual(4);
    expect(card!.billingDisclosure?.multiIndustry).toBe(true);
    expect(card!.billingDisclosure?.invoiceCount).toBeGreaterThan(1);
    expect(card!.billingDisclosure?.noBundleDiscount).toBe(true);
    expect(card!.billingDisclosure?.summary).toMatch(/separate invoice/i);
    expect(card!.totalChargeEur).toBe(
      card!.lines.reduce((sum, l) => sum + l.chargeEur, 0),
    );
  });

  it('requires explicit yes before invoice handoff when stripe customer is linked', async () => {
    const reviewCard = {
      lines: [
        {
          deliverableId: 'landing__automotive',
          name: 'Landing page',
          industrySlug: 'automotive',
          listPriceEur: 400,
          chargeEur: 360,
          includes: ['Live page'],
          notIncluded: ['Custom domain'],
        },
      ],
      totalListEur: 400,
      totalChargeEur: 360,
      currency: 'EUR' as const,
      usesComboSku: false,
    };
    const prior = { phase: 'await_confirm' as const, reviewCard };
    const payments = {
      getBuyerPriceCountry: jest.fn().mockResolvedValue(null),
      getDeliverablePriceQuote: jest.fn().mockResolvedValue({ chargeEur: 360 }),
      createDeliverableStripeCheckout: jest.fn(),
      createDeliverableManualCheckout: jest.fn(),
    } as unknown as PaymentsService;

    const vague = await runOmiGuidedCheckoutTurn({
      message: 'maybe',
      recommend: recommendOmiProducts({ message: 'ok' }),
      priorGuided: prior,
      userId: 'user-1',
      stripeCustomerConnected: true,
      payments,
    });
    expect(vague.overrideReply).toMatch(/yes/i);
    expect(payments.createDeliverableStripeCheckout).not.toHaveBeenCalled();

    payments.createDeliverableManualCheckout = jest.fn().mockResolvedValue({
      paymentId: 'pay_1',
      reference: 'REF-1',
      amount: 360,
    });

    const confirmed = await runOmiGuidedCheckoutTurn({
      message: 'yes',
      recommend: recommendOmiProducts({ message: 'yes' }),
      priorGuided: prior,
      userId: 'user-1',
      stripeCustomerConnected: false,
      payments,
      commerce: {
        intro: { enabled: false, maxSlots: 10, discountPct: 0, startIso: '2026-01-01' },
        introRedeemed: 0,
        payments: { mode: 'manual', methods: [{ id: 'manual', label: 'Bank', available: true }] },
        reverseChargeEnabled: false,
      },
    });
    expect(isGuidedCheckoutAffirm('yes')).toBe(true);
    expect(confirmed.meta.phase).toBe('invoice_pending');
    expect(payments.createDeliverableManualCheckout).toHaveBeenCalledWith('user-1', {
      deliverableId: 'landing__automotive',
      industryCategory: 'automotive',
    });
    expect(confirmed.overrideReply).toMatch(/bank transfer|IBAN|invoice/i);
    expect(confirmed.overrideReply).not.toMatch(/card was charged/i);
  });

  it('asks for the industry instead of creating a checkout that has none', async () => {
    const reviewCard = {
      lines: [
        {
          deliverableId: 'setup-quick',
          name: 'Quick setup',
          listPriceEur: 549,
          chargeEur: 549,
          includes: ['Setup'],
          notIncluded: [],
        },
      ],
      totalListEur: 549,
      totalChargeEur: 549,
      currency: 'EUR' as const,
      usesComboSku: false,
    };
    const payments = {
      getBuyerPriceCountry: jest.fn().mockResolvedValue(null),
      getDeliverablePriceQuote: jest.fn().mockResolvedValue({ chargeEur: 549 }),
      createDeliverableStripeCheckout: jest.fn(),
      createDeliverableManualCheckout: jest.fn(),
    } as unknown as PaymentsService;

    const turn = await runOmiGuidedCheckoutTurn({
      message: 'yes',
      recommend: recommendOmiProducts({ message: 'yes' }),
      priorGuided: { phase: 'await_confirm', reviewCard },
      userId: 'user-1',
      stripeCustomerConnected: false,
      payments,
    });

    expect(turn.meta.phase).toBe('idle');
    expect(turn.overrideReply).toMatch(/which industry/i);
    expect(payments.createDeliverableManualCheckout).not.toHaveBeenCalled();
    expect(payments.createDeliverableStripeCheckout).not.toHaveBeenCalled();
  });
});
