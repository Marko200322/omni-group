import { randomBytes } from 'crypto';
import { config } from '../../../config';
import { DEFAULT_BRAND_NAME } from '../../../config/launch-env';
import logger from '../../../utils/logger';
import { AuthenticationError, ConflictError, NotFoundError } from '../../../utils/errors';
import type { ClientRequestMeta } from '../../../utils/client-request-meta';
import { NotificationsService } from '../../notifications/service/notifications.service';
import { B2B_TERMS_VERSION } from '../lib/b2b-buyer';
import {
  CONTRACT_TEMPLATES,
  DEFAULT_PARTNER_TERMS,
  DPA_TEMPLATE,
  contractKindForOrder,
  contractTemplateVersion,
  prevailingLanguageFor,
  type ContractTemplateContext,
  type PartnerTerms,
} from '../lib/contract-templates';
import type { ContractDocumentKind } from '../lib/invoice-pdf-layout';
import { resolveInvoiceTaxNote, type InvoiceBuyer } from '../lib/invoice-tax-notes';
import { esignLevelFor, resolveEsignProvider, type EsignProvider, type EsignSigner } from '../esign/esign-provider';
import {
  OrderDocumentsRepository,
  type OrderDocumentKind,
  type OrderDocumentRow,
} from '../repository/order-documents.repository';
import { generateContractPdfBuffer, type ContractItem, type ContractPdfInput } from './contract-pdf.service';
import { OrderDocumentStore, sha256Hex } from './order-document-store';

export type Attachment = { filename: string; content: Buffer; contentType: string };

export type CheckoutDocumentsInput = {
  userId: string;
  paymentId: string;
  reference: string;
  proformaNumber: string;
  issueDate: string;
  /** The proforma PDF already sent in the checkout email; stored so the portal can offer it. */
  proformaPdf?: Buffer;
  toName: string;
  toEmail: string;
  buyer?: InvoiceBuyer;
  currency: string;
  items: ContractItem[];
  billing: ContractTemplateContext['billing'];
};

export type IssuedContract = {
  document: OrderDocumentRow;
  attachment: Attachment;
  /** Portal page where the buyer reviews and accepts the contract. */
  reviewUrl: string;
  /** True when the buyer also gets a signature request from the e-signature provider. */
  esign: boolean;
};

export type PartnerAgreementInput = {
  email: string;
  partnerCode: string;
  partnerIban?: string;
  terms?: Partial<PartnerTerms>;
};

const CLICK_METHOD = { sr: 'Elektronsko prihvatanje (klik) u portalu', en: 'Click acceptance in the portal' };

const TITLES: Record<OrderDocumentKind, string> = {
  proforma: 'Proforma invoice',
  order_form: 'Order form',
  enterprise_agreement: 'Services agreement',
  partner_agreement: 'Partner agreement',
};

const NUMBER_PREFIX: Record<ContractDocumentKind, string> = {
  order_form: 'ORD',
  enterprise_agreement: 'SA',
  partner_agreement: 'PRT',
};

function webUrl(path: string): string {
  const base = (config.app.webUrl || config.app.url || 'https://omnigrouptech.com').replace(/\/+$/, '');
  return `${base}${path}`;
}

function brand() {
  return {
    brandName: config.app.brandName.trim() || DEFAULT_BRAND_NAME,
    website: webUrl(''),
    supportEmail: config.paymentNotifyEmail.trim() || config.admin.email || undefined,
  };
}

function issuerAndBank() {
  const m = config.payments.manual;
  return {
    issuer: {
      companyLegalName: m.companyLegalName,
      companyTaxId: m.companyTaxId,
      companyRegistrationNumber: m.companyRegistrationNumber,
      companyAddress: m.companyAddress,
      accountName: m.accountName,
    },
    bank: { accountName: m.accountName, iban: m.iban, bankName: m.bankName, swift: m.swift },
  };
}

function templateContext(buyerCountry: string | undefined, rest: Partial<ContractTemplateContext>): ContractTemplateContext {
  return {
    termsVersion: B2B_TERMS_VERSION,
    termsUrl: webUrl(`/legal/terms/${B2B_TERMS_VERSION}`),
    refundUrl: webUrl('/legal/refund'),
    privacyUrl: webUrl('/legal/privacy'),
    buyerCountry,
    billing: 'one_time',
    ...rest,
  };
}

/** `PRO-202702-1A2B3C4D` → `ORD-202702-1A2B3C4D`. */
export function contractNumberFor(kind: ContractDocumentKind, proformaNumber: string): string {
  return `${NUMBER_PREFIX[kind]}-${proformaNumber.replace(/^PRO-/, '')}`;
}

function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return { firstName: parts[0] || 'Signer', lastName: parts[0] || 'Signer' };
  return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] };
}

function normalizePhone(phone: string | null | undefined): string | undefined {
  const p = (phone ?? '').replace(/[\s()-]/g, '');
  return /^\+[1-9]\d{6,14}$/.test(p) ? p : undefined;
}

function isSandbox(): boolean {
  return /sandbox/i.test(config.esign.yousign.baseUrl);
}

type Deps = {
  repo?: OrderDocumentsRepository;
  store?: OrderDocumentStore;
  provider?: () => EsignProvider | null;
  notifications?: Pick<NotificationsService, 'sendEmail'>;
  render?: (input: ContractPdfInput) => Promise<Buffer>;
};

/**
 * Issues the order form / services agreement with every manual checkout (attached to the proforma
 * email and again to the invoice), the partner agreement on request, and records acceptance: by
 * e-signature when a provider key is configured, otherwise by click in the portal. Both paths keep
 * the same evidence: time, IP, user agent, template version and the SHA-256 of the accepted PDF.
 */
export class OrderDocumentsService {
  private readonly repo: OrderDocumentsRepository;
  private readonly store: OrderDocumentStore;
  private readonly provider: () => EsignProvider | null;
  private notifications: Pick<NotificationsService, 'sendEmail'> | undefined;
  private readonly render: (input: ContractPdfInput) => Promise<Buffer>;

  constructor(deps: Deps = {}) {
    this.repo = deps.repo ?? new OrderDocumentsRepository();
    this.store = deps.store ?? new OrderDocumentStore();
    this.provider = deps.provider ?? (() => resolveEsignProvider());
    this.notifications = deps.notifications;
    this.render = deps.render ?? generateContractPdfBuffer;
  }

  private mailer(): Pick<NotificationsService, 'sendEmail'> {
    this.notifications ??= new NotificationsService();
    return this.notifications;
  }

  enabled(): boolean {
    return config.contracts.enabled;
  }

  /**
   * E-signature only for wording counsel has approved (or against the provider's sandbox): a draft
   * marked "not for signature" is accepted by click instead.
   */
  private esignProviderFor(kind: ContractDocumentKind): EsignProvider | null {
    const provider = this.provider();
    if (!provider) return null;
    const approved = CONTRACT_TEMPLATES[kind].lawyerApproved && DPA_TEMPLATE.lawyerApproved;
    return approved || isSandbox() ? provider : null;
  }

  async issueForCheckout(input: CheckoutDocumentsInput): Promise<IssuedContract | null> {
    if (!this.enabled()) return null;
    if (input.proformaPdf) {
      const filename = `${input.proformaNumber}.pdf`;
      const pdfPath = await this.store.save(input.userId, filename, input.proformaPdf);
      const proforma = await this.repo.insert({
        userId: input.userId,
        paymentId: input.paymentId,
        kind: 'proforma',
        number: input.proformaNumber,
        templateVersion: null,
        termsVersion: B2B_TERMS_VERSION,
        prevailingLanguage: null,
        pdfPath,
        pdfSha256: sha256Hex(input.proformaPdf),
      });
      await this.repo.recordEvent({ documentId: proforma.id, event: 'issued', documentSha256: proforma.pdf_sha256 });
    }
    return this.issueContract(input);
  }

  /** Contract for the final invoice email: the existing one, or a new order form for orders paid without a proforma. */
  async contractAttachmentForInvoice(input: CheckoutDocumentsInput): Promise<Attachment | null> {
    if (!this.enabled()) return null;
    const existing = await this.repo.findContractForPayment(input.paymentId);
    if (existing) return this.attachmentFor(existing);
    const issued = await this.issueContract(input);
    return issued?.attachment ?? null;
  }

  private async issueContract(input: CheckoutDocumentsInput): Promise<IssuedContract> {
    const total = input.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    const kind = contractKindForOrder(total);
    const existing = await this.repo.findByPayment(input.paymentId, kind);
    if (existing) {
      return { document: existing, attachment: await this.attachmentFor(existing), reviewUrl: this.reviewUrl(), esign: Boolean(existing.esign_request_id) };
    }
    const provider = this.esignProviderFor(kind);
    const seller = this.sellerSigner(kind);
    const number = contractNumberFor(kind, input.proformaNumber);
    const renderInput: ContractPdfInput = {
      ...brand(),
      ...issuerAndBank(),
      kind,
      number,
      issueDate: input.issueDate,
      toName: input.toName,
      toEmail: input.toEmail,
      buyer: input.buyer,
      currency: input.currency,
      items: input.items,
      orderReference: input.reference,
      taxTreatment: resolveInvoiceTaxNote(input.buyer),
      template: templateContext(input.buyer?.country, { billing: input.billing, proformaNumber: input.proformaNumber }),
      ...(provider
        ? { signatureAnchors: { buyer: provider.anchorFor(1), ...(seller ? { seller: provider.anchorFor(2) } : {}) } }
        : {}),
    };
    const document = await this.storeContract(input.userId, input.paymentId, renderInput);
    const esign = provider ? this.dispatchSignatureRequest(provider, document, renderInput, input.userId) : false;
    return { document, attachment: await this.attachmentFor(document), reviewUrl: this.reviewUrl(), esign };
  }

  private async storeContract(userId: string, paymentId: string | null, renderInput: ContractPdfInput): Promise<OrderDocumentRow> {
    const pdf = await this.render(renderInput);
    const pdfSha256 = sha256Hex(pdf);
    const templateVersion = contractTemplateVersion(renderInput.kind);
    const pdfPath = await this.store.save(userId, `${renderInput.number}.pdf`, pdf);
    const document = await this.repo.insert({
      userId,
      paymentId,
      kind: renderInput.kind,
      number: renderInput.number,
      templateVersion,
      termsVersion: renderInput.kind === 'partner_agreement' ? null : renderInput.template.termsVersion,
      prevailingLanguage: prevailingLanguageFor(renderInput.template.buyerCountry ?? renderInput.buyer?.country),
      pdfPath,
      pdfSha256,
      renderInput: renderInput as unknown as Record<string, unknown>,
    });
    await this.repo.recordEvent({ documentId: document.id, event: 'issued', documentSha256: pdfSha256, templateVersion });
    return document;
  }

  private sellerSigner(kind: ContractDocumentKind): { name: string; email: string } | null {
    if (kind === 'order_form') return null;
    const email = config.esign.sellerSignerEmail.trim();
    return email ? { name: config.esign.sellerSignerName.trim() || brand().brandName, email } : null;
  }

  /** Sends the issued PDF for signature in the background; click acceptance stays available if it fails. */
  private dispatchSignatureRequest(provider: EsignProvider, document: OrderDocumentRow, renderInput: ContractPdfInput, userId: string): boolean {
    void (async () => {
      const contact = await this.repo.getUserContact(userId);
      const signers: EsignSigner[] = [
        { ...splitName(renderInput.toName), email: renderInput.toEmail, phone: normalizePhone(contact?.phone), locale: 'en', anchor: provider.anchorFor(1) },
      ];
      const seller = this.sellerSigner(renderInput.kind);
      if (seller) signers.push({ ...splitName(seller.name), email: seller.email, locale: 'en', anchor: provider.anchorFor(2) });
      const level = esignLevelFor(config.esign.yousign.signatureLevel, signers[0]);
      const pdf = await this.store.read(document.pdf_path);
      const result = await provider.createRequest({
        documentId: document.id,
        name: `${TITLES[document.kind]} ${document.number}`,
        filename: `${document.number}.pdf`,
        pdf,
        signers,
        level,
      });
      await this.repo.markSentForSignature(document.id, provider.id, result.requestId, result.level);
      await this.repo.recordEvent({
        documentId: document.id,
        event: 'esign_requested',
        method: 'esign',
        documentSha256: document.pdf_sha256,
        templateVersion: document.template_version,
        payload: { provider: provider.id, requestId: result.requestId, level: result.level, signers: signers.length },
      });
    })().catch((error) => {
      logger.error('E-signature request failed; click acceptance remains available', {
        documentId: document.id,
        error: error instanceof Error ? error.message : String(error),
      });
      void this.repo
        .recordEvent({ documentId: document.id, event: 'esign_failed', payload: { error: error instanceof Error ? error.message : String(error) } })
        .catch(() => undefined);
    });
    return true;
  }

  private reviewUrl(): string {
    return webUrl('/dashboard/documents');
  }

  private async attachmentFor(document: OrderDocumentRow): Promise<Attachment> {
    const signed = document.signed_pdf_path;
    const content = await this.store.read(signed ?? document.pdf_path);
    const suffix = signed ? (document.status === 'signed' ? '-signed' : '-accepted') : '';
    return { filename: `${document.number}${suffix}.pdf`, content, contentType: 'application/pdf' };
  }

  private async ownedDocument(userId: string, documentId: string): Promise<OrderDocumentRow> {
    const document = await this.repo.findById(documentId);
    if (!document || document.user_id !== userId || document.status === 'void') throw new NotFoundError('Document not found');
    return document;
  }

  async listForUser(userId: string) {
    const rows = await this.repo.listForUser(userId);
    const clickAvailable = !this.provider();
    return rows.map((d) => {
      const contract = d.kind !== 'proforma';
      const open = d.status === 'issued' || d.status === 'sent_for_signature';
      return {
        id: d.id,
        kind: d.kind,
        title: `${TITLES[d.kind]} ${d.number}`,
        number: d.number,
        status: d.status,
        paymentId: d.payment_id,
        createdAt: d.created_at,
        templateVersion: d.template_version,
        termsVersion: d.terms_version,
        prevailingLanguage: d.prevailing_language,
        acceptedAt: d.accepted_at,
        acceptanceMethod: d.acceptance_method,
        canAccept: contract && open && (clickAvailable || !d.esign_request_id),
        downloads: {
          issued: true,
          signed: Boolean(d.signed_pdf_path),
          audit: Boolean(d.audit_trail_path),
        },
      };
    });
  }

  async readPdf(userId: string, documentId: string, variant: 'issued' | 'signed' | 'audit'): Promise<Attachment> {
    const d = await this.ownedDocument(userId, documentId);
    const rel = variant === 'signed' ? d.signed_pdf_path : variant === 'audit' ? d.audit_trail_path : d.pdf_path;
    if (!rel) throw new NotFoundError('Document version not available');
    const suffix = variant === 'issued' ? '' : variant === 'audit' ? '-audit-trail' : d.status === 'signed' ? '-signed' : '-accepted';
    const content = await this.store.read(rel);
    await this.repo.recordEvent({ documentId: d.id, event: `downloaded_${variant}`, actorUserId: userId });
    return { filename: `${d.number}${suffix}.pdf`, content, contentType: 'application/pdf' };
  }

  /**
   * Click acceptance of the issued PDF. Prints an accepted copy with the evidence (who, when, IP,
   * user agent, SHA-256 of the issued file) and keeps the issued file unchanged.
   */
  async acceptByClick(userId: string, documentId: string, client: ClientRequestMeta) {
    const d = await this.ownedDocument(userId, documentId);
    if (d.kind === 'proforma') throw new ConflictError('A proforma invoice is not accepted');
    if (d.status === 'accepted' || d.status === 'signed') throw new ConflictError('Document already accepted');
    if (d.status !== 'issued' && d.status !== 'sent_for_signature') throw new ConflictError(`Document is ${d.status}`);
    if (d.esign_request_id && this.provider()) throw new ConflictError('Sign this document through the e-signature request sent by email');
    if (!d.render_input) throw new ConflictError('Document cannot be reprinted for acceptance');
    const contact = await this.repo.getUserContact(userId);
    const acceptedAt = new Date().toISOString();
    const renderInput = d.render_input as unknown as ContractPdfInput;
    const accepted = await this.render({
      ...renderInput,
      signatureAnchors: undefined,
      acceptance: {
        acceptedAt,
        acceptedBy: contact?.name || renderInput.toName,
        email: contact?.email || renderInput.toEmail,
        ip: client.ip,
        userAgent: client.userAgent,
        method: CLICK_METHOD,
        documentSha256: d.pdf_sha256,
      },
    });
    const signedPdfSha256 = sha256Hex(accepted);
    const signedPdfPath = await this.store.save(userId, `${d.number}-accepted.pdf`, accepted);
    const updated = await this.repo.markAccepted(d.id, {
      method: 'click',
      status: 'accepted',
      at: acceptedAt,
      ip: client.ip ?? null,
      userAgent: client.userAgent ?? null,
      signedPdfPath,
      signedPdfSha256,
      auditTrailPath: null,
    });
    if (!updated) throw new ConflictError('Document already accepted');
    await this.repo.recordEvent({
      documentId: d.id,
      event: 'accepted',
      actorUserId: userId,
      ip: client.ip,
      userAgent: client.userAgent,
      method: 'click',
      documentSha256: d.pdf_sha256,
      templateVersion: d.template_version,
      payload: { acceptedCopySha256: signedPdfSha256, termsVersion: d.terms_version },
    });
    return { id: d.id, status: 'accepted' as const, acceptedAt, documentSha256: d.pdf_sha256 };
  }

  /**
   * Provider webhook: authenticated by signature, deduplicated by provider event id. A completed
   * request stores the signed PDF and the provider's audit trail.
   */
  async handleEsignWebhook(providerId: string, rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
    const provider = this.provider();
    if (!provider || provider.id !== providerId) throw new NotFoundError('E-signature provider not configured');
    if (!provider.verifyWebhook(rawBody, headers)) throw new AuthenticationError('Invalid e-signature webhook signature', 'ESIGN_WEBHOOK_SIGNATURE_INVALID');
    const event = provider.parseWebhook(rawBody);
    const document = await this.repo.findByEsignRequest(provider.id, event.requestId);
    if (!document) {
      logger.warn('E-signature webhook for an unknown request', { provider: provider.id, requestId: event.requestId, event: event.name });
      return { handled: false };
    }
    const fresh = await this.repo.recordEvent({
      documentId: document.id,
      event: `esign_${event.type}`,
      method: 'esign',
      documentSha256: document.pdf_sha256,
      templateVersion: document.template_version,
      providerEventId: `${provider.id}:${event.eventId}`,
      payload: { name: event.name, occurredAt: event.occurredAt, sandbox: event.sandbox },
    });
    // A redelivered "signed" event retries the download when the earlier attempt did not finish.
    const pendingSignature = event.type === 'signed' && document.status !== 'signed';
    if (!fresh && !pendingSignature) return { handled: true, duplicate: true };
    if (event.type === 'signed') {
      // Providers expect a quick 2xx; the signed PDF and audit trail are fetched after responding.
      const done = this.storeSignedCopy(provider, document, event.requestId, event.occurredAt);
      if (this.awaitWebhookWork) await done;
      else void done;
    } else if (event.type === 'declined' || event.type === 'expired') {
      await this.repo.markClosed(document.id, event.type);
    }
    return { handled: true };
  }

  /** Tests await the background download; production responds first. */
  awaitWebhookWork = false;

  private async storeSignedCopy(provider: EsignProvider, document: OrderDocumentRow, requestId: string, occurredAt: string) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const [signed, audit] = await Promise.all([provider.downloadSignedPdf(requestId), provider.downloadAuditTrail(requestId)]);
        const signedPdfPath = await this.store.save(document.user_id, `${document.number}-signed.pdf`, signed);
        const auditTrailPath = await this.store.save(document.user_id, `${document.number}-audit-trail.pdf`, audit);
        await this.repo.markAccepted(document.id, {
          method: 'esign',
          status: 'signed',
          at: occurredAt,
          ip: null,
          userAgent: null,
          signedPdfPath,
          signedPdfSha256: sha256Hex(signed),
          auditTrailPath,
        });
        return;
      } catch (error) {
        logger.warn('Storing the signed contract failed', {
          documentId: document.id,
          attempt,
          error: error instanceof Error ? error.message : String(error),
        });
        if (attempt < 3 && !this.awaitWebhookWork) await new Promise((r) => setTimeout(r, attempt * 5000));
      }
    }
    await this.repo
      .recordEvent({ documentId: document.id, event: 'esign_download_failed', payload: { requestId } })
      .catch(() => undefined);
  }

  /** Admin: issue the partner agreement to a registered partner account and email it. */
  async issuePartnerAgreement(input: PartnerAgreementInput) {
    if (!this.enabled()) throw new ConflictError('Contract documents are disabled (CONTRACT_DOCUMENTS_ENABLED=false)');
    const user = await this.repo.findUserByEmail(input.email);
    if (!user) throw new NotFoundError('No account with that email; the partner must register first');
    const issueDate = new Date();
    const number = `${NUMBER_PREFIX.partner_agreement}-${issueDate.toISOString().slice(0, 7).replace('-', '')}-${randomBytes(4).toString('hex').toUpperCase()}`;
    const provider = this.esignProviderFor('partner_agreement');
    const seller = this.sellerSigner('partner_agreement');
    const country = user.buyer_country ?? undefined;
    const renderInput: ContractPdfInput = {
      ...brand(),
      ...issuerAndBank(),
      kind: 'partner_agreement',
      number,
      issueDate: issueDate.toISOString(),
      toName: user.name,
      toEmail: user.email,
      buyer: { company: user.company ?? undefined, vatId: user.buyer_vat_id ?? undefined, country },
      currency: 'EUR',
      items: [],
      partner: { code: input.partnerCode, iban: input.partnerIban },
      template: templateContext(country, { partner: { ...DEFAULT_PARTNER_TERMS, ...input.terms } }),
      ...(provider
        ? { signatureAnchors: { buyer: provider.anchorFor(1), ...(seller ? { seller: provider.anchorFor(2) } : {}) } }
        : {}),
    };
    const document = await this.storeContract(user.id, null, renderInput);
    const esign = provider ? this.dispatchSignatureRequest(provider, document, renderInput, user.id) : false;
    const attachment = await this.attachmentFor(document);
    const next = esign
      ? 'You will also receive a signature request by email from our e-signature provider.'
      : `Review and accept it in your portal: ${this.reviewUrl()}`;
    const text = [`Hello ${user.name},`, '', `Your partner agreement ${number} is attached.`, next, '', brand().brandName].join('\n');
    await this.mailer().sendEmail(
      user.email,
      `Partner agreement ${number}`,
      text.split('\n').map((l) => (l ? `<p>${escape(l)}</p>` : '')).join(''),
      text,
      [attachment],
    );
    await this.repo.recordEvent({ documentId: document.id, event: 'emailed', documentSha256: document.pdf_sha256 });
    return { id: document.id, number, esign };
  }
}

function escape(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

export const orderDocuments = new OrderDocumentsService();
