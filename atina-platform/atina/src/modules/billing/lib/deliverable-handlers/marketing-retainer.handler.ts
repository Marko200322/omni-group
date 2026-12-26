import { DeliverableDocumentGeneratorService } from '../../service/deliverable-document-generator.service';
import { ClientDeliverableBootstrapService } from '../../service/client-deliverable-bootstrap.service';
import { ProductFactoryService } from '../../../product-factory/service/product-factory.service';
import { getDeliverable } from '../deliverable-catalog';
import path from 'path';
import { DeliverableArtifactStoreService } from '../../service/deliverable-artifact-store.service';
import { getIndustryCategory } from '../category-pricing';
import {
  getOrRunSeoAuditMeasurement,
  loadSeoAuditIntake,
  measurementForDelivery,
  pagesCsv,
  type SeoAuditIntake,
  type SeoAuditMeasurement,
} from '../seo-audit/seo-audit-measurement';
import { buildMeasuredSeoAuditDoc, buildSeoAuditIntakeMissingDoc } from '../seo-audit/seo-audit-report';
import {
  buildDocumentQualityMetadata,
  persistDeliverablePdf,
  persistJsonArtifact,
  persistMarkdownBundle,
  persistTextArtifact,
} from './artifact-helpers';
import {
  attachServiceAndCommercialCompanion,
  mergeServiceCompanion,
} from './commercial-companion';
import type { DeliverableFulfillmentHandler, FulfillmentContext, FulfillmentResult } from './types';
import logger from '../../../../utils/logger';

const docs = new DeliverableDocumentGeneratorService();
const bootstrap = new ClientDeliverableBootstrapService();
const factory = new ProductFactoryService();
const artifactStore = new DeliverableArtifactStoreService();

async function createRetainerProject(ctx: FulfillmentContext, title: string, description: string) {
  const pipeline = await factory.runAutomatedClientOrder({
    userId: ctx.userId,
    paymentId: ctx.paymentId,
    deliverableId: ctx.deliverableId,
    slug: `mkt-${ctx.deliverableId.replace(/[^a-z0-9-]/gi, '').slice(0, 20)}-${ctx.paymentId.replace(/-/g, '').slice(0, 12)}`,
    name: title,
    description,
    clientName: ctx.clientName,
    clientEmail: ctx.clientEmail ?? null,
    industryCategory: ctx.industryCategory ?? null,
    publishSite: false,
    skipWebsite: true,
    generationHints: ctx.generationHints,
  });
  return pipeline.projectId as string;
}

/**
 * Fulfillment handler for marketing/growth packages (all one-time):
 * - seo-audit: SEO + AI visibility audit + 90-day roadmap (SERVICE + DOCS)
 * - email-marketing: Email & SMS flows setup — campaign strategy + sequence templates
 * - reputation-management: Reviews & reputation setup — review funnel + response templates
 *
 * Quality gates: DOC_SUBSTANCE + commercial invoice + service companion (seo-audit)
 * or kickoff ticket + modules (setups).
 */
export const marketingRetainerFulfillmentHandler: DeliverableFulfillmentHandler = {
  ids: ['seo-audit', 'email-marketing', 'reputation-management'] as const,

  async fulfill(ctx: FulfillmentContext): Promise<FulfillmentResult> {
    const deliverable = getDeliverable(ctx.deliverableId);

    if (ctx.deliverableId === 'seo-audit') {
      return fulfillSeoAudit(ctx);
    }
    if (ctx.deliverableId === 'email-marketing') {
      return fulfillEmailMarketing(ctx, deliverable);
    }
    return fulfillReputationManagement(ctx, deliverable);
  },
};

export type SeoAuditHandlerDeps = {
  loadIntake: (paymentId: string) => Promise<SeoAuditIntake | null>;
  measure: (intake: SeoAuditIntake, cacheFile: string) => Promise<{ measurement: SeoAuditMeasurement; cached: boolean }>;
};

const defaultSeoDeps: SeoAuditHandlerDeps = {
  loadIntake: loadSeoAuditIntake,
  measure: (intake, cacheFile) => getOrRunSeoAuditMeasurement(intake, cacheFile),
};

export async function fulfillSeoAudit(
  ctx: FulfillmentContext,
  deps: SeoAuditHandlerDeps = defaultSeoDeps,
): Promise<FulfillmentResult> {
  const intake = await deps.loadIntake(ctx.paymentId).catch((err: unknown) => {
    logger.warn('SEO audit intake lookup failed', {
      paymentId: ctx.paymentId,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  });

  if (!intake) {
    const doc = buildSeoAuditIntakeMissingDoc(ctx.clientName);
    const pdf = await persistDeliverablePdf({ ctx, doc, artifactType: 'seo_audit', filename: 'seo-audit-report.pdf' });
    return {
      artifacts: [pdf.artifact],
      status: 'partial',
      metadata: {
        seoAuditDelivered: false,
        seoMeasurement: { siteUrl: null, pagesCrawled: 0, performanceStatus: 'not_measured' },
        reason: 'seo_site_url_missing',
      },
    };
  }

  const cacheFile = path.join(artifactStore.dir(ctx.userId, ctx.paymentId), 'seo-measurement-cache.json');
  const { measurement, cached } = await deps.measure(intake, cacheFile);
  const perf = measurement.site.performance;
  const doc = buildMeasuredSeoAuditDoc({
    clientName: ctx.clientName,
    industryLabel: getIndustryCategory(ctx.industryCategory ?? '')?.name ?? null,
    measurement,
  });
  const pdf = await persistDeliverablePdf({
    ctx,
    doc,
    artifactType: 'seo_audit',
    filename: 'seo-audit-report.pdf',
  });
  const enriched = pdf.doc;
  const md = await persistMarkdownBundle({ ctx, doc: enriched, artifactType: 'seo_audit_md' });
  const csv = persistTextArtifact({
    ctx,
    filename: 'seo-audit-pages.csv',
    content: pagesCsv(measurement.site.crawl),
    type: 'seo_audit_pages_csv',
    downloadLabel: 'SEO + AI visibility audit — crawled pages (CSV)',
  });
  const json = persistJsonArtifact({
    ctx,
    filename: 'seo-audit-measurements.json',
    data: measurementForDelivery(measurement),
    type: 'seo_audit_measurements',
    downloadLabel: 'SEO + AI visibility audit — raw measurements (JSON)',
  });
  const meta = buildDocumentQualityMetadata(enriched, ctx, {
    pdfBytes: pdf.pdfBytes,
    pdfPageCount: pdf.pdfPageCount,
  });
  const substanceFailed = meta.documentSubstanceOk === false;
  const reason = !measurement.site.summary.reachable
    ? 'seo_site_unreachable'
    : perf.status !== 'measured'
      ? 'seo_performance_not_measured'
      : substanceFailed
        ? 'document_substance_below_threshold'
        : null;
  const base: FulfillmentResult = {
    artifacts: [pdf.artifact, md, csv, json],
    status: reason ? 'partial' : 'completed',
    metadata: {
      ...meta,
      seoAuditDelivered: measurement.complete,
      cmsAccessRequired: true,
      seoMeasurement: {
        siteUrl: measurement.intake.siteUrl,
        competitorUrls: measurement.intake.competitorUrls,
        measuredAt: measurement.startedAt,
        pagesCrawled: measurement.site.crawl.pages.length,
        brokenLinks: measurement.site.crawl.brokenLinks.length,
        issues: measurement.issues.length,
        highIssues: measurement.issues.filter((i) => i.severity === 'high').length,
        performanceStatus: perf.status,
        performanceSource: perf.status === 'measured' ? perf.source : null,
        performanceScore: perf.status === 'measured' ? perf.lab.performanceScore : null,
        lcpMs: perf.status === 'measured' ? (perf.field?.lcpMs ?? perf.lab.lcpMs) : null,
        fieldData: perf.status === 'measured' ? Boolean(perf.field) : false,
        performanceReason: perf.status === 'not_measured' ? perf.reason : null,
        competitorsMeasured: measurement.competitors.filter((c) => c.performance.status === 'measured').length,
        cached,
      },
      ...(reason ? { reason } : {}),
    },
  };
  const companion = await attachServiceAndCommercialCompanion(ctx, base);
  return mergeServiceCompanion(base, companion);
}

async function fulfillEmailMarketing(
  ctx: FulfillmentContext,
  deliverable: ReturnType<typeof getDeliverable>,
): Promise<FulfillmentResult> {
  const doc = await docs.generateEmailMarketingPack({
    clientName: ctx.clientName,
    industryCategory: ctx.industryCategory,
    generationHints: ctx.generationHints,
  });
  const pdf = await persistDeliverablePdf({
    ctx,
    doc,
    artifactType: 'email_marketing',
    filename: 'email-marketing-strategy.pdf',
  });
  const enriched = pdf.doc;
  const md = await persistMarkdownBundle({ ctx, doc: enriched, artifactType: 'email_marketing_md' });
  const docMeta = buildDocumentQualityMetadata(enriched, ctx, {
    pdfBytes: pdf.pdfBytes,
    pdfPageCount: pdf.pdfPageCount,
  });

  const projectId = await createRetainerProject(
    ctx,
    enriched.title,
    enriched.sections.map((s) => `${s.heading}: ${s.body.slice(0, 100)}`).join('\n'),
  );

  const modules = deliverable?.modules ?? ['email-campaigns', 'sms-outreach'];
  const modulesActivated = await bootstrap.activateModules({
    userId: ctx.userId,
    moduleSlugs: modules,
    clientName: ctx.clientName,
    industryCategory: ctx.industryCategory,
  });

  const kickoffTicketId = await bootstrap.openKickoffSupportTicket({
    userId: ctx.userId,
    clientName: ctx.clientName,
    deliverableId: ctx.deliverableId,
    slaHours: 48,
    industryCategory: ctx.industryCategory,
  });

  const slaPack = bootstrap.saveSlaOnboardingPack({
    userId: ctx.userId,
    paymentId: ctx.paymentId,
    clientName: ctx.clientName,
    deliverableId: ctx.deliverableId,
    slaHours: 48,
    modulesActivated,
    kickoffTicketId,
    industryCategory: ctx.industryCategory,
    extras: {
      sendInfrastructure: 'CONFIGURATION REQUIRED — Resend/Twilio API keys needed for live sends',
      sequenceTemplatesDelivered: true,
      note: 'Campaign blueprints + sequence templates delivered. Sending infrastructure NOT CONNECTED until API keys configured.',
    },
  });

  const ticketOk = Boolean(kickoffTicketId);
  const base: FulfillmentResult = {
    projectId,
    artifacts: [pdf.artifact, md, slaPack],
    status: docMeta.documentSubstanceOk === false || !ticketOk ? 'partial' : 'completed',
    metadata: {
      ...docMeta,
      modulesActivated,
      kickoffTicketId: kickoffTicketId ?? null,
      emailMarketingDelivered: true,
      sendInfrastructureConnected: false,
      sendInfrastructureStatus: 'CONFIGURATION REQUIRED',
      billing: 'one_time',
      retainerWorkspace: true,
      ...(ticketOk ? {} : { reason: 'kickoff_ticket_missing' }),
    },
  };
  try {
    const companion = await attachServiceAndCommercialCompanion(ctx, base);
    return mergeServiceCompanion(base, companion);
  } catch (err) {
    logger.warn('Email-marketing commercial companion failed', {
      paymentId: ctx.paymentId,
      deliverableId: ctx.deliverableId,
      error: err instanceof Error ? err.message : String(err),
    });
    return base;
  }
}

async function fulfillReputationManagement(
  ctx: FulfillmentContext,
  deliverable: ReturnType<typeof getDeliverable>,
): Promise<FulfillmentResult> {
  const doc = await docs.generateReputationManagementPack({
    clientName: ctx.clientName,
    industryCategory: ctx.industryCategory,
    generationHints: ctx.generationHints,
  });
  const pdf = await persistDeliverablePdf({
    ctx,
    doc,
    artifactType: 'reputation_management',
    filename: 'reputation-management-plan.pdf',
  });
  const enriched = pdf.doc;
  const md = await persistMarkdownBundle({ ctx, doc: enriched, artifactType: 'reputation_management_md' });
  const docMeta = buildDocumentQualityMetadata(enriched, ctx, {
    pdfBytes: pdf.pdfBytes,
    pdfPageCount: pdf.pdfPageCount,
  });

  const projectId = await createRetainerProject(
    ctx,
    enriched.title,
    enriched.sections.map((s) => `${s.heading}: ${s.body.slice(0, 100)}`).join('\n'),
  );

  const modules = deliverable?.modules ?? ['review-automation', 'reputation-monitor'];
  const modulesActivated = await bootstrap.activateModules({
    userId: ctx.userId,
    moduleSlugs: modules,
    clientName: ctx.clientName,
    industryCategory: ctx.industryCategory,
  });

  const kickoffTicketId = await bootstrap.openKickoffSupportTicket({
    userId: ctx.userId,
    clientName: ctx.clientName,
    deliverableId: ctx.deliverableId,
    slaHours: 48,
    industryCategory: ctx.industryCategory,
  });

  const slaPack = bootstrap.saveSlaOnboardingPack({
    userId: ctx.userId,
    paymentId: ctx.paymentId,
    clientName: ctx.clientName,
    deliverableId: ctx.deliverableId,
    slaHours: 48,
    modulesActivated,
    kickoffTicketId,
    industryCategory: ctx.industryCategory,
    extras: {
      reviewAutomation: 'CONFIGURATION REQUIRED — Google Business / Yelp API keys needed',
      responseTemplatesDelivered: true,
      monitoringDashboard: true,
      note: 'Review funnel + response templates + monitoring dashboard delivered. Automated review requests NOT CONNECTED until API keys configured.',
    },
  });

  const ticketOk = Boolean(kickoffTicketId);
  const base: FulfillmentResult = {
    projectId,
    artifacts: [pdf.artifact, md, slaPack],
    status: docMeta.documentSubstanceOk === false || !ticketOk ? 'partial' : 'completed',
    metadata: {
      ...docMeta,
      modulesActivated,
      kickoffTicketId: kickoffTicketId ?? null,
      reputationManagementDelivered: true,
      reviewAutomationConnected: false,
      reviewAutomationStatus: 'CONFIGURATION REQUIRED',
      billing: 'one_time',
      retainerWorkspace: true,
      ...(ticketOk ? {} : { reason: 'kickoff_ticket_missing' }),
    },
  };
  try {
    const companion = await attachServiceAndCommercialCompanion(ctx, base);
    return mergeServiceCompanion(base, companion);
  } catch (err) {
    logger.warn('Reputation-management commercial companion failed', {
      paymentId: ctx.paymentId,
      deliverableId: ctx.deliverableId,
      error: err instanceof Error ? err.message : String(err),
    });
    return base;
  }
}
