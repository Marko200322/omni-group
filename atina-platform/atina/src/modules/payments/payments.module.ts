import { Router } from 'express';
import { IModule } from '../../core/ModuleRegistry';
import { PaymentsController } from './controller/payments.controller';
import { OrderDocumentsController } from './controller/order-documents.controller';
import { authenticate, requireAdmin, requirePermission } from '../../api/middleware/auth.middleware';
import { authSessionLimiter, paymentsLimiter, webhookLimiter } from '../../api/middleware/rate-limit.middleware';
import { validateBody, validateParams, validateQuery } from '../../api/middleware/validate.middleware';
import { StrictEmptyBodyDto } from '../../api/dto/strict-empty-body.dto';
import { StrictEmptyQueryDto } from '../../api/dto/strict-empty-query.dto';
import { z } from 'zod';
import {
  PaymentHistoryQueryDto,
  accessibilityIntakeShape,
  buyerCheckoutShape,
  localGrowthIntakeShape,
  seoAuditIntakeShape,
} from './dto/payments.dto';

const CheckoutDto = z
  .object({
    planSlug: z.enum(['starter', 'pro', 'enterprise']),
    billingCycle: z.enum(['monthly', 'yearly']).default('monthly'),
    currency: z.enum(['EUR', 'USD']).default('EUR'),
    industryCategory: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[a-z0-9_-]+$/, 'Invalid industry category slug')
      .optional(),
    ...buyerCheckoutShape,
  })
  .strict();

const KriptomanCheckoutDto = CheckoutDto.extend({
  cryptoCurrency: z.string().min(2).max(12).optional(),
}).strict();

const RejectPaymentDto = z.object({ reason: z.string().trim().min(3).max(2000) }).strict();

const DeliverableCheckoutDto = z
  .object({
    deliverableId: z.string().trim().min(2).max(64).regex(/^[a-z0-9_-]+$/),
    industryCategory: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[a-z0-9_-]+$/)
      .optional(),
    paymentProvider: z.enum(['manual', 'kriptoman', 'stripe', 'paypal']).optional(),
    marketIntensity: z.number().min(0).max(100).optional(),
    tamEstimateUsd: z.number().finite().optional(),
    competitionScore: z.number().min(0).max(100).optional(),
    maintenanceTierId: z.enum(['essential', 'professional', 'premium']).optional(),
    ...buyerCheckoutShape,
    comboParts: z
      .array(z.string().trim().min(2).max(64).regex(/^[a-z0-9_-]+$/))
      .min(2)
      .max(5)
      .optional(),
    ...seoAuditIntakeShape,
    ...accessibilityIntakeShape,
    ...localGrowthIntakeShape,
  })
  .strict();

const OrderIdParamsDto = z
  .object({
    orderId: z.string().trim().min(2).max(120).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid order id format'),
  })
  .strict();

const DeliverableIdParamsDto = z
  .object({
    deliverableId: z.string().trim().min(2).max(64).regex(/^[a-z0-9_-]+$/),
  })
  .strict();

/** Custom-combo quotes: `comboParts` is a comma-separated list of 2–5 deliverable ids. */
const DeliverablePriceQueryDto = z
  .object({
    comboParts: z
      .string()
      .trim()
      .max(400)
      .regex(/^[a-z0-9_-]+(,[a-z0-9_-]+){1,4}$/)
      .optional(),
    industryCategory: z.string().trim().min(2).max(64).regex(/^[a-z0-9_-]+$/).optional(),
    buyerCountry: z.string().trim().regex(/^[A-Za-z]{2}$/).optional(),
  })
  .strict();

const PaymentIdParamsDto = z
  .object({
    paymentId: z.string().uuid(),
  })
  .strict();

const StripeSessionIdParamsDto = z
  .object({
    sessionId: z
      .string()
      .trim()
      .regex(/^cs_[a-zA-Z0-9_]+$/, 'Invalid Stripe checkout session id'),
  })
  .strict();

const DocumentIdParamsDto = z.object({ documentId: z.string().uuid() }).strict();

const DocumentPdfQueryDto = z.object({ variant: z.enum(['issued', 'signed', 'audit']).default('issued') }).strict();

const EsignProviderParamsDto = z.object({ provider: z.enum(['yousign']) }).strict();

const PartnerAgreementDto = z
  .object({
    email: z.string().trim().email().max(255),
    partnerCode: z.string().trim().min(2).max(64).regex(/^[A-Za-z0-9_-]+$/),
    partnerIban: z.string().trim().min(15).max(34).regex(/^[A-Z]{2}\d{2}[A-Z0-9 ]+$/).optional(),
    terms: z
      .object({
        commissionPercent: z.number().min(0).max(100),
        laterRetainerPercent: z.number().min(0).max(100),
        payoutDays: z.number().int().min(1).max(90),
        noticeDays: z.number().int().min(1).max(180),
        liabilityCapMonths: z.number().int().min(1).max(24),
        whiteLabel: z.boolean(),
      })
      .partial()
      .strict()
      .optional(),
  })
  .strict();

export class PaymentsModule implements IModule {
  name = 'Payments';
  slug = 'payments';
  version = '1.0.0';
  isCore = true;
  router: Router;
  private controller: PaymentsController;
  private documents: OrderDocumentsController;

  constructor() {
    this.router = Router();
    this.controller = new PaymentsController();
    this.documents = new OrderDocumentsController();
  }

  async initialize(): Promise<void> {
    this.setupRoutes();
  }

  private setupRoutes(): void {
    // Stripe
    this.router.post(
      '/stripe/checkout',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      validateQuery(StrictEmptyQueryDto),
      validateBody(CheckoutDto),
      this.controller.createCheckoutSession
    );
    this.router.post('/stripe/webhook', webhookLimiter, validateQuery(StrictEmptyQueryDto), this.controller.stripeWebhook); // raw body set in CoreEngine
    this.router.post(
      '/stripe/cancel',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.cancelSubscription
    );
    this.router.get(
      '/stripe/portal',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.billingPortal
    );
    this.router.get(
      '/stripe/checkout-session/:sessionId',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.read'),
      authSessionLimiter,
      validateParams(StripeSessionIdParamsDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.getStripeCheckoutSessionStatus,
    );

    // PayPal
    this.router.post(
      '/paypal/order',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      validateQuery(StrictEmptyQueryDto),
      validateBody(CheckoutDto),
      this.controller.createPayPalOrder
    );
    this.router.post(
      '/paypal/capture/:orderId',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      validateParams(OrderIdParamsDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.capturePayPalOrder
    );
    this.router.post(
      '/paypal/deliverable-order',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      validateQuery(StrictEmptyQueryDto),
      validateBody(DeliverableCheckoutDto),
      this.controller.createDeliverablePayPalOrder
    );
    this.router.post('/paypal/webhook', webhookLimiter, validateQuery(StrictEmptyQueryDto), this.controller.paypalWebhook); // raw body set in CoreEngine

    // Wise
    this.router.post(
      '/wise/transfer',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      validateQuery(StrictEmptyQueryDto),
      validateBody(CheckoutDto),
      this.controller.createWiseTransfer
    );
    this.router.post(
      '/wise/confirm/:paymentId',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      requireAdmin,
      validateParams(PaymentIdParamsDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.confirmWisePayment
    );

    // Manual bank transfer (bez firme)
    this.router.get(
      '/methods',
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.getPaymentMethods
    );
    this.router.get(
      '/founding-promo',
      paymentsLimiter,
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.getFoundingPromo
    );
    this.router.get(
      '/deliverable-intro-promo',
      paymentsLimiter,
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.getDeliverableIntroPromo
    );
    this.router.get(
      '/deliverable-price/:deliverableId',
      paymentsLimiter,
      validateParams(DeliverableIdParamsDto),
      validateQuery(DeliverablePriceQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.getDeliverablePrice
    );
    this.router.post(
      '/manual/checkout',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      validateQuery(StrictEmptyQueryDto),
      validateBody(CheckoutDto),
      this.controller.createManualCheckout
    );
    this.router.post(
      '/stripe/deliverable-checkout',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      validateQuery(StrictEmptyQueryDto),
      validateBody(DeliverableCheckoutDto),
      this.controller.createDeliverableStripeCheckout
    );
    this.router.post(
      '/manual/deliverable-checkout',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      validateQuery(StrictEmptyQueryDto),
      validateBody(DeliverableCheckoutDto),
      this.controller.createDeliverableManualCheckout
    );
    this.router.post(
      '/manual/mark-sent/:paymentId',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      validateParams(PaymentIdParamsDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.markManualPaymentSent
    );
    this.router.post(
      '/manual/confirm/:paymentId',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      requireAdmin,
      validateParams(PaymentIdParamsDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.confirmManualPayment
    );
    this.router.post(
      '/reject/:paymentId',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      requireAdmin,
      validateParams(PaymentIdParamsDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(RejectPaymentDto),
      this.controller.rejectPendingPayment
    );

    // Kriptoman (crypto)
    this.router.post(
      '/kriptoman/checkout',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      validateQuery(StrictEmptyQueryDto),
      validateBody(KriptomanCheckoutDto),
      this.controller.createKriptomanCheckout
    );
    this.router.post(
      '/kriptoman/webhook',
      webhookLimiter,
      validateQuery(StrictEmptyQueryDto),
      this.controller.kriptomanWebhook
    );
    this.router.post(
      '/kriptoman/sync/:paymentId',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      validateParams(PaymentIdParamsDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.syncKriptomanPayment
    );
    this.router.post(
      '/kriptoman/confirm/:paymentId',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      requireAdmin,
      validateParams(PaymentIdParamsDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.confirmKriptomanPayment
    );

    // Proforma, order form / services agreement / partner agreement and their acceptance
    this.router.get(
      '/documents',
      authenticate,
      requirePermission('billing.read'),
      authSessionLimiter,
      paymentsLimiter,
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.documents.list
    );
    this.router.get(
      '/documents/:documentId/pdf',
      authenticate,
      requirePermission('billing.read'),
      authSessionLimiter,
      paymentsLimiter,
      validateParams(DocumentIdParamsDto),
      validateQuery(DocumentPdfQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.documents.download
    );
    this.router.post(
      '/documents/:documentId/accept',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      validateParams(DocumentIdParamsDto),
      validateQuery(StrictEmptyQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.documents.accept
    );
    this.router.post(
      '/esign/:provider/webhook',
      webhookLimiter,
      validateParams(EsignProviderParamsDto),
      validateQuery(StrictEmptyQueryDto),
      this.documents.esignWebhook
    ); // raw body set in CoreEngine
    this.router.post(
      '/admin/partner-agreements',
      paymentsLimiter,
      authenticate,
      requirePermission('billing.manage'),
      authSessionLimiter,
      requireAdmin,
      validateQuery(StrictEmptyQueryDto),
      validateBody(PartnerAgreementDto),
      this.documents.issuePartnerAgreement
    );

    // History
    this.router.get(
      '/history',
      authenticate,
      requirePermission('billing.read'),
      authSessionLimiter,
      paymentsLimiter,
      validateQuery(PaymentHistoryQueryDto),
      validateBody(StrictEmptyBodyDto),
      this.controller.getPaymentHistory
    );
  }
}
