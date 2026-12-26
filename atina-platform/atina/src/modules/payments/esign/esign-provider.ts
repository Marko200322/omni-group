import { config } from '../../../config';
import { YousignProvider } from './yousign.provider';

/** Signature strength requested from the provider (eIDAS: simple, advanced, qualified). */
export type EsignLevel = 'simple' | 'advanced' | 'qualified';

export type EsignSigner = {
  firstName: string;
  lastName: string;
  email: string;
  /** E.164; advanced and qualified signatures need it for the SMS one-time code. */
  phone?: string;
  /** Signing page and email language; Yousign has no Serbian, so Serbian buyers get English. */
  locale: 'en' | 'de' | 'fr' | 'it' | 'es' | 'nl' | 'pl' | 'pt';
  /** Placement tag printed in the PDF (see `InvoiceDocumentParty.signatureAnchor`). */
  anchor: string;
};

export type EsignRequestInput = {
  /** `order_documents.id`, echoed back by the provider as external id. */
  documentId: string;
  name: string;
  filename: string;
  pdf: Buffer;
  signers: EsignSigner[];
  /** Requested level; signers without a phone number are downgraded to simple by the provider. */
  level: EsignLevel;
};

export type EsignRequestResult = { requestId: string; level: EsignLevel };

export type EsignWebhookEvent = {
  eventId: string;
  requestId: string;
  type: 'signed' | 'declined' | 'expired' | 'other';
  name: string;
  occurredAt: string;
  sandbox: boolean;
};

/**
 * Provider-agnostic e-signature adapter. A provider creates the signature request from the issued
 * PDF, authenticates its webhooks, and returns the signed PDF plus its own audit trail.
 */
export interface EsignProvider {
  readonly id: string;
  /** Anchor text the provider recognises for signer number `index` (1-based). */
  anchorFor(index: number): string;
  createRequest(input: EsignRequestInput): Promise<EsignRequestResult>;
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): boolean;
  parseWebhook(rawBody: Buffer): EsignWebhookEvent;
  downloadSignedPdf(requestId: string): Promise<Buffer>;
  downloadAuditTrail(requestId: string): Promise<Buffer>;
}

/** The configured provider, or null when no key is set (click acceptance only). */
export function resolveEsignProvider(cfg = config.esign): EsignProvider | null {
  const choice = cfg.provider.trim().toLowerCase();
  if (choice && choice !== 'yousign') return null;
  const y = cfg.yousign;
  if (!y.apiKey.trim() || !y.webhookSecret.trim()) return null;
  return new YousignProvider({ apiKey: y.apiKey.trim(), webhookSecret: y.webhookSecret.trim(), baseUrl: y.baseUrl });
}

/** Level for the buyer's signature: the configured one, or simple when the buyer has no mobile number for the SMS code. */
export function esignLevelFor(configured: string, buyer: Pick<EsignSigner, 'phone'>): EsignLevel {
  const wanted: EsignLevel = /qualified/.test(configured) ? 'qualified' : /advanced/.test(configured) ? 'advanced' : 'simple';
  return wanted !== 'simple' && !buyer.phone ? 'simple' : wanted;
}
