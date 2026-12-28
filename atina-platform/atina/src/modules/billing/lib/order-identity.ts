import { createHash } from 'crypto';
import type { StructuredDeliverableDoc } from '../service/deliverable-document-generator.service';

/** Stable short ref unique per payment/job — embedded in client deliverables. */
export function shortOrderRef(paymentId: string, jobId: string): string {
  const p = paymentId.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || 'PAY';
  const j = jobId.replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || 'JOB';
  return `ORD-${p}-${j}`;
}

export type OrderIdentity = {
  paymentId: string;
  jobId: string;
  shortRef: string;
};

export function buildOrderIdentity(paymentId: string, jobId: string): OrderIdentity {
  return {
    paymentId,
    jobId,
    shortRef: shortOrderRef(paymentId, jobId),
  };
}

/** Fingerprint of deliverable body text for cross-order comparison. */
export function contentFingerprint(blob: string): string {
  return createHash('sha256').update(blob).digest('hex').slice(0, 20);
}

export function docBodyBlob(doc: StructuredDeliverableDoc): string {
  return [doc.title, doc.subtitle ?? '', ...doc.sections.map((s) => `${s.heading}\n${s.body}`)].join(
    '\n',
  );
}

/**
 * Bind a structured doc to this paid order so two payments never share identical scope text.
 * Idempotent if the shortRef is already present.
 */
export function bindDocToOrder(
  doc: StructuredDeliverableDoc,
  identity: OrderIdentity,
  clientName: string,
): StructuredDeliverableDoc {
  const blob = docBodyBlob(doc);
  if (blob.includes(identity.shortRef)) return doc;
  const scopeBody = [
    `This document was prepared for **${clientName}** under order reference **${identity.shortRef}**. Quote this reference in support tickets and payment questions.`,
    '',
    'Kickoff questions for this order:',
    `1. Who at ${clientName} owns this work and signs off on it?`,
    '2. Which KPI should move first in the next 30 days?',
    '3. Which systems, accounts or documents should we review before kickoff?',
  ].join('\n');
  return {
    ...doc,
    subtitle: doc.subtitle?.includes(identity.shortRef)
      ? doc.subtitle
      : `${doc.subtitle ? `${doc.subtitle} · ` : ''}${identity.shortRef}`,
    sections: [
      ...doc.sections,
      {
        heading: 'Order delivery scope',
        body: scopeBody,
      },
    ],
  };
}
