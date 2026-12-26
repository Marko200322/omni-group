import express from 'express';
import request from 'supertest';
import 'express-async-errors';
import { sendError } from '../../utils/response';
import { AppError } from '../../utils/errors';

let authEnabled = true;
let adminEnabled = true;

const service = {
  listForUser: jest.fn(async () => [{ id: 'd1', kind: 'order_form' }]),
  readPdf: jest.fn(async () => ({ filename: 'ORD-202702-1A2B3C4D.pdf', content: Buffer.from('%PDF-1.7'), contentType: 'application/pdf' })),
  acceptByClick: jest.fn(async () => ({ id: 'd1', status: 'accepted' })),
  handleEsignWebhook: jest.fn(async () => ({ handled: true })),
  issuePartnerAgreement: jest.fn(async () => ({ id: 'p1', number: 'PRT-202702-ABCD1234', esign: false })),
};

jest.mock('../../modules/payments/service/order-documents.service', () => ({ orderDocuments: service }));

jest.mock('../../api/middleware/auth.middleware', () => ({
  authenticate: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    if (!authEnabled) return next(new AppError('Authentication required', 401, 'AUTHENTICATION_ERROR'));
    req.user = { userId: 'user-1', role: 'user', email: 'user@atina.io' };
    return next();
  },
  requireAdmin: (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
    adminEnabled ? next() : next(new AppError('Insufficient permissions', 403, 'AUTHORIZATION_ERROR')),
  requirePermission: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));

jest.mock('../../api/middleware/rate-limit.middleware', () => {
  const pass = (_req: express.Request, _res: express.Response, next: express.NextFunction) => next();
  return { paymentsLimiter: pass, webhookLimiter: pass, authSessionLimiter: pass };
});

const DOC = '550e8400-e29b-41d4-a716-446655440000';

describe('order document routes', () => {
  const buildApp = async () => {
    const { PaymentsModule } = await import('../../modules/payments/payments.module');
    const module = new PaymentsModule();
    await module.initialize();
    const app = express();
    app.use('/payments/esign', express.raw({ type: 'application/json' }));
    app.use(express.json());
    app.use('/payments', module.router);
    app.use((err: Error & { statusCode?: number; code?: string; details?: unknown }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      if (typeof err.statusCode === 'number' && typeof err.code === 'string') {
        return sendError(res, err.message, err.statusCode, err.code, err.details);
      }
      return sendError(res, err.message || 'Error', 500, 'INTERNAL_ERROR');
    });
    return app;
  };

  beforeEach(() => {
    authEnabled = true;
    adminEnabled = true;
    jest.clearAllMocks();
  });

  it.each([
    ['get', '/payments/documents'],
    ['get', `/payments/documents/${DOC}/pdf`],
    ['post', `/payments/documents/${DOC}/accept`],
    ['post', '/payments/admin/partner-agreements'],
  ] as const)('requires authentication for %s %s', async (method, path) => {
    authEnabled = false;
    const res = await request(await buildApp())[method](path);
    expect(res.status).toBe(401);
  });

  it('lists the caller’s documents', async () => {
    const res = await request(await buildApp()).get('/payments/documents');
    expect(res.status).toBe(200);
    expect(res.body.data.documents).toHaveLength(1);
    expect(service.listForUser).toHaveBeenCalledWith('user-1');
  });

  it('streams the PDF variant', async () => {
    const res = await request(await buildApp()).get(`/payments/documents/${DOC}/pdf?variant=signed`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe('attachment; filename="ORD-202702-1A2B3C4D.pdf"');
    expect(service.readPdf).toHaveBeenCalledWith('user-1', DOC, 'signed');
  });

  it('rejects an invalid document id or variant', async () => {
    const app = await buildApp();
    expect((await request(app).get('/payments/documents/not-a-uuid/pdf')).status).toBe(400);
    expect((await request(app).get(`/payments/documents/${DOC}/pdf?variant=raw`)).status).toBe(400);
  });

  it('records click acceptance with IP and user agent', async () => {
    const res = await request(await buildApp())
      .post(`/payments/documents/${DOC}/accept`)
      .set('User-Agent', 'Mozilla/5.0 Route')
      .send({});
    expect(res.status).toBe(200);
    expect(service.acceptByClick).toHaveBeenCalledWith('user-1', DOC, expect.objectContaining({ userAgent: 'Mozilla/5.0 Route' }));
  });

  it('accepts provider webhooks without a session and passes the raw body', async () => {
    authEnabled = false;
    const payload = '{"event_id":"e1","event_name":"signature_request.done"}';
    const res = await request(await buildApp())
      .post('/payments/esign/yousign/webhook')
      .set('Content-Type', 'application/json')
      .set('X-Yousign-Signature-256', 'sha256=abc')
      .send(payload);
    expect(res.status).toBe(200);
    const [provider, raw, headers] = service.handleEsignWebhook.mock.calls[0] as unknown as [string, Buffer, Record<string, string>];
    expect(provider).toBe('yousign');
    expect(Buffer.isBuffer(raw) && raw.toString()).toBe(payload);
    expect(headers['x-yousign-signature-256']).toBe('sha256=abc');
  });

  it('rejects webhooks for unknown providers', async () => {
    const res = await request(await buildApp()).post('/payments/esign/docusign/webhook').send({});
    expect(res.status).toBe(400);
  });

  it('issues partner agreements for admins only, with validated terms', async () => {
    const app = await buildApp();
    const body = { email: 'partner@agency.rs', partnerCode: 'AGENCIJA', terms: { commissionPercent: 25 } };
    adminEnabled = false;
    expect((await request(app).post('/payments/admin/partner-agreements').send(body)).status).toBe(403);
    adminEnabled = true;
    expect((await request(app).post('/payments/admin/partner-agreements').send({ ...body, terms: { commissionPercent: 140 } })).status).toBe(400);
    const res = await request(app).post('/payments/admin/partner-agreements').send(body);
    expect(res.status).toBe(201);
    expect(service.issuePartnerAgreement).toHaveBeenCalledWith(body);
  });
});
