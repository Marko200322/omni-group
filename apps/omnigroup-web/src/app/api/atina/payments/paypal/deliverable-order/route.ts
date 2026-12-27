import { proxyDeliverableCheckout } from '@/lib/deliverable-checkout-bff';

export async function POST(req: Request) {
  return proxyDeliverableCheckout(req, {
    atinaPath: '/api/v1/payments/paypal/deliverable-order',
    errorCode: 'paypal_order_failed',
  });
}
