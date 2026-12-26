import { query } from '../../../database/connection';

export type OrderDocumentKind = 'proforma' | 'order_form' | 'enterprise_agreement' | 'partner_agreement';
export type OrderDocumentStatus = 'issued' | 'sent_for_signature' | 'accepted' | 'signed' | 'declined' | 'expired' | 'void';

export type OrderDocumentRow = {
  id: string;
  user_id: string;
  payment_id: string | null;
  kind: OrderDocumentKind;
  number: string;
  template_version: string | null;
  terms_version: string | null;
  prevailing_language: string | null;
  pdf_path: string;
  pdf_sha256: string;
  render_input: Record<string, unknown> | null;
  status: OrderDocumentStatus;
  acceptance_method: 'click' | 'esign' | null;
  esign_provider: string | null;
  esign_request_id: string | null;
  esign_level: string | null;
  signed_pdf_path: string | null;
  signed_pdf_sha256: string | null;
  audit_trail_path: string | null;
  accepted_at: Date | null;
  accepted_ip: string | null;
  accepted_user_agent: string | null;
  created_at: Date;
};

export type OrderDocumentEvent = {
  documentId: string;
  event: string;
  actorUserId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  method?: 'click' | 'esign' | null;
  documentSha256?: string | null;
  templateVersion?: string | null;
  providerEventId?: string | null;
  payload?: Record<string, unknown> | null;
};

export class OrderDocumentsRepository {
  async insert(doc: {
    userId: string;
    paymentId: string | null;
    kind: OrderDocumentKind;
    number: string;
    templateVersion: string | null;
    termsVersion: string | null;
    prevailingLanguage: string | null;
    pdfPath: string;
    pdfSha256: string;
    renderInput?: Record<string, unknown> | null;
  }): Promise<OrderDocumentRow> {
    const { rows } = await query<OrderDocumentRow>(
      `INSERT INTO order_documents
         (user_id, payment_id, kind, number, template_version, terms_version, prevailing_language, pdf_path, pdf_sha256, render_input)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (payment_id, kind) WHERE payment_id IS NOT NULL DO NOTHING
       RETURNING *`,
      [
        doc.userId,
        doc.paymentId,
        doc.kind,
        doc.number,
        doc.templateVersion,
        doc.termsVersion,
        doc.prevailingLanguage,
        doc.pdfPath,
        doc.pdfSha256,
        doc.renderInput ? JSON.stringify(doc.renderInput) : null,
      ],
    );
    if (rows[0]) return rows[0];
    const existing = doc.paymentId ? await this.findByPayment(doc.paymentId, doc.kind) : null;
    if (!existing) throw new Error(`order_documents insert returned no row (${doc.kind})`);
    return existing;
  }

  async findById(id: string): Promise<OrderDocumentRow | null> {
    const { rows } = await query<OrderDocumentRow>('SELECT * FROM order_documents WHERE id = $1', [id]);
    return rows[0] ?? null;
  }

  async findByPayment(paymentId: string, kind: OrderDocumentKind): Promise<OrderDocumentRow | null> {
    const { rows } = await query<OrderDocumentRow>(
      'SELECT * FROM order_documents WHERE payment_id = $1 AND kind = $2',
      [paymentId, kind],
    );
    return rows[0] ?? null;
  }

  async findContractForPayment(paymentId: string): Promise<OrderDocumentRow | null> {
    const { rows } = await query<OrderDocumentRow>(
      `SELECT * FROM order_documents
       WHERE payment_id = $1 AND kind IN ('order_form', 'enterprise_agreement') AND status <> 'void'
       ORDER BY created_at DESC LIMIT 1`,
      [paymentId],
    );
    return rows[0] ?? null;
  }

  async findByEsignRequest(provider: string, requestId: string): Promise<OrderDocumentRow | null> {
    const { rows } = await query<OrderDocumentRow>(
      'SELECT * FROM order_documents WHERE esign_provider = $1 AND esign_request_id = $2',
      [provider, requestId],
    );
    return rows[0] ?? null;
  }

  async listForUser(userId: string): Promise<OrderDocumentRow[]> {
    const { rows } = await query<OrderDocumentRow>(
      `SELECT * FROM order_documents WHERE user_id = $1 AND status <> 'void' ORDER BY created_at DESC LIMIT 100`,
      [userId],
    );
    return rows;
  }

  async markSentForSignature(id: string, provider: string, requestId: string, level: string): Promise<void> {
    await query(
      `UPDATE order_documents
       SET status = 'sent_for_signature', esign_provider = $2, esign_request_id = $3, esign_level = $4, updated_at = NOW()
       WHERE id = $1 AND status = 'issued'`,
      [id, provider, requestId, level],
    );
  }

  /** Only an open document can be accepted; returns false when it was already accepted or signed. */
  async markAccepted(
    id: string,
    a: {
      method: 'click' | 'esign';
      status: 'accepted' | 'signed';
      at: string;
      ip: string | null;
      userAgent: string | null;
      signedPdfPath: string;
      signedPdfSha256: string;
      auditTrailPath: string | null;
    },
  ): Promise<boolean> {
    const { rowCount } = await query(
      `UPDATE order_documents
       SET status = $2, acceptance_method = $3, accepted_at = $4, accepted_ip = $5, accepted_user_agent = $6,
           signed_pdf_path = $7, signed_pdf_sha256 = $8, audit_trail_path = $9, updated_at = NOW()
       WHERE id = $1 AND status IN ('issued', 'sent_for_signature')`,
      [id, a.status, a.method, a.at, a.ip, a.userAgent, a.signedPdfPath, a.signedPdfSha256, a.auditTrailPath],
    );
    return (rowCount ?? 0) > 0;
  }

  async markClosed(id: string, status: 'declined' | 'expired'): Promise<void> {
    await query(
      `UPDATE order_documents SET status = $2, updated_at = NOW() WHERE id = $1 AND status = 'sent_for_signature'`,
      [id, status],
    );
  }

  /** Returns false when the provider event was already recorded (webhook redelivery). */
  async recordEvent(e: OrderDocumentEvent): Promise<boolean> {
    const { rowCount } = await query(
      `INSERT INTO order_document_events
         (document_id, event, actor_user_id, ip, user_agent, method, document_sha256, template_version, provider_event_id, payload)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (provider_event_id) WHERE provider_event_id IS NOT NULL DO NOTHING`,
      [
        e.documentId,
        e.event,
        e.actorUserId ?? null,
        e.ip ?? null,
        e.userAgent ?? null,
        e.method ?? null,
        e.documentSha256 ?? null,
        e.templateVersion ?? null,
        e.providerEventId ?? null,
        e.payload ? JSON.stringify(e.payload) : null,
      ],
    );
    return (rowCount ?? 0) > 0;
  }

  async getUserContact(userId: string) {
    const { rows } = await query<{ email: string; name: string; phone: string | null; company: string | null }>(
      'SELECT email, name, phone, company FROM users WHERE id = $1',
      [userId],
    );
    return rows[0] ?? null;
  }

  async findUserByEmail(email: string) {
    const { rows } = await query<{ id: string; email: string; name: string; company: string | null; buyer_country: string | null; buyer_vat_id: string | null }>(
      'SELECT id, email, name, company, buyer_country, buyer_vat_id FROM users WHERE LOWER(email) = LOWER($1)',
      [email],
    );
    return rows[0] ?? null;
  }
}
