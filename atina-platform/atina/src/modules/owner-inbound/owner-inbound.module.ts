import { Router } from 'express';
import { IModule } from '../../core/ModuleRegistry';
import { webhookLimiter } from '../../api/middleware/rate-limit.middleware';
import { validateBody, validateQuery } from '../../api/middleware/validate.middleware';
import { StrictEmptyBodyDto } from '../../api/dto/strict-empty-body.dto';
import { StrictEmptyQueryDto } from '../../api/dto/strict-empty-query.dto';
import { OwnerInboundController } from './controller/owner-inbound.controller';

export class OwnerInboundModule implements IModule {
  name = 'Owner Inbound (Omi)';
  slug = 'owner-inbound';
  version = '1.0.0';
  isCore = true;
  router: Router;
  private readonly controller = new OwnerInboundController();

  constructor() {
    this.router = Router();
  }

  async initialize(): Promise<void> {
    this.router.get(
      '/status',
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.status,
    );
    this.router.post(
      '/webhooks/telegram',
      webhookLimiter,
      validateQuery(StrictEmptyQueryDto),
      this.controller.telegramWebhook,
    );
    this.router.post(
      '/webhooks/resend-inbound',
      webhookLimiter,
      validateQuery(StrictEmptyQueryDto),
      this.controller.resendInboundWebhook,
    );
  }
}