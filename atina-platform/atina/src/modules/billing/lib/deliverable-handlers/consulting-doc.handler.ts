import { DeliverableDocumentGeneratorService } from '../../service/deliverable-document-generator.service';
import { ClientDeliverableBootstrapService } from '../../service/client-deliverable-bootstrap.service';
import {
  buildDocumentQualityMetadata,
  persistDeliverablePdf,
  persistMarkdownBundle,
} from './artifact-helpers';
import {
  attachServiceAndCommercialCompanion,
  mergeServiceCompanion,
} from './commercial-companion';
import type { DeliverableFulfillmentHandler, FulfillmentContext, FulfillmentResult } from './types';
import { getPackageDeliverySpec } from '../package-delivery-spec';

const docs = new DeliverableDocumentGeneratorService();
const bootstrap = new ClientDeliverableBootstrapService();

type ConsultingDoc = Awaited<ReturnType<DeliverableDocumentGeneratorService['generateIntegrationGuide']>>;

export function withCustomScopedScopeCap(doc: ConsultingDoc, clientName: string): ConsultingDoc {
  const excludes = getPackageDeliverySpec('custom-scoped')?.excludes ?? [];
  const section = {
    heading: 'Scope cap & exclusions',
    body: [
      `This order covers one bounded workflow or one connector map for ${clientName}, documented in this guide and in integration-config.json. Anything beyond that is quoted separately before work starts.`,
      '',
      'Not included:',
      ...excludes.map((item) => `• ${item}`),
      '',
      'Optional: a maintenance tier can be added after delivery.',
    ].join('\n'),
  };
  return { ...doc, sections: [section, ...doc.sections] };
}

async function deliverDocPack(
  ctx: FulfillmentContext,
  type: string,
  filename: string,
  doc: Awaited<ReturnType<DeliverableDocumentGeneratorService['generateAuditReport']>>,
): Promise<FulfillmentResult> {
  const pdf = await persistDeliverablePdf({ ctx, doc, artifactType: type, filename });
  const enriched = pdf.doc;
  const md = await persistMarkdownBundle({ ctx, doc: enriched, artifactType: `${type}_md` });
  const meta = buildDocumentQualityMetadata(enriched, ctx, {
    pdfBytes: pdf.pdfBytes,
    pdfPageCount: pdf.pdfPageCount,
  });
  const substanceFailed = meta.documentSubstanceOk === false;
  const base: FulfillmentResult = {
    artifacts: [pdf.artifact, md],
    status: substanceFailed ? 'partial' : 'completed',
    metadata: {
      ...meta,
      ...(substanceFailed ? { reason: 'document_substance_below_threshold' } : {}),
    },
  };
  // Documents accompany product + service — never ship PDF-only consulting packs.
  const companion = await attachServiceAndCommercialCompanion(ctx, base);
  return mergeServiceCompanion(base, companion);
}

export const consultingDocFulfillmentHandler: DeliverableFulfillmentHandler = {
  ids: ['audit', 'workflow-design', 'integration', 'custom-scoped'] as const,

  async fulfill(ctx: FulfillmentContext): Promise<FulfillmentResult> {
    if (ctx.deliverableId === 'audit') {
      const doc = await docs.generateAuditReport({
        clientName: ctx.clientName,
        industryCategory: ctx.industryCategory,
        generationHints: ctx.generationHints,
      });
      return deliverDocPack(ctx, 'audit_report', 'technical-audit.pdf', doc);
    }
    if (ctx.deliverableId === 'workflow-design') {
      const doc = await docs.generateWorkflowDesign({
        clientName: ctx.clientName,
        industryCategory: ctx.industryCategory,
        generationHints: ctx.generationHints,
      });
      return deliverDocPack(ctx, 'workflow_design', 'workflow-sop-pack.pdf', doc);
    }
    const guide = await docs.generateIntegrationGuide({
      clientName: ctx.clientName,
      industryCategory: ctx.industryCategory,
      generationHints: ctx.generationHints,
    });
    const doc = ctx.deliverableId === 'custom-scoped' ? withCustomScopedScopeCap(guide, ctx.clientName) : guide;
    const pack = bootstrap.resolvePack(ctx.industryCategory);
    const integrationConfig = bootstrap.buildIntegrationConfig({
      userId: ctx.userId,
      clientName: ctx.clientName,
      paymentId: ctx.paymentId,
      pack,
    });
    const configArtifact = bootstrap.saveIntegrationArtifact({
      userId: ctx.userId,
      paymentId: ctx.paymentId,
      config: integrationConfig,
    });
    const checklistArtifact = bootstrap.saveIntegrationOnboardingChecklist({
      userId: ctx.userId,
      paymentId: ctx.paymentId,
      config: integrationConfig,
    });
    const base = await deliverDocPack(ctx, 'integration_guide', 'integration-guide.pdf', doc);
    return {
      ...base,
      artifacts: [...base.artifacts, configArtifact, checklistArtifact],
      metadata: {
        ...base.metadata,
        integrationConfig: {
          webhookSecret: '***redacted***',
          schema: integrationConfig.schema,
          status: integrationConfig.status,
          hasEnvMap: Boolean(integrationConfig.envMap),
          hasRetryPolicy: Boolean(integrationConfig.retryPolicy),
          hasOnboardingChecklist: Array.isArray(integrationConfig.onboardingChecklist),
          hasWebhookEndpoints: Boolean(
            integrationConfig.webhookEndpoints || integrationConfig.webhooks,
          ),
        },
      },
    };
  },
};
