import axios, { AxiosError } from 'axios';
import { config } from '../../../config';

/** Every PayPal call is bounded: a hung PayPal request must not hold a checkout or webhook worker. */
export const PAYPAL_TIMEOUT_MS = 30_000;

const LIVE_API = 'https://api-m.paypal.com';
const SANDBOX_API = 'https://api-m.sandbox.paypal.com';

export type PayPalMode = 'sandbox' | 'live';

export type PayPalMoney = { currency_code: string; value: string };

export type PayPalCapture = {
  id: string;
  status: string;
  amount?: PayPalMoney;
  custom_id?: string;
  invoice_id?: string;
  create_time?: string;
  update_time?: string;
  status_details?: { reason?: string };
  supplementary_data?: { related_ids?: { order_id?: string } };
  links?: Array<{ rel: string; href: string }>;
};

export type PayPalOrder = {
  id: string;
  status: string;
  links?: Array<{ rel: string; href: string }>;
  payer?: { email_address?: string; payer_id?: string };
  purchase_units?: Array<{
    reference_id?: string;
    custom_id?: string;
    invoice_id?: string;
    amount?: PayPalMoney;
    payments?: { captures?: PayPalCapture[] };
  }>;
};

export type CreatePayPalOrderInput = {
  /** Local `payments.id`: PayPal `custom_id`, purchase unit reference and the create request's idempotency key. */
  paymentId: string;
  /** `OMNI-…` reference; PayPal `invoice_id` (unique per PayPal account, so one order cannot be paid twice). */
  reference: string;
  amount: number;
  currency: 'EUR' | 'USD';
  itemName: string;
  description: string;
  brandName: string;
  returnUrl: string;
  cancelUrl: string;
};

export type PayPalIntervalUnit = 'MONTH' | 'YEAR';

export type PayPalProduct = { id: string; name?: string };

export type PayPalBillingPlan = { id: string; product_id?: string; status?: string; name?: string };

export type CreatePayPalPlanInput = {
  productId: string;
  name: string;
  description: string;
  amount: number;
  currency: 'EUR' | 'USD';
  intervalUnit: PayPalIntervalUnit;
  /** Consecutive failed renewals after which PayPal suspends the subscription. */
  paymentFailureThreshold: number;
  /** Same key on every attempt for one price point, so a retried create returns the first plan. */
  requestId: string;
};

export type PayPalSubscription = {
  id: string;
  status: string;
  plan_id?: string;
  custom_id?: string;
  status_update_time?: string;
  start_time?: string;
  create_time?: string;
  subscriber?: { email_address?: string; payer_id?: string };
  billing_info?: {
    outstanding_balance?: PayPalMoney;
    last_payment?: { amount?: PayPalMoney; time?: string };
    next_billing_time?: string;
    failed_payments_count?: number;
    last_failed_payment?: { amount?: PayPalMoney; time?: string; reason_code?: string };
  };
  links?: Array<{ rel: string; href: string }>;
};

export type CreatePayPalSubscriptionInput = {
  planId: string;
  /** Local `recurring_subscriptions.id`: PayPal `custom_id` and the create request's idempotency key. */
  subscriptionId: string;
  brandName: string;
  returnUrl: string;
  cancelUrl: string;
};

/** One row of `GET /v1/billing/subscriptions/{id}/transactions` (the id is the sale id of that renewal). */
export type PayPalSubscriptionTransaction = {
  id: string;
  status: string;
  time?: string;
  amount_with_breakdown?: { gross_amount?: PayPalMoney };
};

export type PayPalWebhookHeaders = {
  authAlgo?: string;
  certUrl?: string;
  transmissionId?: string;
  transmissionSig?: string;
  transmissionTime?: string;
};

export class PayPalApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    /** First `details[].issue` (e.g. `ORDER_ALREADY_CAPTURED`, `INSTRUMENT_DECLINED`) or the top-level `name`. */
    readonly issue: string | null,
    readonly debugId: string | null,
  ) {
    super(message);
    this.name = 'PayPalApiError';
  }
}

export function payPalMode(): PayPalMode {
  return config.paypal.mode === 'live' ? 'live' : 'sandbox';
}

export function payPalApiBase(): string {
  const override = config.paypal.apiBaseUrl?.trim();
  if (override) return override.replace(/\/+$/, '');
  return payPalMode() === 'live' ? LIVE_API : SANDBOX_API;
}

/** Client id + secret + webhook id: without the webhook id payments could not be confirmed when the buyer never returns. */
export function isPayPalConfigured(): boolean {
  return Boolean(
    config.paypal.clientId?.trim() && config.paypal.clientSecret?.trim() && config.paypal.webhookId?.trim(),
  );
}

/** PayPal amount string for EUR/USD (two decimals, no thousands separator). */
export function payPalAmountValue(amount: number): string {
  return (Math.round(amount * 100) / 100).toFixed(2);
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function toPayPalError(err: unknown, action: string): PayPalApiError {
  if (err instanceof PayPalApiError) return err;
  const ax = err as AxiosError<{ name?: string; message?: string; debug_id?: string; details?: Array<{ issue?: string }> }>;
  if (ax?.isAxiosError) {
    const data = ax.response?.data;
    const issue = data?.details?.[0]?.issue ?? data?.name ?? (ax.code === 'ECONNABORTED' ? 'TIMEOUT' : null);
    return new PayPalApiError(
      `PayPal ${action} failed${issue ? ` (${issue})` : ''}`,
      ax.response?.status ?? null,
      issue,
      data?.debug_id ?? null,
    );
  }
  return new PayPalApiError(`PayPal ${action} failed`, null, null, null);
}

export class PayPalClient {
  private token: { value: string; expiresAt: number; key: string } | null = null;

  private credentials(): { clientId: string; clientSecret: string } {
    const clientId = config.paypal.clientId?.trim() ?? '';
    const clientSecret = config.paypal.clientSecret?.trim() ?? '';
    if (!clientId || !clientSecret) {
      throw new PayPalApiError('PayPal is not configured', null, 'NOT_CONFIGURED', null);
    }
    return { clientId, clientSecret };
  }

  async accessToken(): Promise<string> {
    const { clientId, clientSecret } = this.credentials();
    const key = `${payPalApiBase()}|${clientId}`;
    if (this.token && this.token.key === key && this.token.expiresAt > Date.now()) return this.token.value;
    try {
      const res = await axios.post<{ access_token: string; expires_in?: number }>(
        `${payPalApiBase()}/v1/oauth2/token`,
        'grant_type=client_credentials',
        {
          auth: { username: clientId, password: clientSecret },
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          timeout: PAYPAL_TIMEOUT_MS,
        },
      );
      const ttlMs = Math.max(0, (Number(res.data.expires_in) || 0) - 60) * 1000;
      this.token = { value: res.data.access_token, expiresAt: Date.now() + ttlMs, key };
      return res.data.access_token;
    } catch (err) {
      throw toPayPalError(err, 'authentication');
    }
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    action: string,
    opts: { body?: unknown; requestId?: string } = {},
  ): Promise<T> {
    const token = await this.accessToken();
    try {
      const res = await axios.request<T>({
        method,
        url: `${payPalApiBase()}${path}`,
        data: opts.body,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
          ...(opts.requestId ? { 'PayPal-Request-Id': opts.requestId } : {}),
        },
        timeout: PAYPAL_TIMEOUT_MS,
      });
      return res.data;
    } catch (err) {
      throw toPayPalError(err, action);
    }
  }

  createOrder(input: CreatePayPalOrderInput): Promise<PayPalOrder> {
    const value = payPalAmountValue(input.amount);
    const money = { currency_code: input.currency, value };
    return this.request<PayPalOrder>('POST', '/v2/checkout/orders', 'order creation', {
      requestId: `order-${input.paymentId}`,
      body: {
        intent: 'CAPTURE',
        purchase_units: [
          {
            reference_id: input.paymentId,
            custom_id: input.paymentId,
            invoice_id: input.reference,
            description: truncate(input.description, 127),
            amount: { ...money, breakdown: { item_total: money } },
            items: [{ name: truncate(input.itemName, 127), quantity: '1', unit_amount: money, category: 'DIGITAL_GOODS' }],
          },
        ],
        payment_source: {
          paypal: {
            experience_context: {
              brand_name: truncate(input.brandName, 127),
              shipping_preference: 'NO_SHIPPING',
              user_action: 'PAY_NOW',
              return_url: input.returnUrl,
              cancel_url: input.cancelUrl,
            },
          },
        },
      },
    });
  }

  /** Same `PayPal-Request-Id` on every attempt for one payment, so a repeated capture returns the first result. */
  captureOrder(orderId: string, paymentId: string): Promise<PayPalOrder> {
    return this.request<PayPalOrder>('POST', `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, 'capture', {
      requestId: `capture-${paymentId}`,
      body: {},
    });
  }

  getOrder(orderId: string): Promise<PayPalOrder> {
    return this.request<PayPalOrder>('GET', `/v2/checkout/orders/${encodeURIComponent(orderId)}`, 'order lookup');
  }

  /** Catalog product with a caller-chosen id (one per recurring plan key), so a repeated create finds the same one. */
  createProduct(input: { id: string; name: string; description: string }): Promise<PayPalProduct> {
    return this.request<PayPalProduct>('POST', '/v1/catalogs/products', 'product creation', {
      requestId: `product-${input.id}`,
      body: {
        id: input.id,
        name: truncate(input.name, 127),
        description: truncate(input.description, 256),
        type: 'SERVICE',
        category: 'SOFTWARE',
      },
    });
  }

  getProduct(productId: string): Promise<PayPalProduct> {
    return this.request<PayPalProduct>('GET', `/v1/catalogs/products/${encodeURIComponent(productId)}`, 'product lookup');
  }

  /** Fixed-price plan that renews every month or year until cancelled; outstanding amounts are billed on the next cycle. */
  createPlan(input: CreatePayPalPlanInput): Promise<PayPalBillingPlan> {
    return this.request<PayPalBillingPlan>('POST', '/v1/billing/plans', 'plan creation', {
      requestId: input.requestId,
      body: {
        product_id: input.productId,
        name: truncate(input.name, 127),
        description: truncate(input.description, 127),
        status: 'ACTIVE',
        billing_cycles: [
          {
            frequency: { interval_unit: input.intervalUnit, interval_count: 1 },
            tenure_type: 'REGULAR',
            sequence: 1,
            total_cycles: 0,
            pricing_scheme: {
              fixed_price: { currency_code: input.currency, value: payPalAmountValue(input.amount) },
            },
          },
        ],
        payment_preferences: {
          auto_bill_outstanding: true,
          setup_fee_failure_action: 'CANCEL',
          payment_failure_threshold: input.paymentFailureThreshold,
        },
      },
    });
  }

  getPlan(planId: string): Promise<PayPalBillingPlan> {
    return this.request<PayPalBillingPlan>('GET', `/v1/billing/plans/${encodeURIComponent(planId)}`, 'plan lookup');
  }

  createSubscription(input: CreatePayPalSubscriptionInput): Promise<PayPalSubscription> {
    return this.request<PayPalSubscription>('POST', '/v1/billing/subscriptions', 'subscription creation', {
      requestId: `subscription-${input.subscriptionId}`,
      body: {
        plan_id: input.planId,
        custom_id: input.subscriptionId,
        application_context: {
          brand_name: truncate(input.brandName, 127),
          shipping_preference: 'NO_SHIPPING',
          user_action: 'SUBSCRIBE_NOW',
          return_url: input.returnUrl,
          cancel_url: input.cancelUrl,
        },
      },
    });
  }

  getSubscription(subscriptionId: string): Promise<PayPalSubscription> {
    return this.request<PayPalSubscription>(
      'GET',
      `/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`,
      'subscription lookup',
    );
  }

  /** PayPal answers 204; cancelling an already cancelled subscription fails with `SUBSCRIPTION_STATUS_INVALID`. */
  async cancelSubscription(subscriptionId: string, reason: string): Promise<void> {
    await this.request<unknown>(
      'POST',
      `/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
      'subscription cancellation',
      { body: { reason: truncate(reason, 127) } },
    );
  }

  async listSubscriptionTransactions(
    subscriptionId: string,
    startTime: Date,
    endTime: Date,
  ): Promise<PayPalSubscriptionTransaction[]> {
    const qs = new URLSearchParams({ start_time: startTime.toISOString(), end_time: endTime.toISOString() });
    const res = await this.request<{ transactions?: PayPalSubscriptionTransaction[] }>(
      'GET',
      `/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}/transactions?${qs.toString()}`,
      'subscription transactions',
    );
    return res?.transactions ?? [];
  }

  /**
   * PayPal's verify-webhook-signature API. The event goes back byte-for-byte as received: re-serializing it
   * can change number formatting or key order and fail verification.
   */
  async verifyWebhookSignature(headers: PayPalWebhookHeaders, rawBody: string): Promise<boolean> {
    const webhookId = config.paypal.webhookId?.trim();
    if (!webhookId) throw new PayPalApiError('PAYPAL_WEBHOOK_ID is not set', null, 'NOT_CONFIGURED', null);
    const { authAlgo, certUrl, transmissionId, transmissionSig, transmissionTime } = headers;
    if (!authAlgo || !certUrl || !transmissionId || !transmissionSig || !transmissionTime) return false;
    const envelope = JSON.stringify({
      auth_algo: authAlgo,
      cert_url: certUrl,
      transmission_id: transmissionId,
      transmission_sig: transmissionSig,
      transmission_time: transmissionTime,
      webhook_id: webhookId,
      webhook_event: '__EVENT__',
    }).replace('"__EVENT__"', () => rawBody);
    const res = await this.request<{ verification_status?: string }>(
      'POST',
      '/v1/notifications/verify-webhook-signature',
      'webhook verification',
      { body: envelope },
    );
    return res.verification_status === 'SUCCESS';
  }
}

let shared: PayPalClient | null = null;

export function getPayPalClient(): PayPalClient {
  if (!shared) shared = new PayPalClient();
  return shared;
}

/** Approval link (`payer-action` with `payment_source.paypal`, `approve` for older orders). */
export function payPalApproveUrl(order: PayPalOrder): string | undefined {
  return order.links?.find((l) => l.rel === 'payer-action' || l.rel === 'approve')?.href;
}

/** Buyer approval link of a new subscription. */
export function payPalSubscriptionApproveUrl(subscription: PayPalSubscription): string | undefined {
  return subscription.links?.find((l) => l.rel === 'approve')?.href;
}

export function firstCapture(order: PayPalOrder): PayPalCapture | undefined {
  return order.purchase_units?.[0]?.payments?.captures?.[0];
}

/** Capture id from a refund/reversal resource (`links[rel=up]` → `/v2/payments/captures/{id}`). */
export function captureIdFromRefund(resource: { links?: Array<{ rel: string; href: string }> }): string | null {
  const up = resource.links?.find((l) => l.rel === 'up')?.href ?? '';
  const match = /\/captures\/([A-Za-z0-9-]+)/.exec(up);
  return match ? match[1] : null;
}
