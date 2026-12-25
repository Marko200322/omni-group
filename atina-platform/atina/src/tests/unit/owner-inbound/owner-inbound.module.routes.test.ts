import http from 'http';
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import express from 'express';
import 'express-async-errors';
import { OwnerInboundModule } from '../../../modules/owner-inbound/owner-inbound.module';
import { sendError } from '../../../utils/response';
import { AppError } from '../../../utils/errors';
import { OmiOwnerInboundService } from '../../../modules/owner-inbound/service/omi-owner-inbound.service';
import { config } from '../../../config';

jest.mock('../../../api/middleware/rate-limit.middleware', () => {
  const passthrough = (_req: express.Request, _res: express.Response, next: express.NextFunction) =>
    next();
  return { webhookLimiter: passthrough };
});

const handleTelegramMessage = jest.fn();
const handleOwnerEmail = jest.fn();

jest.mock('../../../modules/owner-inbound/service/omi-owner-inbound.service', () => ({
  OmiOwnerInboundService: jest.fn().mockImplementation(() => ({
    handleTelegramMessage,
    handleOwnerEmail,
  })),
}));

const fixtureDir = path.join(__dirname, '../../fixtures/owner-inbound');

describe('OwnerInboundModule HTTP routes', () => {
  let server: http.Server | undefined;
  const saved = {
    enabled: config.ownerInbound.enabled,
    dryRun: config.ownerInbound.dryRun,
    tgSecret: config.ownerInbound.telegramWebhookSecret,
    resendSecret: config.ownerInbound.resendInboundWebhookSecret,
    chatId: config.autonomy.telegram.chatId,
    isProd: config.app.isProd,
  };

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    const m = new OwnerInboundModule();
    await m.initialize();
    app.use('/owner-inbound', m.router);
    app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      if (err instanceof AppError) {
        return sendError(res, err.message, err.statusCode, err.code, err.details);
      }
      return sendError(res, err.message || 'Error', 500);
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
  });

  afterAll(async () => {
    Object.assign(config.ownerInbound, {
      enabled: saved.enabled,
      dryRun: saved.dryRun,
      telegramWebhookSecret: saved.tgSecret,
      resendInboundWebhookSecret: saved.resendSecret,
    });
    config.autonomy.telegram.chatId = saved.chatId;
    (config.app as { isProd: boolean }).isProd = saved.isProd;
    if (!server) return;
    const s = server;
    server = undefined;
    await new Promise<void>((resolve, reject) => {
      s.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    config.ownerInbound.enabled = true;
    config.ownerInbound.telegramWebhookSecret = 'tg_secret_test';
    config.ownerInbound.resendInboundWebhookSecret = 'resend_secret_test';
    config.autonomy.telegram.chatId = '999888777';
    (config.app as { isProd: boolean }).isProd = false;
    handleTelegramMessage.mockResolvedValue({
      replied: true,
      sessionId: 'sess-1',
      replyPreview: 'Admin, evo pregleda paketa.',
      delivery: { ok: true, dryRun: true },
    });
    handleOwnerEmail.mockResolvedValue({
      replied: true,
      sessionId: 'sess-2',
      replyPreview: 'Admin, outreach je i dalje zakljucan dok ne ukljucite slanje.',
      delivery: { ok: true, dryRun: true },
    });
  });

  it('POST /webhooks/telegram rejects wrong secret', async () => {
    const body = JSON.parse(
      fs.readFileSync(path.join(fixtureDir, 'telegram-owner-message.json'), 'utf8'),
    );
    const res = await request(server!)
      .post('/owner-inbound/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', 'wrong')
      .send(body);
    expect(res.status).toBe(401);
    expect(handleTelegramMessage).not.toHaveBeenCalled();
  });

  it('POST /webhooks/telegram forwards owner chat to Omi', async () => {
    const body = JSON.parse(
      fs.readFileSync(path.join(fixtureDir, 'telegram-owner-message.json'), 'utf8'),
    );
    const res = await request(server!)
      .post('/owner-inbound/webhooks/telegram')
      .set('X-Telegram-Bot-Api-Secret-Token', 'tg_secret_test')
      .send(body);
    expect(res.status).toBe(200);
    expect(handleTelegramMessage).toHaveBeenCalledWith('999888777', body.message.text);
    expect(res.body.data.replied).toBe(true);
  });

  it('POST /webhooks/resend-inbound processes allowed sender fixture', async () => {
    config.ownerInbound.allowedSenderEmails = ['owner@omnigrouptech.com'];
    const body = JSON.parse(
      fs.readFileSync(path.join(fixtureDir, 'resend-email-received.json'), 'utf8'),
    );
    const res = await request(server!)
      .post('/owner-inbound/webhooks/resend-inbound')
      .set('X-Resend-Webhook-Secret', 'resend_secret_test')
      .send(body);
    expect(res.status).toBe(200);
    expect(handleOwnerEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'owner@omnigrouptech.com',
        subject: 'Status platforme',
      }),
    );
  });
});