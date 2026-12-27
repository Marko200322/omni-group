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

export function firstCapture(order: PayPalOrder): PayPalCapture | undefined {
  return order.purchase_units?.[0]?.payments?.captures?.[0];
}

/** Capture id from a refund/reversal resource (`links[rel=up]` → `/v2/payments/captures/{id}`). */
export function captureIdFromRefund(resource: { links?: Array<{ rel: string; href: string }> }): string | null {
  const up = resource.links?.find((l) => l.rel === 'up')?.href ?? '';
  const match = /\/captures\/([A-Za-z0-9-]+)/.exec(up);
  return match ? match[1] : null;
}
