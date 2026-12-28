import { proxyDeliverableCheckout } from '@/lib/deliverable-checkout-bff';

export async function POST(req: Request) {
  return proxyDeliverableCheckout(req, {
    atinaPath: '/api/v1/payments/manual/deliverable-checkout',
    errorCode: 'checkout_failed',
    extra: { paymentProvider: 'manual' },
  });
}
