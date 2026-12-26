import { proxyDeliverableCheckout } from '@/lib/deliverable-checkout-bff';

export async function POST(req: Request) {
  return proxyDeliverableCheckout(req, {
    atinaPath: '/api/v1/payments/stripe/deliverable-checkout',
    errorCode: 'stripe_deliverable_checkout_failed',
  });
}
