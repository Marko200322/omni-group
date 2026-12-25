import {
  buildGuidedReviewCard,
  detectActivatePackagesIntent,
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

  it('builds a multi-industry review card with server list prices', () => {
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
      userMessage: 'activate packages for automotive and construction',
    });
    expect(card).not.toBeNull();
    expect(card!.lines.length).toBeGreaterThanOrEqual(2);
    expect(card!.totalChargeEur).toBeGreaterThan(0);
    expect(card!.lines.every((l) => l.notIncluded.length >= 0)).toBe(true);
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
    });
    expect(confirmed.overrideReply).toMatch(/bank transfer|IBAN|invoice/i);
    expect(confirmed.overrideReply).not.toMatch(/card was charged/i);
  });
});