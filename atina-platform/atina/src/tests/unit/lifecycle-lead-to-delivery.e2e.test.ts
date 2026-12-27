/**
 * Lifecycle simulation (Master Spec #8): lead → deal → contract → payment → delivery, end to end through the real
 * services (CRM, payments, billing, payment notifications, order documents, fulfillment). Only the edges are
 * faked: Postgres (an in-memory table store behind `query`/`transaction`), email/Telegram, revenue allocation and
 * the package handler that would generate the client files.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import type { PoolClient } from 'pg';

jest.mock('../../database/connection');

const mockSentEmails: Array<{ to: string; subject: string; attachments: string[] }> = [];
jest.mock('../../modules/notifications/service/notifications.service', () => ({
  NotificationsService: jest.fn().mockImplementation(() => ({
    sendEmail: jest.fn(async (to: string, subject: string, _html: string, _text?: string, attachments?: Array<{ filename: string }>) => {
      mockSentEmails.push({ to, subject, attachments: (attachments ?? []).map((a) => a.filename) });
    }),
    createNotification: jest.fn().mockResolvedValue({ id: 'notification-1' }),
  })),
}));
jest.mock('../../modules/admin/service/admin-ops-notifier.service', () => ({
  adminOpsNotifier: { notify: jest.fn().mockResolvedValue(false) },
}));
const mockAllocate = jest.fn().mockResolvedValue(undefined);
jest.mock('../../modules/billing/service/revenue-allocation.service', () => ({
  RevenueAllocationService: jest.fn().mockImplementation(() => ({ allocateConfirmedPayment: mockAllocate })),
}));
jest.mock('../../modules/marketing/lib/payment-attribution', () => ({ dispatchPaymentAttribution: jest.fn() }));
jest.mock('../../modules/marketing/lib/touchpoint-record', () => ({
  recordLeadTouchpoint: jest.fn().mockResolvedValue({ ok: true }),
}));
jest.mock('../../modules/billing/service/factory-phase-auto.service', () => ({
  factoryPhaseAutoService: { evaluate: jest.fn().mockResolvedValue({}), getCachedEffectivePhase: () => null },
}));
const mockFulfill = jest.fn();
jest.mock('../../modules/billing/lib/deliverable-handlers/registry', () => ({
  resolveDeliverableFulfillmentHandler: () => ({ ids: ['setup-quick'], fulfill: mockFulfill }),
  listDeliverableFulfillmentHandlers: () => [],
}));
jest.mock('../../modules/tasks/service/tasks.service', () => ({
  TasksService: jest.fn().mockImplementation(() => ({ createTask: jest.fn().mockResolvedValue({ id: 'task-1' }) })),
}));
jest.mock('../../modules/public-site/repository/public-site.repository', () => ({
  PublicSiteRepository: jest.fn().mockImplementation(() => ({ archiveSupersededPaymentSites: jest.fn().mockResolvedValue([]) })),
}));

/** In-memory `order_documents` (same contract as the SQL repository). */
const mockDocs: { docs: Array<Record<string, unknown>>; events: Array<Record<string, unknown>> } = { docs: [], events: [] };
const mockBuyerContact = { email: '', name: '', phone: null as string | null, company: '' };
jest.mock('../../modules/payments/repository/order-documents.repository', () => ({
  OrderDocumentsRepository: jest.fn().mockImplementation(() => ({
    insert: async (doc: Record<string, unknown>) => {
      const existing = mockDocs.docs.find((d) => d.payment_id === doc.paymentId && d.kind === doc.kind);
      if (existing) return existing;
      const row = {
        id: `doc-${mockDocs.docs.length + 1}`,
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
        accepted_at: null,
        created_at: new Date(),
      };
      mockDocs.docs.push(row);
      return row;
    },
    findById: async (id: string) => mockDocs.docs.find((d) => d.id === id) ?? null,
    findByPayment: async (paymentId: string, kind: string) =>
      mockDocs.docs.find((d) => d.payment_id === paymentId && d.kind === kind) ?? null,
    findContractForPayment: async (paymentId: string) =>
      mockDocs.docs.find((d) => d.payment_id === paymentId && d.kind !== 'proforma') ?? null,
    listForUser: async (userId: string) => mockDocs.docs.filter((d) => d.user_id === userId),
    markAccepted: async (id: string, a: Record<string, unknown>) => {
      const d = mockDocs.docs.find((x) => x.id === id)!;
      if (d.status !== 'issued') return false;
      Object.assign(d, { status: a.status, acceptance_method: a.method, accepted_at: new Date(String(a.at)), accepted_ip: a.ip, signed_pdf_path: a.signedPdfPath });
      return true;
    },
    recordEvent: async (e: Record<string, unknown>) => {
      mockDocs.events.push(e);
      return true;
    },
    getUserContact: async () => mockBuyerContact,
  })),
}));

import { query, transaction } from '../../database/connection';
import { config } from '../../config';
import { CreateContactDto } from '../../modules/crm/dto/crm.dto';
import { CrmService } from '../../modules/crm/service/crm.service';
import { PaymentsService } from '../../modules/payments/service/payments.service';
import { PaymentNotificationsService } from '../../modules/payments/service/payment-notifications.service';
import { orderDocuments } from '../../modules/payments/service/order-documents.service';
import { DeliverableFulfillmentService } from '../../modules/billing/service/deliverable-fulfillment.service';

type Row = Record<string, unknown>;
type Result = { rows: Row[]; rowCount: number };

const OWNER_ID = '00000000-0000-4000-8000-0000000000aa';
const ADMIN_ID = '00000000-0000-4000-8000-0000000000ad';
const BUYER_ID = '00000000-0000-4000-8000-0000000000b1';
const BUYER = { email: 'anna.weber@weber-logistik.de', name: 'Anna Weber', company: 'Weber Logistik GmbH' };

/** Tables touched by the flow; SQL is matched on the statements the repositories actually send. */
class FakeDb {
  crm: Row[] = [];
  payments: Row[] = [];
  invoices: Row[] = [];
  jobs: Row[] = [];
  terms: Row[] = [];
  unmatched: string[] = [];

  run(sqlRaw: string, params: unknown[] = []): Result {
    const sql = sqlRaw.replace(/\s+/g, ' ').trim();
    const p = params as Array<string | number | null>;
    const one = (row: Row | undefined): Result => (row ? { rows: [row], rowCount: 1 } : { rows: [], rowCount: 0 });

    if (sql.startsWith('INSERT INTO crm_contacts')) {
      const row = {
        id: crypto.randomUUID(), user_id: p[0], organization_id: p[1], first_name: p[2], last_name: p[3], email: p[4],
        phone: p[5], company: p[6], position: p[7], status: p[8], source: p[9], tags: p[10], notes: p[11],
        custom_fields: JSON.parse(String(p[12])),
      };
      this.crm.push(row);
      return one(row);
    }
    if (sql.startsWith('UPDATE crm_contacts SET')) {
      const sets = [...sql.matchAll(/(\w+) = \$(\d+)/g)];
      const idParam = sets.find(([, col]) => col === 'id');
      const userParam = sets.find(([, col]) => col === 'user_id');
      const row = this.crm.find((c) => c.id === p[Number(idParam?.[2]) - 1] && c.user_id === p[Number(userParam?.[2]) - 1]);
      if (!row) return one(undefined);
      for (const [, col, idx] of sets) if (col !== 'id' && col !== 'user_id') row[col] = p[Number(idx) - 1];
      return one(row);
    }
    if (sql.startsWith('SELECT email, name, company FROM users WHERE id')) {
      return p[0] === BUYER_ID ? one({ ...BUYER }) : one(undefined);
    }
    if (sql.includes('COUNT(DISTINCT p.user_id)')) {
      return one({ n: String(this.payments.filter((x) => x.status === 'completed').length) });
    }
    if (sql.startsWith('INSERT INTO b2b_terms_acceptances')) {
      const row = { id: crypto.randomUUID(), user_id: p[0] };
      this.terms.push(row);
      return one(row);
    }
    if (sql.startsWith('INSERT INTO payments')) {
      const row = {
        id: crypto.randomUUID(), user_id: p[0], amount: p[1], currency: p[2], status: 'pending', provider: 'manual',
        description: p[3], metadata: JSON.parse(String(p[4])),
      };
      this.payments.push(row);
      return one({ id: row.id });
    }
    const payment = (id: unknown) => this.payments.find((x) => x.id === id);
    if (sql.startsWith("SELECT user_id, status FROM payments WHERE id = $1 AND provider = 'manual'")) {
      const row = payment(p[0]);
      return one(row && { user_id: row.user_id, status: row.status });
    }
    if (sql.startsWith("UPDATE payments SET status = 'processing'")) {
      const row = payment(p[0]);
      if (row) row.status = 'processing';
      return one(row && { id: row.id });
    }
    if (sql.startsWith('SELECT id, user_id, amount, currency, status, metadata FROM payments WHERE id = $1 AND user_id = $2')) {
      const row = payment(p[0]);
      return one(row && row.user_id === p[1] && row.provider === p[2] ? row : undefined);
    }
    if (sql.startsWith('SELECT user_id, metadata, amount, currency, status FROM payments WHERE id = $1 AND provider = $2')) {
      const row = payment(p[0]);
      return one(row && row.provider === p[1] ? row : undefined);
    }
    if (sql.startsWith("UPDATE payments SET status = 'completed'")) {
      const row = payment(p[0]);
      if (!row || !['pending', 'processing'].includes(String(row.status))) return one(undefined);
      row.status = 'completed';
      return one({ id: row.id });
    }
    if (sql.startsWith('SELECT pg_advisory_xact_lock')) return one({});
    if (sql.includes('AS max_seq FROM invoices')) return one({ max_seq: this.invoices.length });
    if (sql.startsWith('INSERT INTO invoices')) {
      const row = {
        id: crypto.randomUUID(), invoice_number: p[0], user_id: p[1], subscription_id: p[2], payment_id: p[3], amount: p[4],
        tax_amount: p[5], total_amount: p[6], currency: p[7], status: 'paid', line_items: JSON.parse(String(p[8])),
        billing_details: JSON.parse(String(p[9])), created_at: new Date(),
      };
      this.invoices.push(row);
      return one(row);
    }
    if (sql.startsWith('SELECT * FROM invoices WHERE payment_id = $1')) {
      return one(this.invoices.find((i) => i.payment_id === p[0]));
    }
    if (sql.startsWith('INSERT INTO deliverable_fulfillment_jobs')) {
      if (this.jobs.some((j) => j.payment_id === p[0])) return one(undefined);
      const row = {
        id: crypto.randomUUID(), payment_id: p[0], user_id: p[1], purchase_type: p[2], deliverable_id: p[3], plan_slug: p[4],
        status: 'pending', result: null, review_status: null, review_notes: null, released_at: null,
      };
      this.jobs.push(row);
      return one(row);
    }
    if (sql.startsWith('SELECT * FROM deliverable_fulfillment_jobs WHERE payment_id = $1')) {
      return one(this.jobs.find((j) => j.payment_id === p[0]));
    }
    if (sql.startsWith("UPDATE deliverable_fulfillment_jobs SET status = 'running'")) {
      const job = this.jobs.find((j) => j.id === p[0] && ['pending', 'failed'].includes(String(j.status)));
      if (job) job.status = 'running';
      return one(job);
    }
    if (sql.startsWith("UPDATE deliverable_fulfillment_jobs SET status = 'completed'")) {
      const job = this.jobs.find((j) => j.id === p[0]);
      if (job) {
        Object.assign(job, {
          status: 'completed', result: JSON.parse(String(p[1])), review_status: p[2],
          released_at: p[2] === 'approved' ? new Date() : null, completed_at: new Date(),
        });
      }
      return one(job);
    }
    if (sql.startsWith("UPDATE deliverable_fulfillment_jobs SET status = 'failed'")) {
      const job = this.jobs.find((j) => j.id === p[0]);
      if (job) Object.assign(job, { status: 'failed', error: p[1] });
      return one(job);
    }
    this.unmatched.push(sql.slice(0, 120));
    return { rows: [], rowCount: 0 };
  }
}

describe('lifecycle simulation: lead → deal → contract → payment → delivery', () => {
  const db = new FakeDb();
  const pending: Promise<unknown>[] = [];
  const settle = async () => {
    while (pending.length) await Promise.all(pending.splice(0));
  };
  let docsDir: string;
  const configBefore = JSON.parse(JSON.stringify({
    manual: config.payments.manual,
    contracts: config.contracts,
    fulfillment: config.deliverableFulfillment,
    yousign: config.esign.yousign,
  }));

  beforeAll(() => {
    docsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifecycle-docs-'));
    Object.assign(config.payments.manual, {
      accountName: 'Omni Group',
      iban: 'RS35100000000000000000',
      companyLegalName: 'Omni Group d.o.o.',
      companyTaxId: '112233445',
    });
    Object.assign(config.contracts, { enabled: true, storageDir: docsDir });
    Object.assign(config.esign.yousign, { apiKey: '', webhookSecret: '' });
    Object.assign(config.deliverableFulfillment, {
      enabled: true,
      requireQaBeforeRelease: false,
      autoChecklistEnabled: false,
      learningLoopEnabled: false,
    });
    process.env.DELIVERABLE_INTRO_PROMO = 'false';
    Object.assign(mockBuyerContact, { email: BUYER.email, name: BUYER.name, company: BUYER.company });

    jest.mocked(query).mockImplementation((async (sql: string, params?: unknown[]) => db.run(sql, params)) as never);
    jest.mocked(transaction).mockImplementation((async (fn: (client: PoolClient) => Promise<unknown>) =>
      fn({ query: async (sql: string, params?: unknown[]) => db.run(sql, params) } as unknown as PoolClient)) as never);

    // Fire-and-forget side effects are collected so the test waits for them and sees their failures.
    const track = <T extends object>(proto: T, method: keyof T) => {
      const real = proto[method] as unknown as (...a: unknown[]) => Promise<unknown>;
      jest.spyOn(proto, method as never).mockImplementation((function (this: unknown, ...args: unknown[]) {
        const run = real.apply(this, args);
        pending.push(run);
        return run;
      }) as never);
    };
    track(PaymentNotificationsService.prototype, 'sendManualCheckoutInstructions');
    track(PaymentNotificationsService.prototype, 'notifyAdminPaymentPending');
    track(PaymentNotificationsService.prototype, 'sendInvoiceConfirmationToClient');
    jest.spyOn(DeliverableFulfillmentService.prototype, 'dispatchAfterPaymentConfirm').mockImplementation(function (
      this: DeliverableFulfillmentService,
      input,
    ) {
      pending.push(this.enqueueAndRun(input));
    });

    mockFulfill.mockImplementation(async (ctx: { deliverableId: string; industryCategory?: string | null }) => ({
      status: 'completed',
      projectId: 'project-weber',
      artifacts: [
        { type: 'setup_pack', filename: 'setup-quick-weber.pdf', storagePath: path.join(docsDir, 'missing.pdf'), downloadLabel: 'Setup pack (PDF)' },
      ],
      metadata: { generatedFor: ctx.deliverableId, industry: ctx.industryCategory },
    }));
  });

  afterAll(() => {
    Object.assign(config.payments.manual, configBefore.manual);
    Object.assign(config.contracts, configBefore.contracts);
    Object.assign(config.deliverableFulfillment, configBefore.fulfillment);
    Object.assign(config.esign.yousign, configBefore.yousign);
    delete process.env.DELIVERABLE_INTRO_PROMO;
    fs.rmSync(docsDir, { recursive: true, force: true });
  });

  it('runs the whole commercial lifecycle with consistent money, documents and delivery', async () => {
    const crm = new CrmService();
    const payments = new PaymentsService();

    // 1. Lead: a reply to outreach lands in the owner's CRM.
    const lead = await crm.createContact(
      OWNER_ID,
      CreateContactDto.parse({
        firstName: 'Anna',
        lastName: 'Weber',
        email: BUYER.email,
        company: BUYER.company,
        source: 'outreach_reply',
        customFields: { deliverableInterest: 'setup-quick', industry: 'logistics' },
      }),
    );
    expect(lead).toMatchObject({ status: 'lead', email: BUYER.email });

    // 2. Deal: the owner qualifies the lead and quotes the package for the buyer's country.
    const quote = await payments.getDeliverablePriceQuote('setup-quick', { industryCategory: 'logistics', buyerCountry: 'DE' });
    expect(quote.chargeEur).toBeGreaterThan(0);
    const prospect = await crm.updateContact(String(lead.id), OWNER_ID, {
      status: 'prospect',
      notes: `Quoted setup-quick at EUR ${quote.chargeEur}`,
    });
    expect(prospect.status).toBe('prospect');

    // 3. Contract: the buyer checks out by bank transfer; proforma and order form are issued.
    const checkout = await payments.createDeliverableManualCheckout(BUYER_ID, {
      deliverableId: 'setup-quick',
      industryCategory: 'logistics',
      buyerCompany: BUYER.company,
      buyerCountry: 'DE',
      buyerVatId: 'DE123456789',
      acceptB2bTerms: true,
      client: { ip: '203.0.113.10', userAgent: 'jest' },
    } as Parameters<PaymentsService['createDeliverableManualCheckout']>[1]);
    await settle();

    expect(checkout.amount).toBe(quote.chargeEur);
    expect(db.terms).toHaveLength(1);
    expect(db.payments).toHaveLength(1);
    expect(db.payments[0]).toMatchObject({ status: 'pending', amount: quote.chargeEur, user_id: BUYER_ID });
    expect(db.payments[0].metadata).toMatchObject({ deliverableId: 'setup-quick', industryCategory: 'logistics', reference: checkout.reference });

    const proforma = mockDocs.docs.find((d) => d.kind === 'proforma');
    const orderForm = mockDocs.docs.find((d) => d.kind === 'order_form');
    expect(proforma).toMatchObject({ payment_id: checkout.paymentId, status: 'issued' });
    expect(orderForm).toMatchObject({ payment_id: checkout.paymentId, status: 'issued' });
    expect(fs.readFileSync(path.join(docsDir, String(orderForm!.pdf_path))).subarray(0, 4).toString()).toBe('%PDF');
    const instructions = mockSentEmails.find((e) => e.to === BUYER.email);
    expect(instructions?.attachments).toEqual(
      expect.arrayContaining([expect.stringMatching(/^PRO-.*\.pdf$/), expect.stringMatching(/^ORD-.*\.pdf$/)]),
    );

    const accepted = await orderDocuments.acceptByClick(BUYER_ID, String(orderForm!.id), { ip: '203.0.113.10', userAgent: 'jest' });
    expect(accepted.status).toBe('accepted');

    // 4. Payment: the buyer reports the transfer, the admin confirms it and the invoice is issued.
    await payments.markManualPaymentSent(checkout.paymentId, BUYER_ID);
    await settle();
    expect(db.payments[0].status).toBe('processing');

    await payments.confirmPendingPayment(checkout.paymentId, ADMIN_ID, 'manual');
    await settle();

    expect(db.payments[0].status).toBe('completed');
    expect(db.invoices).toHaveLength(1);
    const invoice = db.invoices[0];
    expect(invoice).toMatchObject({ payment_id: checkout.paymentId, user_id: BUYER_ID, status: 'paid', currency: 'EUR' });
    expect(Number(invoice.total_amount)).toBe(quote.chargeEur);
    expect(invoice.billing_details).toMatchObject({
      receiptType: 'deliverable_purchase',
      deliverableId: 'setup-quick',
      clientEmail: BUYER.email,
      buyerCompany: BUYER.company,
      buyerVatId: 'DE123456789',
    });
    const invoiceEmail = mockSentEmails.find((e) => e.to === BUYER.email && e.attachments.some((a) => a.includes(String(invoice.invoice_number))));
    expect(invoiceEmail?.attachments).toContain(`${orderForm!.number}-accepted.pdf`);
    expect(mockSentEmails.some((e) => e.to !== BUYER.email && /Payment pending review/.test(e.subject))).toBe(true);
    expect(mockAllocate).toHaveBeenCalledWith(expect.objectContaining({ paymentId: checkout.paymentId }));

    // 5. Delivery: fulfillment runs automatically, links the invoice and releases the package to the client.
    expect(mockFulfill).toHaveBeenCalledTimes(1);
    expect(db.jobs).toHaveLength(1);
    const job = db.jobs[0];
    expect(job).toMatchObject({ payment_id: checkout.paymentId, deliverable_id: 'setup-quick', status: 'completed', review_status: 'approved' });
    expect(job.released_at).toBeInstanceOf(Date);
    expect(job.result).toMatchObject({
      industryCategory: 'logistics',
      metadata: { invoiceLinked: true, invoiceNumber: invoice.invoice_number },
    });
    expect(mockSentEmails.some((e) => e.to === BUYER.email && /^Delivered: /.test(e.subject))).toBe(true);

    // The deal closes in the CRM.
    const customer = await crm.updateContact(String(lead.id), OWNER_ID, { status: 'customer' });
    expect(customer.status).toBe('customer');

    // A repeated confirmation does not double-bill or re-deliver.
    await expect(payments.confirmPendingPayment(checkout.paymentId, ADMIN_ID, 'manual')).rejects.toThrow('already confirmed');
    await settle();
    expect(db.invoices).toHaveLength(1);
    expect(mockFulfill).toHaveBeenCalledTimes(1);
    expect(db.unmatched.filter((s) => /payments|invoices|deliverable_fulfillment_jobs|crm_contacts/.test(s))).toEqual([]);
  });
});
