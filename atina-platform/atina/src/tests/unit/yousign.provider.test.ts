import crypto from 'crypto';
import { YousignProvider } from '../../modules/payments/esign/yousign.provider';
import { esignLevelFor, resolveEsignProvider } from '../../modules/payments/esign/esign-provider';

type Call = { url: string; method: string; headers: Record<string, string>; body?: string | FormData };

function fakeHttp(responses: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const http = jest.fn(async (url: string, init: { method: string; headers: Record<string, string>; body?: string | FormData }) => {
    calls.push({ url, ...init });
    const path = url.replace('https://api-sandbox.yousign.app/v3', '');
    const body = responses[`${init.method} ${path}`] ?? { id: 'sr_1' };
    return {
      ok: true,
      status: 201,
      json: async () => body,
      text: async () => JSON.stringify(body),
      arrayBuffer: async () => new TextEncoder().encode('%PDF-1.7').buffer as ArrayBuffer,
    };
  });
  return { http, calls };
}

const opts = { apiKey: 'key_123', webhookSecret: 'secret_abc', baseUrl: 'https://api-sandbox.yousign.app/v3/' };

describe('YousignProvider', () => {
  it('creates, uploads with anchors, adds signers and activates', async () => {
    const { http, calls } = fakeHttp();
    const provider = new YousignProvider(opts, http);
    const result = await provider.createRequest({
      documentId: 'doc-1',
      name: 'Order form ORD-202702-1A2B3C4D',
      filename: 'ORD-202702-1A2B3C4D.pdf',
      pdf: Buffer.from('%PDF-1.7 test'),
      level: 'advanced',
      signers: [
        { firstName: 'Ana', lastName: 'Kunde', email: 'ana@kunde.de', phone: '+491512345678', locale: 'en', anchor: provider.anchorFor(1) },
        { firstName: 'Omni', lastName: 'Signatory', email: 'legal@omni.example', locale: 'en', anchor: provider.anchorFor(2) },
      ],
    });
    expect(result).toEqual({ requestId: 'sr_1', level: 'advanced' });
    expect(calls.map((c) => `${c.method} ${c.url.replace('https://api-sandbox.yousign.app/v3', '')}`)).toEqual([
      'POST /signature_requests',
      'POST /signature_requests/sr_1/documents',
      'POST /signature_requests/sr_1/signers',
      'POST /signature_requests/sr_1/signers',
      'POST /signature_requests/sr_1/activate',
    ]);
    expect(calls.every((c) => c.headers.Authorization === 'Bearer key_123')).toBe(true);
    expect(JSON.parse(calls[0].body as string)).toMatchObject({ external_id: 'doc-1', delivery_mode: 'email' });
    const form = calls[1].body as FormData;
    expect(form.get('parse_anchors')).toBe('true');
    expect(form.get('nature')).toBe('signable_document');
    expect(calls[1].headers['Content-Type']).toBeUndefined();
    expect(JSON.parse(calls[2].body as string)).toMatchObject({
      info: { email: 'ana@kunde.de', phone_number: '+491512345678' },
      signature_level: 'advanced_electronic_signature',
      signature_authentication_mode: 'otp_sms',
    });
    expect(JSON.parse(calls[3].body as string)).toMatchObject({
      signature_level: 'electronic_signature',
      signature_authentication_mode: 'otp_email',
    });
  });

  it('verifies the webhook HMAC over the raw body', () => {
    const provider = new YousignProvider(opts, fakeHttp().http);
    const raw = Buffer.from('{"event_id":"e1"}');
    const sig = `sha256=${crypto.createHmac('sha256', 'secret_abc').update(raw).digest('hex')}`;
    expect(provider.verifyWebhook(raw, { 'x-yousign-signature-256': sig })).toBe(true);
    expect(provider.verifyWebhook(Buffer.from('{"event_id":"e2"}'), { 'x-yousign-signature-256': sig })).toBe(false);
    expect(provider.verifyWebhook(raw, {})).toBe(false);
  });

  it('maps webhook events', () => {
    const provider = new YousignProvider(opts, fakeHttp().http);
    const parse = (event_name: string) =>
      provider.parseWebhook(
        Buffer.from(JSON.stringify({ event_id: 'e1', event_name, event_time: 1801900800, sandbox: true, data: { signature_request: { id: 'sr_9' } } })),
      );
    expect(parse('signature_request.done')).toMatchObject({ type: 'signed', requestId: 'sr_9', eventId: 'e1', sandbox: true });
    expect(parse('signature_request.declined').type).toBe('declined');
    expect(parse('signature_request.expired').type).toBe('expired');
    expect(parse('signer.done').type).toBe('other');
    expect(parse('signature_request.done').occurredAt).toBe(new Date(1801900800 * 1000).toISOString());
    expect(() => provider.parseWebhook(Buffer.from('{"event_name":"x"}'))).toThrow();
  });

  it('downloads the signed document and audit trail', async () => {
    const { http, calls } = fakeHttp();
    const provider = new YousignProvider(opts, http);
    expect((await provider.downloadSignedPdf('sr_1')).toString()).toBe('%PDF-1.7');
    await provider.downloadAuditTrail('sr_1');
    expect(calls.map((c) => c.url)).toEqual([
      'https://api-sandbox.yousign.app/v3/signature_requests/sr_1/documents/download',
      'https://api-sandbox.yousign.app/v3/signature_requests/sr_1/audit_trails/download',
    ]);
  });
});

describe('e-signature provider selection', () => {
  const base = {
    provider: '',
    yousign: { apiKey: '', webhookSecret: '', baseUrl: 'https://api-sandbox.yousign.app/v3', signatureLevel: 'advanced_electronic_signature' },
    sellerSignerName: '',
    sellerSignerEmail: '',
  };

  it('is off without a key and secret (click acceptance)', () => {
    expect(resolveEsignProvider(base)).toBeNull();
    expect(resolveEsignProvider({ ...base, yousign: { ...base.yousign, apiKey: 'k' } })).toBeNull();
  });

  it('selects Yousign with a key and secret', () => {
    expect(resolveEsignProvider({ ...base, yousign: { ...base.yousign, apiKey: 'k', webhookSecret: 's' } })?.id).toBe('yousign');
    expect(resolveEsignProvider({ ...base, provider: 'other', yousign: { ...base.yousign, apiKey: 'k', webhookSecret: 's' } })).toBeNull();
  });

  it('asks for AES only when the buyer can receive the SMS code', () => {
    expect(esignLevelFor('advanced_electronic_signature', { phone: '+381601234567' })).toBe('advanced');
    expect(esignLevelFor('advanced_electronic_signature', {})).toBe('simple');
    expect(esignLevelFor('qualified_electronic_signature', { phone: '+381601234567' })).toBe('qualified');
    expect(esignLevelFor('electronic_signature', { phone: '+381601234567' })).toBe('simple');
  });
});
