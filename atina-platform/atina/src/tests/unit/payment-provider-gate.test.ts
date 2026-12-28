import express from 'express';
import request from 'supertest';
import 'express-async-errors';
import { AppError } from '../../utils/errors';
import { sendError } from '../../utils/response';

jest.mock('../../database/connection');

jest.mock('../../api/middleware/auth.middleware', () => ({
  authenticate: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { user?: { userId: string; role: string; email: string } }).user = {
      userId: 'u1',
      role: 'user',
      email: 'u@test.com',
    };
    next();
  },
  requireAdmin: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
  requirePermission: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));

jest.mock('../../api/middleware/rate-limit.middleware', () => {
  const pass = (_req: express.Request, _res: express.Response, next: express.NextFunction) => next();
  return { authSessionLimiter: pass, paymentsLimiter: pass, webhookLimiter: pass };
});

/** Every optional provider has credentials; only the *_ENABLED flags differ between scenarios. */
const PROVIDER_KEYS: Record<string, string> = {
  FINANCE_URL: 'https://finance.example.test',
  FINANCE_KEY: 'sk_test_shared_finance_key',
  STRIPE_SECRET_KEY: 'sk_test_unit',
  STRIPE_WEBHOOK_SECRET: 'whsec_unit',
  WISE_API_KEY: 'wise_unit',
  KRIPTOMAN_URL: 'https://kriptoman.example.test',
  KRIPTOMAN_API_KEY: 'km_unit',
  PAYPAL_CLIENT_ID: 'pp_client',
  PAYPAL_CLIENT_SECRET: 'pp_secret',
  PAYPAL_WEBHOOK_ID: 'pp_webhook',
  MANUAL_PAYMENT_ACCOUNT_NAME: 'Omni Group',
  MANUAL_PAYMENT_IBAN: 'RS35100000000000000000',
};
const FLAGS = ['STRIPE_ENABLED', 'WISE_ENABLED', 'KRIPTOMAN_ENABLED'];

type Gate = typeof import('../../modules/payments/lib/payment-provider-gate');
type Service = typeof import('../../modules/payments/service/payments.service');
type Module = typeof import('../../modules/payments/payments.module');

function load(flags: Record<string, string>): { gate: Gate; service: InstanceType<Service['PaymentsService']>; app: express.Express } {
  for (const key of FLAGS) delete process.env[key];
  Object.assign(process.env, PROVIDER_KEYS, flags);
  let gate!: Gate;
  let service!: InstanceType<Service['PaymentsService']>;
  let app!: express.Express;
  jest.isolateModules(() => {
    gate = require('../../modules/payments/lib/payment-provider-gate') as Gate;
    const { PaymentsService } = require('../../modules/payments/service/payments.service') as Service;
    const { PaymentsModule } = require('../../modules/payments/payments.module') as Module;
    service = new PaymentsService();
    const m = new PaymentsModule();
    void m.initialize();
    app = express();
    app.use(express.json());
    app.use('/payments', m.router);
    // Duck-typed: errors thrown inside isolateModules are instances of that registry's AppError.
    app.use((err: AppError, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      sendError(res, err.message || 'Error', err.statusCode ?? 500, err.code);
    });
  });
  return { gate, service, app };
}

const OPTIONAL_ROUTES: Array<[string, 'get' | 'post', string]> = [
  ['stripe', 'post', '/payments/stripe/checkout'],
  ['stripe', 'post', '/payments/stripe/webhook'],
  ['stripe', 'post', '/payments/stripe/portal'],
  ['stripe', 'post', '/payments/stripe/deliverable-checkout'],
  ['wise', 'post', '/payments/wise/transfer'],
  ['wise', 'post', '/payments/wise/confirm/550e8400-e29b-41d4-a716-446655440000'],
  ['kriptoman', 'post', '/payments/kriptoman/checkout'],
  ['kriptoman', 'post', '/payments/kriptoman/webhook'],
];

describe('optional payment providers (launch: PayPal + IBAN only)', () => {
  const envBefore = { ...process.env };
  afterAll(() => {
    process.env = envBefore;
  });

  describe('default config with every provider key present', () => {
    const ctx = () => load({});

    it('keeps Stripe, Wise and Kriptoman disabled', () => {
      const { gate } = ctx();
      expect(gate.isOptionalProviderEnabled('stripe')).toBe(false);
      expect(gate.isOptionalProviderEnabled('wise')).toBe(false);
      expect(gate.isOptionalProviderEnabled('kriptoman')).toBe(false);
    });

    it('lists only PayPal and bank transfer as checkout methods', async () => {
      const { service, app } = ctx();
      expect(service.getPaymentMethods().methods.map((m) => m.id)).toEqual(['paypal', 'manual']);
      expect(service.getPaymentMethods()).toMatchObject({ stripeLivemode: false });

      const res = await request(app).get('/payments/methods');
      expect(res.status).toBe(200);
      expect(res.body.data.methods.map((m: { id: string }) => m.id)).toEqual(['paypal', 'manual']);
    });

    it.each(OPTIONAL_ROUTES)('%s route %s %s answers 404 like an unknown route', async (_p, method, path) => {
      const res = await request(ctx().app)[method](path).send({});
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND', message: 'Route not found' } });
    });

    it('refuses to build a Stripe client from service code paths', async () => {
      const { service } = ctx();
      await expect(
        service.createShopCheckoutSession({
          orderId: 'o1',
          siteSlug: 'shop',
          siteTitle: 'Shop',
          ownerUserId: 'u1',
          buyerEmail: 'buyer@example.com',
          buyerName: 'Buyer',
          items: [{ name: 'Item', priceEur: 10, quantity: 1 }],
          totalEur: 10,
        })
      ).rejects.toThrow('STRIPE_ENABLED');
    });

    it('still serves the PayPal checkout route', async () => {
      const res = await request(ctx().app).post('/payments/paypal/order').send({});
      expect(res.status).not.toBe(404);
    });
  });

  describe('each provider explicitly enabled', () => {
    const ctx = () => load({ STRIPE_ENABLED: 'true', WISE_ENABLED: 'true', KRIPTOMAN_ENABLED: 'true' });

    it('lists the enabled providers next to PayPal and bank transfer', () => {
      const ids = ctx().service.getPaymentMethods().methods.map((m) => m.id);
      expect(ids).toEqual(['stripe', 'paypal', 'wise', 'kriptoman', 'manual']);
    });

    // Checkout entry points only: they stop at body validation, while webhooks would call the provider.
    const checkoutRoutes = OPTIONAL_ROUTES.filter(([, , path]) => !/webhook|confirm/.test(path));

    it.each(checkoutRoutes)('%s route %s %s is reachable', async (_p, method, path) => {
      const res = await request(ctx().app)[method](path).send({});
      expect(res.body?.error?.message).not.toBe('Route not found');
    });
  });

  it('enables one provider without the others', () => {
    const ids = load({ WISE_ENABLED: 'true' }).service.getPaymentMethods().methods.map((m) => m.id);
    expect(ids).toEqual(['paypal', 'wise', 'manual']);
  });
});
