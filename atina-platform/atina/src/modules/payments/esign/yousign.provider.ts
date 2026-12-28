import crypto from 'crypto';
import type {
  EsignLevel,
  EsignProvider,
  EsignRequestInput,
  EsignRequestResult,
  EsignWebhookEvent,
} from './esign-provider';

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string | FormData }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

const LEVELS: Record<EsignLevel, string> = {
  simple: 'electronic_signature',
  advanced: 'advanced_electronic_signature',
  qualified: 'qualified_electronic_signature',
};

/**
 * Yousign API v3 (https://developers.yousign.com). Flow: create request → upload the PDF with
 * smart anchors → add signers → activate. Webhooks carry `X-Yousign-Signature-256: sha256=<hex>`,
 * an HMAC-SHA256 of the raw body with the webhook secret.
 */
export class YousignProvider implements EsignProvider {
  readonly id = 'yousign';
  private readonly baseUrl: string;

  constructor(
    private readonly opts: { apiKey: string; webhookSecret: string; baseUrl: string },
    private readonly http: FetchLike = (url, init) => fetch(url, init),
  ) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
  }

  anchorFor(index: number): string {
    return `{{s${index}|signature|170|44}}`;
  }

  async createRequest(input: EsignRequestInput): Promise<EsignRequestResult> {
    const request = (await this.call('POST', '/signature_requests', {
      name: input.name.slice(0, 128),
      delivery_mode: 'email',
      timezone: 'Europe/Belgrade',
      external_id: input.documentId,
    })) as { id: string };

    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(input.pdf)], { type: 'application/pdf' }), input.filename);
    form.append('nature', 'signable_document');
    form.append('parse_anchors', 'true');
    await this.call('POST', `/signature_requests/${request.id}/documents`, form);

    for (const signer of input.signers) {
      // AES/QES authenticate with an SMS code; a signer without a mobile number signs with an email code.
      const signerLevel: EsignLevel = signer.phone ? input.level : 'simple';
      await this.call('POST', `/signature_requests/${request.id}/signers`, {
        info: {
          first_name: signer.firstName,
          last_name: signer.lastName,
          email: signer.email,
          ...(signer.phone ? { phone_number: signer.phone } : {}),
          locale: signer.locale,
        },
        signature_level: LEVELS[signerLevel],
        signature_authentication_mode: signerLevel === 'simple' ? 'otp_email' : 'otp_sms',
      });
    }

    await this.call('POST', `/signature_requests/${request.id}/activate`);
    return { requestId: request.id, level: input.level };
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): boolean {
    const header = headers['x-yousign-signature-256'];
    const received = (Array.isArray(header) ? header[0] : header ?? '').trim();
    const expected = `sha256=${crypto.createHmac('sha256', this.opts.webhookSecret).update(rawBody).digest('hex')}`;
    const a = Buffer.from(received);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  parseWebhook(rawBody: Buffer): EsignWebhookEvent {
    const body = JSON.parse(rawBody.toString('utf8')) as {
      event_id?: string;
      event_name?: string;
      event_time?: string | number;
      sandbox?: boolean;
      data?: { signature_request?: { id?: string } };
    };
    const name = String(body.event_name ?? '');
    const requestId = String(body.data?.signature_request?.id ?? '');
    if (!body.event_id || !requestId) throw new Error('Yousign webhook without event_id or signature request id');
    const type: EsignWebhookEvent['type'] =
      name === 'signature_request.done'
        ? 'signed'
        : name === 'signature_request.declined'
          ? 'declined'
          : name === 'signature_request.expired'
            ? 'expired'
            : 'other';
    const t = body.event_time;
    const occurredAt = typeof t === 'number' ? new Date(t * 1000).toISOString() : t ? new Date(t).toISOString() : new Date().toISOString();
    return { eventId: String(body.event_id), requestId, type, name, occurredAt, sandbox: body.sandbox === true };
  }

  downloadSignedPdf(requestId: string): Promise<Buffer> {
    return this.download(`/signature_requests/${requestId}/documents/download`);
  }

  downloadAuditTrail(requestId: string): Promise<Buffer> {
    return this.download(`/signature_requests/${requestId}/audit_trails/download`);
  }

  private async call(method: string, path: string, body?: unknown): Promise<unknown> {
    const isForm = body instanceof FormData;
    const res = await this.http(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.opts.apiKey}`,
        Accept: 'application/json',
        ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body === undefined ? {} : { body: isForm ? (body as FormData) : JSON.stringify(body) }),
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      throw new Error(`Yousign ${method} ${path} failed (${res.status}): ${detail}`);
    }
    return res.status === 204 ? null : res.json();
  }

  private async download(path: string): Promise<Buffer> {
    const res = await this.http(`${this.baseUrl}${path}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${this.opts.apiKey}`, Accept: 'application/pdf' },
    });
    if (!res.ok) throw new Error(`Yousign GET ${path} failed (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }
}
