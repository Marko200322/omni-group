import { Request, Response } from 'express';
import { PaymentsService, type BuyerBillingInput } from '../service/payments.service';
import { sendSuccess, sendCreated, paginate } from '../../../utils/response';
import { headerFirst } from '../../../utils/http-headers';
import { clientRequestMeta } from '../../../utils/client-request-meta';
import { z } from 'zod';
import {
  AdminRecurringSubscriptionsQueryDto,
  CancelRecurringSubscriptionDto,
  PaymentHistoryQueryDto,
  PayPalSubscriptionIdParamsDto,
  RecurringSubscriptionDto,
  RecurringSubscriptionIdParamsDto,
  accessibilityIntakeShape,
  buyerCheckoutShape,
  localGrowthIntakeShape,
  seoAuditIntakeShape,
} from '../dto/payments.dto';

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
    comboParts: z
      .array(z.string().trim().min(2).max(64).regex(/^[a-z0-9_-]+$/))
      .min(2)
      .max(5)
      .optional(),
    ...buyerCheckoutShape,
    ...seoAuditIntakeShape,
    ...accessibilityIntakeShape,
    ...localGrowthIntakeShape,
  })
  .strict();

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

function buyerFromBody(body: z.infer<typeof CheckoutDto> | z.infer<typeof RecurringSubscriptionDto>, req: Request): BuyerBillingInput {
  return {
    client: clientRequestMeta(req),
    buyerCompany: body.buyerCompany,
    buyerVatId: body.buyerVatId,
    buyerBillingAddress: body.buyerBillingAddress,
    buyerCountry: body.buyerCountry,
    buyerRegion: body.buyerRegion,
    acceptB2bTerms: body.acceptB2bTerms,
  };
}

export class PaymentsController {
  private service: PaymentsService;

  constructor() {
    this.service = new PaymentsService();
  }

  // Stripe
  createCheckoutSession = async (req: Request, res: Response): Promise<void> => {
    const body = CheckoutDto.parse(req.body);
    const result = await this.service.createStripeCheckoutSession(
      req.user!.userId,
      body.planSlug,
      body.billingCycle,
      body.industryCategory,
      buyerFromBody(body, req),
      body.currency,
    );
    sendCreated(res, result, 'Checkout session created');
  };

  stripeWebhook = async (req: Request, res: Response): Promise<void> => {
    const sig = headerFirst(req.headers['stripe-signature']) ?? '';
    await this.service.handleStripeWebhook(req.body as Buffer, sig);
    // Keep legacy top-level "received" field while also returning the standard envelope.
    res.status(200).json({
      success: true,
      message: 'Webhook received',
      data: { received: true },
      received: true,
    });
  };

  cancelSubscription = async (req: Request, res: Response): Promise<void> => {
    await this.service.cancelSubscription(req.user!.userId);
    sendSuccess(res, null, 'Subscription will be canceled at period end');
  };

  billingPortal = async (req: Request, res: Response): Promise<void> => {
    const url = await this.service.createBillingPortalSession(req.user!.userId);
    sendSuccess(res, { url });
  };

  getStripeCheckoutSessionStatus = async (req: Request, res: Response): Promise<void> => {
    const result = await this.service.getStripeCheckoutSessionStatus(
      req.user!.userId,
      req.params.sessionId,
    );
    sendSuccess(res, result, 'Checkout session status');
  };

  // PayPal
  createPayPalOrder = async (req: Request, res: Response): Promise<void> => {
    const body = CheckoutDto.parse(req.body);
    const result = await this.service.createPayPalOrder(
      req.user!.userId,
      body.planSlug,
      body.billingCycle,
      body.industryCategory,
      buyerFromBody(body, req),
      body.currency,
    );
    sendCreated(res, result);
  };

  createDeliverablePayPalOrder = async (req: Request, res: Response): Promise<void> => {
    const body = DeliverableCheckoutDto.parse(req.body);
    const result = await this.service.createDeliverablePayPalOrder(req.user!.userId, { ...body, client: clientRequestMeta(req) });
    sendCreated(res, result, 'PayPal order created');
  };

  capturePayPalOrder = async (req: Request, res: Response): Promise<void> => {
    const result = await this.service.capturePayPalOrder(req.params.orderId, req.user!.userId);
    const message =
      result.status === 'completed'
        ? 'Payment captured successfully'
        : result.status === 'pending'
          ? 'PayPal is reviewing this payment'
          : result.status === 'not_approved'
            ? 'The PayPal payment was not approved'
            : 'The PayPal payment failed';
    sendSuccess(res, result, message);
  };

  paypalWebhook = async (req: Request, res: Response): Promise<void> => {
    const raw = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {}));
    await this.service.handlePayPalWebhook(raw, {
      authAlgo: headerFirst(req.headers['paypal-auth-algo']),
      certUrl: headerFirst(req.headers['paypal-cert-url']),
      transmissionId: headerFirst(req.headers['paypal-transmission-id']),
      transmissionSig: headerFirst(req.headers['paypal-transmission-sig']),
      transmissionTime: headerFirst(req.headers['paypal-transmission-time']),
    });
    res.status(200).json({
      success: true,
      message: 'Webhook received',
      data: { received: true },
      received: true,
    });
  };

  // Wise
  createWiseTransfer = async (req: Request, res: Response): Promise<void> => {
    const body = CheckoutDto.parse(req.body);
    const result = await this.service.createWiseTransfer(
      req.user!.userId,
      body.planSlug,
      body.billingCycle,
      body.industryCategory,
      buyerFromBody(body, req),
      body.currency,
    );
    sendCreated(res, result, 'Transfer instructions generated');
  };

  confirmWisePayment = async (req: Request, res: Response): Promise<void> => {
    await this.service.confirmWisePayment(req.params.paymentId, req.user!.userId);
    sendSuccess(res, null, 'Payment confirmed and subscription activated');
  };

  getPaymentHistory = async (req: Request, res: Response): Promise<void> => {
    const { page, limit } = req.query as unknown as z.infer<typeof PaymentHistoryQueryDto>;
    const { payments, total } = await this.service.getPaymentHistory(req.user!.userId, page, limit);
    paginate(res, payments, total, page, limit);
  };

  getPaymentMethods = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, this.service.getPaymentMethods());
  };

  getFoundingPromo = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.service.getFoundingPromoStatus());
  };

  getDeliverableIntroPromo = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.service.getDeliverableIntroPromoStatus());
  };

  getDeliverablePrice = async (req: Request, res: Response): Promise<void> => {
    const comboPartsRaw = req.query.comboParts;
    const comboParts =
      typeof comboPartsRaw === 'string'
        ? comboPartsRaw.split(',').map((s) => s.trim()).filter(Boolean)
        : Array.isArray(comboPartsRaw)
          ? comboPartsRaw.flatMap((v) => (typeof v === 'string' ? v.split(',') : [])).map((s) => s.trim()).filter(Boolean)
          : undefined;
    const industryCategory =
      typeof req.query.industryCategory === 'string' ? req.query.industryCategory : undefined;
    const buyerCountry = typeof req.query.buyerCountry === 'string' ? req.query.buyerCountry : undefined;
    sendSuccess(
      res,
      await this.service.getDeliverablePriceQuote(req.params.deliverableId, {
        comboParts,
        industryCategory,
        buyerCountry,
      }),
    );
  };

  createManualCheckout = async (req: Request, res: Response): Promise<void> => {
    const body = CheckoutDto.parse(req.body);
    const result = await this.service.createManualCheckout(
      req.user!.userId,
      body.planSlug,
      body.billingCycle,
      body.industryCategory,
      buyerFromBody(body, req),
      body.currency,
    );
    sendCreated(res, result, 'Bank transfer instructions generated');
  };

  createDeliverableManualCheckout = async (req: Request, res: Response): Promise<void> => {
    const body = DeliverableCheckoutDto.parse(req.body);
    const result = await this.service.createDeliverableManualCheckout(req.user!.userId, { ...body, client: clientRequestMeta(req) });
    sendCreated(res, result, 'Deliverable checkout generated');
  };

  createDeliverableStripeCheckout = async (req: Request, res: Response): Promise<void> => {
    const body = DeliverableCheckoutDto.parse(req.body);
    const result = await this.service.createDeliverableStripeCheckout(req.user!.userId, { ...body, client: clientRequestMeta(req) });
    sendCreated(res, result, 'Stripe deliverable checkout session created');
  };

  markManualPaymentSent = async (req: Request, res: Response): Promise<void> => {
    await this.service.markManualPaymentSent(req.params.paymentId, req.user!.userId);
    sendSuccess(res, null, 'Payment marked as sent — awaiting admin confirmation');
  };

  confirmManualPayment = async (req: Request, res: Response): Promise<void> => {
    await this.service.confirmPendingPayment(req.params.paymentId, req.user!.userId, 'manual');
    sendSuccess(res, null, 'Payment confirmed and subscription activated');
  };

  rejectPendingPayment = async (req: Request, res: Response): Promise<void> => {
    const body = z.object({ reason: z.string().trim().min(3).max(2000) }).parse(req.body);
    await this.service.rejectPendingPayment(req.params.paymentId, req.user!.userId, body.reason);
    sendSuccess(res, null, 'Payment rejected');
  };

  createKriptomanCheckout = async (req: Request, res: Response): Promise<void> => {
    const body = KriptomanCheckoutDto.parse(req.body);
    const result = await this.service.createKriptomanCheckout(
      req.user!.userId,
      body.planSlug,
      body.billingCycle,
      body.cryptoCurrency,
      body.industryCategory,
      buyerFromBody(body, req),
      body.currency,
    );
    sendCreated(res, result, 'Kriptoman checkout created');
  };

  kriptomanWebhook = async (req: Request, res: Response): Promise<void> => {
    const sig =
      headerFirst(req.headers['x-kriptoman-signature']) ??
      headerFirst(req.headers['x-signature']) ??
      '';
    const raw = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {}));
    await this.service.handleKriptomanWebhook(raw, sig);
    res.status(200).json({
      success: true,
      message: 'Webhook received',
      data: { received: true },
      received: true,
    });
  };

  syncKriptomanPayment = async (req: Request, res: Response): Promise<void> => {
    const result = await this.service.syncKriptomanPayment(
      req.params.paymentId,
      req.user!.userId
    );
    sendSuccess(res, result);
  };

  confirmKriptomanPayment = async (req: Request, res: Response): Promise<void> => {
    await this.service.confirmPendingPayment(req.params.paymentId, req.user!.userId, 'kriptoman');
    sendSuccess(res, null, 'Kriptoman payment confirmed and subscription activated');
  };

  // PayPal Subscriptions (automatic renewal)
  sweepRecurringLapses = () => this.service.recurring().sweepLapses();

  createPayPalSubscription = async (req: Request, res: Response): Promise<void> => {
    const body = RecurringSubscriptionDto.parse(req.body);
    const result = await this.service.createPayPalSubscription(req.user!.userId, {
      planKey: body.planKey,
      variant: body.variant,
      deliverableId: body.deliverableId,
      interval: body.interval,
      currency: body.currency,
      industryCategory: body.industryCategory,
      sourcePaymentId: body.sourcePaymentId,
      intake: {
        localBusinessName: body.localBusinessName,
        localCity: body.localCity,
        localSiteUrl: body.localSiteUrl,
        localSearchPhrases: body.localSearchPhrases,
      },
      ...buyerFromBody(body, req),
    });
    sendCreated(res, result);
  };

  confirmPayPalSubscription = async (req: Request, res: Response): Promise<void> => {
    const { subscriptionId } = PayPalSubscriptionIdParamsDto.parse(req.params);
    sendSuccess(res, await this.service.recurring().confirmReturn(req.user!.userId, subscriptionId));
  };

  listRecurringSubscriptions = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user!.userId;
    const [subscriptions, startable] = await Promise.all([
      this.service.recurring().listForUser(userId),
      this.service.recurring().listStartableFromPurchases(userId),
    ]);
    sendSuccess(res, { enabled: this.service.recurring().isEnabled(), subscriptions, startable });
  };

  cancelRecurringSubscription = async (req: Request, res: Response): Promise<void> => {
    const { id } = RecurringSubscriptionIdParamsDto.parse(req.params);
    const body = CancelRecurringSubscriptionDto.parse(req.body ?? {});
    const result = await this.service.recurring().cancelForUser(req.user!.userId, id, body.reason);
    sendSuccess(res, result, 'Subscription cancelled; the paid period stays active');
  };

  adminListRecurringSubscriptions = async (req: Request, res: Response): Promise<void> => {
    const q = AdminRecurringSubscriptionsQueryDto.parse(req.query);
    const { rows, total } = await this.service.recurring().adminList(q);
    paginate(res, rows, total, q.page, q.limit);
  };

  adminSyncRecurringSubscription = async (req: Request, res: Response): Promise<void> => {
    const { id } = RecurringSubscriptionIdParamsDto.parse(req.params);
    sendSuccess(res, await this.service.recurring().adminSync(id));
  };

  adminCancelRecurringSubscription = async (req: Request, res: Response): Promise<void> => {
    const { id } = RecurringSubscriptionIdParamsDto.parse(req.params);
    const body = CancelRecurringSubscriptionDto.parse(req.body ?? {});
    sendSuccess(res, await this.service.recurring().cancelByAdmin(id, req.user!.userId, body.reason));
  };

  adminListPayPalPlans = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.service.recurring().listBillingPlans());
  };

  adminSyncPayPalPlans = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.service.recurring().syncCatalogPlans());
  };
}
