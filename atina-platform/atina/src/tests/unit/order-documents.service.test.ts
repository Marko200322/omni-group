import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { OrderDocumentsService, contractNumberFor, type CheckoutDocumentsInput } from '../../modules/payments/service/order-documents.service';
import { OrderDocumentStore } from '../../modules/payments/service/order-document-store';
import type { OrderDocumentRow, OrderDocumentEvent, OrderDocumentsRepository } from '../../modules/payments/repository/order-documents.repository';
import type { EsignProvider, EsignRequestInput } from '../../modules/payments/esign/esign-provider';
import type { ContractPdfInput } from '../../modules/payments/service/contract-pdf.service';

jest.mock('../../database/connection', () => ({ query: jest.fn() }));

class MemoryRepo {
  docs: OrderDocumentRow[] = [];
  events: OrderDocumentEvent[] = [];
  contact = { email: 'ana@kunde.de', name: 'Ana Kunde', phone: '+49 151 2345678', company: 'Kunde GmbH' };

  async insert(doc: Parameters<OrderDocumentsRepository['insert']>[0]): Promise<OrderDocumentRow> {
    const existing = this.docs.find((d) => d.payment_id && d.payment_id === doc.paymentId && d.kind === doc.kind);
    if (existing) return existing;
    const row: OrderDocumentRow = {
      id: crypto.randomUUID(),
      user_id: doc.userId,
      payment_id: doc.paymentId,
      kind: doc.kind,
      number: doc.number,
      template_version: doc.templateVersion,
      terms_version: doc.termsVersion,
      prevailing_language: doc.prevailingLanguage,
      pdf_path: doc.pdfPath,
      pdf_sha256: doc.pdfSha256,
      render_input: doc.renderInput ?? null,
      status: 'issued',
      acceptance_method: null,
      esign_provider: null,
      esign_request_id: null,
      esign_level: null,
      signed_pdf_path: null,
      signed_pdf_sha256: null,
      audit_trail_path: null,
      accepted_at: null,
      accepted_ip: null,
      accepted_user_agent: null,
      created_at: new Date('2027-02-05T10:00:00Z'),
    };
    this.docs.push(row);
    return row;
  }
  async findById(id: string) {
    return this.docs.find((d) => d.id === id) ?? null;
  }
  async findByPayment(paymentId: string, kind: string) {
    return this.docs.find((d) => d.payment_id === paymentId && d.kind === kind) ?? null;
  }
  async findContractForPayment(paymentId: string) {
    return this.docs.find((d) => d.payment_id === paymentId && d.kind !== 'proforma') ?? null;
  }
  async findByEsignRequest(provider: string, requestId: string) {
    return this.docs.find((d) => d.esign_provider === provider && d.esign_request_id === requestId) ?? null;
  }
  async listForUser(userId: string) {
    return this.docs.filter((d) => d.user_id === userId);
  }
  async markSentForSignature(id: string, provider: string, requestId: string, level: string) {
    const d = this.docs.find((x) => x.id === id)!;
    Object.assign(d, { status: 'sent_for_signature', esign_provider: provider, esign_request_id: requestId, esign_level: level });
  }
  async markAccepted(id: string, a: Parameters<OrderDocumentsRepository['markAccepted']>[1]) {
    const d = this.docs.find((x) => x.id === id)!;
    if (d.status !== 'issued' && d.status !== 'sent_for_signature') return false;
    Object.assign(d, {
      status: a.status,
      acceptance_method: a.method,
      accepted_at: new Date(a.at),
      accepted_ip: a.ip,
      accepted_user_agent: a.userAgent,
      signed_pdf_path: a.signedPdfPath,
      signed_pdf_sha256: a.signedPdfSha256,
      audit_trail_path: a.auditTrailPath,
    });
    return true;
  }
  async markClosed(id: string, status: 'declined' | 'expired') {
    const d = this.docs.find((x) => x.id === id)!;
    if (d.status === 'sent_for_signature') d.status = status;
  }
  async recordEvent(e: OrderDocumentEvent) {
    if (e.providerEventId && this.events.some((x) => x.providerEventId === e.providerEventId)) return false;
    this.events.push(e);
    return true;
  }
  async getUserContact() {
    return this.contact;
  }
  async findUserByEmail(email: string) {
    return email === 'partner@agency.rs'
      ? { id: 'partner-user', email, name: 'Marko Partner', company: 'Agencija d.o.o.', buyer_country: 'RS', buyer_vat_id: '123456789' }
      : null;
  }
}

const SECRET = 'whsec_test';

function fakeProvider(overrides: Partial<EsignProvider> = {}) {
  const requests: EsignRequestInput[] = [];
  const provider: EsignProvider = {
    id: 'yousign',
    anchorFor: (i) => `{{s${i}|signature|170|44}}`,
    createRequest: jest.fn(async (input: EsignRequestInput) => {
      requests.push(input);
      return { requestId: 'sr_123', level: input.level };
    }),
    verifyWebhook: (raw, headers) =>
      headers['x-yousign-signature-256'] === `sha256=${crypto.createHmac('sha256', SECRET).update(raw).digest('hex')}`,
    parseWebhook: (raw) => {
      const b = JSON.parse(raw.toString());
      const type = b.event_name === 'signature_request.done' ? 'signed' : b.event_name === 'signature_request.declined' ? 'declined' : 'other';
      return { eventId: b.event_id, requestId: b.data.signature_request.id, type, name: b.event_name, occurredAt: '2027-02-06T09:00:00.000Z', sandbox: true };
    },
    downloadSignedPdf: jest.fn(async () => Buffer.from('%PDF signed')),
    downloadAuditTrail: jest.fn(async () => Buffer.from('%PDF audit')),
    ...overrides,
  };
  return { provider, requests };
}

const renders: ContractPdfInput[] = [];
const render = async (input: ContractPdfInput) => {
  renders.push(input);
  return Buffer.from(`%PDF ${input.kind} ${input.number} ${input.acceptance ? 'accepted' : 'issued'}`);
};

function checkout(overrides: Partial<CheckoutDocumentsInput> = {}): CheckoutDocumentsInput {
  return {
    userId: 'user-1',
    paymentId: 'pay-1',
    reference: 'OMNI-1A2B3C4D',
    proformaNumber: 'PRO-202702-1A2B3C4D',
    issueDate: '2027-02-05T10:00:00.000Z',
    proformaPdf: Buffer.from('%PDF proforma'),
    toName: 'Ana Kunde',
    toEmail: 'ana@kunde.de',
    buyer: { company: 'Kunde GmbH', vatId: 'DE123456789', country: 'DE' },
    currency: 'EUR',
    items: [{ description: 'Website package', quantity: 1, unitPrice: 1490 }],
    billing: 'one_time',
    ...overrides,
  };
}

async function until(check: () => boolean) {
  for (let i = 0; i < 200 && !check(); i += 1) await new Promise((r) => setTimeout(r, 10));
}

describe('OrderDocumentsService', () => {
  let dir: string;
  let repo: MemoryRepo;
  let store: OrderDocumentStore;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-docs-'));
    repo = new MemoryRepo();
    store = new OrderDocumentStore(() => dir);
    renders.length = 0;
  });

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const service = (provider: EsignProvider | null = null) =>
    new OrderDocumentsService({
      repo: repo as unknown as OrderDocumentsRepository,
      store,
      provider: () => provider,
      render,
      notifications: { sendEmail: jest.fn(async () => undefined) } as never,
    });

  it('numbers contracts after the proforma', () => {
    expect(contractNumberFor('order_form', 'PRO-202702-1A2B3C4D')).toBe('ORD-202702-1A2B3C4D');
    expect(contractNumberFor('enterprise_agreement', 'PRO-202702-1A2B3C4D')).toBe('SA-202702-1A2B3C4D');
  });

  it('stores the proforma and an order form at checkout, with the hash of the stored file', async () => {
    const issued = await service().issueForCheckout(checkout());
    expect(issued).not.toBeNull();
    expect(repo.docs.map((d) => d.kind)).toEqual(['proforma', 'order_form']);
    const contract = repo.docs[1];
    expect(contract.number).toBe('ORD-202702-1A2B3C4D');
    expect(contract.template_version).toMatch(/^order_form@.+\+dpa@/);
    expect(contract.prevailing_language).toBe('en');
    const stored = fs.readFileSync(path.join(dir, contract.pdf_path));
    expect(contract.pdf_sha256).toBe(crypto.createHash('sha256').update(stored).digest('hex'));
    expect(issued!.attachment.filename).toBe('ORD-202702-1A2B3C4D.pdf');
    expect(issued!.esign).toBe(false);
    expect(renders[0].signatureAnchors).toBeUndefined();
    expect(renders[0].template.termsUrl).toMatch(/\/legal\/terms\/2027-02-05$/);
  });

  it('issues the services agreement above EUR 5,000 and Serbian prevailing language for RS buyers', async () => {
    await service().issueForCheckout(
      checkout({ items: [{ description: 'Platform build', quantity: 1, unitPrice: 6200 }], buyer: { company: 'Firma d.o.o.', country: 'RS' } }),
    );
    const contract = repo.docs.find((d) => d.kind !== 'proforma')!;
    expect(contract.kind).toBe('enterprise_agreement');
    expect(contract.number).toBe('SA-202702-1A2B3C4D');
    expect(contract.prevailing_language).toBe('sr');
  });

  it('is idempotent per payment and reuses the contract for the invoice email', async () => {
    const svc = service();
    await svc.issueForCheckout(checkout());
    await svc.issueForCheckout(checkout());
    expect(repo.docs).toHaveLength(2);
    const attachment = await svc.contractAttachmentForInvoice(checkout({ proformaPdf: undefined }));
    expect(attachment?.filename).toBe('ORD-202702-1A2B3C4D.pdf');
    expect(repo.docs).toHaveLength(2);
  });

  it('click acceptance prints an accepted copy with IP, user agent and the issued hash', async () => {
    const svc = service();
    await svc.issueForCheckout(checkout());
    const contract = repo.docs[1];
    const result = await svc.acceptByClick('user-1', contract.id, { ip: '203.0.113.7', userAgent: 'Mozilla/5.0 Test' });
    expect(result.status).toBe('accepted');
    expect(result.documentSha256).toBe(contract.pdf_sha256);
    const acceptedRender = renders[renders.length - 1];
    expect(acceptedRender.acceptance).toMatchObject({
      acceptedBy: 'Ana Kunde',
      email: 'ana@kunde.de',
      ip: '203.0.113.7',
      userAgent: 'Mozilla/5.0 Test',
      documentSha256: contract.pdf_sha256,
    });
    expect(contract.status).toBe('accepted');
    expect(contract.accepted_ip).toBe('203.0.113.7');
    expect(contract.signed_pdf_path).toMatch(/-accepted\.pdf$/);
    const event = repo.events.find((e) => e.event === 'accepted')!;
    expect(event).toMatchObject({ method: 'click', ip: '203.0.113.7', userAgent: 'Mozilla/5.0 Test', documentSha256: contract.pdf_sha256 });
    expect(event.templateVersion).toBe(contract.template_version);

    const signed = await svc.readPdf('user-1', contract.id, 'signed');
    expect(signed.filename).toBe('ORD-202702-1A2B3C4D-accepted.pdf');
    await expect(svc.acceptByClick('user-1', contract.id, {})).rejects.toMatchObject({ statusCode: 409 });
  });

  it('does not let another account read or accept the document', async () => {
    const svc = service();
    await svc.issueForCheckout(checkout());
    const contract = repo.docs[1];
    await expect(svc.readPdf('user-2', contract.id, 'issued')).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.acceptByClick('user-2', contract.id, {})).rejects.toMatchObject({ statusCode: 404 });
    await expect(svc.acceptByClick('user-1', repo.docs[0].id, {})).rejects.toMatchObject({ statusCode: 409 });
  });

  it('sends the contract for e-signature with anchors and stores the signed PDF and audit trail from the webhook', async () => {
    const { provider, requests } = fakeProvider();
    const svc = service(provider);
    svc.awaitWebhookWork = true;
    const issued = await svc.issueForCheckout(checkout());
    await until(() => repo.docs[1]?.status === 'sent_for_signature');
    expect(issued!.esign).toBe(true);
    expect(renders[0].signatureAnchors).toEqual({ buyer: '{{s1|signature|170|44}}' });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ level: 'advanced', filename: 'ORD-202702-1A2B3C4D.pdf' });
    expect(requests[0].signers[0]).toMatchObject({ email: 'ana@kunde.de', phone: '+491512345678', anchor: '{{s1|signature|170|44}}' });
    const contract = repo.docs[1];
    expect(contract.status).toBe('sent_for_signature');
    expect((await svc.listForUser('user-1')).find((d) => d.id === contract.id)?.canAccept).toBe(false);
    await expect(svc.acceptByClick('user-1', contract.id, {})).rejects.toMatchObject({ statusCode: 409 });

    const body = Buffer.from(JSON.stringify({ event_id: 'ev_1', event_name: 'signature_request.done', data: { signature_request: { id: 'sr_123' } } }));
    const headers = { 'x-yousign-signature-256': `sha256=${crypto.createHmac('sha256', SECRET).update(body).digest('hex')}` };
    await expect(svc.handleEsignWebhook('yousign', body, { 'x-yousign-signature-256': 'sha256=bad' })).rejects.toMatchObject({ statusCode: 401 });
    expect(await svc.handleEsignWebhook('yousign', body, headers)).toEqual({ handled: true });
    expect(contract.status).toBe('signed');
    expect(contract.acceptance_method).toBe('esign');
    expect(fs.readFileSync(path.join(dir, contract.signed_pdf_path!)).toString()).toBe('%PDF signed');
    expect(fs.readFileSync(path.join(dir, contract.audit_trail_path!)).toString()).toBe('%PDF audit');
    expect(await svc.handleEsignWebhook('yousign', body, headers)).toEqual({ handled: true, duplicate: true });
    expect(provider.downloadSignedPdf).toHaveBeenCalledTimes(1);
    const audit = await svc.readPdf('user-1', contract.id, 'audit');
    expect(audit.filename).toBe('ORD-202702-1A2B3C4D-audit-trail.pdf');
  });

  it('downgrades to a simple signature when the buyer has no mobile number', async () => {
    repo.contact = { ...repo.contact, phone: null as unknown as string };
    const { provider, requests } = fakeProvider();
    await service(provider).issueForCheckout(checkout());
    await until(() => requests.length > 0);
    expect(requests[0].level).toBe('simple');
  });

  it('keeps click acceptance available when the signature request fails', async () => {
    const { provider } = fakeProvider({ createRequest: jest.fn(async () => Promise.reject(new Error('Yousign down'))) });
    const svc = service(provider);
    await svc.issueForCheckout(checkout());
    await until(() => repo.events.some((e) => e.event === 'esign_failed'));
    const contract = repo.docs[1];
    expect(contract.status).toBe('issued');
    expect(repo.events.some((e) => e.event === 'esign_failed')).toBe(true);
  });

  it('closes declined requests', async () => {
    const { provider } = fakeProvider();
    const svc = service(provider);
    await svc.issueForCheckout(checkout());
    await until(() => repo.docs[1]?.status === 'sent_for_signature');
    const body = Buffer.from(JSON.stringify({ event_id: 'ev_2', event_name: 'signature_request.declined', data: { signature_request: { id: 'sr_123' } } }));
    const headers = { 'x-yousign-signature-256': `sha256=${crypto.createHmac('sha256', SECRET).update(body).digest('hex')}` };
    await svc.handleEsignWebhook('yousign', body, headers);
    expect(repo.docs[1].status).toBe('declined');
  });

  it('issues and emails the partner agreement with the drafted commission terms', async () => {
    const sendEmail = jest.fn(async () => undefined);
    const svc = new OrderDocumentsService({
      repo: repo as unknown as OrderDocumentsRepository,
      store,
      provider: () => null,
      render,
      notifications: { sendEmail } as never,
    });
    const result = await svc.issuePartnerAgreement({ email: 'partner@agency.rs', partnerCode: 'AGENCIJA' });
    expect(result.number).toMatch(/^PRT-\d{6}-[0-9A-F]{8}$/);
    const doc = repo.docs[0];
    expect(doc).toMatchObject({ kind: 'partner_agreement', payment_id: null, terms_version: null, prevailing_language: 'sr' });
    expect(renders[0].template.partner).toMatchObject({ commissionPercent: 25, laterRetainerPercent: 0, payoutDays: 14 });
    expect(sendEmail).toHaveBeenCalledWith(
      'partner@agency.rs',
      expect.stringContaining(result.number),
      expect.any(String),
      expect.stringContaining('/dashboard/documents'),
      [expect.objectContaining({ filename: `${result.number}.pdf` })],
    );
    await expect(svc.issuePartnerAgreement({ email: 'nobody@x.io', partnerCode: 'X1' })).rejects.toMatchObject({ statusCode: 404 });
  });
});
